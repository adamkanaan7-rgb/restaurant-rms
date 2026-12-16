import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { gel, today } from "@/lib/money";
import { clockOut } from "../shift-actions";

type Report = {
  revenue: number; cash: number; card: number; orders: number; expenses: number; goods_cost: number;
  by_category: { name: string; total: number }[];
  top_items: { name: string; qty: number; revenue: number }[];
  hours: { name: string; hours: number }[];
};
const input = "rounded-lg border border-slate-300 bg-white px-3";
const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const me = await requirePermission("reports.view");
  const [t, supabase, sp] = await Promise.all([getDict(), createClient(), searchParams]);
  const now = today();
  const to = isDate(sp.to) ? sp.to : now;
  const from = isDate(sp.from) ? sp.from : to;
  const [{ data, error }, { data: onShift }] = await Promise.all([
    supabase.rpc("money_report", { p_from: from, p_to: to }),
    me.permissions.includes("shifts.manage")
      ? supabase.from("employee_shifts").select("employee_id, clock_in, employees!employee_shifts_employee_id_fkey(full_name)").is("clock_out", null).order("clock_in")
      : Promise.resolve({ data: null }),
  ]);
  const r = data as Report | null;
  const gross = r ? r.revenue - r.goods_cost : 0;
  const net = r ? gross - r.expenses : 0;
  const time = (s: string) => new Date(s).toLocaleTimeString("en-GB", { timeZone: "Asia/Tbilisi", hour: "2-digit", minute: "2-digit" });
  const card = (label: string, value: string, testid: string, tone = "") => (
    <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
      <div className="text-sm text-slate-500">{label}</div>
      <div data-testid={testid} className={`text-2xl font-semibold ${tone}`}>{value}</div>
    </div>
  );

  return (
    <div className="max-w-5xl space-y-6">
      <h1 className="text-2xl font-semibold">{t.reports}</h1>
      <form className="flex flex-wrap items-center gap-2">
        <input name="from" type="date" defaultValue={from} className={input} aria-label={t.from} />
        <input name="to" type="date" defaultValue={to} className={input} aria-label={t.to} />
        <button className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white">{t.show}</button>
        <Link href="/reports" className="rounded-lg bg-slate-200 px-4 py-2 font-semibold">{t.today}</Link>
        <Link href={`/reports?from=${now.slice(0, 8)}01&to=${now}`} className="rounded-lg bg-slate-200 px-4 py-2 font-semibold">{t.thisMonth}</Link>
      </form>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error.message}</p>}

      {r && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {card(t.revenue, gel(r.revenue), "revenue")}
            {card(`${t.cash} / ${t.card}`, `${gel(r.cash)} / ${gel(r.card)}`, "cash-card")}
            {card(t.ordersCount, String(r.orders), "orders")}
            {card(t.goodsCost, gel(r.goods_cost), "goods-cost")}
            {card(t.grossProfit, gel(gross), "gross")}
            {card(t.expenses, gel(r.expenses), "expenses")}
            {card(t.netProfit, gel(net), "net", net < 0 ? "text-red-700" : "text-green-700")}
          </div>
          <p className="text-sm text-slate-500">{t.reportHint}</p>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
              <h2 className="mb-2 font-semibold">{t.topItems}</h2>
              <ul data-testid="top-items" className="text-sm">
                {r.top_items.map((i) => (
                  <li key={i.name} className="flex justify-between border-t border-slate-100 py-1"><span>{i.qty} × {i.name}</span><span>{gel(i.revenue)}</span></li>
                ))}
              </ul>
            </section>
            <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
              <h2 className="mb-2 font-semibold">{t.expenses}</h2>
              <ul className="text-sm">
                {r.by_category.map((c) => (
                  <li key={c.name} className="flex justify-between border-t border-slate-100 py-1"><span>{c.name}</span><span>{gel(c.total)}</span></li>
                ))}
              </ul>
            </section>
            <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
              <h2 className="mb-2 font-semibold">{t.hoursWorked}</h2>
              <ul data-testid="hours" className="text-sm">
                {r.hours.map((h) => (
                  <li key={h.name} className="flex justify-between border-t border-slate-100 py-1"><span>{h.name}</span><span>{h.hours} h</span></li>
                ))}
              </ul>
            </section>
            {onShift && (
              <section className="rounded-xl bg-white p-5 ring-1 ring-slate-200">
                <h2 className="mb-2 font-semibold">{t.staffNow}</h2>
                <ul data-testid="staff-now" className="text-sm">
                  {onShift.map((s) => (
                    <li key={s.employee_id} className="flex items-center justify-between border-t border-slate-100 py-1">
                      <span>{(s.employees as unknown as { full_name: string } | null)?.full_name} · {time(s.clock_in)}</span>
                      <form action={clockOut}>
                        <input type="hidden" name="employee_id" value={s.employee_id} />
                        <button className="rounded-lg bg-slate-100 px-3 py-1 font-semibold">{t.clockOut}</button>
                      </form>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </>
      )}
    </div>
  );
}
