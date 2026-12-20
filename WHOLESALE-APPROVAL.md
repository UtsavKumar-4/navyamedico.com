# NAVYA MEDICO website · wholesale access

This branch is for review. It does not change production rules, modify production records, import Marg data, generate bills or verify payments.

## How to approve a buyer

1. **New enquiry.** Home, Dashboard and Retail link to `wholesale-access.html`. A business can contact the shop by phone or WhatsApp without an account. An existing customer can sign in, verify the email and submit the business name, town and phone directly on the site. The form saves one private request per Firebase UID. There is no public dealer registration.
2. **Review.** Check the business, contact person and applicable licence independently. Keep passwords, OTPs, patient details and document photos out of enquiries. In **Admin → Wholesale requests**, search the business and choose **Approve** or **Decline**. A verified email or a submitted form alone gives no wholesale permission.
3. **Phone and WhatsApp.** Enquiries outside the website do not appear automatically in Admin. After review, locate the buyer in Firebase Authentication. If necessary, create an email/password account with a unique random initial password. Have the buyer use the reset email to set a private password. Under **Review a phone or WhatsApp enquiry**, enter the exact Authentication UID and email. The approval button saves a decision and does not create a Firebase user or send a message.
4. **Buyer login.** The approved email acts as the ID. A buyer who signed in with Google can choose **Switch account → Approved login → Set or reset password by email**, then sign in by password with the same verified identity. For a pending session, select **Check status** after approval. New or changed identities need a fresh review. If the email of an existing UID changes, revoke its access and reconcile both records under trusted administration before reissuing access.
5. **Revoke.** Choose **Revoke access** on the account. A connected buyer loses catalogue access and sees the enquiry page. Firestore also blocks the buyer's wholesale orders and history. Reapproval is a separate, confirmed action. Previous copies or screenshots cannot be recalled.

## Rates and stock

In **Admin → Medicines & stock → Retail catalogue**, enter the retail MRP, discount and available packs. Tick **Also sell this batch wholesale with shared stock** and set **Private wholesale price per pack**. For a ₹50 retail sale and a ₹10 wholesale sale, set MRP ₹50, discount 0 and private rate ₹10. The example is for testing. The branch contains no live prices.

| Record | Who can read | Purpose |
| --- | --- | --- |
| `navya_medico/catalog` | Signed-in customers and admin | Retail product details and stock |
| `navya_medico/wholesale_catalog` | Approved password-authenticated buyers and admin | Wholesale listings, private rates and stock |
| `wholesale_enquiries/{uid}` | Corresponding customer and admin | One immutable customer submission with verified email and server timestamp |
| `wholesale_access/{uid}` | Corresponding customer and admin | Decision, approved email, review time and permission |
| `orders/{orderId}` | Owner for the relevant store and admin | Requests, fulfilment status and stock allocation flag |

The website saves both versions of a linked batch in one Firestore transaction. Wholesale rates are stored in paise only in the private listing. Edit shared products from Retail. Unticking the box removes the linked wholesale listing on save. Existing independent listings keep separate inventory. Reconcile old records before linking them to avoid double-counting.

- **Placed** records an order request. No packs are reserved. Check the buyer, current rates, stock, prescriptions and payment independently.
- **Confirmed** checks the latest batch, available quantity, expiry when supplied, rates and total in the admin application. A wholesale confirmation also checks current approval. A transaction deducts the units from both views of a shared batch.
- **Cancelled** restores the units once if the order has an active allocation. Previously confirmed orders without that flag require manual reconciliation. Delivered and cancelled orders are final in the panel.
- Retail minimum is ₹500 with at most 50 packs per line. Wholesale minimum is ₹2,000 with at most 1,000 per line. Both accept up to five product lines. For example, 200 packs at ₹10 meet the wholesale minimum.

## Verification and release

Use a clean install with Node.js, Java and Chromium for Playwright. Run `npm install`, `npx playwright install chromium`, `npm test`, `npm run test:rules` and `npm run test:shop`. Set `CHROMIUM_PATH` to use an existing Chromium binary. The browser test uses the locally installed Firebase Web SDK, demo projects and synthetic identities. It blocks public requests and substitutes the external Google iframe transport for the local Auth emulator. Production OAuth consent and real email delivery are outside this test.

Before a release, audit the live retail catalogue for private rates, back up the data and rules, confirm the verified admin claim and review access for existing dealers. Check the production host and the earlier Chrome warning separately. Use staging to check actual authorized domains, OAuth, verification and reset emails. After owner approval only, coordinate the matching Firestore rules and website, including `shop-stock.js`. Keep restrictive access during rollout and rollback. Never use an older open policy as a fallback.

Customer-submitted prices and payment fields are untrusted. The admin client performs the confirmation checks. A privileged actor with direct write access could bypass client logic. A trusted server is needed for unattended fulfilment or payment reconciliation. Each catalogue remains one Firestore document, so watch document size and concurrent edits as inventory grows.
