# Approved-only wholesale access

Branch based on security/full-site-audit. No live deployment.

## Dealer workflow
1. Home, retail and dashboard wholesale links open wholesale-access.html. A new buyer enquires by WhatsApp or phone, providing business and applicable licence information directly to the shop. The web page has no public wholesale signup; it does not collect licence documents.
2. After manual approval, in Firebase Console > Authentication > Users, create the account with the buyer's exact email and a unique random temporary password, or identify an existing verified buyer account with the correct UID. Do not email/share a permanent password; send a password reset email so the buyer can set their own password. The buyer can also use Set / reset password on the access page. They must verify their email before access.
3. In Admin > Medicines & stock > Wholesale customer approval, enter the exact Firebase Authentication UID and the email shown in Authentication, and click Approve account. This is a Firestore access record, not account creation. Only the verified claimed admin can approve/revoke. Revoke access by entering the UID and selecting Revoke access.
4. Customer opens wholesale-access.html and signs in with the approved email/password. The access page checks email verification and server approval. A direct URL to wholesale.html checks the same approval before loading catalogue listeners. Cached approvals are rejected; server revocation clears session, cart and listeners.
5. Existing retail account registration and Google login remain unchanged. A public retail signup does not grant wholesale permission.

## Catalogue and cutover
- Admin > Medicines & stock > Catalogue selector: Retail catalogue (navya_medico/catalog), Private wholesale catalogue (navya_medico/wholesale_catalog). Both use the existing medicine form and separate transactional saves. The wholesale catalogue starts empty; manually add private rates and stock. Do not put wholesale prices into the retail document, or commit private prices into public HTML/Git. No production data was copied or modified.
- Retail and wholesale inventory are separate allocations, not a shared real-time inventory system. Maintain them carefully; staff still verifies actual stock and prices before confirmation. No automatic stock deduction or payment verification introduced.
- Firestore rules gate private catalogue reads and new wholesale orders by current approved UID and verified matching email. No customer can approve their own account. Admin may read/edit the private catalogue directly. Existing orders remain readable by their original owners including past wholesale orders; revocation does not erase prices a buyer already received. Prior publicly shared rates cannot be retroactively hidden.
- Deploy only after reviewing existing retail catalogue for private rates and legacy data, populating private catalogue, and scheduling the coordinated client/rules cutover with approval. Because Firestore rules and UI are separate deployment surfaces, publish compatible rules no later than the client. Test with isolated test accounts first; production account creation, rule publication, merge and deployment were not performed.

## Test results
21 JavaScript VM tests passed, including approved, denied, cached, revoked, separate catalogue, signup unavailable and admin tests.
7 Firestore emulator tests passed (demo project) including approved five-line wholesale order, wrong UID/email, missing verification, direct API order denial, revocation and customer inability to self-approve.
Real Chromium smoke test could not start because browser binary was missing in execution environment; live Firebase and real customer accounts not tested.
