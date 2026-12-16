"use client";

import { useActionState } from "react";
import { signIn } from "@/app/actions";

export function LoginForm({ t }: { t: { email: string; password: string; signIn: string; badLogin: string } }) {
  const [error, action, pending] = useActionState(signIn, null);
  return (
    <form action={action} className="space-y-4">
      <label className="block space-y-1">
        <span className="text-sm font-medium">{t.email}</span>
        <input name="email" type="email" required autoComplete="username"
          className="w-full rounded-lg border border-slate-300 px-3" />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-medium">{t.password}</span>
        <input name="password" type="password" required autoComplete="current-password"
          className="w-full rounded-lg border border-slate-300 px-3" />
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{t.badLogin}</p>}
      <button disabled={pending}
        className="h-12 w-full rounded-lg bg-slate-900 font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
        {t.signIn}
      </button>
    </form>
  );
}
