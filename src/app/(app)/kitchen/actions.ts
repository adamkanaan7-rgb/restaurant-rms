"use server";

import { redirect } from "next/navigation";
import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

// Moves one item a step (the database checks who may do which step and that nobody did it first).
export async function setKitchenStatus(itemId: string, status: string, back: string) {
  await getCurrentEmployee();
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_kitchen_status", { p_item: itemId, p_status: status });
  const sep = back.includes("?") ? "&" : "?";
  redirect(error ? `${back}${sep}error=${encodeURIComponent(error.message)}` : back);
}
