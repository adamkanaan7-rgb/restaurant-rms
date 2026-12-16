import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { setKitchenStatus } from "../../kitchen/actions";
import { addItem, addModifier, mergeOrder, moveOrder, splitItem, sendToKitchen, pay, removeDiscount, setDiscount, voidItem, voidModifier, voidOrder, voidPayment } from "../actions";
import { gel } from "@/lib/money";

const input = "rounded-lg border border-slate-300 bg-white px-3";
const smallBtn = "rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-100";

export default async function OrderPage({ params, searchParams }: PageProps<"/pos/[id]">) {
  const me = await requirePermission("orders.create");
  const [t, supabase, { id }, { error, cat }] = await Promise.all([getDict(), createClient(), params, searchParams]);
  const [{ data: order }, { data: items }, { data: payments }, { data: totals }, { data: cats }, { data: products }, { data: discount }, { data: tables }, { data: busy }, { data: modifiers }, { data: others }] = await Promise.all([
    supabase.from("orders").select("id, order_no, status, table_id, split_from, restaurant_tables(name)").eq("id", id).maybeSingle(),
    supabase.from("order_items").select("id, name, unit_price, quantity, status, void_reason, kitchen_status, products(category_id, station_id), order_item_modifiers(id, name, price, status, void_reason)").eq("order_id", id).order("created_at"),
    supabase.from("payments").select("id, method, amount, status, void_reason").eq("order_id", id).order("created_at"),
    supabase.from("order_totals").select("total, paid, subtotal, discount").eq("order_id", id).maybeSingle(),
    supabase.from("menu_categories").select("id, name").eq("is_active", true).order("sort_order").order("name"),
    supabase.from("products").select("id, category_id, name, price").eq("is_active", true).order("name"),
    supabase.from("order_discounts").select("kind, value, reason").eq("order_id", id).eq("status", "active").maybeSingle(),
    supabase.from("restaurant_tables").select("id, name, dining_areas!inner(name, is_active)").eq("is_active", true).eq("dining_areas.is_active", true).order("name"),
    supabase.rpc("busy_tables"),
    supabase.from("modifiers").select("id, category_id, name, price").eq("is_active", true).order("name"),
    supabase.from("orders").select("id, order_no, split_from, restaurant_tables(name)").eq("status", "open").neq("id", id).order("order_no"),
  ]);
  if (!order) notFound();

  const open = order.status === "open";
  const shownCat = (cats ?? []).find((c) => c.id === cat) ?? (cats ?? [])[0];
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
  const kName: Record<string, string> = { new: t.kNew, preparing: t.kPreparing, ready: t.kReady, served: t.kServed };

  return (
    <div className="grid max-w-6xl gap-6 lg:grid-cols-[1fr_24rem]">
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Link href="/pos" className={smallBtn}>← {t.back}</Link>
          <h1 className="text-2xl font-semibold">#{order.order_no} · {table ?? (order.split_from ? t.separateBill : t.takeaway)}</h1>
          {!open && <span className="rounded bg-slate-200 px-2 py-1 text-sm">{order.status === "closed" ? t.closed : t.voided}</span>}
          {order.status !== "void" && <Link href={`/pos/${order.id}/receipt`} className={`${smallBtn} ml-auto py-2`}>{t.printReceipt}</Link>}
        </div>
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
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {open && shownCat && (
          <section className="space-y-3">
            {/* One category at a time: big tabs, then big product buttons. */}
            <nav className="flex flex-wrap gap-2" aria-label={t.categories}>
              {(cats ?? []).map((c) => (
                <Link key={c.id} href={`/pos/${order.id}?cat=${c.id}`} aria-current={c.id === shownCat.id ? "page" : undefined}
                  className={`rounded-lg px-4 py-3 font-semibold ring-1 ring-slate-300 ${c.id === shownCat.id ? "bg-slate-900 text-white" : "bg-white"}`}>
                  {c.name}
                </Link>
              ))}
            </nav>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {(products ?? []).filter((p) => p.category_id === shownCat.id).map((p) => (
                <form key={p.id} action={addItem.bind(null, order.id, p.id, shownCat.id)}>
                  <button className="flex h-24 w-full flex-col items-center justify-center rounded-xl bg-white p-2 text-center text-lg font-semibold ring-1 ring-slate-200 hover:bg-green-50 active:bg-green-100">
                    {p.name}<span className="text-sm font-normal text-slate-500">{gel(p.price)}</span>
                  </button>
                </form>
              ))}
            </div>
          </section>
        )}
      </div>

      <aside className="space-y-4 rounded-xl bg-white p-4 ring-1 ring-slate-200 lg:sticky lg:top-4 lg:self-start">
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
                <span>{i.quantity} × {i.name}</span><span>{gel(each * i.quantity)}</span>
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
                    <span>+ {m.name}</span><span>{gel(m.price)}</span>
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
              {open && i.status === "active" && !i.kitchen_status && choices.length > 0 && (
                <form action={addModifier.bind(null, order.id)} className="flex gap-2 pl-4">
                  <input type="hidden" name="item_id" value={i.id} />
                  <select name="modifier_id" className={`${input} min-h-8 flex-1 text-sm`} aria-label={t.extras}>
                    {choices.map((m) => <option key={m.id} value={m.id}>{m.name} +{gel(m.price)}</option>)}
                  </select>
                  <button className={`${smallBtn} min-h-8`}>{t.addExtra}</button>
                </form>
              )}
              {i.status === "void" && <p className="text-xs text-slate-500">{t.voided}: {i.void_reason}</p>}
              {canSplit && i.status === "active" && (
                <form action={splitItem.bind(null, order.id, i.id)}>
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
            </li>
            );
          })}
        </ul>

        {open && unsent && (
          <form action={sendToKitchen.bind(null, order.id)}>
            <button className="w-full rounded-lg bg-amber-500 px-4 font-semibold text-white">{t.sendToKitchen}</button>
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

        {open && due > 0 && can("payments.take") && (
          <form action={pay.bind(null, order.id)} className="flex flex-wrap gap-2">
            <select name="method" className={input} aria-label={t.method}>
              <option value="cash">{t.cash}</option>
              <option value="card">{t.card}</option>
            </select>
            <input key={due} name="amount" defaultValue={due.toFixed(2)} required inputMode="decimal" className={`${input} w-28`} aria-label={t.amount} />
            <button className="flex-1 rounded-lg bg-green-700 px-4 font-semibold text-white">{t.pay}</button>
          </form>
        )}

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

        {open && paid === 0 && (can("orders.void") || !(items ?? []).some((i) => i.status === "active")) && (
          <form action={voidOrder.bind(null, order.id)} className="flex gap-2 border-t border-slate-200 pt-3">
            <input name="reason" required maxLength={200} placeholder={t.reason} className={`${input} min-h-9 flex-1 text-sm`} />
            <button className={`${smallBtn} min-h-9 text-red-700`}>{t.voidOrder}</button>
          </form>
        )}
      </aside>
    </div>
  );
}
