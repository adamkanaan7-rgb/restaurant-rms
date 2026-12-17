"use client";

import { useState } from "react";

// Amount to pay now (whole bill by default) + Cash / Card. ÷2 ÷3 ÷4 = guests share equally, each pays in turn.
export function PayBox({ action, due, t }: { action: (f: FormData) => void; due: number; t: { amount: string; cash: string; card: string } }) {
  const [amount, setAmount] = useState(due.toFixed(2));
  const part = "rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold hover:bg-slate-100";
  return (
    <form action={action} className="space-y-2">
      <div className="flex gap-2">
        <input name="amount" value={amount} onChange={(e) => setAmount(e.target.value)} required inputMode="decimal"
          aria-label={t.amount} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-lg font-semibold" />
        {[2, 3, 4].map((n) => (
          <button key={n} type="button" onClick={() => setAmount((Math.ceil((due / n) * 100) / 100).toFixed(2))} className={part}>÷{n}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button name="method" value="cash" className="rounded-xl bg-green-700 px-3 py-4 text-lg font-bold text-white shadow">💵 {t.cash}</button>
        <button name="method" value="card" className="rounded-xl bg-blue-700 px-3 py-4 text-lg font-bold text-white shadow">💳 {t.card}</button>
      </div>
    </form>
  );
}
