import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { openOrder } from "./actions";
import { gel } from "@/lib/money";

export default async function PosPage({ searchParams }: PageProps<"/pos">) {
  await requirePermission("orders.create");
  const [t, supabase, { error }] = await Promise.all([getDict(), createClient(), searchParams]);
  const [{ data: areas }, { data: tables }, { data: busy }, { data: orders }, { data: totals }] = await Promise.all([
    supabase.from("dining_areas").select("id, name").eq("is_active", true).order("sort_order").order("name"),
    supabase.from("restaurant_tables").select("id, area_id, name, seats").eq("is_active", true).order("name"),
    supabase.rpc("busy_tables"),
    supabase.from("orders").select("id, order_no, table_id").eq("status", "open").order("created_at"),
    supabase.from("order_totals").select("order_id, total"),
  ]);
  const busySet = new Set((busy ?? []) as string[]);
  const myOrder = new Map((orders ?? []).map((o) => [o.table_id, o.id]));
  const total = new Map((totals ?? []).map((x) => [x.order_id, x.total]));
  const tableName = new Map((tables ?? []).map((x) => [x.id, x.name]));
  const tile = "flex h-24 flex-col items-center justify-center rounded-xl text-lg font-semibold ring-1";

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t.pos}</h1>
        <form action={openOrder}>
          <button className="rounded-lg bg-slate-900 px-5 font-semibold text-white">{t.takeaway}</button>
        </form>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {(orders ?? []).length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">{t.openOrders}</h2>
          <div className="flex flex-wrap gap-2">
            {(orders ?? []).map((o) => (
              <Link key={o.id} href={`/pos/${o.id}`} className="rounded-lg bg-amber-100 px-4 py-3 font-medium ring-1 ring-amber-300">
                #{o.order_no} · {o.table_id ? tableName.get(o.table_id) : t.takeaway} · {gel(total.get(o.id) ?? 0)}
              </Link>
            ))}
          </div>
        </section>
      )}

      {(areas ?? []).map((a) => (
        <section key={a.id}>
          <h2 className="mb-2 font-semibold">{a.name}</h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {(tables ?? []).filter((x) => x.area_id === a.id).map((x) => {
              const mine = myOrder.get(x.id);
              if (mine) return (
                <Link key={x.id} href={`/pos/${mine}`} className={`${tile} bg-amber-100 ring-amber-300`}>
                  {x.name}<span className="text-sm font-normal">{gel(total.get(mine) ?? 0)}</span>
                </Link>
              );
              if (busySet.has(x.id)) return (
                <div key={x.id} className={`${tile} bg-slate-100 text-slate-400 ring-slate-200`}>
                  {x.name}<span className="text-sm font-normal">{t.busy}</span>
                </div>
              );
              return (
                <form key={x.id} action={openOrder}>
                  <input type="hidden" name="table_id" value={x.id} />
                  <button className={`${tile} w-full bg-white ring-slate-200 hover:bg-green-50`}>
                    {x.name}<span className="text-sm font-normal text-slate-500">{x.seats} {t.seats}</span>
                  </button>
                </form>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
