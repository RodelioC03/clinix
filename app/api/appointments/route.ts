import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireRole, requireSession } from "@/lib/auth";
import { CLINIC_ROLES, REMINDERS, REMINDER_STATUSES, STATUSES, VISIT_TYPES, clock, isDateKey, minutes, moveDate, overlaps, transitions } from "@/lib/clinic";
import type { BookingFields } from "@/lib/clinic";
import { serializeAppointment } from "@/lib/domain";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
const day = z.string().refine(isDateKey);
const fields = z.object({
  patientId: z.string().min(1), preferredDate: day, preferredTime: z.string().regex(/^\d{2}:\d{2}$/).refine((value) => minutes(value) >= 0),
  providerId: z.string().min(1), visitType: z.enum(VISIT_TYPES), duration: z.number().int().min(5).max(480),
  location: z.string().trim().min(1).max(100), room: z.string().trim().max(100).default(""),
  administrativeNote: z.string().trim().max(500).default(""),
  reminderPreference: z.enum(REMINDERS).default("None"), reminderStatus: z.enum(REMINDER_STATUSES).default("Not sent"),
});
const updateBase = z.object({ id: z.string().min(1), revision: z.number().int().nonnegative() });
const change = z.discriminatedUnion("action", [
  updateBase.extend({ action: z.literal("booking"), booking: fields }),
  updateBase.extend({ action: z.literal("status"), status: z.enum(STATUSES), cancellationReason: z.string().trim().max(300).optional() }),
]);
const requestSchema = z.object({ preferredDate: day, preferredTime: z.string().max(24).optional(), reason: z.string().trim().max(500).optional() });
const include = { provider: { select: { displayName: true } } } as const;

export async function GET(request: Request) {
  const { session, response } = await requireRole(request, CLINIC_ROLES);
  if (!session) return response;
  const params = new URL(request.url).searchParams;
  const start = params.get("start") ?? "";
  const end = params.get("end") ?? start;
  if (!isDateKey(start) || !isDateKey(end) || end < start || end > moveDate(start, 30)) {
    return Response.json({ error: "Choose a valid range of up to 31 days." }, { status: 400 });
  }
  const [entries, providerRows] = await Promise.all([
    prisma.appointment.findMany({
      where: { preferredDate: { gte: new Date(start), lt: new Date(moveDate(end, 1)) }, patient: { archivedAt: null },
        ...(session.user.role === "DOCTOR" ? { OR: [{ providerId: session.user.id }, { providerId: null }] } : {}) },
      include, orderBy: [{ preferredDate: "asc" }, { preferredTime: "asc" }],
    }),
    prisma.user.findMany({ where: { role: { in: ["DOCTOR", "ADMIN"] } },
      select: { id: true, displayName: true, disabledAt: true }, orderBy: { displayName: "asc" } }),
  ]);
  const providers = providerRows.map(({ id, displayName, disabledAt }) => ({ id, displayName, active: !disabledAt }));
  return Response.json({ appointments: entries.map((entry) => serializeAppointment(entry, session.user.role)), providers }, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = await request.json().catch(() => null);
  const { id: actor, role, patientId } = session.user;
  if (role === "PATIENT") {
    if (!patientId) return fail("An active patient record is required.", 403);
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) return fail("Enter a valid preferred date.", 400);
    const appointment = await prisma.$transaction(async (tx) => {
      const record = await tx.patient.findFirst({ where: { id: patientId, archivedAt: null }, select: { id: true } });
      if (!record) return null;
      const entry = await tx.appointment.create({ data: { patientId, preferredDate: new Date(parsed.data.preferredDate),
        preferredTime: parsed.data.preferredTime ?? "", reason: parsed.data.reason ?? "", status: "Pending" } });
      await tx.auditLog.create({ data: { userId: actor, action: "REQUEST_APPOINTMENT", target: entry.id } });
      return entry;
    });
    return appointment ? Response.json({ appointment: serializeAppointment(appointment, role) }, { status: 201 }) : fail("Patient record not found.", 404);
  }
  const parsed = fields.safeParse(body);
  if (!parsed.success) return fail("Patient, provider, visit type, location, date, time and duration are required.", 400);
  if (role === "DOCTOR" && parsed.data.providerId !== actor) return fail("Doctors can only book their own schedule.", 403);
  return transact(async (tx) => {
    const invalid = await validateBooking(tx, parsed.data);
    if (invalid) return invalid;
    const appointment = await tx.appointment.create({ data: { ...parsed.data, preferredDate: new Date(parsed.data.preferredDate), status: "Scheduled" }, include });
    await tx.auditLog.create({ data: { userId: actor, action: "BOOK_APPOINTMENT", target: appointment.id } });
    return Response.json({ appointment: serializeAppointment(appointment, role) }, { status: 201 });
  });
}

export async function PATCH(request: Request) {
  const { session, response } = await requireRole(request, CLINIC_ROLES);
  if (!session) return response;
  const { id: actor, role } = session.user;
  const parsed = change.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Choose an appointment and a valid change.", 400);
  const input = parsed.data;
  return transact(async (tx) => {
    const existing = await tx.appointment.findFirst({ where: { id: input.id, patient: { archivedAt: null } } });
    if (!existing) return fail("Appointment not found.", 404);
    if (role === "DOCTOR" && existing.providerId && existing.providerId !== actor) return fail("This appointment belongs to another provider.", 403);
    if (input.revision !== existing.revision) return fail("The appointment changed. Refresh the schedule and try again.", 409);
    let data: Prisma.AppointmentUncheckedUpdateInput;
    let action: string;
    if (input.action === "booking") {
      const booking = input.booking;
      if (!["Pending", "Scheduled", "Confirmed"].includes(existing.status)) return fail("Only requested, booked, or confirmed visits can be edited.", 409);
      if (booking.patientId !== existing.patientId) return fail("The patient cannot be changed on an existing appointment.", 400);
      if (role === "DOCTOR" && booking.providerId !== actor) return fail("Doctors can only book their own schedule.", 403);
      const invalid = await validateBooking(tx, booking, existing.id);
      if (invalid) return invalid;
      const moved = existing.preferredDate.toISOString().slice(0, 10) !== booking.preferredDate ||
        existing.preferredTime !== booking.preferredTime || existing.providerId !== booking.providerId ||
        existing.location !== booking.location || existing.room !== booking.room || existing.duration !== booking.duration;
      data = { ...booking, preferredDate: new Date(booking.preferredDate),
        status: moved || existing.status === "Pending" ? "Scheduled" : existing.status,
        reminderStatus: moved ? "Not sent" : booking.reminderStatus };
      action = existing.status === "Pending" ? "BOOK_REQUEST" : moved ? "RESCHEDULE_APPOINTMENT" : "UPDATE_BOOKING";
    } else {
      if (!transitions[existing.status].includes(input.status)) return fail("That status change is not available.", 409);
      if (role === "RECEPTIONIST" && ["InVisit", "Completed"].includes(input.status)) return fail("Only clinical staff can start or complete a visit.", 403);
      if (input.status === "Cancelled" && !input.cancellationReason) return fail("Enter a cancellation reason.", 400);
      data = { status: input.status, ...(input.status === "Cancelled" ? { cancellationReason: input.cancellationReason } : {}) };
      action = `APPOINTMENT_${input.status.toUpperCase()}`;
    }
    const appointment = await tx.appointment.update({
      where: { id: input.id, revision: input.revision }, data: { ...data, revision: { increment: 1 } }, include,
    });
    const priorSlot = [existing.preferredDate.toISOString().slice(0, 10), existing.preferredTime, existing.duration, existing.providerId, existing.location, existing.room];
    await tx.auditLog.create({ data: { userId: actor, action,
      target: action === "RESCHEDULE_APPOINTMENT" ? JSON.stringify({ appointmentId: appointment.id, previous: priorSlot }) : appointment.id } });
    return Response.json({ appointment: serializeAppointment(appointment, role) });
  });
}

async function validateBooking(tx: Prisma.TransactionClient, booking: BookingFields, exclude?: string) {
  const start = minutes(booking.preferredTime);
  if (start + booking.duration > 1440) return fail("The visit must end on the selected date.", 400);
  const [provider, patient, appointments] = await Promise.all([
    tx.user.findFirst({ where: { id: booking.providerId, disabledAt: null, role: { in: ["ADMIN", "DOCTOR"] } }, select: { id: true } }),
    tx.patient.findFirst({ where: { id: booking.patientId, archivedAt: null }, select: { id: true } }),
    tx.appointment.findMany({ where: {
      preferredDate: new Date(booking.preferredDate), status: { in: ["Scheduled", "Confirmed", "Arrived", "InVisit"] },
      ...(exclude ? { NOT: { id: exclude } } : {}),
    }, select: { preferredTime: true, duration: true, providerId: true, patientId: true, room: true, location: true } }),
  ]);
  if (!provider || !patient) return fail("Choose an active provider and patient.", 400);
  const resources = appointments.filter((row) => row.providerId === booking.providerId || row.patientId === booking.patientId ||
    (booking.room && row.room.toLowerCase() === booking.room.toLowerCase() && row.location.toLowerCase() === booking.location.toLowerCase()));
  const collides = (slot: number) => resources.some((row) => overlaps(slot, booking.duration, minutes(row.preferredTime), row.duration));
  if (!collides(start)) return null;
  const options: string[] = [];
  for (let slot = start + 5; slot + booking.duration <= 1440 && options.length < 3; slot += 5) {
    if (!collides(slot)) { options.push(clock(slot)); slot += Math.max(0, booking.duration - 5); }
  }
  return fail(`This time overlaps a provider, patient, or room booking.${options.length ? ` Next available: ${options.join(", ")}.` : " Pick another date."}`, 409);
}

function fail(error: string, status: number) { return Response.json({ error }, { status }); }

async function transact(run: (tx: Prisma.TransactionClient) => Promise<Response>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(run, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        if (attempt < 2) continue;
        return fail("The schedule was updated concurrently. Refresh and try again.", 409);
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return fail("The appointment changed. Refresh and try again.", 409);
      throw error;
    }
  }
}
