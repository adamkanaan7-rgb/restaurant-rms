import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { openOrder } from "./actions";
import { gel } from "@/lib/money";
import { tableSpot } from "@/lib/floor";

export default async function PosPage({ searchParams }: PageProps<"/pos">) {
  await requirePermission("orders.create");
  const [t, supabase, { error, area }] = await Promise.all([getDict(), createClient(), searchParams]);
  const [{ data: areas }, { data: tables }, { data: busy }, { data: orders }, { data: totals }] = await Promise.all([
    supabase.from("dining_areas").select("id, name").eq("is_active", true).order("sort_order").order("name"),
    supabase.from("restaurant_tables").select("id, area_id, name, seats, shape, pos_x, pos_y").eq("is_active", true).order("name"),
    supabase.rpc("busy_tables"),
    supabase.from("orders").select("id, order_no, table_id, split_from").eq("status", "open").order("created_at"),
    supabase.from("order_totals").select("order_id, total"),
  ]);
  const busySet = new Set((busy ?? []) as string[]);
  const myOrder = new Map((orders ?? []).map((o) => [o.table_id, o.id]));
  const total = new Map((totals ?? []).map((x) => [x.order_id, x.total]));
  const tableName = new Map((tables ?? []).map((x) => [x.id, x.name]));
  const areaList = areas ?? [];
  const shown = areaList.find((a) => a.id === area) ?? areaList[0];
  // Same size and spot as on the Tables page floor plan editor.
  const spot = "absolute aspect-square w-[12%]";
  const tile = "flex flex-col items-center justify-center text-sm font-semibold shadow ring-2 sm:text-lg";

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-7rem)]">
      {/* One row: room tabs + takeaway, so the whole room fits a laptop screen without scrolling. */}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="sr-only">{t.pos}</h1>
        {areaList.length > 1 && (
          <nav className="flex flex-wrap gap-2" aria-label={t.areas}>
            {areaList.map((a) => (
              <Link key={a.id} href={`/pos?area=${a.id}`}
                className={`rounded-xl px-5 py-3 text-lg font-bold ring-1 ring-slate-300 ${a.id === shown?.id ? "bg-slate-900 text-white" : "bg-white"}`}>
                {a.name}
              </Link>
            ))}
          </nav>
        )}
        <form action={openOrder} className="ml-auto">
          <button className="rounded-xl bg-slate-900 px-5 py-3 text-lg font-bold text-white">{t.takeaway}</button>
        </form>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {(orders ?? []).length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap" aria-label={t.openOrders}>
          <span className="text-sm font-semibold text-slate-600">{t.openOrders}:</span>
          {(orders ?? []).map((o) => (
            <Link key={o.id} href={`/pos/${o.id}`} className="rounded-lg bg-amber-100 px-3 py-2 font-medium ring-1 ring-amber-300">
              #{o.order_no} · {o.table_id ? tableName.get(o.table_id) : o.split_from ? t.separateBill : t.takeaway} · {gel(total.get(o.id) ?? 0)}
            </Link>
          ))}
        </div>
      )}

      {shown && (
        <div className="min-h-0 flex-1">
        <div data-testid="floor" className="relative mx-auto aspect-[16/10] w-full rounded-xl bg-slate-100 ring-1 ring-slate-300 lg:h-full lg:w-auto lg:max-w-full">
          {(tables ?? []).filter((x) => x.area_id === shown.id).map((x, i) => {
            const { x: left, y: top } = tableSpot(x, i);
            const mine = myOrder.get(x.id);
            const look = `${tile} ${x.shape === "round" ? "rounded-full" : "rounded-xl"}`;
            const style = { left: `${left}%`, top: `${top}%` };
            if (mine) return (
              <Link key={x.id} href={`/pos/${mine}`} style={style} className={`${spot} ${look} bg-amber-200 ring-amber-500`}>
                {x.name}<span className="text-xs font-normal sm:text-sm">{gel(total.get(mine) ?? 0)}</span>
              </Link>
            );
            if (busySet.has(x.id)) return (
              <div key={x.id} style={style} className={`${spot} ${look} bg-slate-200 text-slate-400 ring-slate-300`}>
                {x.name}<span className="text-xs font-normal sm:text-sm">{t.busy}</span>
              </div>
            );
            return (
              <form key={x.id} action={openOrder} style={style} className={spot}>
                <input type="hidden" name="table_id" value={x.id} />
                <button className={`h-full w-full ${look} bg-white ring-green-500 hover:bg-green-50`}>
                  {x.name}<span className="text-xs font-normal text-slate-500 sm:text-sm">{x.seats} {t.seats}</span>
                </button>
              </form>
            );
          })}
        </div>
        </div>
      )}
    </div>
  );
}
