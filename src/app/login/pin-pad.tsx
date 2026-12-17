"use client";

import { useActionState, useRef, useState } from "react";
import { pinSignIn } from "@/app/actions";

type T = { enterPin: string; clear: string; errors: Record<string, string> };

// Big number pad: 4 taps and it signs in by itself.
export function PinPad({ t }: { t: T }) {
  const [error, action, pending] = useActionState(pinSignIn, null);
  const [pin, setPin] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const tap = (d: string) => {
    if (pending || pin.length >= 4) return;
    const next = pin + d;
    setPin(next);
    if (next.length === 4) setTimeout(() => form.current?.requestSubmit(), 0);
  };
  const key = "h-16 rounded-xl bg-slate-100 text-2xl font-bold active:bg-slate-300 disabled:opacity-50";
  return (
    <form ref={form} action={(f) => { setPin(""); action(f); }} className="space-y-4">
      <p className="text-center font-medium">{t.enterPin}</p>
      <input type="hidden" name="pin" value={pin} />
      <div className="flex justify-center gap-4" aria-label={`${pin.length} / 4`}>
        {[0, 1, 2, 3].map((i) => <span key={i} className={`size-5 rounded-full ${i < pin.length ? "bg-slate-900" : "bg-slate-200"}`} />)}
      </div>
      {error && !pending && <p role="alert" className="text-center text-sm text-red-700">{t.errors[error] ?? error}</p>}
      <div className="grid grid-cols-3 gap-3">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} type="button" disabled={pending} onClick={() => tap(d)} className={key}>{d}</button>
        ))}
        <button type="button" onClick={() => setPin("")} className={`${key} text-base`}>{t.clear}</button>
        <button type="button" disabled={pending} onClick={() => tap("0")} className={key}>0</button>
        <button type="button" onClick={() => setPin(pin.slice(0, -1))} className={key} aria-label="⌫">⌫</button>
      </div>
    </form>
  );
}
