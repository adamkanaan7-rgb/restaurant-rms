# Fiscal receipts in Georgia: research note (not legal advice)

Status: research only. This app does **not** produce fiscal receipts and claims no tax compliance.
Its receipt says "Not a fiscal receipt" on every print.

## What we know (Dec 2026)
- In Georgia, cash and card sales must be registered on a cash register (fiscal device) registered with
  the Revenue Service (rs.ge). A browser-printed receipt does not replace that.
- June 2026: draft amendments in Parliament propose a "universal cash register" that combines the cash
  register and the bank card terminal, stores every sale and sends it to the Revenue Service. Reported plan:
  after 2027 the registry registers only the new standard devices; existing devices are phased out.
  Source: [Georgia Today, June 2026](https://georgiatoday.ge/georgia-to-introduce-universal-cash-register-system-under-draft-amendments/).
  Not confirmed whether it was adopted, or the final dates.

## What the restaurant should do now
1. Keep using a registered cash register / fiscal device for every sale until an integration exists.
2. Ask the accountant and the device supplier: is the law adopted, from when, and which devices or online
   providers are approved. Ask the supplier if their device has an API (network or USB) a POS can call.

## How the app will connect later
- One adapter module (`src/lib/fiscal/`), called once when an order is fully paid, sending the items,
  totals and payment method to the approved device/provider, and storing its receipt number in a new
  `fiscal_documents` table (order, provider receipt id, status, error). The POS does not change.
- If the device is offline, the order stays "fiscal pending" and is retried; it is never silently skipped.
