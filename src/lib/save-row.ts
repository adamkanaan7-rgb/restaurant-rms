import "server-only";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type Result = { ok: boolean; message: string } | null;

export const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// Insert when id is empty, otherwise update, as the signed-in employee. RLS decides who may write;
// callers only check shape. Not a server action itself, so the browser cannot call it with any table.
export async function saveRow(permission: string, table: string, id: string, row: Record<string, unknown>, path: string): Promise<Result> {
  await requirePermission(permission);
  const supabase = await createClient();
  const { data, error } = id
    ? await supabase.from(table).update(row).eq("id", id).select("id")
    : await supabase.from(table).insert(row).select("id");
  if (error) return { ok: false, message: error.code === "23505" ? "Name already exists" : error.message };
  if (!data?.length) return { ok: false, message: "Not allowed" };
  revalidatePath(path);
  return { ok: true, message: "saved" };
}
