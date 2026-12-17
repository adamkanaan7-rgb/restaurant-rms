import { cookies } from "next/headers";
import { getDict } from "@/lib/i18n";
import { PIN_DEVICE_COOKIE, hashToken } from "@/lib/pin";
import { createClient } from "@/lib/supabase/server";
import { LocaleSwitch } from "@/app/locale-switch";
import { LoginForm } from "./login-form";
import { PinPad } from "./pin-pad";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const [t, { error }, jar, supabase] = await Promise.all([getDict(), searchParams, cookies(), createClient()]);
  const token = jar.get(PIN_DEVICE_COOKIE)?.value;
  const pinDevice = token ? (await supabase.rpc("is_pin_device", { p_token_hash: hashToken(token) })).data === true : false;
  const emailForm = <LoginForm t={{ email: t.email, password: t.password, signIn: t.signIn, badLogin: t.badLogin }} />;
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6 rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">{t.appName}</h1>
          <LocaleSwitch />
        </div>
        {error === "inactive" && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{t.noAccess}</p>}
        {pinDevice ? (
          <>
            <PinPad t={{ enterPin: t.enterPin, clear: t.clear, errors: { badPin: t.badPin, pinLocked: t.pinLocked, pinDevice: t.pinDevice } }} />
            <details className="text-sm">
              <summary className="cursor-pointer text-slate-500">{t.emailLogin}</summary>
              <div className="pt-4">{emailForm}</div>
            </details>
          </>
        ) : emailForm}
      </div>
    </main>
  );
}
