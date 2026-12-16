import { requirePermission } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { moveStock, saveIngredient, saveRecipeItem } from "./actions";
import { SaveForm } from "../save-form";

const input = "rounded-lg border border-slate-300 bg-white px-3";
const row = "flex flex-wrap items-center gap-2";
const UNITS = ["kg", "g", "l", "ml", "pcs"];
const qty = (n: number | string) => String(Number(n)); // 2.500 -> 2.5

export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  const me = await requirePermission("inventory.view");
  const manage = me.permissions.includes("inventory.manage");
  const [t, supabase, { product }] = await Promise.all([getDict(), createClient(), searchParams]);
  const [{ data: levels }, { data: products }, { data: recipe }, { data: moves }] = await Promise.all([
    supabase.from("stock_levels").select("id, name, unit, low_stock, is_active, stock").order("name"),
    supabase.from("products").select("id, name").eq("is_active", true).order("name"),
    supabase.from("recipe_items").select("ingredient_id, quantity").eq("product_id", typeof product === "string" ? product : ""),
    supabase.from("stock_movements").select("id, ingredient_id, kind, quantity, note, created_at").order("created_at", { ascending: false }).limit(30),
  ]);
  const all = levels ?? [];
  const active = all.filter((i) => i.is_active);
  const low = active.filter((i) => Number(i.stock) <= Number(i.low_stock));
  const byId = new Map(all.map((i) => [i.id, i]));
  const kinds = { purchase: t.purchase, waste: t.waste, count: t.count, sale: t.sale } as Record<string, string>;
  const shownProduct = (products ?? []).find((p) => p.id === product);
  const unitSelect = (value?: string) => (
    <select key={value} name="unit" defaultValue={value ?? "kg"} className={input} aria-label={t.unit}>
      {UNITS.map((u) => <option key={u}>{u}</option>)}
    </select>
  );

  return (
    <div className="max-w-5xl space-y-6">
      <h1 className="text-2xl font-semibold">{t.inventory}</h1>

      {low.length > 0 && (
        <p data-testid="low-stock" className="rounded-xl bg-red-50 p-4 font-semibold text-red-800 ring-1 ring-red-200">
          {t.lowStockAlert}: {low.map((i) => `${i.name} (${qty(i.stock)} ${i.unit})`).join(", ")}
        </p>
      )}

      <section className="space-y-3 rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <h2 className="font-semibold">{t.stock}</h2>
        {active.length === 0 && <p className="text-slate-600">{t.noIngredients}</p>}
        {active.map((i) => (
          <div key={i.id} data-testid="stock-row" className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2">
            <span className="w-40 font-medium">{i.name}</span>
            <span className={`w-28 text-lg font-semibold ${Number(i.stock) <= Number(i.low_stock) ? "text-red-700" : ""}`}>{qty(i.stock)} {i.unit}</span>
            {manage && (
              <SaveForm action={moveStock} label={t.record} saved={t.saved} className={row}>
                <input type="hidden" name="ingredient_id" value={i.id} />
                <select name="kind" className={input} aria-label={t.stock}>
                  <option value="purchase">{t.purchase}</option>
                  <option value="waste">{t.waste}</option>
                  <option value="count">{t.count}</option>
                </select>
                <input name="quantity" required inputMode="decimal" placeholder={t.quantity} className={`${input} w-24`} />
                <input name="unit_cost" inputMode="decimal" placeholder={t.unitCost} className={`${input} w-32`} />
                <input name="note" maxLength={200} placeholder={t.note} className={`${input} w-40`} />
              </SaveForm>
            )}
          </div>
        ))}
      </section>

      {manage && (
        <section className="space-y-3 rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-semibold">{t.recipes}</h2>
          <p className="text-sm text-slate-600">{t.recipeHint}</p>
          <form className={row}>
            <select name="product" defaultValue={shownProduct?.id ?? ""} required className={input} aria-label={t.chooseProduct}>
              <option value="" disabled>{t.chooseProduct}</option>
              {(products ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button className="rounded-lg bg-slate-200 px-4 py-2 font-semibold">{t.show}</button>
          </form>
          {shownProduct && (
            <div data-testid="recipe" className="space-y-2">
              <h3 className="font-semibold">{shownProduct.name}</h3>
              {(recipe ?? []).map((r) => (
                <SaveForm key={r.ingredient_id} action={saveRecipeItem} label={t.save} saved={t.saved} className={`${row} border-t border-slate-100 pt-2`}>
                  <input type="hidden" name="product_id" value={shownProduct.id} />
                  <input type="hidden" name="ingredient_id" value={r.ingredient_id} />
                  <span className="w-40">{byId.get(r.ingredient_id)?.name}</span>
                  <input key={r.quantity} name="quantity" defaultValue={qty(r.quantity)} required inputMode="decimal" className={`${input} w-24`} aria-label={t.quantity} />
                  <span className="text-sm text-slate-500">{byId.get(r.ingredient_id)?.unit} (0 = {t.remove})</span>
                </SaveForm>
              ))}
              <SaveForm action={saveRecipeItem} label={t.addToRecipe} saved={t.saved} className={`${row} border-t border-slate-100 pt-2`}>
                <input type="hidden" name="product_id" value={shownProduct.id} />
                <select name="ingredient_id" required className={input} aria-label={t.ingredients}>
                  {active.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
                </select>
                <input name="quantity" required inputMode="decimal" placeholder={t.quantity} className={`${input} w-24`} />
              </SaveForm>
            </div>
          )}
        </section>
      )}

      {manage && (
        <section className="space-y-3 rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <h2 className="font-semibold">{t.ingredients}</h2>
          {all.map((i) => (
            <SaveForm key={i.id} action={saveIngredient} label={t.save} saved={t.saved} className={row}>
              <input type="hidden" name="id" value={i.id} />
              <input key={i.name} name="name" defaultValue={i.name} required maxLength={80} className={input} aria-label={t.itemName} />
              {unitSelect(i.unit)}
              <label className="flex items-center gap-2 text-sm">{t.lowStock}
                <input key={i.low_stock} name="low_stock" defaultValue={qty(i.low_stock)} inputMode="decimal" className={`${input} w-20`} />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input key={String(i.is_active)} type="checkbox" name="is_active" defaultChecked={i.is_active} className="size-5" /> {t.active}
              </label>
            </SaveForm>
          ))}
          <SaveForm action={saveIngredient} label={t.addIngredient} saved={t.saved} className={`${row} border-t border-slate-100 pt-3`}>
            <input name="name" required maxLength={80} placeholder={t.itemName} className={input} />
            {unitSelect()}
            <input name="low_stock" inputMode="decimal" placeholder={t.lowStock} className={`${input} w-28`} />
          </SaveForm>
        </section>
      )}

      <section className="space-y-2 rounded-xl bg-white p-5 ring-1 ring-slate-200">
        <h2 className="font-semibold">{t.lastMoves}</h2>
        <ul data-testid="moves" className="text-sm">
          {(moves ?? []).map((m) => (
            <li key={m.id} className="flex gap-3 border-t border-slate-100 py-1">
              <span className="w-32 text-slate-500">{new Date(m.created_at).toLocaleString("en-GB", { timeZone: "Asia/Tbilisi", dateStyle: "short", timeStyle: "short" })}</span>
              <span className="w-32">{kinds[m.kind]}</span>
              <span className="w-40">{byId.get(m.ingredient_id)?.name}</span>
              <span className={`w-24 font-semibold ${Number(m.quantity) < 0 ? "text-red-700" : "text-green-700"}`}>{Number(m.quantity) > 0 ? "+" : ""}{qty(m.quantity)}</span>
              <span className="text-slate-500">{m.note}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
