"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// shortcut: polls every 5 s instead of Supabase Realtime; switch to Realtime if many screens or a slow connection make this heavy.
export function AutoRefresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
