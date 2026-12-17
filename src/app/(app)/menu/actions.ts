"use server";

import { saveRow, text, type Result } from "@/lib/save-row";

// Optional English/Russian names; empty saves null so the Georgian name shows.
function translations(f: FormData, max: number) {
  const name_en = text(f, "name_en") || null, name_ru = text(f, "name_ru") || null;
  return (name_en?.length ?? 0) > max || (name_ru?.length ?? 0) > max ? null : { name_en, name_ru };
}

export async function saveCategory(_: Result, f: FormData): Promise<Result> {
  const name = text(f, "name");
  const sort_order = Number(text(f, "sort_order") || 0);
  if (!name || name.length > 80) return { ok: false, message: "Name is required (max 80 characters)" };
  if (!Number.isInteger(sort_order)) return { ok: false, message: "Order must be a whole number" };
  const tr = translations(f, 80);
  if (!tr) return { ok: false, message: "Translation too long (max 80 characters)" };
  const parent_id = text(f, "parent_id") || null; // DB refuses a section inside itself
  const row = { name, ...tr, parent_id, sort_order, ...(f.has("id") && { is_active: f.get("is_active") === "on" }) };
  return saveRow("menu.manage", "menu_categories", text(f, "id"), row, "/menu");
}

export async function saveProduct(_: Result, f: FormData): Promise<Result> {
  const name = text(f, "name");
  const price = text(f, "price").replace(",", "."); // Georgian keyboards type 12,50
  const category_id = text(f, "category_id");
  if (!name || name.length > 120) return { ok: false, message: "Name is required (max 120 characters)" };
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(price)) return { ok: false, message: "Price must be like 12.50" };
  if (!category_id) return { ok: false, message: "Choose a category" };
  // price stays a string: Postgres numeric stores it exactly, no float rounding
  const station_id = text(f, "station_id") || null; // empty = not cooked (e.g. bottled drinks)
  const tr = translations(f, 120);
  if (!tr) return { ok: false, message: "Translation too long (max 120 characters)" };
  const row = { name, ...tr, price, category_id, station_id, ...(f.has("id") && { is_active: f.get("is_active") === "on" }) };
  return saveRow("menu.manage", "products", text(f, "id"), row, "/menu");
}

export async function saveModifier(_: Result, f: FormData): Promise<Result> {
  const name = text(f, "name");
  const price = text(f, "price").replace(",", ".");
  const category_id = text(f, "category_id");
  if (!name || name.length > 80) return { ok: false, message: "Name is required (max 80 characters)" };
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(price)) return { ok: false, message: "Price must be like 2.00" };
  if (!category_id) return { ok: false, message: "Choose a category" };
  const tr = translations(f, 80);
  if (!tr) return { ok: false, message: "Translation too long (max 80 characters)" };
  const row = { name, ...tr, price, category_id, ...(f.has("id") && { is_active: f.get("is_active") === "on" }) };
  return saveRow("menu.manage", "modifiers", text(f, "id"), row, "/menu");
}

export async function saveStation(_: Result, f: FormData): Promise<Result> {
  const name = text(f, "name");
  if (!name || name.length > 80) return { ok: false, message: "Name is required (max 80 characters)" };
  const row = { name, ...(f.has("id") && { is_active: f.get("is_active") === "on" }) };
  return saveRow("menu.manage", "kitchen_stations", text(f, "id"), row, "/menu");
}
