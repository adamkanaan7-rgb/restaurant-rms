import { cookies } from "next/headers";
import { requirePermission } from "@/lib/auth";
import { allowPinDevice } from "@/app/actions";
import { PIN_DEVICE_COOKIE, hashToken } from "@/lib/pin";
import { getDict, getLocale } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { CreateEmployeeForm, EditEmployeeForm, PinForm } from "./forms";

export default async function EmployeesPage({ searchParams }: PageProps<"/employees">) {
  const me = await requirePermission("employees.view");
  const [t, locale, supabase, jar, { error }] = await Promise.all([getDict(), getLocale(), createClient(), cookies(), searchParams]);
  const token = jar.get(PIN_DEVICE_COOKIE)?.value;
  const [{ data: employees }, { data: roles }, { data: withPin }, { data: pinDevice }] = await Promise.all([
    supabase.from("employees").select("id, full_name, role_id, phone, is_active").order("full_name"),
    supabase.from("roles").select("id, name_en, name_ka, name_ru, rank").order("rank", { ascending: false }),
    supabase.rpc("employees_with_pin"),
    token ? supabase.rpc("is_pin_device", { p_token_hash: hashToken(token) }) : Promise.resolve({ data: false }),
  ]);
  const hasPin = new Set((withPin ?? []) as string[]);

  const label = (r: { name_en: string; name_ka: string; name_ru: string | null }) => (locale === "ka" ? r.name_ka : locale === "ru" ? r.name_ru || r.name_en : r.name_en);
  const roleName = new Map((roles ?? []).map((r) => [r.id, label(r)]));
  const myRank = roles?.find((r) => r.id === me.role_id)?.rank ?? 0;
  // Roles I may hand out. The database enforces the same rule; this only keeps the list honest.
  const assignable = (roles ?? [])
    .filter((r) => me.role_id === "owner" || r.rank < myRank)
    .map((r) => ({ id: r.id, label: label(r) }));
  const canManage = me.permissions.includes("employees.manage");
  const formT = {
    name: t.name, email: t.email, tempPassword: t.tempPassword, phone: t.phone, role: t.role,
    addEmployee: t.addEmployee, save: t.save, saved: t.saved, active: t.active, pinCode: t.pinCode, emailOptional: t.emailOptional,
  };
  const pinT = { ...formT, pinSet: t.pinSet, noPin: t.noPin };

  return (
    <div className="max-w-5xl space-y-6">
      <h1 className="text-2xl font-semibold">{t.employees}</h1>
      {typeof error === "string" && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {canManage && (pinDevice
        ? <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{t.deviceAllowed}</p>
        : <form action={allowPinDevice}><button className="rounded-lg bg-slate-900 px-5 py-2 font-semibold text-white">{t.allowDevice}</button></form>)}
      {canManage && <CreateEmployeeForm roles={assignable} t={formT} />}
      <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200">
        <table className="w-full text-left">
          <thead className="border-b border-slate-200 text-sm text-slate-500">
            <tr><th className="p-3">{t.name}</th><th className="p-3">{t.phone}</th><th className="p-3">{t.role}</th><th className="p-3">PIN</th></tr>
          </thead>
          <tbody>
            {(employees ?? []).map((e) => {
              const editable = canManage && e.id !== me.id && assignable.some((r) => r.id === e.role_id);
              return (
                <tr key={e.id} className="border-b border-slate-100 last:border-0">
                  <td className="p-3 font-medium">
                    {e.full_name} {e.id === me.id && <span className="text-sm text-slate-500">({t.you})</span>}
                    {!e.is_active && <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{t.inactive}</span>}
                  </td>
                  <td className="p-3 text-slate-600">{e.phone}</td>
                  <td className="p-3">
                    {editable
                      ? <EditEmployeeForm id={e.id} roleId={e.role_id} isActive={e.is_active} roles={assignable} t={formT} />
                      : roleName.get(e.role_id)}
                  </td>
                  <td className="p-3">
                    {canManage && (e.id === me.id || editable)
                      ? <PinForm id={e.id} hasPin={hasPin.has(e.id)} t={pinT} />
                      : <span className="text-sm text-slate-500">{hasPin.has(e.id) ? t.pinSet : t.noPin}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
