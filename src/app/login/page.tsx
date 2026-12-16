import { getDict } from "@/lib/i18n";
import { LocaleSwitch } from "@/app/locale-switch";
import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const t = await getDict();
  const { error } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6 rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold">{t.appName}</h1>
          <LocaleSwitch />
        </div>
        {error === "inactive" && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{t.noAccess}</p>}
        <LoginForm t={{ email: t.email, password: t.password, signIn: t.signIn, badLogin: t.badLogin }} />
      </div>
    </main>
  );
}
