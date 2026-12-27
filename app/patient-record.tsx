"use client";

import { AlertTriangle, ArrowLeft, CalendarPlus, ChevronRight, CircleAlert, ClipboardPlus, Pencil, Plus, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { readChart } from "@/lib/chart";
import type { ClinicalChart, Result } from "@/lib/chart";
import { clinicTimeZone, dateKeyAt, statusLabels } from "@/lib/clinic";
import type { AppointmentEntry, CalendarPatient, Provider } from "@/lib/clinic";
import { clinicFetch, FormDrawer } from "./clinic-ui";

type Details = CalendarPatient & {
  preferredName?: string; sex: string; civilStatus: string; contact: string; address: string; occupation: string;
  email?: string; language?: string; contactPreference?: string; emergencyName?: string;
  emergencyRelationship?: string; emergencyPhone?: string; allergies?: string;
};
type Encounter = { id: string; dateTime: string; clinicianName?: string; saved: boolean };
type Section = "Demographics" | "Allergies" | "Medications" | "Problems" | "Encounters" | "Results" | "Appointments";
type Edit = "allergy" | "medication" | "problem" | "result" | "assign" | "demographics";
type Editor = { kind: Edit; row?: object };
type Field = [name: string, label: string, kind?: string | readonly string[], required?: boolean];

const demographics: Field[] = [
  ["fullName", "Legal full name", "text", true], ["preferredName", "Preferred name"], ["dob", "Date of birth", "date", true],
  ["sex", "Sex", ["M", "F"], true], ["contact", "Phone", "tel"], ["email", "Email", "email"], ["language", "Preferred language"],
  ["contactPreference", "Contact preference", ["", "Call", "SMS", "Email"]], ["civilStatus", "Civil status"], ["occupation", "Occupation"],
  ["emergencyName", "Emergency contact name"], ["emergencyRelationship", "Relationship"], ["emergencyPhone", "Emergency phone", "tel"],
  ["address", "Address", "textarea"],
];
const chartFields: Record<Exclude<Edit, "assign" | "demographics">, Field[]> = {
  allergy: [["allergen", "Allergen", "text", true], ["reaction", "Reaction"], ["severity", "Severity", ["Unknown", "Mild", "Moderate", "Severe"]],
    ["status", "Status", ["Active", "Inactive", "Unconfirmed"]], ["source", "Source", "text", true]],
  medication: [["medication", "Medication", "text", true], ["strength", "Strength"], ["dose", "Dose", "text", true], ["route", "Route", "text", true],
    ["frequency", "Frequency", "text", true], ["start", "Start date", "date"], ["end", "End date", "date"],
    ["status", "Status", ["Active", "Stopped", "Completed"]], ["prescriber", "Prescriber"]],
  problem: [["problem", "Problem or diagnosis", "text", true], ["code", "Code"], ["onset", "Onset", "date"], ["status", "Status", ["Active", "Resolved", "Inactive"]]],
  result: [["test", "Test", "text", true], ["value", "Result", "text", true], ["unit", "Units"], ["range", "Lab reference range"],
    ["flag", "Lab-reported flag", ["Not flagged", "Normal", "High", "Low", "Critical"]], ["collected", "Collected", "date"], ["reported", "Reported", "date", true],
    ["reportStatus", "Report status", ["Final", "Preliminary", "Amended"]], ["report", "Report notes", "textarea"]],
};
const reviewStates = ["Not yet reviewed", "No known allergies", "Reviewed", "Unable to verify"];

export function PatientRecord({ patient, clinicalAccess, appointments, encounters, onBack, onBook, onConsult, onOpen, onDemographics, history }: {
  patient: Details; clinicalAccess: boolean; appointments: AppointmentEntry[]; encounters: Encounter[];
  onBack: () => void; onBook: () => void; onConsult: () => void; onOpen: (id: string) => void;
  onDemographics: (data: Record<string, string>) => Promise<void>; history: React.ReactNode;
}) {
  const [section, setSection] = useState<Section>("Demographics");
  const [chart, setChart] = useState<ClinicalChart | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [failed, setFailed] = useState("");
  const [loadKey, setLoadKey] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [activeResult, setActiveResult] = useState<string | null>(null);
  const [filter, setFilter] = useState("All results");
  const [problemMode, setProblemMode] = useState(false);
  const [message, setMessage] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!clinicalAccess) return;
    let live = true;
    void clinicFetch<{ chart: ClinicalChart; providers: Provider[] }>(`/api/chart?patientId=${encodeURIComponent(patient.id)}`).then((data) => {
      if (live) { setChart(readChart(data.chart)); setProviders(data.providers); setFailed(""); }
    }).catch((error: Error) => { if (live) setFailed(error.message); });
    return () => { live = false; };
  }, [patient.id, clinicalAccess, loadKey]);
  const tabs: Section[] = clinicalAccess ? ["Demographics", "Allergies", "Medications", "Problems", "Encounters", "Results", "Appointments"] : ["Demographics", "Appointments"];
  const severe = chart?.allergies.filter((row) => row.severity === "Severe" && row.status === "Active") ?? [];
  const critical = chart?.results.filter((row) => row.flag === "Critical" && !row.reviewAt) ?? [];
  const selectedResult = chart?.results.find((row) => row.id === activeResult);
  const next = [...appointments].filter((entry) => !["Pending", "Cancelled", "Completed", "NoShow"].includes(entry.status) && entry.preferredDate >= dateKeyAt(clinicTimeZone))
    .sort((a, b) => (a.preferredDate + a.preferredTime).localeCompare(b.preferredDate + b.preferredTime))[0];
  const results = [...(chart?.results ?? [])].filter((row) =>
    filter === "All results" || (filter === "Unreviewed" && !row.reviewAt) ||
    (filter === "Abnormal" && ["High", "Low", "Critical"].includes(row.flag)) || (filter === "Critical" && row.flag === "Critical")
  ).sort((a, b) => Number(b.flag === "Critical" && !b.reviewAt) - Number(a.flag === "Critical" && !a.reviewAt) || b.reported.localeCompare(a.reported));

  function edit(kind: Edit, row?: object) { setFormError(""); setEditor({ kind, row }); }
  async function mutate(data: object, success: string) {
    const result = await clinicFetch<{ chart: ClinicalChart }>("/api/chart", "PATCH", { patientId: patient.id, ...data });
    setChart(readChart(result.chart));
    setMessage(success);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    setBusy(true); setFormError("");
    try {
      const row = editor.row as { id?: string } | undefined;
      if (editor.kind === "demographics") { await onDemographics(values); setMessage("Demographics saved."); }
      else if (editor.kind === "assign") await mutate({ action: "assign", id: row?.id, ...values }, "Follow-up assigned.");
      else await mutate({ action: editor.kind, entry: { ...values, id: row?.id ?? crypto.randomUUID() } }, "Chart updated.");
      setEditor(null);
    } catch (error) { setFormError((error as Error).message); }
    finally { setBusy(false); }
  }

  async function quick(data: object, success: string) {
    setBusy(true);
    setFormError("");
    try { await mutate(data, success); }
    catch (error) { setFormError((error as Error).message); }
    finally { setBusy(false); }
  }

  return <section className="clinic-workspace">
    <button className="clinic-back" onClick={onBack}><ArrowLeft size={16} /> Patients</button>
    <header className="record-identity">
      <div className="record-name"><h1>{patient.fullName}</h1>{patient.preferredName && <span>{patient.preferredName}</span>}
        <div><span><strong>DOB</strong> {patient.dob}</span><span><strong>MRN</strong> {patient.patientNo ?? patient.id}</span>
          {next && <span><strong>Next</strong> {next.preferredDate} {next.preferredTime}</span>}</div>
      </div>
      <div className="clinic-actions">
        <button className="secondary-button" onClick={() => edit("demographics", patient)}><Pencil size={15} /> Edit demographics</button>
        <button className="secondary-button" onClick={onBook}><CalendarPlus size={16} /> Book appointment</button>
        {clinicalAccess && <button className="primary-button" onClick={onConsult}><ClipboardPlus size={16} /> Start encounter</button>}
      </div>
    </header>
    {clinicalAccess && <div className="record-safety" aria-label="Clinical safety summary">
      <button className={severe.length ? "safety-critical" : ""} onClick={() => setSection("Allergies")}>
        <AlertTriangle size={17} /> <span>{failed ? "Allergies unavailable" : !chart ? "Loading allergies" : severe.length
          ? `Severe allergy: ${severe[0].allergen}${severe[0].reaction ? " (" + severe[0].reaction + ")" : ""}${severe.length > 1 ? " +" + (severe.length - 1) : ""}`
          : patient.allergies && !chart.allergies.length ? "Legacy allergy information" : `Allergies: ${chart.allergyReview.status}`}</span><ChevronRight size={14} />
      </button>
      {critical.length > 0 && <button className="safety-critical" onClick={() => { setFilter("Critical"); setSection("Results"); }}>
        <CircleAlert size={17} /><span>{critical.length} unreviewed critical result{critical.length !== 1 && "s"}</span><ChevronRight size={14} />
      </button>}
    </div>}
    <nav className="clinic-tabs" aria-label="Patient record sections">
      {tabs.map((tab) => <button key={tab} aria-current={section === tab ? "page" : undefined} onClick={() => { setSection(tab); setFormError(""); }}>{tab}</button>)}
    </nav>
    {message && <p role="status" className="clinic-feedback">{message}</p>}
    {formError && !editor && !selectedResult && <p role="alert" className="clinic-error">{formError}</p>}
    {section === "Demographics" && <section className="clinic-section"><h2>Demographics</h2><dl className="record-data">
      {demographics.map(([name, label]) => <div key={name}><dt>{label}</dt><dd>{(patient as unknown as Record<string, string>)[name] || "Not recorded"}</dd></div>)}
    </dl></section>}
    {section === "Appointments" && <section className="clinic-section"><h2>Appointments</h2>
      <RecordTable headings={["Date", "Time", "Visit type", "Provider", "Location", "Status"]} rows={[...appointments].sort((a, b) => b.preferredDate.localeCompare(a.preferredDate)).map((row) => ({ id: row.id, cells: [row.preferredDate, row.preferredTime || "-", row.visitType || "Not assigned", row.providerName || "-", row.location || "-", statusLabels[row.status]] }))} />
    </section>}
    {section === "Encounters" && <section className="clinic-section"><h2>Encounters</h2>
      <RecordTable headings={["Visit date", "Clinician", "Status", "Action"]} rows={encounters.map((row) => ({ id: row.id, cells: [row.dateTime, row.clinicianName || "Not recorded", row.saved ? "Signed" : "Draft", <button key="open" className="text-button" onClick={() => onOpen(row.id)}>Open note</button>] }))} />
    </section>}
    {clinicalAccess && ["Allergies", "Medications", "Problems", "Results"].includes(section) && !chart &&
      <div className="clinic-empty" role={failed ? "alert" : "status"}>{failed || "Loading clinical record..."} {failed && <button className="secondary-button" onClick={() => { setFailed(""); setLoadKey((n) => n + 1); }}><RefreshCw size={14} /> Retry</button>}</div>}
    {section === "Allergies" && chart && <section className="clinic-section">
      <div className="clinic-section-title"><h2>Allergies</h2><button className="secondary-button" onClick={() => edit("allergy")}><Plus size={16} /> Add allergy</button></div>
      <div className="clinic-inline">
        <label>Allergy review
          <select value={chart.allergyReview.status} disabled={busy} onChange={(e) => void quick({ action: "allergyReview", status: e.target.value }, "Allergy review saved.")}>
            {reviewStates.map((status) => <option key={status}>{status}</option>)}
          </select>
        </label>
        {chart.allergyReview.by && <small>{chart.allergyReview.by} · {dayText(chart.allergyReview.at)}</small>}
      </div>
      {patient.allergies && <p className="clinic-feedback">Legacy note: {patient.allergies}</p>}
      <RecordTable headings={["Allergen", "Reaction", "Severity", "Status", "Source", "Last verified", "Action"]} rows={chart.allergies.map((row) => ({
        id: row.id, cells: [row.allergen, row.reaction || "-", <Flag key="flag" label={row.severity} />, row.status, row.source,
          `${dayText(row.verifiedAt)} · ${row.verifiedBy}`, <button key="edit" className="text-button" onClick={() => edit("allergy", row)}>Edit</button>],
      }))} />
    </section>}
    {section === "Medications" && chart && <section className="clinic-section">
      <div className="clinic-section-title"><h2>Medication list</h2><button className="secondary-button" onClick={() => edit("medication")}><Plus size={16} /> Add medication</button></div>
      <RecordTable headings={["Medication", "Strength / dose", "Route", "Frequency", "Dates", "Status", "Prescriber", "Reconciled", "Action"]} rows={chart.medications.map((row) => ({
        id: row.id, cells: [row.medication, [row.strength, row.dose].filter(Boolean).join(" / "), row.route, row.frequency, [row.start, row.end].filter(Boolean).join(" to ") || "-", row.status,
          row.prescriber || "-", `${dayText(row.verifiedAt)} · ${row.verifiedBy}`, <button key="edit" className="text-button" onClick={() => edit("medication", row)}>Edit</button>],
      }))} />
    </section>}
    {section === "Problems" && chart && <section className="clinic-section">
      <div className="clinic-section-title"><h2>{problemMode ? "Medical history" : "Problem list"}</h2><div className="clinic-actions">
        <button className="secondary-button" onClick={() => setProblemMode(!problemMode)}>{problemMode ? "Problem list" : "Medical history"}</button>
        {!problemMode && <button className="secondary-button" onClick={() => edit("problem")}><Plus size={16} /> Add problem</button>}
      </div></div>
      {problemMode ? history : <RecordTable headings={["Problem", "Code", "Onset", "Status", "Last reviewed", "Action"]} rows={chart.problems.map((row) => ({
        id: row.id, cells: [row.problem, row.code || "-", row.onset || "-", row.status, `${dayText(row.verifiedAt)} · ${row.verifiedBy}`, <button key="edit" className="text-button" onClick={() => edit("problem", row)}>Edit</button>],
      }))} />}
    </section>}
    {section === "Results" && chart && <section className="clinic-section">
      <div className="clinic-section-title"><h2>Results</h2><button className="secondary-button" onClick={() => edit("result")}><Plus size={16} /> Record result</button></div>
      <div className="clinic-filter" aria-label="Result filters">{["All results", "Unreviewed", "Abnormal", "Critical"].map((value) =>
        <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>)}</div>
      <RecordTable headings={["Test", "Result", "Reference", "Flag", "Collected", "Reported", "Report", "Assigned clinician", "Review", "Action"]} rows={results.map((row) => ({
        id: row.id, cells: [row.test, `${row.value} ${row.unit}`, row.range || "-", <Flag key="flag" label={row.flag} />, row.collected || "-", row.reported, row.reportStatus,
          row.ownerName, row.reviewAt ? "Acknowledged" : "Unreviewed", <button key="details" className="text-button" onClick={() => { setFormError(""); setActiveResult(row.id); }}>Details</button>],
      }))} />
    </section>}
    {selectedResult && !editor && <FormDrawer title={selectedResult.test} close={() => { setActiveResult(null); setFormError(""); }}>
      <ResultDetails result={selectedResult} related={chart?.results ?? []} />
      {formError && <p role="alert" className="clinic-error">{formError}</p>}
      <div className="clinic-actions">
        {!selectedResult.reviewAt && <button className="primary-button" disabled={busy} onClick={() => void quick({ action: "acknowledge", id: selectedResult.id }, "Result acknowledged.")}>Acknowledge</button>}
        {!selectedResult.followUp?.completedAt && <button className="secondary-button" onClick={() => edit("assign", selectedResult)}>{selectedResult.followUp ? "Reassign follow-up" : "Assign follow-up"}</button>}
        {selectedResult.followUp && !selectedResult.followUp.completedAt && <button className="secondary-button" disabled={busy} onClick={() => void quick({ action: "complete", id: selectedResult.id }, "Follow-up completed.")}>Complete follow-up</button>}
        {selectedResult.reportStatus === "Preliminary" && <button className="secondary-button" onClick={() => edit("result", selectedResult)}>Edit preliminary</button>}
      </div>
    </FormDrawer>}
    {editor && <FormDrawer title={editor.kind === "demographics" ? "Edit demographics" : editor.kind === "assign" ? "Assign follow-up" : `${editor.row ? "Edit" : "Record"} ${editor.kind}`} close={() => { if (!busy) { setEditor(null); setFormError(""); } }}>
      <form className="clinic-form" onSubmit={submit}>
        <div className="form-grid">
          {(editor.kind === "demographics" ? demographics : editor.kind === "assign" ? [["due", "Due date", "date", true], ["note", "Next step", "textarea", true]] as Field[] : chartFields[editor.kind]).map((field) => {
            const row = editor.row as Record<string, string | undefined> | undefined;
            const existing = editor.kind === "assign" ? selectedResult?.followUp?.[field[0] as "due" | "note"] : row?.[field[0]];
            return <FormField key={field[0]} field={field} value={existing} />;
          })}
          {["assign", "result"].includes(editor.kind) && <label>Assigned clinician
            <select name="ownerId" required defaultValue={editor.kind === "assign" ? selectedResult?.followUp?.ownerId || selectedResult?.ownerId || "" : (editor.row as Result | undefined)?.ownerId || ""}>
              <option value="">Select clinician</option>{providers.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
            </select></label>}
        </div>
        {formError && <p role="alert" className="clinic-error">{formError}</p>}
        <footer><button className="secondary-button" type="button" disabled={busy} onClick={() => { setEditor(null); setFormError(""); }}>Cancel</button><button type="submit" className="primary-button" disabled={busy}>{busy ? "Saving..." : "Save"}</button></footer>
      </form>
    </FormDrawer>}
  </section>;
}

function FormField({ field: [name, label, type = "text", required], value }: { field: Field; value?: string }) {
  return <label className={type === "textarea" ? "span-2" : undefined}>{label}
    {typeof type !== "string" ? <select name={name} required={required} defaultValue={value ?? type[0]}>{type.map((option) =>
      <option key={option} value={option}>{option || "Not specified"}</option>)}</select>
      : type === "textarea" ? <textarea name={name} maxLength={name === "report" ? 4000 : name === "note" ? 1000 : 500} defaultValue={value ?? ""} required={required} />
        : <input name={name} type={type} defaultValue={value ?? ""} required={required} maxLength={500} />}
  </label>;
}

function dayText(value?: string) { return value?.slice(0, 10) || "-"; }
export function Flag({ label }: { label: string }) {
  const critical = ["Critical", "Severe"].includes(label);
  return <span className={`clinic-flag ${critical ? "flag-critical" : ["High", "Low", "Amended"].includes(label) ? "flag-watch" : ""}`}>
    {critical && <CircleAlert size={13} />} {label}
  </span>;
}
function ResultDetails({ result, related }: { result: Result; related: Result[] }) {
  const earlier = related.filter((row) => row.id !== result.id && row.test.toLowerCase() === result.test.toLowerCase() && row.unit === result.unit).sort((a, b) => b.reported.localeCompare(a.reported)).slice(0, 5);
  return <div className="clinic-result-detail">
    <div><strong>{result.value} {result.unit}</strong> <Flag label={result.flag} /> <span>{result.reportStatus}</span></div>
    <p>Reported {result.reported} · {result.ownerName}</p>
    <p>Lab reference: {result.range || "Not recorded"}</p>
    {result.report && <p className="clinic-prewrap">{result.report}</p>}
    <p>{result.reviewAt ? `Acknowledged by ${result.reviewBy} on ${dayText(result.reviewAt)}` : "Not yet acknowledged"}</p>
    {result.followUp && <div className="clinic-feedback"><strong>{result.followUp.completedAt ? "Completed follow-up" : "Open follow-up"}</strong>
      <p>{result.followUp.ownerName} · Due {result.followUp.due}</p><p>{result.followUp.note}</p>
      {result.followUp.completedAt && <p>Completed by {result.followUp.completedBy} on {dayText(result.followUp.completedAt)}</p>}
    </div>}
    {earlier.length > 0 && <div><h3>Other reported values</h3><RecordTable headings={["Date", "Result", "Flag"]} rows={earlier.map((row) => ({ id: row.id, cells: [row.reported, `${row.value} ${row.unit}`, <Flag key="flag" label={row.flag} />] }))} /></div>}
  </div>;
}
function RecordTable({ headings, rows }: { headings: string[]; rows: { id: string; cells: React.ReactNode[] }[] }) {
  return rows.length ? <div className="clinic-table"><table><thead><tr>{headings.map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{rows.map((row) => <tr key={row.id}>{row.cells.map((cell, i) => <td key={headings[i]}>{cell}</td>)}</tr>)}</tbody>
  </table></div> : <p className="clinic-empty">No records to show.</p>;
}
