"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// The database checks who may do what (own shift, or shifts.manage for someone else).
export async function clockIn() {
  const supabase = await createClient();
  await supabase.rpc("clock_in"); // only error: already clocked in (double tap), page shows the truth
  revalidatePath("/", "layout");
}

export async function clockOut(f: FormData) {
  const supabase = await createClient();
  await supabase.rpc("clock_out", { p_employee: String(f.get("employee_id") ?? "") || null });
  revalidatePath("/", "layout");
}
