import type { Metadata } from "next";
import { getLocale } from "@/lib/i18n";
import "./globals.css";

export const metadata: Metadata = {
  title: "Restaurant Manager",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang={await getLocale()} className="h-full antialiased">
      <body className="min-h-full bg-slate-50 text-slate-900 print:min-h-0 print:bg-white">{children}</body>
    </html>
  );
}
