# Navya Medico Pharmacy ERP

This branch adds one offline practice counter to the earlier unified inventory work. It does not import Marg, install anything on the laptop, change the live site or activate payments. Keep the existing billing process and original records intact. Use fictional data throughout this pilot.

## Try it on one laptop

Run `node erp/build.cjs` at the repository root or use the supplied portable HTML. Open it in a current Chrome or Edge profile with normal storage enabled. No internet, sign-in or installer is needed for the portable practice edition. The file contains its styles, scripts and five fictional stock items. The Hindi guide opens from **कैसे चलाएँ**.

1. Try **New sale** and find NM01. A walk-in pays ₹50 a strip. **Sample Clinic** gets ₹10 and **Demo Dealer** gets ₹9. For Sample Clinic enter 10 and add the line. Ten paid strips plus two bonus strips cost ₹100. In this fictional example check payment received, press F10 and print or save the preview. The 120 starting strips become 108.
2. **Stock & batches** shows stock, cost and expiry. F2 opens a sale, F3 a purchase, F4 stock and F6 the register. A scanner that sends a barcode and Enter can use the search field. Confirm the selected batch before adding.
3. Sample entries reset on reload. Use **Open private book** to create an empty practice book with a new passphrase. Add supplier and customer ledgers under **Parties**, then add products in **Item master**. Select units per pack and packs per box before receiving stock. Set size to one for indivisible packs.
4. Receive supplier stock under **Purchase**. Enter the supplier bill number, batch, expiry month, MRP, rate per pack, paid quantity and bonus packs separately. For a 100 + 20 purchase enter 100 and 20. Purchase bonus increases stock and spreads cost across all units. The counter customer bonus is separately configurable per SKU, channel, batch and end date. It grants whole free packs. A volume discount replaces the item discount. An explicit line discount overrides the automatic percentage.
5. Select full settlement, part payment or credit. A balance requires a named ledger. Confirm funds independently. **Accounts** posts receipts and supplier payments against a specific bill or oldest dues first. Excess payment becomes an advance. Expenses, cash transfers and opening capital have their own vouchers.
6. **Returns & scrap** accepts individual base units against the original bill. Proportional amounts include bonus units. Returns reduce outstanding dues first. A paid portion requires confirmation of a cash refund. Returned and damaged goods enter quarantine. Supplier returns can draw from quarantine. No automatic resale or physical disposal is performed.
7. **Reports** shows the day book, trial balance, counter margin and estimated profit, outstanding balances, reorder and expiry lists. Dates are in India time. Monetary totals use integer paise. Opening capital must be recorded for meaningful cash totals. The web stock view reports confirmed online value separately. Online sales are not posted to the local profit and loss ledger.

## Save and recover

- The HTML file does not contain your saved book. The private practice book is stored in IndexedDB on this device and profile. File-origin storage behavior varies. Keep the HTML at the same location. Avoid private browsing. Keep a separate recoverable backup before moving the file or changing browser settings.
- **Backup & sync → Download encrypted backup** exports the full practice book including pending changes. The last previous save is also available. Back up daily and test recovery in an empty profile. Choose **Open private book → Restore or recover**, enter the original passphrase and select the JSON backup. An existing book cannot be overwritten. There is no passphrase reset.
- A local key is derived using PBKDF2 with SHA-256 and 600,000 iterations, a random salt and AES-GCM with a fresh IV per save. On lock the app clears visible entries and the in-memory login token. Private sessions time out after 15 minutes of inactivity. The passphrase is shared by whoever uses this book. This pilot has no separate cashier role, remote wipe, immutable fiscal audit system or protection against a compromised device.
- Never run a recovered copy in parallel with the original. Two tabs with stale revisions cannot both save. A stale backup on a different device can still produce unsynced duplicate offline transactions. Reconcile all stock and numbers before resuming from a backup.

## Online workflow for separate staging

The standard HTML and repository counter page have networking disabled. The other storefront pages retain their existing project configuration. Do not run those pages against production for testing. Use the local emulator suite below. For a future remote test, use an isolated Firebase project for all pages, matching rules and functions, and a verified administrator with the required email and custom claim. Real hosting, Firebase billing, access changes and release all require separate approval.

- The optional builder accepts a second argument after the output file, for example `node erp/build.cjs Practice.html /outside/repo/test-config.json`. The JSON has only `project` and `key`, the staging project ID ending in -test or -staging and that project's public web API key. Never use a service account key. Build a separate copy for that project. The admin session token stays in memory. Reconnect after expiry.
- A linked test copy sends the complete practice journal to the authorized staging backend. A second browser can sign in with the verified admin account from the lock screen to view a read-only snapshot. Use one writing laptop. After sign-in new entries sync on save, reconnect or a pending retry. Refresh to see new website activity. There is no unattended desktop service when the page is closed.
- Only whole packs explicitly reserved in **Web stock** go online. A reservation removes them from the counter first. Local sales never consume these packs. On sync, server transactions publish separate retail and wholesale projections. The public client cannot write the private book or read other-channel rates through the retail projection. Access to wholesale requires the existing verified account approval in Admin. The third dealer price and bonus rules are counter-only.
- Never receive the same physical goods through both the ERP and legacy operations panel. ERP batches are blocked from legacy POS and price updates. To bring packs back, sync and request a recall while online. A pending recall blocks further changes until resolved. A received reply or idempotent retry must confirm the stock move. Already reserved or sold packs cannot be recalled.
- A new online order reserves stock. Admin review and **Confirmed** create one numbered WEB bill in the same transaction as the status update. An eligible cancellation voids it and restores stock once. A previously downloaded copy cannot be recalled. Use **My account → View confirmed order bills** or **Admin → Orders → View bill**. The printable HTML preserves Unicode. A compact PDF is generated for Latin ASCII data. Order confirmation does not verify payment. COD only online. No payment gateway, settlement automation or email delivery.
- This small pilot replays a compressed journal on sync. The server accepts up to 40 entries per request, 3 MB uncompressed JSON, 100,000 events, 350 allocated lots including sold lots, and 120 changed lots per transaction. Oversized changes can stop sync. Do not use it for long-running production accounts. Offline-only practice logs are capped at 16 MB. Replace the full replay scheme with incremental, monitored storage before scaling.

## Verification

Install dependencies from the project root with `npm install` and `npm --prefix functions install`. Use the target Node 22 runtime for deployment qualification. Browser checks use Playwright with a local Chromium executable specified by CHROMIUM_PATH or its installed Chromium. The Firebase emulator suite needs Java.

| Command | Observed locally |
| --- | --- |
| `npm test` | 41 tests passed, including authentication, privacy, transactions, schemes, GST estimates, returns, accounting and backup integrity |
| `npm run test:rules` | 8 Firestore emulator tests passed, including Admin SDK contention and role restrictions |
| `npm run erp:browser` | 3 Chromium scenarios passed offline, including print to PDF, barcode input, dual-tab protection, backup restore and layout at 390, 1024 and 1366 pixels |
| `npm run erp:integration` | 2 end-to-end scenarios passed with disposable Auth and Firestore emulators, the real callable handlers on loopback, lost-response retry, customer PDF access and cancellation |

The test host used Node 24 and Linux Chromium 141. The Functions emulator worker could not open a Unix socket on this host. The integration suite runs the exported onCall handlers through a local HTTP test server. The invoice test uses local Firebase compat libraries. No production account, live login or deployed function was contacted in these tests.

## Before considering commercial use

These are practice receipts with estimated inclusive tax. Validate pharmacy licensing, prescription records and controls, legal invoice format and numbering, GST registration, tax treatment, rounding and returns with the responsible professionals. Complete cashier permissions, device protection, backup drills, reporting reconciliation, web reservation timeouts and abuse controls. Test a real Windows laptop, printer, barcode hardware and isolated staging project, then obtain owner approval before any cutover. Keep Marg for actual billing in the meantime.
