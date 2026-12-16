"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { saveRow, text, type Result } from "@/lib/save-row";
import { createClient } from "@/lib/supabase/server";

const qty = (f: FormData, k: string) => text(f, k).replace(",", "."); // Georgian keyboards type 1,5
const QTY = /^\d{1,6}(\.\d{1,3})?$/;

export async function saveIngredient(_: Result, f: FormData): Promise<Result> {
  const name = text(f, "name");
  const unit = text(f, "unit");
  const low_stock = qty(f, "low_stock") || "0";
  if (!name || name.length > 80) return { ok: false, message: "Name is required (max 80 characters)" };
  if (!["kg", "g", "l", "ml", "pcs"].includes(unit)) return { ok: false, message: "Choose a unit" };
  if (!QTY.test(low_stock)) return { ok: false, message: "Warn level must be like 1.5" };
  const row = { name, unit, low_stock, ...(f.has("id") && { is_active: f.get("is_active") === "on" }) };
  return saveRow("inventory.manage", "ingredients", text(f, "id"), row, "/inventory");
}

// Bought / waste / counted. The database function does the math and refuses bad input.
export async function moveStock(_: Result, f: FormData): Promise<Result> {
  await requirePermission("inventory.manage");
  const q = qty(f, "quantity");
  const cost = qty(f, "unit_cost");
  if (!QTY.test(q)) return { ok: false, message: "Quantity must be like 2.5" };
  if (cost && !/^\d{1,10}(\.\d{1,2})?$/.test(cost)) return { ok: false, message: "Price must be like 3.50" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_stock", {
    p_ingredient: text(f, "ingredient_id"), p_kind: text(f, "kind"), p_qty: q,
    p_cost: cost || null, p_note: text(f, "note").slice(0, 200) || null,
  });
  if (error) return { ok: false, message: error.message };
  revalidatePath("/inventory");
  return { ok: true, message: "saved" };
}

// Add or change one ingredient in a product's recipe; quantity 0 removes it.
export async function saveRecipeItem(_: Result, f: FormData): Promise<Result> {
  await requirePermission("inventory.manage");
  const q = qty(f, "quantity");
  if (!QTY.test(q)) return { ok: false, message: "Quantity must be like 0.25" };
  const key = { product_id: text(f, "product_id"), ingredient_id: text(f, "ingredient_id") };
  if (!key.product_id || !key.ingredient_id) return { ok: false, message: "Choose an ingredient" };
  const supabase = await createClient();
  const { error } = Number(q) === 0
    ? await supabase.from("recipe_items").delete().match(key)
    : await supabase.from("recipe_items").upsert({ ...key, quantity: q });
  if (error) return { ok: false, message: error.message };
  revalidatePath("/inventory");
  return { ok: true, message: "saved" };
}
