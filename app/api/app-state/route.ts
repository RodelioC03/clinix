import { requireSession } from "@/lib/auth";
import { serializeAppointment, serializeConsult, serializePatient } from "@/lib/domain";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const settings = {
  darkMode: false,
  mfaEnabled: false,
  doctorName: "Dr. Maria Reyes",
  clinicName: "Clinix EMR",
  license: "PRC 123456",
};

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const wherePatient =
    session.user.role === "PATIENT"
      ? { id: session.user.patientId ?? "__none__" }
      : { archivedAt: null };

  const patients = await prisma.patient.findMany({
    where: wherePatient,
    include: {
      user: { select: { email: true } },
    },
    orderBy: { fullName: "asc" },
  });
  const patientIds = patients.map((patient) => patient.id);

  const role = session.user.role;
  const consults = role === "RECEPTIONIST" ? [] : await prisma.consult.findMany({
    where: { patientId: { in: patientIds }, ...(role === "PATIENT" ? { saved: true } : {}) },
    orderBy: { dateTime: "desc" },
  });

  const appointments = await prisma.appointment.findMany({
    where: { patientId: { in: patientIds } },
    include: { provider: { select: { displayName: true } } },
    orderBy: { preferredDate: "asc" },
  });

  return Response.json({
    patients: patients.map((patient) => serializePatient(patient, role)),
    consults: consults.map(serializeConsult),
    appointments: appointments.map((entry) => serializeAppointment(entry, role)),
    settings: {
      ...settings,
      mfaEnabled: session.user.mfaEnabled,
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
