# NAVYA MEDICO — Razorpay test-only foundation

This is an isolated staging integration, not a production deployment. Existing
retail.html, wholesale.html, admin.html, firebase.json and firestore.rules are
unchanged. No customer records, keys, bank details, prescriptions or actual
payments belong in this test project. Do NOT deploy to navya-medico.

## Security design

The server accepts only test projects (demo-navya-payments or an intentionally
separate navya-medico-payments-test-* project) and rzp_test_* keys. The test-only
rules forbid all customer/admin document writes. A trusted fixture seeder must
create synthetic orders and catalogue records using the Admin SDK for the
isolated project. Existing order and catalogue shapes are used. Set the admin
custom claim on a verified admin identity in the test project separately;
do not copy accounts or production tokens.

1. Admin reviews stock and product eligibility before calling approveTestOrder.
   The server rechecks catalogue price, name, pack, stock, quantity, retail/
   wholesale minima and exact order total. Rx and ambiguous categories are blocked
   in this sandbox. It freezes the expected amount in paise and creates a single
   Razorpay test order (partial payments disabled).
2. The order owner calls getTestCheckout. The checkout adapter only accepts
   test keys. All secrets stay in server-side Secret Manager.
3. Checkout callback is verified on server (HMAC over server-stored order ID
   and payment ID); the server independently fetches the payment from Razorpay.
   Webhook uses raw bytes and separate secret, then independently fetches payment.
4. Only matching captured UPI payment, INR, exact amount, and no refund can
   produce Test payment verified. Firestore transaction stores a unique payment
   record and updates the intended order exactly once. Browser status is not proof.
   A failure or dismissal never marks paid. No real fulfillment or revenue.
5. An uncertain gateway create leaves a locked intent. Do not blindly retry;
   reconcile its receipt in test dashboard. Refunds, reserved inventory, recovery,
   event ledger and production fulfillment workflow are not implemented here.

## Run free offline unit tests
```
node --test payment-stage/test/core.test.cjs
node --check payment-stage/functions/index.cjs
node --check payment-stage/checkout.js
```
These tests use synthetic data only. They do not exercise real Firebase or
Razorpay endpoints. Install dependencies and run Firebase emulators after
setting up your test account and local secret configuration. No paid Firebase
upgrade is required for local emulators. A public staging webhook requires
separate deployment/billing approval; don't use real order data.

## Next actions — owner
1. Create a Razorpay account at https://dashboard.razorpay.com/ with correct
   medical-store business category. Confirm eligibility, required licences,
   KYC and exact charges in writing before real payments. A permanently free
   platform fee is not guaranteed. Do not use an unrelated category to bypass restrictions.
2. Select Test Mode and generate test API keys. Never share secrets in chat or
   commit them. Use Firebase Secret Manager or emulator .secret.local
   (ignored by Git). Names: RZP_TEST_KEY_ID, RZP_TEST_KEY_SECRET,
   RZP_TEST_WEBHOOK_SECRET.
3. Choose a dedicated test project, seed fictional non-Rx goods and dummy
   customer orders (see core.test.cjs for data shape). Enable Firebase Auth.
4. In a staging copy of the existing admin, retail and wholesale pages, use
   ONLY the staging Firebase config, Firebase Functions compat SDK and
   https://checkout.razorpay.com/v1/checkout.js. Initialize Functions in
   asia-south1; construct createNavyaTestPaymentAdapter(app, functions).
   Admin calls approve(orderId) after explicit review; customer calls
   checkout(orderId) after order creation. Display authoritative order
   paymentStatus from Firestore, including the literal TEST label.
   Existing production UI is intentionally not wired yet to prevent use with
   production credentials; don't enable legacy QR and gateway checkout together.
5. Run integration tests with real sandbox account: callback, signed webhooks,
   duplicates and concurrent payments, wrong amounts, failed/dismissed checkout,
   refunds, auth isolation, mobile checkout and order expiry/recovery.
6. Before any production merge: complete merchant approval, pricing acceptance,
   Chrome security warning resolution, approved prescription/stock workflow,
   backend and rules review, separate production credentials, refund/reconciliation,
   production browser and sandbox tests, and explicit owner approval.

## Local demo UI (after installing dependencies and configuring test keys)
From payment-stage, use Firebase CLI to start emulators:
```
firebase emulators:start --project demo-navya-payments
```
In a separate terminal:
```
cd functions
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 FIRESTORE_EMULATOR_HOST=127.0.0.1:8089 node seed-emulator.cjs
cd ..
python3 -m http.server 8000 --bind 127.0.0.1
```
Visit http://127.0.0.1:8000/local-checkout.html and use the printed synthetic
credentials and order ID. No production credentials. Admin approves, signs out,
then customer signs in and opens checkout. Verify status by reading server.
This interactive demo has not been run, because test keys and dependencies are
not available in the current environment. External webhooks require a publicly
reachable separate test endpoint; local callback verification can be tested
without a public webhook.
