import { setLocale } from "@/app/actions";
import { getLocale, type Locale } from "@/lib/i18n";

const LABELS: Record<Locale, string> = { ka: "ქარ", en: "ENG", ru: "РУС" };

export async function LocaleSwitch() {
  const current = await getLocale();
  return (
    <form action={setLocale} className="flex shrink-0 overflow-hidden rounded-lg border border-slate-300 text-sm font-semibold">
      {(Object.keys(LABELS) as Locale[]).map((l) => (
        <button key={l} name="locale" value={l} aria-pressed={l === current}
          className={l === current ? "bg-slate-800 px-3 py-1 text-white" : "bg-white px-3 py-1 hover:bg-slate-100"}>
          {LABELS[l]}
        </button>
      ))}
    </form>
  );
}
