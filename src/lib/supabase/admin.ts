import "server-only";
import { createClient } from "@supabase/supabase-js";

// Bypasses row-level security. Only for creating logins (Supabase Auth admin API).
// "server-only" makes the build fail if this file is ever imported into browser code.
export function createAdminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
