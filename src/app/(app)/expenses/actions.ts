"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { saveRow, text, type Result } from "@/lib/save-row";
import { createClient } from "@/lib/supabase/server";

export async function saveExpenseCategory(_: Result, f: FormData): Promise<Result> {
  const name = text(f, "name");
  if (!name || name.length > 80) return { ok: false, message: "Name is required (max 80 characters)" };
  const row = { name, ...(f.has("id") && { is_active: f.get("is_active") === "on" }) };
  return saveRow("expenses.manage", "expense_categories", text(f, "id"), row, "/expenses");
}

export async function addExpense(_: Result, f: FormData): Promise<Result> {
  const amount = text(f, "amount").replace(",", ".");
  const category_id = text(f, "category_id");
  const method = text(f, "method");
  const spent_on = text(f, "spent_on");
  if (!category_id) return { ok: false, message: "Choose a category" };
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) return { ok: false, message: "Amount must be like 45.00" };
  if (!["cash", "card", "bank"].includes(method)) return { ok: false, message: "Choose how it was paid" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(spent_on)) return { ok: false, message: "Choose a date" };
  // created_by is set by the database to the signed-in employee; a future date is refused there.
  const row = { category_id, amount, method, spent_on, note: text(f, "note").slice(0, 200) || null };
  return saveRow("expenses.manage", "expenses", "", row, "/expenses");
}

export async function voidExpense(f: FormData) {
  await requirePermission("expenses.manage");
  const supabase = await createClient();
  const { error } = await supabase.rpc("void_expense", { p_expense: text(f, "id"), p_reason: text(f, "reason") });
  const back = text(f, "back") || "/expenses";
  if (error) redirect(`${back}${back.includes("?") ? "&" : "?"}error=${encodeURIComponent(error.message)}`);
  revalidatePath("/expenses");
}
