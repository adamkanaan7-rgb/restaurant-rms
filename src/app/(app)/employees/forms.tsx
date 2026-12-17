"use client";

import { useActionState } from "react";
import { createEmployee, setPin, updateEmployee, type Result } from "./actions";

type Role = { id: string; label: string };
type T = Record<"name" | "email" | "tempPassword" | "phone" | "role" | "addEmployee" | "save" | "saved" | "active" | "pinCode" | "emailOptional", string>;

const input = "w-full rounded-lg border border-slate-300 bg-white px-3";

function Status({ state, t }: { state: Result; t: T }) {
  if (!state) return null;
  return (
    <p role="status" className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>
      {state.ok ? t.saved : state.message}
    </p>
  );
}

export function CreateEmployeeForm({ roles, t }: { roles: Role[]; t: T }) {
  const [state, action, pending] = useActionState(createEmployee, null);
  return (
    <form action={action} className="grid gap-3 rounded-xl bg-white p-5 ring-1 ring-slate-200 sm:grid-cols-2">
      <h2 className="font-semibold sm:col-span-2">{t.addEmployee}</h2>
      <input name="full_name" required maxLength={120} placeholder={t.name} className={input} />
      <input name="pin" required inputMode="numeric" pattern="\d{4}" maxLength={4} placeholder={t.pinCode} autoComplete="off" className={input} />
      <p className="text-sm text-slate-500 sm:col-span-2">{t.emailOptional}</p>
      <input name="email" type="email" placeholder={t.email} className={input} />
      <input name="password" type="password" minLength={10} placeholder={t.tempPassword} autoComplete="new-password" className={input} />
      <input name="phone" placeholder={t.phone} className={input} />
      <select name="role_id" required className={input} aria-label={t.role}>
        {roles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
      </select>
      <select name="preferred_locale" className={input} aria-label="Language">
        <option value="ka">ქართული</option>
        <option value="en">English</option>
        <option value="ru">Русский</option>
      </select>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button disabled={pending} className="rounded-lg bg-slate-900 px-5 font-semibold text-white disabled:opacity-60">{t.addEmployee}</button>
        <Status state={state} t={t} />
      </div>
    </form>
  );
}

export function EditEmployeeForm({ id, roleId, isActive, roles, t }: { id: string; roleId: string; isActive: boolean; roles: Role[]; t: T }) {
  const [state, action, pending] = useActionState(updateEmployee, null);
  // key = saved value: React resets a form after submit, so remount inputs to show what was just saved, not the old value.
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <select key={roleId} name="role_id" defaultValue={roleId} className="rounded-lg border border-slate-300 bg-white px-2" aria-label={t.role}>
        {roles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
      </select>
      <label className="flex items-center gap-2 text-sm">
        <input key={String(isActive)} type="checkbox" name="is_active" defaultChecked={isActive} className="size-5" /> {t.active}
      </label>
      <button disabled={pending} className="rounded-lg border border-slate-300 px-4 text-sm font-medium hover:bg-slate-100 disabled:opacity-60">{t.save}</button>
      <Status state={state} t={t} />
    </form>
  );
}

export function PinForm({ id, hasPin, t }: { id: string; hasPin: boolean; t: T & { pinSet: string; noPin: string } }) {
  const [state, action, pending] = useActionState(setPin, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <span className={`text-sm ${hasPin ? "text-green-700" : "text-amber-700"}`}>{hasPin ? t.pinSet : t.noPin}</span>
      <input name="pin" required inputMode="numeric" pattern="\d{4}" maxLength={4} placeholder="0000" autoComplete="off"
        className="w-20 rounded-lg border border-slate-300 bg-white px-2" aria-label={t.pinCode} />
      <button disabled={pending} className="rounded-lg border border-slate-300 px-4 text-sm font-medium hover:bg-slate-100 disabled:opacity-60">{t.save}</button>
      <Status state={state} t={t} />
    </form>
  );
}
