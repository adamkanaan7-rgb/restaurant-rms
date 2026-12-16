import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Employee = {
  id: string;
  full_name: string;
  role_id: string;
  permissions: string[];
};

// The signed-in employee and their permissions, once per request.
// UI uses this to hide things; the database (RLS) is what actually enforces access.
export const getCurrentEmployee = cache(async (): Promise<Employee> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect("/login");

  const [{ data: emp }, { data: perms }] = await Promise.all([
    supabase.from("employees").select("id, full_name, role_id, is_active").eq("id", userId).maybeSingle(),
    supabase.rpc("my_permissions"),
  ]);
  if (!emp?.is_active) redirect("/login?error=inactive");

  return {
    id: emp.id,
    full_name: emp.full_name,
    role_id: emp.role_id,
    permissions: (perms ?? []) as string[],
  };
});

export async function requirePermission(permission: string): Promise<Employee> {
  const me = await getCurrentEmployee();
  if (!me.permissions.includes(permission)) redirect("/");
  return me;
}
