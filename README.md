# Navya Medico

Retail and wholesale ordering for Navya Medico, Kanti. The storefront runs on GitHub Pages and uses Firebase Authentication and Firestore.

## Wholesale accounts

Review enquiries in **Admin → Wholesale requests**. For a phone or WhatsApp enquiry, check the business details and match the buyer’s Firebase UID and email before approving access. Buyers set their own password by email.

Wholesale prices and orders require a verified email, a password sign-in and an active approval. Use **Revoke access** to disable wholesale access without affecting retail orders.

## Inventory

Edit a shared batch in **Medicines & stock → Retail catalogue**. Select **Also sell this batch wholesale with shared stock** and enter the private price per pack. Keep wholesale rates out of the retail catalogue.

Placing an order leaves stock unchanged. Confirming it deducts the packs from both views of a shared batch. Cancelling an allocated order restores them once. Check prescriptions and payments before confirming.

## Orders

Customers can open **My orders** in the store or use the order links on the dashboard. History is tied to the signed-in account and store. Wholesale history requires active approval. A customer can cancel a **Placed** request from the receipt, tracking view or history until the shop confirms the order or payment.

For UPI, match the order to a credit in the shop’s bank or payment app. Choose **Admin → Orders → Confirm payment** to record the receipt, then confirm the order separately. If the customer has already transferred money, check the credit and arrange any refund directly. Cancelling an order does not send a refund.

## Local tests

Use Node.js 20+, Java 21 and Playwright Chromium. The tests use demo accounts and local emulators. Opening the HTML files directly uses the configured Firebase project.

```sh
npm install
npx playwright install chromium
npm test
npm run test:rules
npm run test:shop
```

Keep the storefront and [Firestore rules](firestore.rules) in sync. Admin access requires the configured verified email and the `admin` claim.
