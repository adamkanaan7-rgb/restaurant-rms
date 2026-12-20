import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getDict, getLocale, tr } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { setKitchenStatus } from "../../kitchen/actions";
import { addItem, addModifier, mergeOrder, moveOrder, splitItem, sendToKitchen, pay, removeDiscount, setDiscount, voidItem, voidModifier, voidOrder, voidPayment } from "../actions";
import { gel } from "@/lib/money";
import { PayBox } from "./pay-box";

const input = "rounded-lg border border-slate-300 bg-white px-3";
const smallBtn = "rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-100";
// One fixed color per menu section (by position), so staff learn colors instead of reading.
const COLORS = ["bg-red-600", "bg-orange-600", "bg-amber-600", "bg-lime-700", "bg-emerald-600", "bg-teal-600", "bg-cyan-700",
  "bg-sky-600", "bg-blue-600", "bg-indigo-600", "bg-violet-600", "bg-purple-600", "bg-fuchsia-600", "bg-pink-600", "bg-rose-700", "bg-stone-600"];

export default async function OrderPage({ params, searchParams }: PageProps<"/pos/[id]">) {
  const me = await requirePermission("orders.create");
  const [t, locale, supabase, { id }, { error, cat, split }] = await Promise.all([getDict(), getLocale(), createClient(), params, searchParams]);
  const [{ data: order }, { data: items }, { data: payments }, { data: totals }, { data: cats }, { data: products }, { data: discount }, { data: tables }, { data: busy }, { data: modifiers }, { data: others }] = await Promise.all([
    supabase.from("orders").select("id, order_no, status, table_id, split_from, restaurant_tables(name)").eq("id", id).maybeSingle(),
    supabase.from("order_items").select("id, product_id, name, unit_price, quantity, status, void_reason, kitchen_status, products(category_id, station_id), order_item_modifiers(id, modifier_id, name, price, status, void_reason)").eq("order_id", id).order("created_at"),
    supabase.from("payments").select("id, method, amount, status, void_reason").eq("order_id", id).order("created_at"),
    supabase.from("order_totals").select("total, paid, subtotal, discount").eq("order_id", id).maybeSingle(),
    supabase.from("menu_categories").select("id, parent_id, name, name_en, name_ru").eq("is_active", true).order("sort_order").order("name"),
    supabase.from("products").select("id, category_id, name, name_en, name_ru, price").eq("is_active", true).order("name"),
    supabase.from("order_discounts").select("kind, value, reason").eq("order_id", id).eq("status", "active").maybeSingle(),
    supabase.from("restaurant_tables").select("id, name, dining_areas!inner(name, is_active)").eq("is_active", true).eq("dining_areas.is_active", true).order("name"),
    supabase.rpc("busy_tables"),
    supabase.from("modifiers").select("id, category_id, name, name_en, name_ru, price").eq("is_active", true).order("name"),
    supabase.from("orders").select("id, order_no, split_from, restaurant_tables(name)").eq("status", "open").neq("id", id).order("order_no"),
  ]);
  if (!order) notFound();

  const open = order.status === "open";
  const catIndex = (cats ?? []).findIndex((c) => c.id === cat);
  const shownCat = catIndex >= 0 ? (cats ?? [])[catIndex] : null; // none = show the section buttons
  const color = (i: number) => COLORS[i % COLORS.length];
  // Sections can hold sections (Alcohol > Wine > ...). A parent that is hidden counts as no parent.
  const parentOf = (c: { parent_id: string | null }) => ((cats ?? []).some((x) => x.id === c.parent_id) ? c.parent_id : null);
  const subCats = (cats ?? []).map((c, n) => ({ c, n })).filter(({ c }) => parentOf(c) === (shownCat?.id ?? null));
  const upHref = shownCat && parentOf(shownCat) ? `/pos/${id}?cat=${parentOf(shownCat)}` : `/pos/${id}`;
  const can = (p: string) => me.permissions.includes(p);
  const total = Number(totals?.total ?? 0), paid = Number(totals?.paid ?? 0), due = total - paid;
  const table = (order.restaurant_tables as unknown as { name: string } | null)?.name;
  const busySet = new Set((busy ?? []) as string[]);
  const freeTables = (tables ?? []).filter((x) => !busySet.has(x.id));
  const product = (i: { products: unknown }) => i.products as unknown as { category_id: string; station_id: string | null } | null;
  const unsent = (items ?? []).some((i) => i.status === "active" && !i.kitchen_status && product(i)?.station_id);
  const tableOf = (o: { restaurant_tables: unknown }) => (o.restaurant_tables as unknown as { name: string } | null)?.name;
  const bills = (others ?? []).filter((o) => o.split_from === order.id);
  const mergeTargets = (others ?? []).filter((o) => tableOf(o));
  const canSplit = open && can("orders.transfer") && !order.split_from;
  // Split mode: tap dishes on the left to move them, one at a time, onto a separate bill that someone else pays.
  const splitMode = canSplit && split === "1";
  const bill = splitMode ? bills[0] : undefined;
  const [{ data: billItems }, { data: billTotals }] = bill
    ? await Promise.all([
        supabase.from("order_items").select("id, product_id, name, quantity").eq("order_id", bill.id).eq("status", "active").order("created_at"),
        supabase.from("order_totals").select("total").eq("order_id", bill.id).maybeSingle(),
      ])
    : [{ data: [] }, { data: null }];
  const byProduct = new Map((products ?? []).map((p) => [p.id, p]));
  const byModifier = new Map((modifiers ?? []).map((m) => [m.id, m]));
  // Lines keep their frozen Georgian name; show today's translation when the menu item still exists.
  const nameOf = (map: Map<string, Parameters<typeof tr>[0]>, ref: string | null, frozen: string) => {
    const r = ref ? map.get(ref) : undefined;
    return r ? tr(r, locale) : frozen;
  };
  const kName: Record<string, string> = { new: t.kNew, preparing: t.kPreparing, ready: t.kReady, served: t.kServed };

  return (
    <div className="grid gap-4 lg:h-[calc(100dvh-7rem)] lg:grid-cols-[1fr_22rem]">
      <div className="flex min-h-0 flex-col gap-3">
        <div className="flex items-center gap-3">
          <Link href="/pos" className={smallBtn}>← {t.back}</Link>
          <h1 className="text-2xl font-semibold">#{order.order_no} · {table ?? (order.split_from ? t.separateBill : t.takeaway)}</h1>
          {!open && <span className="rounded bg-slate-200 px-2 py-1 text-sm">{order.status === "closed" ? t.closed : t.voided}</span>}
          {order.status !== "void" && <Link href={`/pos/${order.id}/receipt`} className={`${smallBtn} ml-auto py-2`}>{t.printReceipt}</Link>}
        </div>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {open && !splitMode && shownCat && (
          <Link href={upHref} className={`${color(catIndex)} flex items-center gap-3 rounded-2xl px-5 py-3 text-xl font-bold text-white shadow`}>
            <span className="text-3xl">←</span> {tr(shownCat, locale)}
          </Link>
        )}
        {open && !splitMode && subCats.length > 0 && (
          <nav className="grid min-h-0 flex-1 auto-rows-[minmax(min-content,1fr)] grid-cols-3 gap-3 overflow-y-auto xl:grid-cols-5" aria-label={t.categories}>
            {subCats.map(({ c, n }) => (
              <Link key={c.id} href={`/pos/${order.id}?cat=${c.id}`}
                className={`${color(n)} flex min-h-16 items-center justify-center rounded-2xl p-2 text-center text-base font-bold leading-tight text-white shadow [overflow-wrap:anywhere] active:scale-95 2xl:text-lg`}>
                {tr(c, locale)}
              </Link>
            ))}
          </nav>
        )}
        {splitMode && (
          <section data-testid="split" className="grid min-h-0 flex-1 grid-cols-2 grid-rows-[1fr_auto] gap-4">
            <div className="flex min-h-0 flex-col gap-2 rounded-2xl bg-white p-3 ring-1 ring-slate-200">
              <div className="flex items-baseline justify-between"><h2 className="text-lg font-bold">{t.mainBill}</h2><span className="font-semibold">{gel(total)}</span></div>
              <p className="text-sm text-slate-500">{t.splitHint}</p>
              <div className="grid min-h-0 flex-1 auto-rows-min gap-2 overflow-y-auto">
                {(items ?? []).filter((i) => i.status === "active").map((i) => (
                  <form key={i.id} action={splitItem.bind(null, order.id, i.id, true)}>
                    <button className="flex w-full items-center justify-between gap-2 rounded-xl bg-sky-600 px-4 py-3 text-left font-bold text-white shadow active:scale-95">
                      <span>{i.quantity} × {nameOf(byProduct, i.product_id, i.name)}</span><span className="text-2xl">→</span>
                    </button>
                  </form>
                ))}
              </div>
            </div>
            <div className="flex min-h-0 flex-col gap-2 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">
              <div className="flex items-baseline justify-between"><h2 className="text-lg font-bold">{t.separateBill}{bill && ` #${bill.order_no}`}</h2><span data-testid="split-total" className="font-semibold">{gel(Number(billTotals?.total ?? 0))}</span></div>
              <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto">
                {(billItems ?? []).map((i) => <li key={i.id}>{i.quantity} × {nameOf(byProduct, i.product_id, i.name)}</li>)}
              </ul>
              {bill && <>
                <Link href={`/pos/${bill.id}`} className="rounded-xl bg-green-700 px-4 py-4 text-center text-lg font-bold text-white shadow">{t.payThisBill} →</Link>
                <form action={mergeOrder.bind(null, bill.id)}>
                  <input type="hidden" name="into" value={order.id} />
                  <button className={`${smallBtn} w-full py-2`}>↩ {t.undoSplit}</button>
                </form>
              </>}
            </div>
            <Link href={`/pos/${order.id}`} className={`${smallBtn} col-span-2 py-3 text-center text-base`}>✓ {t.done}</Link>
          </section>
        )}
        {open && !splitMode && shownCat && subCats.length === 0 && (
          <section className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="grid flex-1 auto-rows-[minmax(min-content,1fr)] grid-cols-3 gap-3 overflow-y-auto xl:grid-cols-4">
              {(products ?? []).filter((p) => p.category_id === shownCat.id).map((p) => (
                <form key={p.id} action={addItem.bind(null, order.id, p.id, shownCat.id)} className="min-h-20">
                  <button className={`${color(catIndex)} flex h-full w-full flex-col items-center justify-center rounded-2xl p-2 text-center text-base font-bold leading-tight text-white shadow [overflow-wrap:anywhere] active:scale-95 2xl:text-lg`}>
                    {tr(p, locale)}<span className="mt-1 text-sm font-normal opacity-90">{gel(p.price)}</span>
                  </button>
                </form>
              ))}
            </div>
          </section>
        )}
      </div>

      <aside className="flex min-h-0 flex-col gap-3 rounded-xl bg-white p-4 ring-1 ring-slate-200">
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
        <ul className="divide-y divide-slate-100">
          {(items ?? []).length === 0 && <li className="py-2 text-slate-500">{t.noItems}</li>}
          {(items ?? []).map((i) => {
            const mods = i.order_item_modifiers ?? [];
            const each = Number(i.unit_price) + mods.filter((m) => m.status === "active").reduce((s, m) => s + Number(m.price), 0);
            const category = product(i)?.category_id;
            const choices = (modifiers ?? []).filter((m) => m.category_id === category && !mods.some((x) => x.status === "active" && x.name === m.name));
            return (
            <li key={i.id} className="space-y-1 py-2">
              <div className={`flex justify-between gap-2 ${i.status === "void" ? "text-slate-400 line-through" : ""}`}>
                <span>{i.quantity} × {nameOf(byProduct, i.product_id, i.name)}</span><span>{gel(each * i.quantity)}</span>
              </div>
              {i.status === "active" && i.kitchen_status && (
                <div className="flex items-center gap-2 text-xs">
                  <span data-testid="kitchen-status" className={`rounded px-2 py-0.5 ${i.kitchen_status === "ready" ? "bg-green-100 font-bold text-green-800" : "bg-slate-100 text-slate-600"}`}>
                    {kName[i.kitchen_status]}
                  </span>
                  {i.kitchen_status === "ready" && (
                    <form action={setKitchenStatus.bind(null, i.id, "served", `/pos/${order.id}`)}>
                      <button className={`${smallBtn} min-h-8`}>{t.markServed}</button>
                    </form>
                  )}
                </div>
              )}
              {mods.map((m) => (
                <div key={m.id} className="pl-4 text-sm">
                  <div className={`flex justify-between ${m.status === "void" ? "text-slate-400 line-through" : "text-slate-600"}`}>
                    <span>+ {nameOf(byModifier, m.modifier_id, m.name)}</span><span>{gel(m.price)}</span>
                  </div>
                  {m.status === "void" && <p className="text-xs text-slate-500">{t.voided}: {m.void_reason}</p>}
                  {open && i.status === "active" && m.status === "active" && can("orders.void") && (
                    <form action={voidModifier.bind(null, order.id)} className="mt-1 flex gap-2">
                      <input type="hidden" name="id" value={m.id} />
                      <input name="reason" required maxLength={200} placeholder={t.reason} className={`${input} min-h-8 flex-1 text-sm`} />
                      <button className={`${smallBtn} min-h-8`}>{t.void}</button>
                    </form>
                  )}
                </div>
              ))}
              {i.status === "void" && <p className="text-xs text-slate-500">{t.voided}: {i.void_reason}</p>}
              {open && i.status === "active" && (
                <details className="pl-4">
                  <summary className="w-fit cursor-pointer rounded px-2 text-lg leading-none text-slate-500 hover:bg-slate-100" aria-label={t.more}>⋯</summary>
                  <div className="mt-1 space-y-2">
              {open && i.status === "active" && !i.kitchen_status && choices.length > 0 && (
                <form action={addModifier.bind(null, order.id)} className="flex gap-2 pl-4">
                  <input type="hidden" name="item_id" value={i.id} />
                  <select name="modifier_id" className={`${input} min-h-8 flex-1 text-sm`} aria-label={t.extras}>
                    {choices.map((m) => <option key={m.id} value={m.id}>{tr(m, locale)} +{gel(m.price)}</option>)}
                  </select>
                  <button className={`${smallBtn} min-h-8`}>{t.addExtra}</button>
                </form>
              )}
              {canSplit && i.status === "active" && (
                <form action={splitItem.bind(null, order.id, i.id, false)}>
                  <button className={`${smallBtn} min-h-8`}>{t.splitOne}</button>
                </form>
              )}
              {open && i.status === "active" && can("orders.void") && (
                <form action={voidItem.bind(null, order.id)} className="flex gap-2">
                  <input type="hidden" name="item_id" value={i.id} />
                  <input name="reason" required maxLength={200} placeholder={t.reason} className={`${input} min-h-9 flex-1 text-sm`} />
                  <button className={`${smallBtn} min-h-9`}>{t.void}</button>
                </form>
              )}
                  </div>
                </details>
              )}
            </li>
            );
          })}
        </ul>

        <details data-testid="more" className="rounded-lg bg-slate-50 p-2 text-sm">
          <summary className="cursor-pointer py-1 font-semibold text-slate-600">{t.more}</summary>
          <div className="mt-2 space-y-3">
        {open && can("orders.transfer") && freeTables.length > 0 && (
          <form action={moveOrder.bind(null, order.id)} className="flex flex-wrap gap-2">
            <select name="table_id" required className={input} aria-label={t.moveTo}>
              {freeTables.map((x) => (
                <option key={x.id} value={x.id}>{(x.dining_areas as unknown as { name: string }).name} · {x.name}</option>
              ))}
            </select>
            <button className={smallBtn}>{t.moveTo}</button>
          </form>
        )}
        {open && can("orders.transfer") && table && mergeTargets.length > 0 && (
          <form action={mergeOrder.bind(null, order.id)} className="flex flex-wrap gap-2">
            <select name="into" required className={input} aria-label={t.joinWith}>
              {mergeTargets.map((o) => <option key={o.id} value={o.id}>#{o.order_no} · {tableOf(o)}</option>)}
            </select>
            <button className={smallBtn}>{t.joinWith}</button>
          </form>
        )}
        {(order.split_from || bills.length > 0) && (
          <div data-testid="bills" className="flex flex-wrap gap-2 text-sm">
            {order.split_from && <Link href={`/pos/${order.split_from}`} className={`${smallBtn} py-2`}>← {t.mainBill}</Link>}
            {bills.map((b) => <Link key={b.id} href={`/pos/${b.id}`} className={`${smallBtn} bg-amber-50 py-2`}>{t.separateBill} #{b.order_no}</Link>)}
          </div>
        )}
        {open && can("orders.discount") && (discount ? (
          <form action={removeDiscount.bind(null, order.id)} className="flex gap-2">
            <input name="reason" required maxLength={200} placeholder={t.reason} className={`${input} min-h-9 flex-1 text-sm`} />
            <button className={`${smallBtn} min-h-9`}>{t.removeDiscount}</button>
          </form>
        ) : (
          <form action={setDiscount.bind(null, order.id)} className="flex flex-wrap gap-2">
            <select name="kind" className={`${input} min-h-9`} aria-label={t.discount}>
              <option value="percent">%</option>
              <option value="amount">₾</option>
            </select>
            <input name="value" required inputMode="decimal" placeholder={t.discount} className={`${input} min-h-9 w-24`} />
            <input name="reason" required maxLength={200} placeholder={t.reason} className={`${input} min-h-9 flex-1 text-sm`} />
            <button className={`${smallBtn} min-h-9`}>{t.applyDiscount}</button>
          </form>
        ))}

        {(payments ?? []).length > 0 && (
          <ul className="space-y-2 border-t border-slate-200 pt-3 text-sm">
            {(payments ?? []).map((p) => (
              <li key={p.id} className="space-y-1">
                <div className={`flex justify-between ${p.status === "void" ? "text-slate-400 line-through" : ""}`}>
                  <span>{p.method === "cash" ? t.cash : t.card}</span><span>{gel(p.amount)}</span>
                </div>
                {p.status === "void" && <p className="text-xs text-slate-500">{t.voided}: {p.void_reason}</p>}
                {p.status === "completed" && order.status !== "void" && can("payments.refund") && (
                  <form action={voidPayment.bind(null, order.id)} className="flex gap-2">
                    <input type="hidden" name="payment_id" value={p.id} />
                    <input name="reason" required maxLength={200} placeholder={t.reason} className={`${input} min-h-9 flex-1`} />
                    <button className={`${smallBtn} min-h-9`}>{t.void}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}

          </div>
        </details>
        </div>
        {canSplit && !splitMode && (items ?? []).some((i) => i.status === "active") && (
          <Link href={`/pos/${order.id}?split=1`} className="rounded-xl bg-sky-600 px-4 py-3 text-center text-lg font-bold text-white shadow">✂ {t.splitBill}</Link>
        )}
        {open && unsent && (
          <form action={sendToKitchen.bind(null, order.id)}>
            <button className="w-full rounded-xl bg-amber-500 px-4 py-4 text-lg font-bold text-white shadow">{t.sendToKitchen}</button>
          </form>
        )}

        <dl className="space-y-1 border-t border-slate-200 pt-3">
          {discount && <>
            <div className="flex justify-between text-slate-600"><dt>{t.subtotal}</dt><dd>{gel(totals?.subtotal ?? 0)}</dd></div>
            <div className="flex justify-between text-green-700">
              <dt>{t.discount} {discount.kind === "percent" ? `${Number(discount.value)}%` : ""} · {discount.reason}</dt>
              <dd data-testid="discount">−{gel(totals?.discount ?? 0)}</dd>
            </div>
          </>}
          <div className="flex justify-between text-lg font-semibold"><dt>{t.total}</dt><dd data-testid="total">{gel(total)}</dd></div>
          <div className="flex justify-between text-slate-600"><dt>{t.paid}</dt><dd>{gel(paid)}</dd></div>
          <div className="flex justify-between font-semibold"><dt>{t.due}</dt><dd data-testid="due">{gel(due)}</dd></div>
        </dl>

        {open && paid === 0 && (can("orders.void") || !(items ?? []).some((i) => i.status === "active")) && (
          // Two steps (open, then type a reason) so one stray tap can't cancel a table's order.
          <details data-testid="cancel-order" className="rounded-xl border border-red-200 text-red-700">
            <summary className="cursor-pointer list-none px-4 py-3 text-center font-bold">✕ {t.voidOrder}</summary>
            <form action={voidOrder.bind(null, order.id)} className="flex gap-2 px-3 pb-3">
              <input name="reason" required maxLength={200} placeholder={t.reason} className={`${input} min-h-9 flex-1 text-sm text-slate-900`} />
              <button className={`${smallBtn} min-h-9 border-red-300 text-red-700`}>{t.voidOrder}</button>
            </form>
          </details>
        )}
        {open && due > 0 && can("payments.take") && (
          <PayBox key={`${due}${error ?? ""}`} action={pay.bind(null, order.id)} due={due} t={{ amount: t.amount, cash: t.cash, card: t.card }} />
        )}

      </aside>
    </div>
  );
}
