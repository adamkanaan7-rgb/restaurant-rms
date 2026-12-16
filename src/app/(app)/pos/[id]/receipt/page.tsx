import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { gel } from "@/lib/money";
import { PrintButton } from "./print-button";

// 80 mm receipt printers print the browser page; the rest of the app is hidden while printing.
// Not a fiscal receipt: see docs/fiscal-georgia.md.
export default async function ReceiptPage({ params }: PageProps<"/pos/[id]/receipt">) {
  await requirePermission("orders.create");
  const [t, supabase, { id }] = await Promise.all([getDict(), createClient(), params]);
  const [{ data: order }, { data: items }, { data: payments }, { data: totals }, { data: settings }] = await Promise.all([
    supabase.from("orders").select("order_no, created_at, closed_at, restaurant_tables(name)").eq("id", id).maybeSingle(),
    supabase.from("order_items").select("id, name, unit_price, quantity, order_item_modifiers(id, name, price, status)").eq("order_id", id).eq("status", "active").order("created_at"),
    supabase.from("payments").select("id, method, amount").eq("order_id", id).eq("status", "completed").order("created_at"),
    supabase.from("order_totals").select("total, paid, subtotal, discount").eq("order_id", id).maybeSingle(),
    supabase.from("restaurant_settings").select("name").single(),
  ]);
  if (!order) notFound();
  const table = (order.restaurant_tables as unknown as { name: string } | null)?.name;
  const when = new Date(order.closed_at ?? order.created_at).toLocaleString("en-GB", { timeZone: "Asia/Tbilisi", dateStyle: "short", timeStyle: "short" });
  const line = "flex justify-between gap-2";

  return (
    <div className="space-y-4">
      <div className="flex gap-2 print:hidden">
        <Link href="/pos" className="rounded-lg border border-slate-300 px-4 py-2 font-medium">← {t.back}</Link>
        <PrintButton label={t.print} />
      </div>
      <div data-testid="receipt" className="receipt mx-auto w-[72mm] bg-white p-3 font-mono text-[12px] leading-snug text-black ring-1 ring-slate-200 print:ring-0">
        <div className="text-center text-base font-bold">{settings?.name}</div>
        <div className="text-center">#{order.order_no}{table && ` · ${table}`} · {when}</div>
        <hr className="my-2 border-dashed border-black" />
        {(items ?? []).map((i) => (
          <div key={i.id}>
            <div className={line}><span>{i.quantity} × {i.name}</span><span>{gel(Number(i.unit_price) * i.quantity)}</span></div>
            {i.order_item_modifiers.filter((m) => m.status === "active").map((m) => (
              <div key={m.id} className={`${line} pl-3`}><span>+ {m.name}</span><span>{gel(Number(m.price) * i.quantity)}</span></div>
            ))}
          </div>
        ))}
        <hr className="my-2 border-dashed border-black" />
        {Number(totals?.discount ?? 0) > 0 && (
          <>
            <div className={line}><span>{t.subtotal}</span><span>{gel(totals!.subtotal)}</span></div>
            <div className={line}><span>{t.discount}</span><span>-{gel(totals!.discount)}</span></div>
          </>
        )}
        <div className={`${line} text-base font-bold`}><span>{t.total}</span><span>{gel(totals?.total ?? 0)}</span></div>
        {(payments ?? []).map((p) => (
          <div key={p.id} className={line}><span>{p.method === "cash" ? t.cash : t.card}</span><span>{gel(p.amount)}</span></div>
        ))}
        <hr className="my-2 border-dashed border-black" />
        <div className="text-center">{t.notFiscal}</div>
        <div className="text-center">{t.thankYou}</div>
      </div>
    </div>
  );
}
