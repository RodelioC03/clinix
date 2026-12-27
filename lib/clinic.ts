export const CLINIC_ROLES = ["ADMIN", "DOCTOR", "RECEPTIONIST"] as const;
export const CLINICAL_ROLES = ["ADMIN", "DOCTOR"] as const;
export const VISIT_TYPES = ["Consultation", "Follow-up", "Procedure", "Screening", "Other"] as const;
export const REMINDERS = ["None", "Call", "SMS", "Email"] as const;
export const REMINDER_STATUSES = ["Not sent", "Sent manually"] as const;
export const STATUSES = ["Pending", "Scheduled", "Confirmed", "Arrived", "InVisit", "Completed", "Cancelled", "NoShow"] as const;
export type BookingStatus = typeof STATUSES[number];
export const statusLabels: Record<BookingStatus, string> = {
  Pending: "Requested", Scheduled: "Booked", Confirmed: "Confirmed", Arrived: "Arrived",
  InVisit: "In visit", Completed: "Completed", Cancelled: "Cancelled", NoShow: "No-show",
};
export const transitions: Record<BookingStatus, readonly BookingStatus[]> = {
  Pending: ["Cancelled"], Scheduled: ["Confirmed", "Arrived", "Cancelled", "NoShow"],
  Confirmed: ["Arrived", "Cancelled", "NoShow"], Arrived: ["InVisit", "Cancelled"],
  InVisit: ["Completed"], Completed: [], Cancelled: [], NoShow: [],
};
export type CalendarPatient = { id: string; fullName: string; patientNo?: string; dob: string };
export type Provider = { id: string; displayName: string; active: boolean };
export type AppointmentEntry = {
  id: string; patientId: string; preferredDate: string; preferredTime: string; reason: string; status: BookingStatus;
  providerId?: string | null; providerName?: string; visitType?: string; location?: string; room?: string;
  duration?: number; administrativeNote?: string; reminderPreference?: string; reminderStatus?: string;
  cancellationReason?: string; revision?: number;
};
export type BookingFields = {
  patientId: string; providerId: string; preferredDate: string; preferredTime: string; duration: number;
  visitType: string; location: string; room: string; administrativeNote: string; reminderPreference: string; reminderStatus: string;
};

export function isDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function dateKeyAt(timeZone: string, date = new Date()) {
  const parts = new Intl.DateTimeFormat("en", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (part: string) => parts.find((item) => item.type === part)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function moveDate(key: string, days: number) {
  const date = new Date(key + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function minutes(time: string) {
  const value = /^(\d{1,2}):(\d{2})(?:\s*([AP]M))?$/i.exec(time.trim());
  if (!value) return -1;
  const hours = Number(value[1]);
  const mins = Number(value[2]);
  if (mins >= 60 || (value[3] ? hours < 1 || hours > 12 : hours >= 24)) return -1;
  return (value[3] ? hours % 12 + (value[3].toUpperCase() === "PM" ? 12 : 0) : hours) * 60 + mins;
}

export function clock(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

export function overlaps(start: number, duration: number, otherStart: number, otherDuration: number) {
  return start >= 0 && otherStart >= 0 && start < otherStart + otherDuration && otherStart < start + duration;
}

export const clinicTimeZone = "Asia/Manila";
