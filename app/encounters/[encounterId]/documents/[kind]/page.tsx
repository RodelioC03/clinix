import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getSessionFromCookie } from "@/lib/auth";
import { clinicTimeZone } from "@/lib/clinic";
import { canIssueDocuments, documentContent, documentKinds, documentTitles } from "@/lib/encounter-documents";
import type { DocumentKind } from "@/lib/encounter-documents";
import { prisma } from "@/lib/prisma";
import { PrintDocumentButton } from "./print-button";

const visitDate = new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: clinicTimeZone });

export default async function EncounterDocument({ params }: { params: Promise<{ encounterId: string; kind: string }> }) {
  const { encounterId, kind } = await params;
  const session = await getSessionFromCookie((await headers()).get("cookie") ?? "");
  if (!session || (session.user.role !== "DOCTOR" && session.user.role !== "ADMIN") ||
    !documentKinds.includes(kind as DocumentKind)) notFound();

  const encounter = await prisma.consult.findFirst({
    where: { id: encounterId, saved: true, patient: { archivedAt: null } },
    select: {
      encounterNo: true, dateTime: true, clinicianName: true, saved: true, assessment: true, plan: true,
      prescriptions: true, labs: true, certificateRecommendation: true, referral: true,
      patient: { select: { fullName: true, patientNo: true, dob: true } },
    },
  });
  if (!encounter || !canIssueDocuments(encounter.saved, encounter.clinicianName)) notFound();
  const content = documentContent(kind as DocumentKind, encounter);
  if (!content.ok) notFound();

  const date = visitDate.format(encounter.dateTime);
  return <main className="document-page">
    <div className="document-toolbar">
      <span>{encounter.encounterNo}</span>
      <PrintDocumentButton />
    </div>
    <article className="document-paper">
      <header>
        <p>Clinix</p>
        <h1>{documentTitles[content.kind]}</h1>
      </header>
      <dl className="document-identity">
        <div><dt>Patient</dt><dd>{encounter.patient.fullName}</dd></div>
        <div><dt>Medical record number</dt><dd>{encounter.patient.patientNo}</dd></div>
        <div><dt>Date of birth</dt><dd>{encounter.patient.dob.toISOString().slice(0, 10)}</dd></div>
        <div><dt>Encounter date</dt><dd>{date}</dd></div>
      </dl>
      {content.kind === "prescription" && <div className="document-table"><table>
        <thead><tr><th scope="col">Medication</th><th scope="col">Dose</th><th scope="col">Directions</th><th scope="col">Quantity</th></tr></thead>
        <tbody>{content.medications.map((row, index) => <tr key={index}>
          <td>{row.drug}</td><td>{row.dose}</td>
          <td>{row.sig}{row.frequency && <div>Frequency: {row.frequency}</div>}{row.duration && <div>Duration: {row.duration}</div>}</td>
          <td>{row.quantity}</td>
        </tr>)}</tbody>
      </table></div>}
      {content.kind === "diagnosis" && <>
        <section className="document-block"><h2>Clinical assessment</h2><p>{content.assessment}</p></section>
        {content.plan.trim() && <section className="document-block"><h2>Plan</h2><p>{content.plan}</p></section>}
      </>}
      {content.kind === "certificate" && <>
        <p className="document-block">{encounter.patient.fullName} was seen on {date}.</p>
        <section className="document-block"><h2>Recommendation</h2><p>{content.recommendation}</p></section>
      </>}
      {content.kind === "referral" && <section className="document-block"><h2>Referral details</h2><p>{content.referral}</p></section>}
      {(content.kind === "lab-request" || content.kind === "imaging-request") && <section className="document-block">
        <h2>Requested tests</h2><ul>{content.orders.map((name, index) => <li key={index}>{name}</li>)}</ul>
      </section>}
      <footer className="document-signature">
        <div><strong>{encounter.clinicianName}</strong><span>Clinician signature</span></div>
        <small>Encounter {encounter.encounterNo}</small>
      </footer>
    </article>
  </main>;
}
