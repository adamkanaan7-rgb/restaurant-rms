import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { gel, today } from "@/lib/money";
import { addExpense, saveExpenseCategory, voidExpense } from "./actions";
import { SaveForm } from "../save-form";

const input = "rounded-lg border border-slate-300 bg-white px-3";
const row = "flex flex-wrap items-center gap-2";
const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

export default async function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  const me = await requirePermission("expenses.view");
  const manage = me.permissions.includes("expenses.manage");
  const [t, supabase, sp] = await Promise.all([getDict(), createClient(), searchParams]);
  const to = isDate(sp.to) ? sp.to : today();
  const from = isDate(sp.from) ? sp.from : to.slice(0, 8) + "01"; // default: this month
  const [{ data: cats }, { data: list }] = await Promise.all([
    supabase.from("expense_categories").select("id, name, is_active").order("name"),
    supabase.from("expenses").select("id, category_id, spent_on, amount, method, note, status, void_reason")
      .gte("spent_on", from).lte("spent_on", to).order("spent_on", { ascending: false }).order("created_at", { ascending: false }),
  ]);
  const catName = new Map((cats ?? []).map((c) => [c.id, c.name]));
  const active = (cats ?? []).filter((c) => c.is_active);
  const total = (list ?? []).filter((e) => e.status === "active").reduce((s, e) => s + Number(e.amount), 0);
  const methods = { cash: t.cash, card: t.card, bank: t.bank } as Record<string, string>;
  const back = `/expenses?from=${from}&to=${to}`;

  return (
    <div className="max-w-5xl space-y-6">
      <h1 className="text-2xl font-semibold">{t.expenses}</h1>
      {typeof sp.error === "string" && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{sp.error}</p>}

      {manage && (active.length === 0 ? <p className="text-slate-600">{t.noExpenseCategories}</p> : (
        <section className="space-y-3 rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-semibold">{t.addExpense}</h2>
          <SaveForm action={addExpense} label={t.addExpense} saved={t.saved} className={row}>
            <select name="category_id" required className={input} aria-label={t.category}>
              {active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <input name="amount" required inputMode="decimal" placeholder={t.amount} className={`${input} w-28`} />
            <select name="method" className={input} aria-label={t.method}>
              {Object.entries(methods).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <input name="spent_on" type="date" required defaultValue={today()} max={today()} className={input} aria-label={t.date} />
            <input name="note" maxLength={200} placeholder={t.note} className={`${input} w-48`} />
          </SaveForm>
        </section>
      ))}

      <section className="space-y-3 rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <form className={row}>
          <input name="from" type="date" defaultValue={from} className={input} aria-label={t.from} />
          <input name="to" type="date" defaultValue={to} className={input} aria-label={t.to} />
          <button className="rounded-lg bg-slate-200 px-4 py-2 font-semibold">{t.show}</button>
          <span data-testid="expense-total" className="ml-auto text-lg font-semibold">{t.total}: {gel(total)}</span>
        </form>
        <ul className="text-sm">
          {(list ?? []).map((e) => (
            <li key={e.id} data-testid="expense" className={`flex flex-wrap items-center gap-3 border-t border-slate-100 py-2 ${e.status === "void" ? "text-slate-400 line-through" : ""}`}>
              <span className="w-24">{e.spent_on}</span>
              <span className="w-32 font-medium">{catName.get(e.category_id)}</span>
              <span className="w-24 font-semibold">{gel(e.amount)}</span>
              <span className="w-16">{methods[e.method]}</span>
              <span className="flex-1 text-slate-500">{e.note}{e.void_reason && ` (${t.voided}: ${e.void_reason})`}</span>
              {manage && e.status === "active" && (
                <form action={voidExpense} className="flex gap-2 no-underline">
                  <input type="hidden" name="id" value={e.id} />
                  <input type="hidden" name="back" value={back} />
                  <input name="reason" required maxLength={200} placeholder={t.reason} className={`${input} w-36 py-1`} />
                  <button className="rounded-lg bg-red-50 px-3 py-1 font-semibold text-red-700">{t.void}</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </section>

      {manage && (
        <section className="space-y-3 rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-semibold">{t.categories}</h2>
          {(cats ?? []).map((c) => (
            <SaveForm key={c.id} action={saveExpenseCategory} label={t.save} saved={t.saved} className={row}>
              <input type="hidden" name="id" value={c.id} />
              <input key={c.name} name="name" defaultValue={c.name} required maxLength={80} className={input} aria-label={t.itemName} />
              <label className="flex items-center gap-2 text-sm">
                <input key={String(c.is_active)} type="checkbox" name="is_active" defaultChecked={c.is_active} className="size-5" /> {t.active}
              </label>
            </SaveForm>
          ))}
          <SaveForm action={saveExpenseCategory} label={t.addCategory} saved={t.saved} className={`${row} border-t border-slate-100 pt-3`}>
            <input name="name" required maxLength={80} placeholder={t.itemName} className={input} />
          </SaveForm>
        </section>
      )}
    </div>
  );
}
