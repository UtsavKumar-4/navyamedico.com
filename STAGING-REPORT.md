# Website and wholesale tests · 20 December 2026

The checks below apply to `feature/website-wholesale-access`. The older results further down describe the previous website, when retail users could still enter wholesale.

| Check | Result |
| --- | --- |
| `npm test` | 26 passed |
| `npm run test:rules` | 9 passed against the Firestore emulator |
| `npm run test:shop` | 9 browser scenarios passed against the Auth and Firestore emulators |

The browser suite used Chromium, the Firebase Web SDK 10.7.1 and demo users. External requests were blocked. For Google sign-in, an isolated local relay substituted for Google's external iframe library. The popup used Firebase's simulated Google provider and the resulting provider was checked. Real Google consent, email delivery, Chrome Safe Browsing, production data, payments and deployment were outside this test.

1. An isolated admin session created the shared batch and kept the private price out of the retail document.
2. Guest and pending applicants could not access the catalogue through a direct link.
3. A retail buyer signed in on a 390 px viewport, searched by company and opened the enquiry form.
4. Admin approved an enquiry. The buyer requested 200 packs at ₹10 against a ₹50 retail listing. Stock stayed at 300 until confirmation.
5. Admin confirmed and then cancelled. Both views showed 100 packs and then 300 again.
6. Declining a different enquiry left retail access intact.
7. A reapproved buyer signed in by password, checked order history and signed out.
8. Revocation removed wholesale access from the open page, blocked direct re-entry and allowed the operator to sign out separately.
9. The emulated Google provider could access retail and could not unlock wholesale.

The rules suite independently checks self-approval, changed email, verification, wrong provider, order ownership, revocation, quantity limits and a five-line wholesale order. All records were synthetic.

---

## Historical tests · 19 December 2026

Tested the security branch with a real headless Chromium browser, Firebase Web SDK 10.7.1, local Auth and Firestore emulators using the demo project `demo-navya-stage`, and synthetic users/orders. The staging copies use only localhost emulator endpoints and local SDK libraries; outbound browser requests were blocked, production Firebase was never used. No deployment or live data changes.

## Initial result: 18 browser checks passed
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
- Real Google OAuth and production authorized-domain configuration remain unverified. The local simulated provider popup was subsequently tested successfully; see follow-up below. Test an actual Google account using an approved staging browser/domain before production release.
- No actual payment was made. Manual reconciliation of payments, prices, inventory and prescriptions remains required; see SECURITY-MIGRATION.md.
- Live Firebase integration, production domain and device testing remain pending. Do not merge or publish rules until owner approval and remaining gates are resolved. Existing restrictive rules should not be relaxed to test production.

## Google sign-in follow-up — 19 December 2026

**5/5 additional local browser checks passed.** A Chromium browser loaded the official public Google API scripts necessary for the Firebase SDK's popup implementation. Only these static scripts were retrieved externally; Auth and Firestore traffic remained on localhost demo project `demo-navya-stage`, and all other external requests were blocked. The Auth Emulator's simulated Google provider popup was used; no real Google account or production token was entered.

1. Actual Sign in with Google button opened the emulator popup, accepted a synthetic Google account, redirected to the welcome dashboard, and returned a Firebase session whose token sign-in provider was `google.com`.
2. Google-authenticated customer accessed Retail and saw only the account's own order history.
3. Google-authenticated customer accessed Wholesale.
4. Google-authenticated non-admin customer could not enter the Admin dashboard.
5. Sign-out cleared the Firebase session and direct Retail access redirected to login.

Total recorded checks: 17 earlier automated checks and 23 local browser checks (18 initial + 5 Google follow-up). No production account, database, merge, or deployment was used. The live OAuth consent/account selection and authorized domains remain a release check; actual Google credentials must only be entered by the account holder in a legitimate Google prompt.
