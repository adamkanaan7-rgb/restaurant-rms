import type { Dict } from "@/lib/i18n";

// One list drives the sidebar. `phase` marks modules not built yet (shown greyed out).
export const NAV: { href: string; label: keyof Dict; permission?: string; phase?: number }[] = [
  { href: "/", label: "home" },
  { href: "/pos", label: "pos", permission: "orders.create", phase: 2 },
  { href: "/tables", label: "tables", permission: "tables.manage", phase: 2 },
  { href: "/menu", label: "menu", permission: "menu.manage", phase: 2 },
  { href: "/kitchen", label: "kitchen", permission: "kitchen.view", phase: 3 },
  { href: "/inventory", label: "inventory", permission: "inventory.view", phase: 4 },
  { href: "/expenses", label: "expenses", permission: "expenses.view", phase: 5 },
  { href: "/reports", label: "reports", permission: "reports.view", phase: 5 },
  { href: "/employees", label: "employees", permission: "employees.view" },
];
