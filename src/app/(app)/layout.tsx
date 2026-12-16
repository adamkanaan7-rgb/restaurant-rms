import Link from "next/link";
import { getCurrentEmployee } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { NAV } from "@/lib/nav";
import { signOut } from "@/app/actions";
import { LocaleSwitch } from "@/app/locale-switch";
import { NavLink } from "./nav-link";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const [me, t] = await Promise.all([getCurrentEmployee(), getDict()]);
  const items = NAV.filter((i) => !i.permission || me.permissions.includes(i.permission));

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-slate-200 bg-white md:w-60 md:shrink-0 md:border-r md:border-b-0">
        <div className="px-4 py-4 text-lg font-semibold">{t.appName}</div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible">
          {items.map((i) =>
            i.phase ? (
              <span key={i.href} className="flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-3 text-slate-400"
                title={`${t.comingInPhase} ${i.phase}`}>
                {t[i.label]} <span className="text-xs">P{i.phase}</span>
              </span>
            ) : (
              <NavLink key={i.href} href={i.href}>{t[i.label]}</NavLink>
            ),
          )}
        </nav>
      </aside>
      <div className="flex flex-1 flex-col">
        <header className="flex items-center justify-end gap-3 border-b border-slate-200 bg-white px-4 py-2">
          <Link href="/account" className="rounded-lg px-2 py-2 text-sm text-slate-600 hover:bg-slate-100">{me.full_name}</Link>
          <LocaleSwitch />
          <form action={signOut}>
            <button className="rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-100">{t.signOut}</button>
          </form>
        </header>
        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
