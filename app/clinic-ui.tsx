"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";

export async function clinicFetch<T>(url: string, method = "GET", data?: unknown): Promise<T> {
  const response = await fetch(url, { method, cache: "no-store", ...(data === undefined ? {} : {
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  }) });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof json.error === "string" ? json.error : `Request failed (${response.status}).`);
  return json as T;
}

export function FormDrawer({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} aria-label={title} className="clinic-drawer" onCancel={(event) => { event.preventDefault(); close(); }}>
    <header><h2>{title}</h2><button type="button" className="clinic-icon" title="Close" aria-label="Close" onClick={close}><X size={18} /></button></header>
    <div className="clinic-drawer-body">{children}</div>
  </dialog>;
}
