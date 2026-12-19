# NAVYA MEDICO security and functionality audit
Scope: all 16 tracked files at main commit 5ca27595a6cdca0e09d187569530632c2754f2db. Source inspection plus isolated JavaScript and Firestore emulator tests. Payment gateway work deferred; no production writes, merge or deployment.

## Findings and fixes
- High: homepage inserted an account display name into HTML; now uses textContent rather than markup.
- High: admin controls stayed available after cached/offline snapshots; readiness revoked for cached and pending-write snapshots. Shared catalog/settings saves use transactions with optimistic version checking, avoiding ordinary concurrent whole-document overwrite.
- High: checkout accepted unknown stock, expired items, and stale name/pack details. Require valid stock and current catalog metadata and refuse invalid pricing and expiry; cap cart additions and prevent edits during submit. Prescription category always displays Rx requirement.
- Medium: checkout accepted malformed phone and missing delivery/pickup information. Normalize phone and validate client and rules; address mandatory for submissions.
- Medium: login displayed raw provider errors and allowed overlapping operations; now generic messages, neutral reset response, single-flight login actions, password cleared, initial switch works.
- Medium: dashboard showed account navigation before authentication; now hidden until auth and clears identity on sign-out.
- Medium: enquiry form gave a false success without transmitting; replaced with explicit existing call/WhatsApp contact links. No details automatically shared.
- Medium: admin price/stock inputs accepted invalid numeric values; stricter bounds; cancelled orders excluded from requested-value metric (not revenue).
- Firestore: existing verified admin claim and exact email, owner-only orders, deny-by-default still intact. Phone format validation added; valid five-item orders remain supported. Duplicate item IDs remain possible in direct API requests (UI cart is keyed by ID); a stricter rule exceeded the emulator expression limit. Staff must consolidate duplicates before fulfillment.
- Existing Google verification file preserved. No payment verification claims changed.

## Tests
- npm test: 18 passed, no failures (VM-based tests, mocked Firebase auth and UI).
- npm run test:rules: 6 passed, no failures using demo-navya-migration only (actual Firestore emulator, synthetic records).
- Test cases cover unauthorized/revoked admin, cached state, concurrent updates, XSS rendering, auth flow, order ownership, stale/invalid catalog, phone and address, rules allow/deny paths.
- Tests do not authenticate against real Google OAuth, inspect live Firestore contents, or confirm banking/network transactions.

## Before approval / production
- Check live catalog records have numeric stock and MRP, valid expiry month when present, and a string pack. Missing/invalid stock is now unavailable; missing pack records are excluded. Confirm with the shop before publishing.
- Do a non-production real-browser staging run with test Firebase accounts for signup, login (including Google), logout, verification, and retail/wholesale/admin workflows; confirm real project settings, authorized domains, admin claim and current rules. Avoid testing passwords on Chrome's flagged site until resolved; inspect the warning with Google Safe Browsing/Search Console and rotate reused or exposed credentials.
- Client-generated totals, stock and payment are not trustworthy. Staff must independently validate every order including prices, stock, prescriptions, payment and duplicate items. Trusted server-side order pricing, inventory transactions, abuse prevention, payment webhooks and data model migration remain future work. Manual UPI before placing an order still carries reconciliation risk; automatic payment remains deferred. Do not represent payment as verified.
- Firebase public client config is not an admin credential; rules and restricted APIs matter. Review project IAM, App Check, password policy, email enumeration protection, API restrictions, Git history for legacy hardcoded passwords, and third-party dependency updates. Rotate any historical reused password. No claim that all possible bugs were found.
- No production merge or deployment in this audit. Update production rules and application together only after staging compatibility and user approval.
