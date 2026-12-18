"use client";

// Roll printers otherwise get the driver's default page (A4/297 mm) and feed blank paper:
// size the page to the receipt itself, zero margins (also drops Chrome's URL/date header and footer).
function printReceipt() {
  const receipt = document.querySelector<HTMLElement>('[data-testid="receipt"]');
  const mm = receipt ? Math.ceil((receipt.offsetHeight * 25.4) / 96) + 2 : 0;
  const style = document.createElement("style");
  style.textContent = `@page { size: 80mm ${mm || 200}mm; margin: 0 }`;
  document.head.appendChild(style);
  window.print();
  style.remove();
}

export function PrintButton({ label }: { label: string }) {
  return <button onClick={printReceipt} className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white print:hidden">{label}</button>;
}
