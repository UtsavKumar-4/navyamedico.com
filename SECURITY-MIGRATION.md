# NAVYA MEDICO — security migration (not deployed)

This review branch contains the admin and customer-side authentication changes, Firestore rules, and regression tests. Do not deploy automatically. Production data and rules are unchanged.

## Access
- Firebase Authentication's existing email/password and Google sign-in flow remains.
- Retail and wholesale require an authenticated session, including direct page navigation. The phone field is delivery contact information only, not identity.
- Customer account/history and order tracking use Firebase UID, not a phone number. Customers cannot edit, delete, or view another user's order or a legacy order with no UID.
- Admin requires authenticated, verified `navyamedico2020@gmail.com` with the boolean custom claim `admin: true`. The rules enforce all three checks. Admin alone may write catalog/settings and update order status. The admin cannot delete orders or modify their owner, total or payment fields via the client.
- The catalogue and payment settings are readable only by signed-in users. Unknown paths are denied by default. Catalog and UPI settings must be populated by the admin if absent; the client no longer seeds them.

## Checkout limits and remaining risks
- Retail ₹500 and wholesale ₹2,000 minimums remain. Max 5 distinct products per order, quantity 1–50 per item, total at most ₹10,000,000. The 5-line cap is deliberate: emulator checks demonstrated larger unrolled item-validation rules exceed Firestore's 1,000-expression request limit. Larger wholesale orders must be split or handled directly until a trusted checkout backend is added.
- Rules validate each line's shape and integer quantity/price, arithmetic sum, ownership, initial status, payment status, and bounded timestamp. User-supplied prices, item names, inventory, and payment claims are NOT trusted store prices or payment verification. An authorized customer could submit a structurally valid but altered order request. Verify every order's catalog prices, inventory, prescription and bank/UPI receipt manually before confirmation and dispatch. UPI QR/deep-link is retained for manual collection only; no gateway or payment reconciliation is implemented. Do not use customer-submitted totals as confirmed revenue. A trusted backend (authoritative products/prices, inventory transactions, rate limits, and payment verification) is required for automatic fulfillment/production payment automation.
- Legacy phone-only orders stay admin-only; do not assign a UID merely on matching phone numbers. Link only after independently verifying ownership. No data migration has been performed.
- Admin's catalog remains a shared document; concurrent admin editing can overwrite changes. Larger catalog or inventory operations should use per-product documents and transactions.
- Firebase Auth remains shared across pages; logging out of a shop also signs out the Firebase session.

## Reproduce tests locally
Use Node 20+ and Java 21, not production credentials:
1. `npm install`
2. `npm test` (mock DOM/Auth/Firestore client tests)
3. `npm run test:rules` (real Firestore Emulator, demo project only)

The emulator test intentionally uses project `demo-navya-migration` and creates synthetic records. No production account or document is required. These are not full live browser or live-payment tests.

## Release checklist — owner approval required
1. Confirm the live project's currently published rules; retain deny-all while preparing.
2. Back up or export existing data securely. Check catalog/settings schema and UPI ID; if no catalog, populate it via verified admin. Never expose customer PII in screenshots.
3. Verify the actual admin's email and boolean claim, and reauthenticate to obtain a fresh ID token. Ensure email/password and Google sign-in work.
4. Test staging/mobile/browser flows using two separate customer accounts and the admin account, including own/foreign/legacy tracking, order placement, no cached data after logout, UPI settings and manual payment.
5. Review the five-product cap and manual verification workflow with the store owner. Do not deploy if the store needs automatic order/payment verification; implement a trusted backend first.
6. Only with explicit owner approval, coordinate the revised rules and matching site release together. Confirm the deployment target is `navya-medico` and that no existing preview or workflow auto-publishes. Keep a rollback plan that never broadens access (deny-all if needed); reverting to the old public order reads is unsafe.

## Local browser staging follow-up
See STAGING-REPORT.md for the isolated browser results (18 checks passed), fixes to duplicate login redirects and mobile header controls, and the subsequent successful simulated Google OAuth popup (5/5 checks). Live OAuth configuration remains unverified. No deployment performed.
