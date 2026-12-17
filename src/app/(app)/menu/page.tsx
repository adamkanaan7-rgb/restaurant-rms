import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { saveCategory, saveModifier, saveProduct, saveStation } from "./actions";
import { SaveForm } from "../save-form";

const input = "rounded-lg border border-slate-300 bg-white px-3";
const row = "flex flex-wrap items-center gap-2";

export default async function MenuPage() {
  await requirePermission("menu.manage");
  const [t, supabase] = await Promise.all([getDict(), createClient()]);
  const [{ data: categories }, { data: products }, { data: modifiers }, { data: stations }] = await Promise.all([
    supabase.from("menu_categories").select("id, parent_id, name, name_en, name_ru, sort_order, is_active").order("sort_order").order("name"),
    supabase.from("products").select("id, category_id, name, name_en, name_ru, price, is_active, station_id").order("name"),
    supabase.from("modifiers").select("id, category_id, name, name_en, name_ru, price, is_active").order("name"),
    supabase.from("kitchen_stations").select("id, name, is_active").order("name"),
  ]);
  const activeStations = (stations ?? []).filter((s) => s.is_active);
  const cats = categories ?? [];

  // Uncontrolled inputs carry key={saved value}: React resets forms after submit, so remount to show what was saved.
  // English/Russian names; empty = staff see the Georgian name.
  const translations = (max: number, r?: { name_en: string | null; name_ru: string | null }) => (<>
    <input key={`en${r?.name_en}`} name="name_en" defaultValue={r?.name_en ?? ""} maxLength={max} placeholder="English" className={input} aria-label="English" />
    <input key={`ru${r?.name_ru}`} name="name_ru" defaultValue={r?.name_ru ?? ""} maxLength={max} placeholder="Русский" className={input} aria-label="Русский" />
  </>);
  const activeBox = (on: boolean) => (
    <label className="flex items-center gap-2 text-sm">
      <input key={String(on)} type="checkbox" name="is_active" defaultChecked={on} className="size-5" /> {t.active}
    </label>
  );
  const categorySelect = (value?: string) => (
    <select key={value} name="category_id" defaultValue={value} required className={input} aria-label={t.category}>
      {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );

  // "Inside" = parent section, e.g. Whisky inside Alcohol. Empty = top level.
  const parentSelect = (self?: string, value?: string | null) => (
    <select key={value ?? ""} name="parent_id" defaultValue={value ?? ""} className={input} aria-label={t.inside}>
      <option value="">{t.inside}: —</option>
      {cats.filter((c) => c.id !== self).map((c) => <option key={c.id} value={c.id}>{t.inside}: {c.name}</option>)}
    </select>
  );

  // New products default to the first station; "" = not sent to the kitchen.
  const stationSelect = (value?: string | null) => (
    <select key={value ?? "none"} name="station_id" defaultValue={value === undefined ? activeStations[0]?.id ?? "" : value ?? ""} className={input} aria-label={t.station}>
      <option value="">{t.noKitchen}</option>
      {activeStations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
  );

  return (
    <div className="max-w-5xl space-y-6">
      <h1 className="text-2xl font-semibold">{t.menu}</h1>

      <section className="space-y-3 rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <h2 className="font-semibold">{t.stations}</h2>
        {(stations ?? []).map((s) => (
          <SaveForm key={s.id} action={saveStation} label={t.save} saved={t.saved} className={row}>
            <input type="hidden" name="id" value={s.id} />
            <input key={s.name} name="name" defaultValue={s.name} required maxLength={80} className={input} aria-label={t.itemName} />
            {activeBox(s.is_active)}
          </SaveForm>
        ))}
        <SaveForm action={saveStation} label={t.addStation} saved={t.saved} className={`${row} border-t border-slate-100 pt-3`}>
          <input name="name" required maxLength={80} placeholder={t.itemName} className={input} />
        </SaveForm>
      </section>

      <section className="space-y-3 rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <h2 className="font-semibold">{t.categories}</h2>
        {cats.map((c) => (
          <SaveForm key={c.id} action={saveCategory} label={t.save} saved={t.saved} className={row}>
            <input type="hidden" name="id" value={c.id} />
            <input key={c.name} name="name" defaultValue={c.name} required maxLength={80} className={input} aria-label={t.itemName} />
            {translations(80, c)}
            {parentSelect(c.id, c.parent_id)}
            <input key={c.sort_order} name="sort_order" type="number" step="1" defaultValue={c.sort_order} className={`${input} w-20`} aria-label={t.order} />
            {activeBox(c.is_active)}
          </SaveForm>
        ))}
        <SaveForm action={saveCategory} label={t.addCategory} saved={t.saved} className={`${row} border-t border-slate-100 pt-3`}>
          <input name="name" required maxLength={80} placeholder={t.itemName} className={input} />
          {translations(80)}
          {parentSelect()}
          <input name="sort_order" type="number" step="1" placeholder={t.order} className={`${input} w-20`} />
        </SaveForm>
      </section>

      {cats.length === 0 ? <p className="text-slate-600">{t.noCategories}</p> : (
        <section className="space-y-3 rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-semibold">{t.addProduct}</h2>
          <SaveForm action={saveProduct} label={t.addProduct} saved={t.saved} className={row}>
            {categorySelect()}
            <input name="name" required maxLength={120} placeholder={t.itemName} className={input} />
            {translations(120)}
            <input name="price" required inputMode="decimal" placeholder={t.price} className={`${input} w-28`} />
            {stationSelect()}
          </SaveForm>
        </section>
      )}

      {cats.map((c) => (
        <section key={c.id} className="space-y-2 rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className={`font-semibold ${c.is_active ? "" : "text-slate-400"}`}>{c.name}</h2>
          {(products ?? []).filter((p) => p.category_id === c.id).map((p) => (
            <SaveForm key={p.id} action={saveProduct} label={t.save} saved={t.saved} className={`${row} border-t border-slate-100 pt-2`}>
              <input type="hidden" name="id" value={p.id} />
              <input key={p.name} name="name" defaultValue={p.name} required maxLength={120} className={input} aria-label={t.itemName} />
            {translations(120, p)}
              <input key={p.price} name="price" defaultValue={Number(p.price).toFixed(2)} required inputMode="decimal" className={`${input} w-28`} aria-label={t.price} />
              {categorySelect(p.category_id)}
              {stationSelect(p.station_id)}
              {activeBox(p.is_active)}
            </SaveForm>
          ))}
          <h3 className="pt-3 text-sm font-semibold text-slate-600">{t.extras}</h3>
          {(modifiers ?? []).filter((m) => m.category_id === c.id).map((m) => (
            <SaveForm key={m.id} action={saveModifier} label={t.save} saved={t.saved} className={`${row} border-t border-slate-100 pt-2`}>
              <input type="hidden" name="id" value={m.id} />
              <input type="hidden" name="category_id" value={c.id} />
              <input key={m.name} name="name" defaultValue={m.name} required maxLength={80} className={input} aria-label={t.itemName} />
            {translations(80, m)}
              <input key={m.price} name="price" defaultValue={Number(m.price).toFixed(2)} required inputMode="decimal" className={`${input} w-28`} aria-label={t.price} />
              {activeBox(m.is_active)}
            </SaveForm>
          ))}
          <SaveForm action={saveModifier} label={t.addExtra} saved={t.saved} className={`${row} border-t border-slate-100 pt-2`}>
            <input type="hidden" name="category_id" value={c.id} />
            <input name="name" required maxLength={80} placeholder={t.itemName} className={input} />
            {translations(80)}
            <input name="price" required inputMode="decimal" placeholder={t.price} className={`${input} w-28`} />
          </SaveForm>
        </section>
      ))}
    </div>
  );
}
