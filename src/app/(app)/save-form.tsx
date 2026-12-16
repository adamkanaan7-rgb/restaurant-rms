"use client";

import { useActionState } from "react";
import type { Result } from "@/lib/save-row";

// One form shell for simple add/edit forms: submit button + saved/error message.
export function SaveForm({ action, label, saved, className, children }: {
  action: (s: Result, f: FormData) => Promise<Result>;
  label: string;
  saved: string;
  className: string;
  children: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className={className}>
      {children}
      <button disabled={pending} className="rounded-lg bg-slate-900 px-4 font-semibold text-white disabled:opacity-60">{label}</button>
      {state && (
        <p role="status" className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.ok ? saved : state.message}</p>
      )}
    </form>
  );
}
