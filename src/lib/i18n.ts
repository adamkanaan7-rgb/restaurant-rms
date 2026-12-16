import "server-only";
import { cookies } from "next/headers";

export type Locale = "ka" | "en";

// shortcut: one flat dictionary; move to a library (e.g. next-intl) if texts grow past a few hundred.
const dict = {
  en: {
    appName: "Restaurant Manager",
    signIn: "Sign in",
    signOut: "Sign out",
    email: "Email",
    password: "Password",
    badLogin: "Wrong email or password.",
    noAccess: "Your account is not active. Ask a manager.",
    home: "Home",
    pos: "POS / Cashier",
    kitchen: "Kitchen display",
    menu: "Menu",
    tables: "Tables",
    inventory: "Inventory",
    expenses: "Expenses",
    reports: "Reports",
    employees: "Employees",
    comingInPhase: "Coming in phase",
    welcome: "Welcome",
    today: "Today",
    yourAccess: "What you can do",
    noSalesYet: "Sales figures appear here once the POS is live (phase 2).",
    name: "Full name",
    role: "Role",
    phone: "Phone",
    active: "Active",
    inactive: "Inactive",
    addEmployee: "Add employee",
    tempPassword: "Temporary password (min. 10 characters)",
    save: "Save",
    saved: "Saved.",
    deactivate: "Deactivate",
    activate: "Activate",
    you: "you",
    changePassword: "Change password",
    newPassword: "New password (min. 10 characters)",
    repeatPassword: "Repeat new password",
    passwordsDiffer: "Passwords do not match.",
    passwordTooShort: "Password must be at least 10 characters.",
  },
  ka: {
    appName: "რესტორნის მართვა",
    signIn: "შესვლა",
    signOut: "გასვლა",
    email: "ელ-ფოსტა",
    password: "პაროლი",
    badLogin: "ელ-ფოსტა ან პაროლი არასწორია.",
    noAccess: "თქვენი ანგარიში არააქტიურია. მიმართეთ მენეჯერს.",
    home: "მთავარი",
    pos: "სალარო / POS",
    kitchen: "სამზარეულოს ეკრანი",
    menu: "მენიუ",
    tables: "მაგიდები",
    inventory: "საწყობი",
    expenses: "ხარჯები",
    reports: "ანგარიშები",
    employees: "თანამშრომლები",
    comingInPhase: "დაემატება ეტაპზე",
    welcome: "მოგესალმებით",
    today: "დღეს",
    yourAccess: "თქვენი უფლებები",
    noSalesYet: "გაყიდვების მონაცემები გამოჩნდება, როცა სალარო ჩაირთვება (მე-2 ეტაპი).",
    name: "სახელი და გვარი",
    role: "როლი",
    phone: "ტელეფონი",
    active: "აქტიური",
    inactive: "არააქტიური",
    addEmployee: "თანამშრომლის დამატება",
    tempPassword: "დროებითი პაროლი (მინ. 10 სიმბოლო)",
    save: "შენახვა",
    saved: "შენახულია.",
    deactivate: "დეაქტივაცია",
    activate: "აქტივაცია",
    you: "თქვენ",
    changePassword: "პაროლის შეცვლა",
    newPassword: "ახალი პაროლი (მინ. 10 სიმბოლო)",
    repeatPassword: "გაიმეორეთ ახალი პაროლი",
    passwordsDiffer: "პაროლები არ ემთხვევა.",
    passwordTooShort: "პაროლი უნდა იყოს მინიმუმ 10 სიმბოლო.",
  },
} satisfies Record<Locale, Record<string, string>>;

export type Dict = (typeof dict)["en"];

export async function getLocale(): Promise<Locale> {
  return (await cookies()).get("locale")?.value === "en" ? "en" : "ka";
}

export async function getDict(): Promise<Dict> {
  return dict[await getLocale()];
}
