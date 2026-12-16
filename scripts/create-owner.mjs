// Creates the very first Owner account (after that, owners add staff in the app).
// Usage:  npm run create-owner -- owner@example.com "Full Name"
// Reads keys from .env.local. Prints a one-time password: change it after first login.
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";

const [email, fullName] = process.argv.slice(2);
if (!email || !fullName) {
  console.error('Usage: npm run create-owner -- owner@example.com "Full Name"');
  process.exit(1);
}
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SECRET_KEY: key } = process.env;
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY in .env.local");
  process.exit(1);
}

const admin = createClient(url, key, { auth: { persistSession: false } });
const password = randomBytes(12).toString("base64url");
const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
if (error) throw error;
const { error: empError } = await admin.from("employees").insert({ id: data.user.id, full_name: fullName, role_id: "owner" });
if (empError) {
  await admin.auth.admin.deleteUser(data.user.id);
  throw empError;
}
console.log(`Owner created: ${email}\nTemporary password: ${password}`);
