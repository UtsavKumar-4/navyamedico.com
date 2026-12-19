# Local browser staging — 19 December 2026

Tested the security branch with a real headless Chromium browser, Firebase Web SDK 10.7.1, local Auth and Firestore emulators using the demo project `demo-navya-stage`, and synthetic users/orders. The staging copies use only localhost emulator endpoints and local SDK libraries; outbound browser requests were blocked, production Firebase was never used. No deployment or live data changes.

## Result: 18 browser checks passed, Google popup not completed
- Unverified admin rejected; simulated email verification completed, verified account without claim rejected.
- Admin with verified email and boolean claim created catalog product and saved UPI settings.
- Direct unauthenticated retail and wholesale visits redirect to login.
- Email/password signup and repeat login reach dashboard.
- Retail COD order saved under UID; customer tracks own order.
- Another customer cannot view that order via ID or history.
- Wholesale UPI QR renders and order is saved with payment pending (no money transferred).
- Admin sees both orders and updates status; customer sees new status.
- Customer logout prevents subsequent access, customer cannot open admin dashboard, admin logout clears visible order content.
- At 390 px viewport both retail and wholesale account and tracking controls operate.
- No uncaught page JavaScript errors during passed checks.

## Defects fixed
1. `login.html` triggered dashboard navigation twice (sign-in handler and auth state observer). Retain the auth-state observer as the single redirect. Signup and repeat login verified in browser afterward.
2. Retail/wholesale hid Account and Track Order below 700px. Added a wrapping mobile actions row and made these buttons visible. Both pages retested at 390px.

## Remaining pre-release gates
- Google sign-in popup did not open in this isolated browser because the required external Google API script was blocked; UI returned auth/internal-error. The real Google OAuth flow is **not verified**. Test it in an approved staging browser with configured authorized domain and Google's scripts accessible. Do not interpret the incomplete test as a production provider failure or as a pass.
- No actual payment was made. Manual reconciliation of payments, prices, inventory and prescriptions remains required; see SECURITY-MIGRATION.md.
- Live Firebase integration, production domain and device testing remain pending. Do not merge or publish rules until owner approval and remaining gates are resolved. Existing restrictive rules should not be relaxed to test production.
