# NAVYA MEDICO security migration

These changes are for review. Live data and rules have not been updated by this branch.

## Access and checkout

See [Wholesale approval](WHOLESALE-APPROVAL.md) for instructions, the data model, order limits and tests.

- Retail accepts email/password and Google. Customers can only read their own orders, scoped to the store. Older orders without a UID stay admin-only. Never associate an order using the contact number alone.
- An active approval tied to the verified email and Firebase UID, plus password sign-in, is required for buyer access to wholesale data. Review requests carry no permissions.
- Admin uses a separate named Firebase app and browser session. It requires the verified email `navyamedico2020@gmail.com` and the boolean `admin` custom claim. Firestore checks all three conditions. Sign out of admin separately from customer pages.
- The admin manages decisions, catalogues and settings and can update order status and stock allocation. Rules block order deletion, reassignment and payment or total edits through the website.
- Rules check new requests for structure, sums in paise, timing, buyer identity and initial payment status. Only the admin confirmation transaction allocates inventory. Check each prescription, price and payment before dispatch.
- Catalogue edits use transactions and version checks. Reopen the item after a conflict. A larger inventory may require one document per product.

## Release checklist — owner approval required
1. Review the live project's published rules and preserve existing restrictions during preparation.
2. Back up or export existing data securely. Check catalog/settings schema and UPI ID; if no catalog, populate it via verified admin. Never expose customer PII in screenshots.
3. Verify the actual admin's email and boolean claim, and reauthenticate to obtain a fresh ID token. Ensure email/password and Google sign-in work.
4. Test staging/mobile/browser flows using two separate customer accounts and the admin account, including own/foreign/legacy tracking, order placement, no cached data after logout, UPI settings and manual payment.
5. Review the five-product cap and manual verification workflow with the store owner. Do not deploy if the store needs automatic order/payment verification; implement a trusted backend first.
6. Only with explicit owner approval, coordinate the revised rules and matching site release together. Confirm the deployment target is `navya-medico` and that no existing preview or workflow auto-publishes. Keep a rollback plan that never broadens access (deny-all if needed); reverting to the old public order reads is unsafe.

See [Staging results](STAGING-REPORT.md) for this branch. Real OAuth consent and production settings still require release checks.
