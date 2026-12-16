import { setLocale } from "@/app/actions";
import { getLocale } from "@/lib/i18n";

export async function LocaleSwitch() {
  const other = (await getLocale()) === "ka" ? "en" : "ka";
  return (
    <form action={setLocale}>
      <input type="hidden" name="locale" value={other} />
      <button className="rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium hover:bg-slate-100">
        {other === "en" ? "English" : "ქართული"}
      </button>
    </form>
  );
}
