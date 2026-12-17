import { getCurrentEmployee } from "@/lib/auth";
import { getDict, getLocale } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { NAV } from "@/lib/nav";
import { redirect } from "next/navigation";
import Link from "next/link";
import { gel, today as todayDate } from "@/lib/money";

export default async function HomePage() {
  const [me, t, locale, supabase] = await Promise.all([getCurrentEmployee(), getDict(), getLocale(), createClient()]);
  // Floor staff go straight to their work screen; the dashboard is for managers.
  if (!me.permissions.includes("dashboard.view")) {
    if (me.permissions.includes("orders.create")) redirect("/pos");
    if (me.permissions.includes("kitchen.view")) redirect("/kitchen");
  }
  const d = todayDate();
  const [{ data: settings }, { data: role }, { data: report }] = await Promise.all([
    supabase.from("restaurant_settings").select("name, timezone").single(),
    supabase.from("roles").select("name_en, name_ka, name_ru").eq("id", me.role_id).single(),
    me.permissions.includes("reports.view") ? supabase.rpc("money_report", { p_from: d, p_to: d }) : Promise.resolve({ data: null }),
  ]);
  const r = report as { revenue: number; orders: number; expenses: number } | null;
  const today = new Intl.DateTimeFormat({ ka: "ka-GE", en: "en-GB", ru: "ru-RU" }[locale], {
    dateStyle: "full",
    timeZone: settings?.timezone ?? "Asia/Tbilisi",
  }).format(new Date());
  const modules = NAV.filter((i) => i.href !== "/" && (!i.permission || me.permissions.includes(i.permission)));

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <p className="text-sm text-slate-500">{settings?.name} · {t.today}: {today}</p>
        <h1 className="text-2xl font-semibold">{t.welcome}, {me.full_name}</h1>
        <p className="text-slate-600">{locale === "ka" ? role?.name_ka : locale === "ru" ? role?.name_ru || role?.name_en : role?.name_en}</p>
      </div>

      {r && (
        <Link href="/reports" data-testid="today-numbers" className="grid grid-cols-3 gap-3 rounded-xl bg-white p-5 ring-1 ring-slate-200 hover:ring-slate-400">
          <div><div className="text-sm text-slate-500">{t.revenue}</div><div className="text-2xl font-semibold">{gel(r.revenue)}</div></div>
          <div><div className="text-sm text-slate-500">{t.ordersCount}</div><div className="text-2xl font-semibold">{r.orders}</div></div>
          <div><div className="text-sm text-slate-500">{t.expenses}</div><div className="text-2xl font-semibold">{gel(r.expenses)}</div></div>
        </Link>
      )}

      <section>
        <h2 className="mb-3 font-semibold">{t.yourAccess}</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {modules.map((m) => (
            <div key={m.href} className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
              <div className="font-medium">{t[m.label]}</div>
              {m.phase && <div className="text-sm text-slate-500">{t.comingInPhase} {m.phase}</div>}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
