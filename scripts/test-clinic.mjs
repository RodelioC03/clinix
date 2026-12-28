import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const port = Number(process.env.CLINIX_TEST_PORT ?? "3001");
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const base = `http://127.0.0.1:${port}`;
for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
  const url = new URL(process.env[key]);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("This test only runs against local PostgreSQL.");
}
const db = new PrismaClient();
const tag = randomUUID();
const pass = randomBytes(32).toString("base64url");
const roles = ["ADMIN", "DOCTOR", "RECEPTIONIST", "PATIENT"];
const people = new Map();
const patients = [];
const logs = [];
const date = "2099-10-01";

async function api(path, expected, { method = "GET", cookie, body } = {}) {
  const response = await fetch(base + path, { method, headers: {
    ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}),
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const json = await response.json();
  assert.equal(response.status, expected, `${method} ${path}: ${json.error ?? response.status}`);
  return { json, cookie: response.headers.get("set-cookie")?.split(";")[0] };
}

try {
  assert.equal((await fetch(base)).status, 200);
  const passwordHash = await bcrypt.hash(pass, 12);
  for (const role of roles) {
    const email = `smoke-${role.toLowerCase()}-${tag}@example.invalid`;
    const user = await db.user.create({ data: { email, passwordHash, role, displayName: `Synthetic ${role}` } });
    people.set(role, user);
  }
  const doctor = people.get("DOCTOR");
  const admin = people.get("ADMIN");
  const session = {};
  for (const role of roles) {
    const { cookie } = await api("/api/auth/login", 200, { method: "POST", body: { email: people.get(role).email, password: pass } });
    assert.ok(cookie);
    session[role] = cookie;
  }
  const reception = { cookie: session.RECEPTIONIST };
  const clinical = { cookie: session.DOCTOR };
  const register = async (name) => {
    const { json: { patient } } = await api("/api/patients", 201, { ...reception, method: "POST",
      body: { fullName: `Synthetic ${name} ${tag}`, dob: "1985-04-20", sex: "F", allergies: "forbidden clinical write" } });
    patients.push(patient.id);
    assert.equal("allergies" in patient, false);
    return patient;
  };
  const first = await register("One");
  const second = await register("Two");
  await db.patient.update({ where: { id: first.id }, data: { userId: people.get("PATIENT").id } });
  await api("/api/patients", 409, { ...reception, method: "POST", body: { fullName: first.fullName, dob: first.dob, sex: first.sex } });
  const { json: { patient: edited } } = await api("/api/patients", 200, { ...reception, method: "PATCH", body: {
    id: first.id, preferredName: "Test", emergencyName: "Synthetic", contactPreference: "Call",
  } });
  assert.equal(edited.preferredName, "Test");
  await api("/api/patients", 403, { ...reception, method: "PATCH", body: { id: first.id, allergies: "not allowed" } });
  await api("/api/consults", 403, { ...reception, method: "POST", body: { patientId: first.id } });
  const chartPath = `/api/chart?patientId=${first.id}`;
  await api(chartPath, 403, reception);
  await api(chartPath, 403, { cookie: session.PATIENT });
  await api(chartPath, 401);
  const chartPatch = (body, expected = 200) => api("/api/chart", expected, { ...clinical, method: "PATCH", body: { patientId: first.id, ...body } });
  const allergy = { id: randomUUID(), allergen: "Synthetic allergen", reaction: "Test reaction", severity: "Severe", status: "Active", source: "Synthetic fixture" };
  await chartPatch({ action: "allergy", entry: allergy });
  await chartPatch({ action: "allergyReview", status: "No known allergies" }, 409);
  const resultId = randomUUID();
  await chartPatch({ action: "result", entry: { id: resultId, test: "Synthetic result", value: "1", unit: "", range: "",
    flag: "Critical", collected: date, reported: date, reportStatus: "Final", report: "", ownerId: doctor.id } });
  await chartPatch({ action: "acknowledge", id: resultId });
  await chartPatch({ action: "assign", id: resultId, ownerId: doctor.id, note: "Synthetic follow-up", due: date });
  await chartPatch({ action: "complete", id: resultId });
  const { json: { chart } } = await api(chartPath, 200, clinical);
  assert.equal(chart.allergies[0].severity, "Severe");
  assert.ok(chart.results[0].reviewAt);
  assert.ok(chart.results[0].followUp.completedAt);
  const { json: { consult } } = await api("/api/consults", 200, { ...clinical, method: "POST",
    body: { patientId: first.id, assessment: "Synthetic encounter", sign: false } });
  assert.equal(consult.saved, false);
  const documentPath = (kind) => `/encounters/${consult.id}/documents/${kind}`;
  const viewDocument = (kind, cookie = session.DOCTOR) => fetch(base + documentPath(kind), { headers: cookie ? { Cookie: cookie } : {} });
  assert.equal((await viewDocument("diagnosis")).status, 404);
  const { json: patientState } = await api("/api/app-state", 200, { cookie: session.PATIENT });
  assert.equal(patientState.consults.some((row) => row.id === consult.id), false);
  const { json: { consult: signed } } = await api("/api/consults", 200, { ...clinical, method: "POST",
    body: { id: consult.id, patientId: first.id, assessment: "Synthetic encounter", plan: "Synthetic care plan",
      referral: "Synthetic referral", certificateRecommendation: "Synthetic recommendation",
      prescriptions: [{ drug: "Synthetic medication", dose: "Recorded dose", sig: "Recorded directions", quantity: "Recorded quantity" }],
      labs: [{ name: "Synthetic laboratory order", type: "lab" }, { name: "Synthetic imaging order", type: "imaging" }],
      sign: true } });
  assert.equal(signed.saved, true);
  await api("/api/consults", 409, { ...clinical, method: "POST", body: { id: consult.id, patientId: first.id } });
  const { json: desk } = await api("/api/app-state", 200, reception);
  assert.equal(desk.consults.length, 0);
  assert.ok(desk.patients.every((row) => !("allergies" in row) && !("pmh" in row) && !("clinical" in row)));
  console.log("PASS: role restrictions, demographics, allergies, critical-result follow-up, and draft/sign permissions");
  for (const [kind, expected] of [
    ["prescription", "Synthetic medication"], ["diagnosis", "Synthetic encounter"],
    ["certificate", "Synthetic recommendation"], ["referral", "Synthetic referral"],
    ["lab-request", "Synthetic laboratory order"], ["imaging-request", "Synthetic imaging order"],
  ]) {
    const response = await viewDocument(kind);
    assert.equal(response.status, 200);
    const cache = response.headers.get("cache-control") ?? "";
    // Next.js dev overrides Cache-Control; production must prevent storage.
    assert.match(cache, process.env.CLINIX_TEST_PRODUCTION ? /no-store/i : /no-store|no-cache, must-revalidate/i);
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    const html = await response.text();
    assert.ok(html.includes(expected));
    assert.ok(html.includes("Synthetic DOCTOR"));
    assert.ok(!html.includes("Clinic workspace"));
    if (kind === "certificate") assert.ok(!html.includes("Synthetic encounter") && !html.includes("Synthetic medication"));
    if (kind === "lab-request") assert.ok(!html.includes("Synthetic imaging order"));
  }
  for (const cookie of ["", session.RECEPTIONIST, session.PATIENT]) assert.equal((await viewDocument("diagnosis", cookie)).status, 404);
  assert.equal((await viewDocument("invalid")).status, 404);
  const { json: { consult: incompleteNote } } = await api("/api/consults", 200, { ...clinical, method: "POST",
    body: { patientId: first.id, assessment: "Synthetic second encounter", prescriptions: [{ drug: "Incomplete" }], sign: true } });
  assert.equal((await fetch(base + `/encounters/${incompleteNote.id}/documents/prescription`, { headers: { Cookie: session.DOCTOR } })).status, 404);
  console.log("PASS: six private document templates, print content isolation, and missing-data checks");

  const booking = { patientId: first.id, providerId: doctor.id, preferredDate: date, preferredTime: "09:00", duration: 30,
    visitType: "Consultation", location: "Synthetic Clinic", room: "Room A" };
  const { json: { appointment } } = await api("/api/appointments", 201, { ...reception, method: "POST", body: booking });
  logs.push(appointment.id);
  const booked = async (body, expected, user = reception) => api("/api/appointments", expected, { ...user, method: "POST", body });
  const conflict = await booked({ ...booking, patientId: second.id, preferredTime: "09:05", room: "Room B" }, 409);
  assert.match(conflict.json.error, /Next available/);
  await booked({ ...booking, providerId: admin.id, room: "Room B" }, 409);
  await booked({ ...booking, providerId: admin.id, patientId: second.id }, 409);
  await booked({ ...booking, providerId: admin.id, patientId: second.id, preferredTime: "10:00", room: "Room B" }, 403, clinical);
  const racing = { ...booking, patientId: second.id, preferredTime: "11:00", room: "Room C" };
  const raceResponses = await Promise.all([1, 2].map(() => fetch(base + "/api/appointments", { method: "POST",
    headers: { Cookie: session.RECEPTIONIST, "Content-Type": "application/json" }, body: JSON.stringify(racing) })));
  assert.deepEqual(raceResponses.map((response) => response.status).sort(), [201, 409]);
  for (const response of raceResponses) if (response.ok) logs.push((await response.json()).appointment.id);
  const { json: { appointment: moved } } = await api("/api/appointments", 200, { ...reception, method: "PATCH",
    body: { action: "booking", id: appointment.id, revision: appointment.revision, booking: { ...booking, preferredTime: "10:00" } } });
  assert.equal(moved.id, appointment.id);
  assert.equal(moved.preferredTime, "10:00");
  const status = async (entry, target, expected, user = reception, extra = {}) => (await api("/api/appointments", expected, { ...user, method: "PATCH",
    body: { action: "status", id: entry.id, revision: entry.revision, status: target, ...extra } })).json.appointment;
  await status(appointment, "Arrived", 409);
  await status(moved, "Cancelled", 400);
  const arrived = await status(moved, "Arrived", 200);
  await status(arrived, "InVisit", 403);
  const started = await status(arrived, "InVisit", 200, clinical);
  await status(started, "Completed", 200, clinical);
  const { json: { appointments } } = await api(`/api/appointments?start=${date}&end=${date}`, 200, clinical);
  assert.ok(appointments.some((row) => row.id === started.id && row.status === "Completed"));
  await api(`/api/appointments?start=${date}`, 403, { cookie: session.PATIENT });
  console.log("PASS: provider, patient, room, and concurrent conflicts; rescheduling, check-in, and visit states");
} finally {
  const users = [...people.values()].map((user) => user.id);
  await db.auditLog.deleteMany({ where: { OR: [{ userId: { in: users } }, { target: { in: logs } }] } });
  await db.patient.deleteMany({ where: { id: { in: patients } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}
