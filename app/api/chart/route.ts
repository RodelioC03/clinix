import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { allergyReviewStates, allergySchema, medicationSchema, problemSchema, readChart, resultSchema } from "@/lib/chart";
import { CLINICAL_ROLES, isDateKey } from "@/lib/clinic";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
const mutation = z.discriminatedUnion("action", [
  z.object({ action: z.literal("allergy"), entry: allergySchema }),
  z.object({ action: z.literal("medication"), entry: medicationSchema }),
  z.object({ action: z.literal("problem"), entry: problemSchema }),
  z.object({ action: z.literal("result"), entry: resultSchema }),
  z.object({ action: z.literal("allergyReview"), status: z.enum(allergyReviewStates) }),
  z.object({ action: z.literal("acknowledge"), id: z.string() }),
  z.object({ action: z.literal("assign"), id: z.string(), ownerId: z.string().min(1), due: z.string().refine(isDateKey), note: z.string().trim().min(1).max(1000) }),
  z.object({ action: z.literal("complete"), id: z.string() }),
]);

export async function GET(request: Request) {
  const { session, response } = await requireRole(request, CLINICAL_ROLES);
  if (!session) return response;
  const id = new URL(request.url).searchParams.get("patientId") ?? "";
  const patient = await prisma.patient.findFirst({ where: { id, archivedAt: null }, select: { clinical: true } });
  if (!patient) return Response.json({ error: "Patient record not found." }, { status: 404 });
  const providers = await prisma.user.findMany({
    where: { disabledAt: null, role: { in: [...CLINICAL_ROLES] } }, select: { id: true, displayName: true }, orderBy: { displayName: "asc" },
  });
  return Response.json({ chart: readChart(patient.clinical), providers }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request) {
  const { session, response } = await requireRole(request, CLINICAL_ROLES);
  if (!session) return response;
  const payload = await request.json().catch(() => null);
  const id = typeof payload?.patientId === "string" ? payload.patientId : "";
  const parsed = mutation.safeParse(payload);
  if (!id || !parsed.success) return Response.json({ error: "Check the required fields and dates." }, { status: 400 });
  const data = parsed.data;
  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const patient = await tx.patient.findFirst({ where: { id, archivedAt: null }, select: { clinical: true } });
      if (!patient) return { error: "Patient record not found.", status: 404 };
      const chart = readChart(patient.clinical);
      const now = new Date().toISOString();
      const by = session.user.displayName;
      const verified = { verifiedAt: now, verifiedBy: by };
      const provider = "ownerId" in data || data.action === "result"
        ? await tx.user.findFirst({ where: { id: data.action === "result" ? data.entry.ownerId : data.ownerId,
          disabledAt: null, role: { in: [...CLINICAL_ROLES] } }, select: { displayName: true } })
        : null;
      if ((data.action === "result" || data.action === "assign") && !provider) return { error: "Choose an active clinician.", status: 400 };
      switch (data.action) {
        case "allergy":
          chart.allergies = upsert(chart.allergies, { ...data.entry, ...verified });
          chart.allergyReview = { status: "Reviewed", at: now, by };
          break;
        case "medication": chart.medications = upsert(chart.medications, { ...data.entry, ...verified }); break;
        case "problem": chart.problems = upsert(chart.problems, { ...data.entry, ...verified }); break;
        case "allergyReview":
          if (data.status === "No known allergies" && chart.allergies.some((row) => row.status !== "Inactive")) {
            return { error: "Resolve active or unconfirmed entries before marking no known allergies.", status: 409 };
          }
          chart.allergyReview = { status: data.status, at: now, by };
          break;
        case "result": {
          const previous = chart.results.find((row) => row.id === data.entry.id);
          if (previous && previous.reportStatus !== "Preliminary") {
            return { error: "Record a separate amended report to preserve the original result.", status: 409 };
          }
          chart.results = upsert(chart.results, { ...data.entry, ownerName: provider!.displayName, followUp: previous?.followUp });
          break;
        }
        default: {
          const row = chart.results.find((result) => result.id === data.id);
          if (!row) return { error: "Result not found.", status: 404 };
          if (data.action === "acknowledge" && !row.reviewAt) {
            row.reviewAt = now;
            row.reviewBy = by;
          } else if (data.action === "assign") {
            if (row.followUp?.completedAt) return { error: "This follow-up is already completed.", status: 409 };
            row.followUp = { ownerId: data.ownerId, ownerName: provider!.displayName, due: data.due, note: data.note };
          } else if (data.action === "complete") {
            if (!row.followUp || row.followUp.completedAt) return { error: "No open follow-up to complete.", status: 409 };
            row.followUp = { ...row.followUp, completedAt: now, completedBy: by };
          }
        }
      }
      const json = JSON.parse(JSON.stringify(chart)) as Prisma.InputJsonValue;
      await tx.patient.update({ where: { id }, data: { clinical: json } });
      await tx.auditLog.create({ data: { userId: session.user.id, action: `CHART_${data.action.toUpperCase()}`, target: id } });
      return { chart };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if ("error" in outcome) return Response.json({ error: outcome.error }, { status: outcome.status });
    return Response.json(outcome);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return Response.json({ error: "The chart changed while you were editing. Refresh it and try again." }, { status: 409 });
    }
    throw error;
  }
}

function upsert<T extends { id: string }>(rows: T[], entry: T) {
  return rows.some((row) => row.id === entry.id) ? rows.map((row) => row.id === entry.id ? entry : row) : [...rows, entry];
}
