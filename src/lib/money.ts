export const gel = (n: number | string) => `${Number(n).toFixed(2)} ₾`;

// Today's date (YYYY-MM-DD) in the restaurant's time zone.
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tbilisi" }).format(new Date());
