import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { moveTable, saveArea, saveTable } from "./actions";
import { FloorEditor } from "./floor-editor";
import { SaveForm } from "../save-form";

const input = "rounded-lg border border-slate-300 bg-white px-3";
const row = "flex flex-wrap items-center gap-2";

export default async function TablesPage() {
  await requirePermission("tables.manage");
  const [t, supabase] = await Promise.all([getDict(), createClient()]);
  const [{ data: areas }, { data: tables }] = await Promise.all([
    supabase.from("dining_areas").select("id, name, sort_order, is_active").order("sort_order").order("name"),
    supabase.from("restaurant_tables").select("id, area_id, name, seats, is_active, shape, pos_x, pos_y").order("name"),
  ]);
  const list = areas ?? [];

  // Uncontrolled inputs carry key={saved value}: React resets forms after submit, so remount to show what was saved.
  const activeBox = (on: boolean) => (
    <label className="flex items-center gap-2 text-sm">
      <input key={String(on)} type="checkbox" name="is_active" defaultChecked={on} className="size-5" /> {t.active}
    </label>
  );
  const shapeSelect = (value = "square") => (
    <select key={value} name="shape" defaultValue={value} className={input} aria-label={t.shape}>
      <option value="square">{t.square}</option>
      <option value="round">{t.round}</option>
    </select>
  );
  const areaSelect = (value?: string) => (
    <select key={value} name="area_id" defaultValue={value} required className={input} aria-label={t.area}>
      {list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
  );

  return (
    <div className="max-w-5xl space-y-6">
      <h1 className="text-2xl font-semibold">{t.tables}</h1>

      <section className="space-y-3 rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <h2 className="font-semibold">{t.areas}</h2>
        {list.map((a) => (
          <SaveForm key={a.id} action={saveArea} label={t.save} saved={t.saved} className={row}>
            <input type="hidden" name="id" value={a.id} />
            <input key={a.name} name="name" defaultValue={a.name} required maxLength={80} className={input} aria-label={t.itemName} />
            <input key={a.sort_order} name="sort_order" type="number" step="1" defaultValue={a.sort_order} className={`${input} w-20`} aria-label={t.order} />
            {activeBox(a.is_active)}
          </SaveForm>
        ))}
        <SaveForm action={saveArea} label={t.addArea} saved={t.saved} className={`${row} border-t border-slate-100 pt-3`}>
          <input name="name" required maxLength={80} placeholder={t.itemName} className={input} />
          <input name="sort_order" type="number" step="1" placeholder={t.order} className={`${input} w-20`} />
        </SaveForm>
      </section>

      {list.length === 0 ? <p className="text-slate-600">{t.noAreas}</p> : (
        <section className="space-y-3 rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-semibold">{t.addTable}</h2>
          <SaveForm action={saveTable} label={t.addTable} saved={t.saved} className={row}>
            {areaSelect()}
            <input name="name" required maxLength={40} placeholder={t.tableName} className={input} />
            <input name="seats" type="number" min={1} max={100} placeholder={t.seats} className={`${input} w-24`} />
            {shapeSelect()}
          </SaveForm>
        </section>
      )}

      {list.map((a) => (
        <section key={a.id} className="space-y-2 rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className={`font-semibold ${a.is_active ? "" : "text-slate-400"}`}>{a.name}</h2>
          <FloorEditor key={(tables ?? []).filter((x) => x.area_id === a.id && x.is_active).map((x) => x.id + x.shape + x.name).join()}
            tables={(tables ?? []).filter((x) => x.area_id === a.id && x.is_active)} move={moveTable} hint={t.dragHint} />
          {(tables ?? []).filter((x) => x.area_id === a.id).map((x) => (
            <SaveForm key={x.id} action={saveTable} label={t.save} saved={t.saved} className={`${row} border-t border-slate-100 pt-2`}>
              <input type="hidden" name="id" value={x.id} />
              <input key={x.name} name="name" defaultValue={x.name} required maxLength={40} className={input} aria-label={t.tableName} />
              <input key={x.seats} name="seats" type="number" min={1} max={100} defaultValue={x.seats} className={`${input} w-24`} aria-label={t.seats} />
              {shapeSelect(x.shape)}
              {areaSelect(x.area_id)}
              {activeBox(x.is_active)}
            </SaveForm>
          ))}
        </section>
      ))}
    </div>
  );
}
