"use client";

import { useActionState } from "react";
import { changePassword } from "./actions";

type T = Record<"newPassword" | "repeatPassword" | "save" | "saved" | "passwordsDiffer" | "passwordTooShort", string>;
const input = "w-full rounded-lg border border-slate-300 bg-white px-3";

export function PasswordForm({ t }: { t: T }) {
  const [result, action, pending] = useActionState(changePassword, null);
  return (
    <form action={action} className="space-y-3 rounded-xl bg-white p-5 ring-1 ring-slate-200">
      <input name="password" type="password" required minLength={10} autoComplete="new-password" placeholder={t.newPassword} aria-label={t.newPassword} className={input} />
      <input name="repeat" type="password" required minLength={10} autoComplete="new-password" placeholder={t.repeatPassword} aria-label={t.repeatPassword} className={input} />
      <div className="flex items-center gap-3">
        <button disabled={pending} className="rounded-lg bg-slate-900 px-5 font-semibold text-white disabled:opacity-60">{t.save}</button>
        {result && (
          <p role="status" className={`text-sm ${result === "saved" ? "text-green-700" : "text-red-700"}`}>
            {t[result as keyof T] ?? result}
          </p>
        )}
      </div>
    </form>
  );
}
