"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { saveRow, text, type Result } from "@/lib/save-row";

export async function saveArea(_: Result, f: FormData): Promise<Result> {
  const name = text(f, "name");
  const sort_order = Number(text(f, "sort_order") || 0);
  if (!name || name.length > 80) return { ok: false, message: "Name is required (max 80 characters)" };
  if (!Number.isInteger(sort_order)) return { ok: false, message: "Order must be a whole number" };
  const row = { name, sort_order, ...(f.has("id") && { is_active: f.get("is_active") === "on" }) };
  return saveRow("tables.manage", "dining_areas", text(f, "id"), row, "/tables");
}

export async function saveTable(_: Result, f: FormData): Promise<Result> {
  const name = text(f, "name");
  const seats = Number(text(f, "seats") || 4);
  const area_id = text(f, "area_id");
  if (!name || name.length > 40) return { ok: false, message: "Name is required (max 40 characters)" };
  if (!Number.isInteger(seats) || seats < 1 || seats > 100) return { ok: false, message: "Seats must be 1 to 100" };
  if (!area_id) return { ok: false, message: "Choose an area" };
  const shape = text(f, "shape") || "square";
  if (!["square", "round"].includes(shape)) return { ok: false, message: "Unknown shape" };
  const row = { name, seats, area_id, shape, ...(f.has("id") && { is_active: f.get("is_active") === "on" }) };
  return saveRow("tables.manage", "restaurant_tables", text(f, "id"), row, "/tables");
}

// Floor plan drag: position in percent of the area's plan. RLS allows only tables.manage; the DB checks 0-100.
export async function moveTable(id: string, x: number, y: number) {
  await requirePermission("tables.manage");
  if (![x, y].every((v) => Number.isFinite(v) && v >= 0 && v <= 100)) return;
  const supabase = await createClient();
  await supabase.from("restaurant_tables").update({ pos_x: x, pos_y: y }).eq("id", id);
  revalidatePath("/tables");
}
