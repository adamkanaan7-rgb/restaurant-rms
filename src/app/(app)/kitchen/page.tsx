import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { setKitchenStatus } from "./actions";
import { AutoRefresh } from "./auto-refresh";

type Item = {
  item_id: string; order_id: string; order_no: number; table_name: string | null; station_id: string;
  name: string; quantity: number; extras: string | null; kitchen_status: string; item_status: string; sent_at: string; waiting_minutes: number;
};

const NEXT: Record<string, string> = { new: "preparing", preparing: "ready", ready: "served" };
const COLOR: Record<string, string> = { new: "bg-amber-100 ring-amber-300", preparing: "bg-sky-100 ring-sky-300", ready: "bg-green-100 ring-green-400" };

export default async function KitchenPage({ searchParams }: PageProps<"/kitchen">) {
  await requirePermission("kitchen.view");
  const [t, supabase, { station, error }] = await Promise.all([getDict(), createClient(), searchParams]);
  const [{ data: stations }, { data: queue }] = await Promise.all([
    supabase.from("kitchen_stations").select("id, name").eq("is_active", true).order("name"),
    supabase.rpc("kitchen_queue"),
  ]);
  const items = ((queue ?? []) as Item[]).filter((i) => !station || i.station_id === station);
  const back = station ? `/kitchen?station=${station}` : "/kitchen";
  const label: Record<string, string> = { preparing: t.startCooking, ready: t.markReady, served: t.markServed };
  const statusName: Record<string, string> = { new: t.kNew, preparing: t.kPreparing, ready: t.kReady };

  // One ticket per order, oldest first.
  const tickets = new Map<string, Item[]>();
  for (const i of items) tickets.set(i.order_id, [...(tickets.get(i.order_id) ?? []), i]);

  return (
    <div className="space-y-4">
      <AutoRefresh />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-4 text-2xl font-semibold">{t.kitchen}</h1>
        {[{ id: "", name: t.allStations }, ...(stations ?? [])].map((s) => (
          <Link key={s.id} href={s.id ? `/kitchen?station=${s.id}` : "/kitchen"}
            className={`rounded-lg px-4 py-2 font-medium ring-1 ring-slate-300 ${(station ?? "") === s.id ? "bg-slate-900 text-white" : "bg-white"}`}>
            {s.name}
          </Link>
        ))}
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {tickets.size === 0 && <p className="text-slate-500">{t.kitchenEmpty}</p>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {[...tickets.values()].map((list) => {
          const first = list[0];
          const mins = first.waiting_minutes; // computed by the database clock, same for every screen
          return (
            <section key={first.order_id} data-testid="ticket" className="space-y-2 rounded-xl bg-white p-3 ring-1 ring-slate-200">
              <header className="flex items-baseline justify-between">
                <h2 className="text-lg font-bold">#{first.order_no} · {first.table_name ?? t.takeaway}</h2>
                <span className={`text-sm ${mins >= 15 ? "font-bold text-red-700" : "text-slate-500"}`}>{mins} {t.minAgo}</span>
              </header>
              {list.map((i) => i.item_status === "void" ? (
                <div key={i.item_id} className="rounded-lg bg-red-50 p-2 text-red-800 line-through ring-1 ring-red-300">
                  {i.quantity} × {i.name} <span className="font-bold no-underline">{t.cancelled}</span>
                </div>
              ) : (
                <form key={i.item_id} action={setKitchenStatus.bind(null, i.item_id, NEXT[i.kitchen_status], back)}
                  className={`flex items-center justify-between gap-2 rounded-lg p-2 ring-1 ${COLOR[i.kitchen_status]}`}>
                  <div>
                    <div className="text-lg font-semibold">{i.quantity} × {i.name}</div>
                    {i.extras && <div className="text-sm">+ {i.extras}</div>}
                    <div className="text-xs text-slate-600">{statusName[i.kitchen_status]}</div>
                  </div>
                  <button className="min-w-24 rounded-lg bg-slate-900 px-3 font-semibold text-white">{label[NEXT[i.kitchen_status]]}</button>
                </form>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
