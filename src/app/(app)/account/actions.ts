"use server";

import { getCurrentEmployee } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

// Returns a dictionary key for the message to show.
export async function changePassword(_: string | null, formData: FormData): Promise<string> {
  await getCurrentEmployee(); // must be signed in and active
  const password = String(formData.get("password") ?? "");
  if (password.length < 10) return "passwordTooShort";
  if (password !== formData.get("repeat")) return "passwordsDiffer";
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  return error ? error.message : "saved";
}
