"use client";

import { Printer } from "lucide-react";

export function PrintDocumentButton() {
  return <button type="button" className="primary-button document-print-button" onClick={() => window.print()}>
    <Printer size={16} /> Print / Save PDF
  </button>;
}
