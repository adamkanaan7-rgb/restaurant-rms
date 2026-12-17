"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type Result = { ok: boolean; message: string } | null;

const LOCALES = ["ka", "en", "ru"];

export async function createEmployee(_: Result, formData: FormData): Promise<Result> {
  await requirePermission("employees.manage");
  const pin = String(formData.get("pin") ?? "");
  // PIN-only staff get a hidden login: a never-used email and a random password.
  const email = String(formData.get("email") ?? "").trim().toLowerCase() || `staff-${randomUUID()}@pin.invalid`;
  const password = String(formData.get("password") ?? "") || randomBytes(24).toString("base64url");
  const full_name = String(formData.get("full_name") ?? "").trim();
  const role_id = String(formData.get("role_id") ?? "");
  const phone = String(formData.get("phone") ?? "").trim() || null;
  const preferred_locale = String(formData.get("preferred_locale") ?? "ka");

  if (!/^\d{4}$/.test(pin)) return { ok: false, message: "PIN must be 4 digits" };
  if (!/^\S+@\S+\.\S+$/.test(email)) return { ok: false, message: "Invalid email" };
  if (password.length < 10) return { ok: false, message: "Password must be at least 10 characters" };
  if (!full_name || full_name.length > 120) return { ok: false, message: "Name is required (max 120 characters)" };
  if (!LOCALES.includes(preferred_locale)) return { ok: false, message: "Invalid language" };

  // 1) create the login (needs the secret key, server only)
  const admin = createAdminClient();
  const { data: created, error: authError } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (authError || !created.user) return { ok: false, message: authError?.message ?? "Could not create login" };

  // 2) create the employee as the signed-in manager, so database rules decide if they may give this role
  const supabase = await createClient();
  const { error } = await supabase.from("employees").insert({ id: created.user.id, full_name, role_id, phone, preferred_locale });
  if (error) {
    await admin.auth.admin.deleteUser(created.user.id); // undo step 1 so no orphan login remains
    return { ok: false, message: error.message };
  }
  revalidatePath("/employees");
  const { error: pinError } = await supabase.rpc("set_pin", { p_employee: created.user.id, p_pin: pin });
  if (pinError) return { ok: false, message: `Employee added, but PIN not saved: ${pinError.message}` };
  return { ok: true, message: "saved" };
}

export async function updateEmployee(_: Result, formData: FormData): Promise<Result> {
  await requirePermission("employees.manage");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("employees")
    .update({ role_id: String(formData.get("role_id")), is_active: formData.get("is_active") === "on" })
    .eq("id", String(formData.get("id")))
    .select("id");
  if (error) return { ok: false, message: error.message };
  if (!data?.length) return { ok: false, message: "Not allowed" };
  revalidatePath("/employees");
  return { ok: true, message: "saved" };
}

export async function setPin(_: Result, formData: FormData): Promise<Result> {
  const pin = String(formData.get("pin") ?? "");
  if (!/^\d{4}$/.test(pin)) return { ok: false, message: "PIN must be 4 digits" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_pin", { p_employee: String(formData.get("id")), p_pin: pin });
  if (error) return { ok: false, message: error.message };
  revalidatePath("/employees");
  return { ok: true, message: "saved" };
}
