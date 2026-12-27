import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireRole, requireSession } from "@/lib/auth";
import { CLINIC_ROLES, isDateKey } from "@/lib/clinic";
import { serializePatient } from "@/lib/domain";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
const text = z.string().trim().max(500);
const demographics = z.object({
  fullName: text.min(2), dob: z.string().refine(isDateKey).refine((date) => date <= new Date().toISOString().slice(0, 10)),
  sex: z.enum(["M", "F"]), civilStatus: text.optional(), contact: text.optional(), address: text.optional(),
  occupation: text.optional(), preferredName: text.optional(), email: z.string().trim().email().max(254).or(z.literal("")).optional(),
  language: text.optional(), contactPreference: z.enum(["", "Call", "SMS", "Email"]).optional(),
  emergencyName: text.optional(), emergencyRelationship: text.optional(), emergencyPhone: text.optional(),
});
const medical = z.object({
  allergies: text.optional(), pmh: z.record(z.boolean()).optional(), pmhOther: text.optional(),
  psh: text.optional(), family: z.record(z.boolean()).optional(), smoking: z.enum(["None", "Former", "Current"]).optional(),
  alcohol: z.enum(["None", "Occasional", "Regular"]).optional(), vaccination: text.optional(),
  weight: text.optional(), height: text.optional(),
});
const include = { user: { select: { email: true } } } as const;
const contactSchema = z.object({ id: z.string(), contact: text.optional(), address: text.optional() });

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const patients = await prisma.patient.findMany({
    where: session.user.role === "PATIENT" ? { id: session.user.patientId ?? "__none__" } : { archivedAt: null },
    include, orderBy: { fullName: "asc" },
  });
  return Response.json({ patients: patients.map((patient) => serializePatient(patient, session.user.role)) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const { session, response } = await requireRole(request, CLINIC_ROLES);
  if (!session) return response;
  const payload = await request.json().catch(() => null);
  const parsed = demographics.safeParse(payload);
  const clinical = medical.safeParse(payload);
  if (!parsed.success || (session.user.role !== "RECEPTIONIST" && !clinical.success)) {
    return Response.json({ error: "Enter a name, valid date of birth, sex, and valid contact details." }, { status: 400 });
  }
  const dob = new Date(parsed.data.dob);
  const existing = await prisma.patient.findFirst({
    where: { fullName: { equals: parsed.data.fullName, mode: "insensitive" }, dob }, select: { patientNo: true },
  });
  if (existing) return Response.json({ error: `A matching record already exists (MRN ${existing.patientNo}). Verify it before registering.` }, { status: 409 });
  const data = session.user.role !== "RECEPTIONIST" && clinical.success ? clinical.data : {};
  const patient = await prisma.$transaction(async (tx) => {
    const created = await tx.patient.create({
      data: { ...parsed.data, ...data, dob, pmh: data.pmh ?? {}, family: data.family ?? {},
        patientNo: `PX-${new Date().getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}` },
      include,
    });
    await tx.auditLog.create({ data: { userId: session.user.id, action: "CREATE_PATIENT", target: created.id } });
    return created;
  });
  return Response.json({ patient: serializePatient(patient, session.user.role) }, { status: 201 });
}

export async function PATCH(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const payload = await request.json().catch(() => null);
  const role = session.user.role;
  if (role === "PATIENT" && (!session.user.patientId || payload?.id !== session.user.patientId)) {
    return Response.json({ error: "Patients can only edit their own contact details." }, { status: 403 });
  }
  if (role === "RECEPTIONIST" && payload && Object.keys(medical.shape).some((key) => key in payload)) {
    return Response.json({ error: "Clinical fields are restricted to clinicians." }, { status: 403 });
  }
  const parsed = (role === "PATIENT" ? contactSchema : demographics.partial().extend({ id: z.string() })).safeParse(payload);
  const clinical = role === "DOCTOR" || role === "ADMIN" ? medical.safeParse(payload) : null;
  if (!parsed.success || (clinical && !clinical.success)) return Response.json({ error: "Invalid patient update." }, { status: 400 });
  const { id, ...fields } = parsed.data;
  const { dob, ...changes } = fields as Partial<z.infer<typeof demographics>>;
  const patient = await prisma.$transaction(async (tx) => {
    const changed = await tx.patient.updateMany({ where: { id, archivedAt: null },
      data: { ...changes, ...clinical?.data, ...(dob ? { dob: new Date(dob) } : {}) } });
    if (!changed.count) return null;
    await tx.auditLog.create({ data: { userId: session.user.id, action: "UPDATE_PATIENT", target: id } });
    return tx.patient.findUniqueOrThrow({ where: { id }, include });
  });
  if (!patient) return Response.json({ error: "Patient record not found." }, { status: 404 });
  return Response.json({ patient: serializePatient(patient, role) });
}
