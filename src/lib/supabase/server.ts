import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// Acts as the signed-in employee: every query is filtered by row-level security.
export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Called from a Server Component, which can't set cookies; proxy.ts refreshes the session instead.
          }
        },
      },
    },
  );
}
