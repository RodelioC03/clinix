import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { parseDateInput, serializeConsult } from "@/lib/domain";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const consultSchema = z.object({
  id: z.string().optional(),
  patientId: z.string(),
  dateTime: z.string().optional(),
  chiefComplaint: z.string().optional(),
  subjective: z.string().optional(),
  objective: z.string().optional(),
  vitals: z.record(z.string()).optional(),
  assessment: z.string().optional(),
  plan: z.string().optional(),
  labs: z.array(z.unknown()).optional(),
  prescriptions: z.array(z.unknown()).optional(),
  certificateRecommendation: z.string().optional(),
  certificateGenerated: z.boolean().optional(),
  referral: z.string().optional(),
  followUpDate: z.string().optional(),
  sign: z.boolean().optional(),
});

export async function POST(request: Request) {
  const { session, response } = await requireRole(request, ["ADMIN", "DOCTOR"]);
  if (!session) return response;

  const parsed = consultSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Invalid consult payload." }, { status: 400 });
  }

  const existing = parsed.data.id
    ? await prisma.consult.findUnique({ where: { id: parsed.data.id } })
    : null;
  if (existing && existing.patientId !== parsed.data.patientId) {
    return Response.json({ error: "The encounter belongs to a different patient." }, { status: 409 });
  }
  if (existing?.saved) return Response.json({ error: "Signed encounters are read-only." }, { status: 409 });
  if (parsed.data.sign && !parsed.data.assessment?.trim()) {
    return Response.json({ error: "Enter an assessment before signing." }, { status: 400 });
  }
  const patient = await prisma.patient.findFirst({ where: { id: parsed.data.patientId, archivedAt: null }, select: { id: true } });
  if (!patient) return Response.json({ error: "Patient record not found." }, { status: 404 });
  const saved = await prisma.$transaction(async (tx) => {
    const data = { ...dataFromConsult(parsed.data), clinicianName: session.user.displayName };
    if (existing) {
      const updated = await tx.consult.updateMany({ where: { id: existing.id, saved: false }, data });
      if (!updated.count) return null;
    }
    const entry = existing ? await tx.consult.findUniqueOrThrow({ where: { id: existing.id } }) : await tx.consult.create({
      data: { ...data, encounterNo: `ENC-${new Date().getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`, patientId: patient.id },
    });
    if (entry.saved) await tx.patient.update({ where: { id: patient.id }, data: { lastVisit: serializeConsult(entry).dateTime } });
    await tx.auditLog.create({ data: { userId: session.user.id, action: entry.saved ? "SIGN_CONSULT" : "SAVE_CONSULT_DRAFT", target: entry.id } });
    return entry;
  });
  if (!saved) return Response.json({ error: "This encounter has already been signed." }, { status: 409 });
  return Response.json({ consult: serializeConsult(saved) });
}

function dataFromConsult(data: z.infer<typeof consultSchema>) {
  return {
    dateTime: parseDateInput(data.dateTime, new Date()),
    chiefComplaint: data.chiefComplaint ?? "",
    subjective: data.subjective ?? "",
    objective: data.objective ?? "",
    vitals: (data.vitals ?? {}) as Prisma.InputJsonValue,
    assessment: data.assessment ?? "",
    plan: data.plan ?? "",
    labs: (data.labs ?? []) as Prisma.InputJsonValue,
    prescriptions: (data.prescriptions ?? []) as Prisma.InputJsonValue,
    certificateRecommendation: data.certificateRecommendation ?? "",
    certificateGenerated: data.certificateGenerated ?? false,
    referral: data.referral ?? "",
    followUpDate: data.followUpDate ? parseDateInput(data.followUpDate) : null,
    saved: data.sign ?? false,
  };
}
