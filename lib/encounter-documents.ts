import { z } from "zod";

export const documentKinds = ["prescription", "diagnosis", "certificate", "referral", "lab-request", "imaging-request"] as const;
export type DocumentKind = typeof documentKinds[number];
export const documentTitles: Record<DocumentKind, string> = {
  prescription: "Prescription",
  diagnosis: "Diagnosis summary",
  certificate: "Medical certificate",
  referral: "Referral letter",
  "lab-request": "Laboratory request",
  "imaging-request": "Imaging request",
};

const required = z.string().trim().min(1);
const medicationSchema = z.object({
  drug: required, dose: required, sig: required, quantity: required,
  frequency: z.string().trim().optional(), duration: z.string().trim().optional(),
});
const orderSchema = z.object({ name: required, type: z.enum(["lab", "imaging"]) });

export type DocumentSource = {
  assessment: string;
  plan: string;
  certificateRecommendation: string;
  referral: string;
  prescriptions: unknown;
  labs: unknown;
};

export type DocumentContent = { ok: false; reason: string } | { ok: true } & (
  | { kind: "prescription"; medications: z.infer<typeof medicationSchema>[] }
  | { kind: "diagnosis"; assessment: string; plan: string }
  | { kind: "certificate"; recommendation: string }
  | { kind: "referral"; referral: string }
  | { kind: "lab-request" | "imaging-request"; orders: string[] }
);

export function documentContent(kind: DocumentKind, source: DocumentSource): DocumentContent {
  switch (kind) {
    case "prescription": {
      if (!Array.isArray(source.prescriptions) || !source.prescriptions.length) return { ok: false, reason: "Add a prescription to the encounter." };
      const parsed = z.array(medicationSchema).safeParse(source.prescriptions);
      return parsed.success ? { ok: true, kind, medications: parsed.data } : {
        ok: false, reason: "Every medication needs a name, dose, directions (SIG), and quantity.",
      };
    }
    case "diagnosis":
      return source.assessment.trim() ? { ok: true, kind, assessment: source.assessment, plan: source.plan }
        : { ok: false, reason: "Enter the clinician's assessment." };
    case "certificate":
      return source.certificateRecommendation.trim() ? { ok: true, kind, recommendation: source.certificateRecommendation }
        : { ok: false, reason: "Enter the certificate recommendation." };
    case "referral":
      return source.referral.trim() ? { ok: true, kind, referral: source.referral }
        : { ok: false, reason: "Enter the referral details." };
    default: {
      const type = kind === "lab-request" ? "lab" : "imaging";
      const orders = (Array.isArray(source.labs) ? source.labs : []).flatMap((item: unknown) => {
        const parsed = orderSchema.safeParse(item);
        return parsed.success && parsed.data.type === type ? [parsed.data.name] : [];
      });
      return orders.length ? { ok: true, kind, orders } : {
        ok: false, reason: kind === "lab-request" ? "Add a laboratory order." : "Add an imaging order.",
      };
    }
  }
}

export function canIssueDocuments(saved: boolean, clinicianName: string | undefined) {
  return saved && !!clinicianName?.trim();
}
