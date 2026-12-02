# StickSmart Batch 1 — Payload-First Security Specification

## 1. Core Security Invariants

1. **Zero-Trust Global Deny**: Any path not explicitly matched under `/databases/{database}/documents` is denied for both read and write.
2. **PII Isolation**: `/users/{uid}` is strictly readable and updatable ONLY by `request.auth.uid == uid`. No user may read or enumerate other users' email, phone, or profile data.
3. **Self-Registration Cleanliness**: Creating `/users/{uid}` MUST NOT assign privileges, roles, `ownerUid`, or an active merchant (`activeMerchantId == null`, `status == 'active'`, `onboarding.state == 'not_started'`).
4. **Atomic Onboarding (`createBusiness`)**: Creating `/merchants/{merchantId}` requires simultaneous (`existsAfter` / `getAfter`) creation of `/memberships/{merchantId}_{uid}` with `roleId == 'owner'` and `status == 'active'`, plus initial `counters.storeCount == 1` and `counters.memberCount == 1`.
5. **Membership Authority & Instant Revocation**: Store, role, and merchant access derives exclusively from `/memberships/{merchantId}_{uid}` with `status == 'active'`. Setting `status` to `suspended` or `removed` synchronously revokes access.
6. **Invitation Security**: Invitations store SHA-256 `tokenHash` only (64 lowercase hex chars). Raw invitation tokens NEVER persist in Firestore. Accepting an invitation requires `request.auth.token.email_verified == true` and `request.auth.token.email.lower() == resource.data.email`. Invitations cannot grant `owner` role.
7. **Immutable Audit Trail**: `/merchants/{merchantId}/audit_logs/{logId}` strictly denies all `update` and `delete` operations. Every entry requires `createdAt == request.time`, `actorUid == request.auth.uid`, and valid structural metadata.
8. **Store Last-Active Guard & Scope**: Archiving the primary store or dropping `counters.storeCount` below 1 is denied. Members with `storeAccess == 'selected'` can read only stores listed in `storeIds`.
9. **Path Hardening & Boundary Enforcement**: Every document ID variable passes `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), and every string/list validates exact `size()` bounds.

---

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)

1. **Unverified Email Spoofing on Invitation Accept**:
   - Attacker authenticates with `email: "cashier@shop.com"`, `email_verified: false`, attempts `update` on `/invitations/inv_1` (`status: "accepted"`). -> **DENIED**.
2. **Self-Privilege Escalation During Signup (`users/{uid}`)**:
   - Payload on `/users/usr_attacker`: `{ uid: "usr_attacker", ..., role: "owner", isAdmin: true, activeMerchantId: "mer_victim" }`. -> **DENIED** (unknown keys & non-null `activeMerchantId`).
3. **Shadow Field Injection on User Update**:
   - Authentic owner sends `update` to `/users/usr_1` adding `emailVerified: true` alongside `displayName: "New Name"`. -> **DENIED** (`affectedKeys().hasOnly(...)` blocks `emailVerified`).
4. **Cross-User PII Read**:
   - Authenticated user `usr_a` calls `get(/users/usr_b)` or `list(/users)`. -> **DENIED**.
5. **Orphaned Merchant Creation Without Owner Membership**:
   - Attacker creates `/merchants/mer_fake` without atomically creating `/memberships/mer_fake_{uid}` and primary store. -> **DENIED** (`existsAfter` check fails).
6. **Self-Granted Membership Escalation**:
   - Existing `cashier` at `mer_1` attempts `update` on `/memberships/mer_1_cashier` setting `roleId: "owner"` or appending `"business.manage"` to `permissions`. -> **DENIED**.
7. **Cross-Tenant Store Enumeration / Read**:
   - Active member of `mer_1` attempts `get` on `/merchants/mer_2/stores/st_2`. -> **DENIED**.
8. **Primary Store Archival Attack**:
   - Admin or Manager attempts `update` on `/merchants/mer_1/stores/st_primary` setting `status: "archived"`. -> **DENIED**.
9. **Invitation Granting `owner` Role**:
   - Inviter creates `/invitations/inv_owner` with `roleId: "owner"`. -> **DENIED** (`roleId in ['administrator', 'manager', 'cashier', 'inventory_staff']`).
10. **Raw Token Persistence in Invitation**:
    - Inviter sends `{ ..., tokenHash: "raw_secret_token_not_sha256" }` (length != 64 hex). -> **DENIED**.
11. **Audit Log Tampering / Deletion**:
    - Merchant Owner attempts `update` or `delete` on `/merchants/mer_1/audit_logs/log_1`. -> **DENIED**.
12. **Resource Poisoning / Oversized Document ID & Shadow Keys on Store**:
    - Caller attempts `create` at `/merchants/mer_1/stores/${'a'.repeat(300)}` or sets `name` > 100 chars or sets `createdAt` in the past instead of `request.time`. -> **DENIED**.
