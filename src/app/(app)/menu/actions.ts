"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type Result = { ok: boolean; message: string } | null;

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// Insert when the form has no id, otherwise update. RLS decides who may write; we only check shape.
async function save(table: "menu_categories" | "products", id: string, row: Record<string, unknown>): Promise<Result> {
  await requirePermission("menu.manage");
  const supabase = await createClient();
  const { data, error } = id
    ? await supabase.from(table).update(row).eq("id", id).select("id")
    : await supabase.from(table).insert(row).select("id");
  if (error) return { ok: false, message: error.code === "23505" ? "Name already exists" : error.message };
  if (!data?.length) return { ok: false, message: "Not allowed" };
  revalidatePath("/menu");
  return { ok: true, message: "saved" };
}

export async function saveCategory(_: Result, f: FormData): Promise<Result> {
  const name = text(f, "name");
  const sort_order = Number(text(f, "sort_order") || 0);
  if (!name || name.length > 80) return { ok: false, message: "Name is required (max 80 characters)" };
  if (!Number.isInteger(sort_order)) return { ok: false, message: "Order must be a whole number" };
  const row = { name, sort_order, ...(f.has("id") && { is_active: f.get("is_active") === "on" }) };
  return save("menu_categories", text(f, "id"), row);
}

export async function saveProduct(_: Result, f: FormData): Promise<Result> {
  const name = text(f, "name");
  const price = text(f, "price").replace(",", "."); // Georgian keyboards type 12,50
  const category_id = text(f, "category_id");
  if (!name || name.length > 120) return { ok: false, message: "Name is required (max 120 characters)" };
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(price)) return { ok: false, message: "Price must be like 12.50" };
  if (!category_id) return { ok: false, message: "Choose a category" };
  // price stays a string: Postgres numeric stores it exactly, no float rounding
  const row = { name, price, category_id, ...(f.has("id") && { is_active: f.get("is_active") === "on" }) };
  return save("products", text(f, "id"), row);
}
