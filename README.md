# Navya Medico

Retail and wholesale ordering for Navya Medico, Kanti. The storefront runs on GitHub Pages and uses Firebase Authentication and Firestore.

## Customer sign-in

Customers use email and password or Google. The shop requires a verified Firebase email. Existing customers should use their original sign-in method so they keep their order history. The contact number on a delivery or enquiry does not grant account access.

Keep Email/Password and Google enabled with `utsavkumar-4.github.io` authorized in Firebase Authentication. Publish `firestore.rules` separately in the Firebase console to enforce verified email on customer data and allow recording the optional bank credit time. Check verification emails and Google login after release. Phone sign-in and SMS are not required.

## Wholesale accounts

Review enquiries in **Admin → Wholesale requests**. For a phone or WhatsApp enquiry, check the business details and match the buyer’s Firebase UID and email before approving access. Buyers set their own password by email.

Wholesale prices and orders also require a password sign-in and active approval for the exact email and UID. Use **Revoke access** to disable wholesale access without affecting retail orders.

## Inventory

Edit a shared batch in **Medicines & stock → Retail catalogue**. Select **Also sell this batch wholesale with shared stock** and enter the private price per pack. Keep wholesale rates out of the retail catalogue.

Select a count to inspect the matching batches in the current store. Low stock means fewer than five packs. Expiry checks use the last day of the labelled month in India and include expired batches.

Retail buyers must acknowledge the prescription requirement for prescription-category or Rx-marked items. Staff must check the actual prescription before confirming. Wholesale orders have a separate business review without a patient Rx prompt.

Placing an order leaves stock unchanged. Confirming it deducts the packs from both views of a shared batch. Cancelling an allocated order restores them once. Check prescriptions and payments before confirming.

## Orders

Customers can open **My orders** in the store or use the order links on the dashboard. Retail history shows the account’s own orders, including wholesale orders while the buyer has active wholesale access. The wholesale portal also supports order lookup by ID. A customer can cancel a **Placed** request from the receipt, tracking view or history until the shop confirms the order or payment.

Use **Orders today** or **Pending** to filter the admin table. Today uses Indian time. Pending includes undelivered orders except cancellations.

The shop issues the UPI QR and app link only after saving the order. Both use its ID as the payment note and reference. Customers can reopen a pending QR from **My orders**.

For UPI, match the full order amount and reference to a single credit in the shop’s bank or payment app. You can enter the bank credit time in IST before confirming. Choose **Admin → Orders → Confirm payment** to record the receipt, then confirm the order separately. **Payment (UPI)** lists confirmed receipts, the optional bank time, the server confirmation time and the gross total before refunds. There is no automatic bank feed. If the customer has already transferred money, check the credit and arrange any refund directly. Cancelling an order does not send a refund.

## Local tests

Use Node.js 20+, Java 21 and Playwright Chromium. The tests use demo accounts and local emulators. Opening the HTML files directly uses the configured Firebase project.

```sh
npm install
npx playwright install chromium
npm test
npm run test:rules
npm run test:shop
```

Keep the storefront and [Firestore rules](firestore.rules) in sync. The separate admin login requires the configured verified email, password sign-in and the `admin` claim.
