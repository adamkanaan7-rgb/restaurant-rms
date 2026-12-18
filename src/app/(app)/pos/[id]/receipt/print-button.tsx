"use client";

import { useEffect } from "react";

// Roll printers otherwise get the driver's default page (e.g. 80 x 210 mm) and feed blank paper:
// size the page to the receipt itself, zero margins (also drops Chrome's URL/date header and footer).
// On beforeprint so Ctrl+P works too, not only the button.
function sizePage() {
  const receipt = document.querySelector<HTMLElement>('[data-testid="receipt"]');
  // At least 81 mm tall: a page wider than tall makes Chrome switch the printer to landscape.
  const mm = Math.max(81, receipt ? Math.ceil((receipt.offsetHeight * 25.4) / 96) + 2 : 200);
  let style = document.getElementById("receipt-page") as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = "receipt-page";
    document.head.appendChild(style);
  }
  style.textContent = `@page { size: 80mm ${mm}mm; margin: 0 }`;
}

export function PrintButton({ label }: { label: string }) {
  useEffect(() => {
    sizePage();
    window.addEventListener("beforeprint", sizePage);
    return () => {
      window.removeEventListener("beforeprint", sizePage);
      document.getElementById("receipt-page")?.remove();
    };
  }, []);
  return <button onClick={() => { sizePage(); window.print(); }} className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white print:hidden">{label}</button>;
}
