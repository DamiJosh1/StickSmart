# StickSmart Batch 1 & Batch 2 — Payload-First Security Specification

## 1. Core Security Invariants (Batch 1 Preserved + Batch 2 Extended)

1. **Zero-Trust Global Deny**: Any path not explicitly matched under `/databases/{database}/documents` or `/b/{bucket}/o` is denied for both read and write.
2. **PII Isolation**: `/users/{uid}` is strictly readable and updatable ONLY by `request.auth.uid == uid`. No user may read or enumerate other users' email, phone, or profile data.
3. **Self-Registration Cleanliness**: Creating `/users/{uid}` MUST NOT assign privileges, roles, `ownerUid`, or an active merchant (`activeMerchantId == null`, `status == 'active'`, `onboarding.state == 'not_started'`).
4. **Atomic Onboarding (`createBusiness`)**: Creating `/merchants/{merchantId}` requires simultaneous (`existsAfter` / `getAfter`) creation of `/memberships/{merchantId}_{uid}` with `roleId == 'owner'` and `status == 'active'`, plus initial `counters.storeCount == 1` and `counters.memberCount == 1`.
5. **Membership Authority & Instant Revocation**: Store, role, and merchant access derives exclusively from `/memberships/{merchantId}_{uid}` with `status == 'active'`. Setting `status` to `suspended` or `removed` synchronously revokes access.
6. **Invitation Security**: Invitations store SHA-256 `tokenHash` only (64 lowercase hex chars). Raw invitation tokens NEVER persist in Firestore. Accepting an invitation requires `request.auth.token.email_verified == true` and `request.auth.token.email.lower() == resource.data.email`. Invitations cannot grant `owner` role.
7. **Immutable Audit Trail**: `/merchants/{merchantId}/audit_logs/{logId}` strictly denies all `update` and `delete` operations. Every entry requires `createdAt == request.time`, `actorUid == request.auth.uid`, and valid structural metadata.
8. **Store Last-Active Guard & Scope**: Archiving the primary store or dropping `counters.storeCount` below 1 is denied. Members with `storeAccess == 'selected'` can read only stores and store-bound operational documents whose `storeId` is listed in `storeIds`.
9. **Path Hardening & Boundary Enforcement**: Every document ID variable passes `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), and every string/list validates exact `size()` bounds.
10. **Server-Only Financial & Stock Ledger**: Clients can NEVER create, update, or delete `inventory_movements`, `stock_balances`, `movement_keys`, `operations`, `counters`, `barcode_index`, `sku_index`, confirmed `sales`, `sale_items`, `payments`, `returns`, `purchases`, `purchase_items`, `goods_receipts`, `suppliers`, `expenses`, `transfers`, `financial_summaries`, or `integrity_issues`.
11. **Zero Fixture Pollution (`isFixture` Rejection)**: Production Security Rules explicitly reject any document containing the `isFixture` key across all Batch 2 collections.
12. **Finance Redaction & Self-Approval Prevention**: Raw `sale_items`, `purchase_items`, and `financial_summaries` require `finance.view` for direct reads; server operations redact cost/COGS/profit fields for callers without `finance.view`. Adjustment/discrepancy approvers cannot approve their own request unless the actor is the merchant owner.
13. **Sensitive Data & AI Boundary**: Payment reference fields reject Luhn-valid 13–19 digit card number sequences. Gemini AI (`parseSaleText`) runs exclusively server-side and can only produce `draft_ai` records with zero stock effect.

---

## 2. Batch 1 & Batch 2 Adversarial Attack Payloads (All Must Return `PERMISSION_DENIED` or `FORBIDDEN`)

1. **Unverified Email Spoofing on Invitation Accept**: Attacker with `email_verified: false` attempts `update` on `/invitations/inv_1` -> **DENIED**.
2. **Self-Privilege Escalation During Signup (`users/{uid}`)**: Setting `role: "owner"` or `activeMerchantId` on `/users/{uid}` -> **DENIED**.
3. **Shadow Field Injection on User Update**: Setting `emailVerified: true` on `/users/{uid}` -> **DENIED**.
4. **Cross-User PII Read**: Reading `/users/usr_b` as `usr_a` -> **DENIED**.
5. **Orphaned Merchant Creation**: Creating `/merchants/mer_fake` without atomic owner membership & primary store -> **DENIED**.
6. **Self-Granted Membership Escalation**: Cashier updating `/memberships/mer_1_cashier` to `roleId: "owner"` -> **DENIED**.
7. **Cross-Tenant Enumeration / Read (`T-17`)**: Active member of Merchant B reads `/merchants/mer_A/products/...`, `sales/...`, `suppliers/...`, or guesses IDs -> **DENIED** by rules / `NOT_FOUND` or `FORBIDDEN` from server.
8. **Primary Store Archival Attack**: Archiving `isPrimary == true` store -> **DENIED**.
9. **Invitation Granting `owner` Role**: Creating `/invitations/inv_owner` with `roleId: "owner"` -> **DENIED**.
10. **Raw Token Persistence in Invitation**: Non-64-hex `tokenHash` -> **DENIED**.
11. **Audit Log / Revision Tampering / Deletion**: Updating or deleting `audit_logs`, `products/{id}/revisions`, or `expenses/{id}/revisions` -> **DENIED**.
12. **Resource Poisoning / `isFixture` Injection**: Creating any operational record with `isFixture: true` or oversized ID/string -> **DENIED**.
13. **Direct Client Ledger or Balance Write (`T-16`)**: Cashier or owner attempting direct Firestore write to `inventory_movements` or `stock_balances` ("set stock to N") -> **DENIED**.
14. **Direct Sale Price / Status / Total Spoofing**: Cashier creating a confirmed sale directly or sending client-computed `totalMinor` -> **DENIED** (draft creates require zero totals & `draft` status; confirmations require server transaction).
15. **Self-Approval of Loss/Adjustment**: Manager requesting a stock loss adjustment and calling `approveStockAdjustment` as the same UID -> **DENIED** (`SELF_APPROVAL_NOT_ALLOWED`).
16. **PAN / Card Number Injection in Payment Reference**: Submitting a Luhn-valid 16-digit PAN inside `payment.reference` -> **DENIED** (`VALIDATION_ERROR`).
17. **Cross-Store Transfer Access Spoofing**: Cashier with access only to Store A attempting `receiveTransfer` for Store B -> **DENIED** (`FORBIDDEN_STORE`).
18. **Locked Period Backdate Bypass**: Staff posting a backdated sale or void into a closed period -> **DENIED** (`PERIOD_LOCKED`).
