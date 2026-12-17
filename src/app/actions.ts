"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePermission } from "@/lib/auth";
import { PIN_DEVICE_COOKIE, hashToken, newDeviceToken } from "@/lib/pin";

export async function signIn(_: string | null, formData: FormData): Promise<string | null> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get("email") ?? "").trim(),
    password: String(formData.get("password") ?? ""),
  });
  if (error) return "badLogin";
  redirect("/");
}

// PIN login: the DB checks the device and the PIN, then we open a normal Supabase session
// for that employee (one-time magic-link token, never emailed).
export async function pinSignIn(_: string | null, formData: FormData): Promise<string | null> {
  const token = (await cookies()).get(PIN_DEVICE_COOKIE)?.value;
  const pin = String(formData.get("pin") ?? "");
  if (!token) return "pinDevice";
  if (!/^\d{4}$/.test(pin)) return "badPin";
  const admin = createAdminClient();
  const { data: id, error } = await admin.rpc("pin_login_lookup", { p_token_hash: hashToken(token), p_pin: pin });
  if (error) return error.message.startsWith("Too many") ? "pinLocked" : error.message.startsWith("Device") ? "pinDevice" : "badPin";
  if (!id) return "badPin";
  const { data: user } = await admin.auth.admin.getUserById(id);
  const email = user.user?.email;
  if (!email) return "badPin";
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (linkError) return "badPin";
  const supabase = await createClient();
  const { error: otpError } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: link.properties.hashed_token });
  if (otpError) return "badPin";
  redirect("/");
}

// Owner/manager marks this browser as a restaurant device: PIN login then works here.
export async function allowPinDevice() {
  await requirePermission("employees.manage");
  const token = newDeviceToken();
  const supabase = await createClient();
  const { error } = await supabase.rpc("register_pin_device", { p_token_hash: hashToken(token) });
  if (error) redirect(`/employees?error=${encodeURIComponent(error.message)}`);
  (await cookies()).set(PIN_DEVICE_COOKIE, token, { path: "/", httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 * 5 });
  redirect("/employees");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function setLocale(formData: FormData) {
  const v = formData.get("locale");
  const locale = v === "en" || v === "ru" ? v : "ka";
  (await cookies()).set("locale", locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}
