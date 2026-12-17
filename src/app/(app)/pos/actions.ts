"use server";

import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

// Every POS change is one database function (checks rights, locks the order, computes totals).
// On error we go back to the page with the message; on success to a clean URL.
async function rpc(fn: string, args: Record<string, unknown>, back: string) {
  await requirePermission("orders.create");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) redirect(`${back}?error=${encodeURIComponent(error.message)}`);
  return data;
}

export async function openOrder(f: FormData) {
  const id = await rpc("open_order", { p_table_id: String(f.get("table_id") ?? "") || null }, "/pos");
  redirect(`/pos/${id}`);
}

export async function addItem(orderId: string, productId: string, categoryId: string) {
  await rpc("add_order_item", { p_order: orderId, p_product: productId, p_qty: 1 }, `/pos/${orderId}`);
  redirect(`/pos/${orderId}?cat=${categoryId}`); // stay on the same category tab
}

export async function voidItem(orderId: string, f: FormData) {
  await rpc("void_order_item", { p_item: String(f.get("item_id")), p_reason: String(f.get("reason") ?? "") }, `/pos/${orderId}`);
  redirect(`/pos/${orderId}`);
}

export async function pay(orderId: string, f: FormData) {
  const amount = String(f.get("amount") ?? "").trim().replace(",", ".");
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount)) redirect(`/pos/${orderId}?error=${encodeURIComponent("Amount must be like 12.50")}`);
  const closed = await rpc("pay_order", { p_order: orderId, p_method: String(f.get("method")), p_amount: amount }, `/pos/${orderId}`);
  redirect(closed ? `/pos/${orderId}/receipt` : `/pos/${orderId}`); // paid in full: receipt ready to print
}

export async function voidPayment(orderId: string, f: FormData) {
  await rpc("void_payment", { p_payment: String(f.get("payment_id")), p_reason: String(f.get("reason") ?? "") }, `/pos/${orderId}`);
  redirect(`/pos/${orderId}`);
}

export async function voidOrder(orderId: string, f: FormData) {
  await rpc("void_order", { p_order: orderId, p_reason: String(f.get("reason") ?? "") }, `/pos/${orderId}`);
  redirect("/pos");
}

export async function setDiscount(orderId: string, f: FormData) {
  const value = String(f.get("value") ?? "").trim().replace(",", ".");
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value)) redirect(`/pos/${orderId}?error=${encodeURIComponent("Discount must be like 10 or 5.50")}`);
  await rpc("set_discount", { p_order: orderId, p_kind: String(f.get("kind")), p_value: value, p_reason: String(f.get("reason") ?? "") }, `/pos/${orderId}`);
  redirect(`/pos/${orderId}`);
}

export async function removeDiscount(orderId: string, f: FormData) {
  await rpc("remove_discount", { p_order: orderId, p_reason: String(f.get("reason") ?? "") }, `/pos/${orderId}`);
  redirect(`/pos/${orderId}`);
}

export async function moveOrder(orderId: string, f: FormData) {
  await rpc("move_order", { p_order: orderId, p_table_id: String(f.get("table_id") ?? "") }, `/pos/${orderId}`);
  redirect(`/pos/${orderId}`);
}

export async function addModifier(orderId: string, f: FormData) {
  await rpc("add_item_modifier", { p_item: String(f.get("item_id")), p_modifier: String(f.get("modifier_id")) }, `/pos/${orderId}`);
  redirect(`/pos/${orderId}`);
}

export async function voidModifier(orderId: string, f: FormData) {
  await rpc("void_item_modifier", { p_item_modifier: String(f.get("id")), p_reason: String(f.get("reason") ?? "") }, `/pos/${orderId}`);
  redirect(`/pos/${orderId}`);
}

export async function sendToKitchen(orderId: string) {
  await rpc("send_to_kitchen", { p_order: orderId }, `/pos/${orderId}`);
  redirect(`/pos/${orderId}`);
}

// Moves one portion of an item to this table's separate bill.
export async function splitItem(orderId: string, itemId: string, splitScreen = false) {
  const back = splitScreen ? `/pos/${orderId}?split=1` : `/pos/${orderId}`;
  await rpc("split_item", { p_item: itemId, p_qty: 1 }, back);
  redirect(back);
}

// Joins this bill into another table's bill and opens that one.
export async function mergeOrder(orderId: string, f: FormData) {
  const into = String(f.get("into") ?? "");
  await rpc("merge_orders", { p_from: orderId, p_into: into }, `/pos/${orderId}`);
  redirect(`/pos/${into}`);
}
