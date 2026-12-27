"use client";

import { CalendarPlus, ChevronLeft, ChevronRight, RefreshCw, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { REMINDERS, REMINDER_STATUSES, STATUSES, VISIT_TYPES, clinicTimeZone, dateKeyAt, isDateKey, minutes, moveDate, statusLabels, transitions } from "@/lib/clinic";
import type { AppointmentEntry, BookingFields, BookingStatus, CalendarPatient, Provider } from "@/lib/clinic";
import { clinicFetch, FormDrawer } from "./clinic-ui";

type Mode = "Day" | "Week" | "List";
type Selection = { entry?: AppointmentEntry; patientId?: string; date?: string; providerId?: string };
type Data = { appointments: AppointmentEntry[]; providers: Provider[] };

export function Scheduler({ patients, role, userId, initialPatientId, openPatient, startVisit, register, onChanged }: {
  patients: CalendarPatient[]; role: string; userId?: string; initialPatientId?: string;
  openPatient: (id: string) => void; startVisit: (id: string) => void; register: () => void;
  onChanged: (entry: AppointmentEntry) => void;
}) {
  const [date, setDate] = useState(() => dateKeyAt(clinicTimeZone));
  const [mode, setMode] = useState<Mode>("Day");
  const [provider, setProvider] = useState("");
  const [location, setLocation] = useState("");
  const [status, setStatus] = useState("");
  const [visitType, setVisitType] = useState("");
  const [selection, setSelection] = useState<Selection | null>(initialPatientId ? { patientId: initialPatientId } : null);
  const [data, setData] = useState<Data>({ appointments: [], providers: [] });
  const [loaded, setLoaded] = useState("");
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const start = mode === "Week" ? moveDate(date, -((new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7)) : date;
  const end = mode === "Day" ? start : moveDate(start, 6);
  const range = `${start}:${end}`;
  useEffect(() => {
    let live = true;
    void clinicFetch<Data>(`/api/appointments?start=${start}&end=${end}`).then((result) => {
      if (live) { setData(result); setError(""); setLoaded(`${start}:${end}`); }
    }).catch((err: Error) => { if (live) { setError(err.message); setLoaded(""); } });
    return () => { live = false; };
  }, [start, end, reload]);

  const options = data.providers.filter((item) => role !== "DOCTOR" || item.id === userId);
  const visible = data.appointments.filter((entry) => (!provider || provider === "__unassigned" && !entry.providerId || entry.providerId === provider) &&
    (!location || entry.location === location) && (!status || entry.status === status) && (!visitType || entry.visitType === visitType))
    .sort((a, b) => a.preferredDate.localeCompare(b.preferredDate) || minutes(a.preferredTime) - minutes(b.preferredTime));
  const locations = [...new Set(data.appointments.map((entry) => entry.location).filter((name): name is string => Boolean(name)))].sort();
  const items = loaded === range ? visible : [];
  const providerColumns = options.filter((item) => (!provider || provider === item.id) && (item.active || items.some((entry) => entry.providerId === item.id)));
  const patientById = new Map(patients.map((patient) => [patient.id, patient]));
  const appointmentButton = (entry: AppointmentEntry) => <button key={entry.id} className="schedule-item" onClick={() => setSelection({ entry })}>
    <span className="schedule-time">{entry.preferredTime || "Any time"} · {statusLabels[entry.status]}</span>
    <strong>{patientById.get(entry.patientId)?.fullName ?? "Patient"}</strong>
    <small>{[entry.visitType, mode === "Week" ? entry.providerName : entry.room].filter(Boolean).join(" · ") || "Unassigned"}</small>
  </button>;

  function saved(entry: AppointmentEntry) {
    onChanged(entry); setSelection(null); setNotice("Appointment updated.");
    if (entry.preferredDate < start || entry.preferredDate > end) setDate(entry.preferredDate);
    setData((current) => ({ ...current, appointments: [...current.appointments.filter((row) => row.id !== entry.id), entry] }));
    setReload((n) => n + 1);
  }

  return <section className="clinic-workspace">
    <header className="clinic-top"><div><h1>Appointment Scheduler</h1><p>{clinicTimeZone} · {start}{end !== start && ` to ${end}`}</p></div>
      <button className="primary-button" onClick={() => setSelection({})}><CalendarPlus size={17} /> New appointment</button></header>
    <div className="schedule-controls">
      <div className="schedule-dates">
        <button className="secondary-button" onClick={() => { setError(""); setDate(dateKeyAt(clinicTimeZone)); setReload((n) => n + 1); }}>Today</button>
        <button className="clinic-icon" aria-label="Previous dates" title="Previous dates" onClick={() => setDate(moveDate(date, mode === "Day" ? -1 : -7))}><ChevronLeft size={17} /></button>
        <input type="date" aria-label="Schedule date" value={date} onChange={(e) => { if (isDateKey(e.target.value)) setDate(e.target.value); }} />
        <button className="clinic-icon" aria-label="Next dates" title="Next dates" onClick={() => setDate(moveDate(date, mode === "Day" ? 1 : 7))}><ChevronRight size={17} /></button>
        <button className="clinic-icon" aria-label="Refresh schedule" title="Refresh schedule" onClick={() => { setError(""); setReload((n) => n + 1); }}><RefreshCw size={15} /></button>
      </div>
      <div className="clinic-filter" aria-label="Calendar view">{(["Day", "Week", "List"] as const).map((view) =>
        <button key={view} aria-pressed={mode === view} onClick={() => setMode(view)}>{view}</button>)}</div>
    </div>
    <div className="schedule-filters">
      <label>Provider<select value={provider} onChange={(e) => setProvider(e.target.value)}>
        <option value="">{role === "DOCTOR" ? "My schedule + unassigned" : "All providers"}</option><option value="__unassigned">Unassigned</option>
        {options.map((item) => <option value={item.id} key={item.id}>{item.displayName}</option>)}</select></label>
      <label>Location<select value={location} onChange={(e) => setLocation(e.target.value)}><option value="">All locations</option>
        {location && !locations.includes(location) && <option>{location}</option>}{locations.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label>Visit type<select value={visitType} onChange={(e) => setVisitType(e.target.value)}><option value="">All types</option>
        {VISIT_TYPES.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>
        {STATUSES.map((item) => <option key={item} value={item}>{statusLabels[item]}</option>)}</select></label>
    </div>
    {notice && <p role="status" className="clinic-feedback">{notice}</p>}
    {error ? <p className="clinic-error" role="alert">{error}</p> : loaded !== range ? <p className="clinic-empty" role="status">Loading schedule...</p>
      : mode === "List" ? <div className="clinic-table"><table><thead><tr>{["Date / time", "Patient / MRN", "Visit type", "Provider", "Location", "Status", "Reminder", "Action"].map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>{items.map((entry) => {
          const patient = patientById.get(entry.patientId);
          return <tr key={entry.id}><td>{entry.preferredDate}<br />{entry.preferredTime || "Any time"} · {entry.duration ?? 30} min</td>
            <td>{patient?.fullName || "Patient"}<br /><small>{patient?.patientNo}</small></td><td>{entry.visitType || "-"}</td><td>{entry.providerName || "Unassigned"}</td>
            <td>{[entry.location, entry.room].filter(Boolean).join(" / ") || "-"}</td><td>{statusLabels[entry.status]}</td><td>{entry.reminderStatus || "Not sent"}</td>
            <td><button className="text-button" onClick={() => setSelection({ entry })}>Open</button></td></tr>;
        })}</tbody></table>{!items.length && <p className="clinic-empty">No matching appointments.</p>}</div>
        : <div className="schedule-board">
          {mode === "Week" ? Array.from({ length: 7 }, (_, i) => {
            const day = moveDate(start, i);
            return <section key={day} className="schedule-lane"><h2>{new Date(day + "T00:00:00Z").toLocaleDateString("en", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })}</h2>
              {items.filter((entry) => entry.preferredDate === day).map(appointmentButton)}
              {!items.some((entry) => entry.preferredDate === day) && <p>No appointments</p>}
              <button className="text-button" onClick={() => setSelection({ date: day })}>+ Book</button></section>;
          }) : [...providerColumns.map((p) => ({ id: p.id, name: p.displayName })), ...(!provider || provider === "__unassigned" ? [{ id: "", name: "Unassigned" }] : [])].map((lane) =>
            <section key={lane.id} className="schedule-lane"><h2>{lane.name}</h2>
              {items.filter((entry) => (entry.providerId ?? "") === lane.id).map(appointmentButton)}
              {!items.some((entry) => (entry.providerId ?? "") === lane.id) && <p>No appointments</p>}
              <button className="text-button" onClick={() => setSelection({ providerId: lane.id })}>+ Book</button></section>)}
        </div>}
    {selection && <BookingDrawer key={selection.entry?.id ?? "new"} selection={selection} options={options} patients={patients}
      date={date} provider={provider} role={role} register={register} close={() => setSelection(null)} saved={saved}
      openPatient={openPatient} startVisit={startVisit} />}
  </section>;
}

function BookingDrawer({ selection, options, patients, date, provider, role, close, saved, register, openPatient, startVisit }: {
  selection: Selection; options: Provider[]; patients: CalendarPatient[]; date: string; provider: string; role: string;
  close: () => void; saved: (entry: AppointmentEntry) => void; register: () => void;
  openPatient: (id: string) => void; startVisit: (id: string) => void;
}) {
  const entry = selection.entry;
  const [editing, setEditing] = useState(!entry);
  const [patientId, setPatientId] = useState(entry?.patientId ?? selection.patientId ?? "");
  const [query, setQuery] = useState("");
  const [cancel, setCancel] = useState(false);
  const [reason, setReason] = useState("");
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const patient = patients.find((row) => row.id === patientId);
  const allowed = entry ? transitions[entry.status].filter((status) => role !== "RECEPTIONIST" || !["InVisit", "Completed"].includes(status)) : [];
  const activeProviders = options.filter((option) => option.active);
  const providerId = entry?.providerId || selection.providerId || (options.some((item) => item.id === provider) ? provider : "") ||
    (activeProviders.length === 1 ? activeProviders[0].id : "");

  async function send(body: object, method = "PATCH") {
    setBusy(true); setIssue("");
    try {
      const payload = await clinicFetch<{ appointment: AppointmentEntry }>("/api/appointments", method, body);
      saved(payload.appointment);
    } catch (err) { setIssue((err as Error).message); }
    finally { setBusy(false); }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Omit<BookingFields, "duration"> & { duration: string };
    if (!patient) { setIssue("Select a patient before booking."); return; }
    const booking = { ...values, patientId, duration: Number(values.duration) };
    void send(entry ? { action: "booking", id: entry.id, revision: entry.revision, booking } : booking, entry ? "PATCH" : "POST");
  }

  return <FormDrawer title={editing ? entry ? "Edit booking" : "New appointment" : "Appointment"} close={() => { if (!busy) close(); }}>
    {patient && <p className="clinic-feedback"><strong>{patient.fullName}</strong><br />DOB {patient.dob} · MRN {patient.patientNo ?? patient.id}
      {!entry && editing && <button className="text-button" type="button" onClick={() => setPatientId("")}>Change patient</button>}</p>}
    {editing ? <form className="clinic-form" onSubmit={submit}>
      {!patient && <div className="clinic-patient-picker"><label><span><Search size={14} /> Find patient</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, DOB, or MRN" /></label>
        <div>{patients.filter((row) => [row.fullName, row.dob, row.patientNo ?? ""].some((value) => value.toLowerCase().includes(query.trim().toLowerCase()))).slice(0, 8).map((row) =>
          <button key={row.id} type="button" onClick={() => { setPatientId(row.id); setIssue(""); }}><strong>{row.fullName}</strong><small>{row.dob} · {row.patientNo ?? row.id}</small></button>)}</div>
        <button type="button" className="secondary-button" onClick={register}>Register patient</button></div>}
      <div className="form-grid">
        <label>Provider<select name="providerId" required defaultValue={providerId}><option value="">Select provider</option>
          {activeProviders.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}</select></label>
        <label>Visit type<select name="visitType" required defaultValue={entry?.visitType || "Consultation"}>{VISIT_TYPES.map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Date<input name="preferredDate" type="date" required defaultValue={entry?.preferredDate || selection.date || date} /></label>
        <label>Start time<input name="preferredTime" type="time" required defaultValue={/^\d\d:\d\d$/.test(entry?.preferredTime || "") ? entry?.preferredTime : ""} /></label>
        <label>Duration (minutes)<input name="duration" type="number" min="5" max="480" required defaultValue={entry?.duration ?? 30} /></label>
        <label>Location<input name="location" required maxLength={100} defaultValue={entry?.location || "Main clinic"} /></label>
        <label>Room<input name="room" maxLength={100} defaultValue={entry?.room || ""} /></label>
        <label>Reminder preference<select name="reminderPreference" defaultValue={entry?.reminderPreference || "None"}>{REMINDERS.map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Reminder status<select name="reminderStatus" defaultValue={entry?.reminderStatus || "Not sent"}>{REMINDER_STATUSES.map((value) => <option key={value}>{value}</option>)}</select></label>
        <label className="span-2">Administrative note<textarea name="administrativeNote" maxLength={500} defaultValue={entry?.administrativeNote || ""} /></label>
      </div>
      {!activeProviders.length && <p className="clinic-empty">No active provider is available for this booking.</p>}
      {issue && <p role="alert" className="clinic-error">{issue}</p>}
      <footer><button type="button" className="secondary-button" disabled={busy} onClick={entry ? () => { setEditing(false); setIssue(""); } : close}>Cancel</button>
        <button type="submit" className="primary-button" disabled={busy || !activeProviders.length}>{busy ? "Saving..." : "Save appointment"}</button></footer>
    </form> : entry && <div className="clinic-form">
      <dl className="record-data">
        {[
          ["Status", statusLabels[entry.status]], ["Date and time", `${entry.preferredDate} ${entry.preferredTime || ""}`],
          ["Provider", entry.providerName], ["Visit type", entry.visitType], ["Location", [entry.location, entry.room].filter(Boolean).join(" / ")],
          ["Duration", `${entry.duration ?? 30} minutes`], ["Administrative note", entry.administrativeNote], ["Reminder", entry.reminderStatus],
          ["Cancellation reason", entry.cancellationReason], ...(role !== "RECEPTIONIST" && entry.reason ? [["Patient request", entry.reason]] : []),
        ].filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {cancel && <form className="clinic-form" onSubmit={(e) => { e.preventDefault(); void send({ action: "status", id: entry.id, revision: entry.revision, status: "Cancelled", cancellationReason: reason }); }}>
        <label>Cancellation reason<input value={reason} required maxLength={300} onChange={(e) => setReason(e.target.value)} /></label>
        <p className="meta">No automatic notification will be sent.</p>
        <div className="clinic-actions"><button type="button" className="secondary-button" onClick={() => setCancel(false)}>Back</button><button type="submit" className="primary-button" disabled={busy}>Confirm cancellation</button></div>
      </form>}
      {issue && <p role="alert" className="clinic-error">{issue}</p>}
      {!cancel && <div className="clinic-actions">
        <button className="secondary-button" onClick={() => openPatient(entry.patientId)}>Open patient record</button>
        {role !== "RECEPTIONIST" && entry.status === "InVisit" && <button className="primary-button" onClick={() => startVisit(entry.patientId)}>Open encounter</button>}
        {["Pending", "Scheduled", "Confirmed"].includes(entry.status) && <button className="secondary-button" disabled={busy} onClick={() => { setIssue(""); setEditing(true); }}>{entry.status === "Pending" ? "Book request" : "Edit / reschedule"}</button>}
        {allowed.map((status: BookingStatus) => <button key={status} className="secondary-button" disabled={busy} onClick={() => {
          if (status === "Cancelled") { setIssue(""); setCancel(true); }
          else void send({ action: "status", id: entry.id, revision: entry.revision, status });
        }}>{({ Confirmed: "Confirm", Arrived: "Check in", InVisit: "Start visit", Completed: "Complete visit", Cancelled: "Cancel visit", NoShow: "Mark no-show" } as Partial<Record<BookingStatus, string>>)[status]}</button>)}
      </div>}
    </div>}
  </FormDrawer>;
}
