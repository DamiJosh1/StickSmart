// Transactional Storage Port + Clean In-Memory Test/Preview Implementation

import type {
  AuditLogDoc,
  IdempotencyKeyDoc,
  InvitationDoc,
  MembershipDoc,
  MerchantDoc,
  StoreDoc,
  UserProfileDoc,
} from '../src/shared';

export interface FoundationTransaction {
  getUser(uid: string): Promise<UserProfileDoc | null>;
  setUser(user: UserProfileDoc): Promise<void>;

  getMerchant(merchantId: string): Promise<MerchantDoc | null>;
  setMerchant(merchant: MerchantDoc): Promise<void>;
  listMerchantsOwnedBy(uid: string): Promise<MerchantDoc[]>;

  getStore(merchantId: string, storeId: string): Promise<StoreDoc | null>;
  setStore(store: StoreDoc): Promise<void>;
  listStoresForMerchant(merchantId: string): Promise<StoreDoc[]>;

  getMembership(merchantId: string, uid: string): Promise<MembershipDoc | null>;
  setMembership(membership: MembershipDoc): Promise<void>;
  listMembershipsForMerchant(merchantId: string): Promise<MembershipDoc[]>;

  getInvitation(invitationId: string): Promise<InvitationDoc | null>;
  setInvitation(invitation: InvitationDoc): Promise<void>;
  listInvitationsForMerchant(merchantId: string): Promise<InvitationDoc[]>;

  getIdempotencyKey(keyId: string): Promise<IdempotencyKeyDoc | null>;
  setIdempotencyKey(record: IdempotencyKeyDoc): Promise<void>;

  appendAuditLog(log: AuditLogDoc): Promise<void>;
  listAuditLogsForMerchant(merchantId: string): Promise<AuditLogDoc[]>;
}

export interface FoundationRepository {
  runTransaction<T>(fn: (tx: FoundationTransaction) => Promise<T>): Promise<T>;
}

export interface InMemoryFoundationData {
  users: Map<string, UserProfileDoc>;
  merchants: Map<string, MerchantDoc>;
  stores: Map<string, Map<string, StoreDoc>>;
  memberships: Map<string, MembershipDoc>;
  invitations: Map<string, InvitationDoc>;
  idempotencyKeys: Map<string, IdempotencyKeyDoc>;
  auditLogs: Map<string, AuditLogDoc[]>;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createInMemoryFoundationRepository(): {
  repo: FoundationRepository;
  store: InMemoryFoundationData;
} {
  const store: InMemoryFoundationData = {
    users: new Map(),
    merchants: new Map(),
    stores: new Map(),
    memberships: new Map(),
    invitations: new Map(),
    idempotencyKeys: new Map(),
    auditLogs: new Map(),
  };

  const repo: FoundationRepository = {
    async runTransaction<T>(fn: (tx: FoundationTransaction) => Promise<T>): Promise<T> {
      // Isolated transactional snapshot: commits all mutations only if callback resolves cleanly
      const working: InMemoryFoundationData = {
        users: new Map(Array.from(store.users.entries()).map(([k, v]) => [k, clone(v)])),
        merchants: new Map(Array.from(store.merchants.entries()).map(([k, v]) => [k, clone(v)])),
        stores: new Map(
          Array.from(store.stores.entries()).map(([mId, mMap]) => [
            mId,
            new Map(Array.from(mMap.entries()).map(([sId, sVal]) => [sId, clone(sVal)])),
          ])
        ),
        memberships: new Map(Array.from(store.memberships.entries()).map(([k, v]) => [k, clone(v)])),
        invitations: new Map(Array.from(store.invitations.entries()).map(([k, v]) => [k, clone(v)])),
        idempotencyKeys: new Map(
          Array.from(store.idempotencyKeys.entries()).map(([k, v]) => [k, clone(v)])
        ),
        auditLogs: new Map(
          Array.from(store.auditLogs.entries()).map(([mId, logs]) => [mId, clone(logs)])
        ),
      };

      const tx: FoundationTransaction = {
        async getUser(uid) {
          return clone(working.users.get(uid) ?? null);
        },
        async setUser(user) {
          working.users.set(user.uid, clone(user));
        },
        async getMerchant(merchantId) {
          return clone(working.merchants.get(merchantId) ?? null);
        },
        async setMerchant(merchant) {
          working.merchants.set(merchant.merchantId, clone(merchant));
        },
        async listMerchantsOwnedBy(uid) {
          return Array.from(working.merchants.values())
            .filter((m) => m.ownerUid === uid && m.status !== 'archived')
            .map(clone);
        },
        async getStore(merchantId, storeId) {
          return clone(working.stores.get(merchantId)?.get(storeId) ?? null);
        },
        async setStore(storeDoc) {
          let map = working.stores.get(storeDoc.merchantId);
          if (!map) {
            map = new Map();
            working.stores.set(storeDoc.merchantId, map);
          }
          map.set(storeDoc.storeId, clone(storeDoc));
        },
        async listStoresForMerchant(merchantId) {
          const map = working.stores.get(merchantId);
          return map ? Array.from(map.values()).map(clone) : [];
        },
        async getMembership(merchantId, uid) {
          return clone(working.memberships.get(`${merchantId}_${uid}`) ?? null);
        },
        async setMembership(membership) {
          working.memberships.set(membership.membershipId, clone(membership));
        },
        async listMembershipsForMerchant(merchantId) {
          return Array.from(working.memberships.values())
            .filter((m) => m.merchantId === merchantId)
            .map(clone);
        },
        async getInvitation(invitationId) {
          return clone(working.invitations.get(invitationId) ?? null);
        },
        async setInvitation(invitation) {
          working.invitations.set(invitation.invitationId, clone(invitation));
        },
        async listInvitationsForMerchant(merchantId) {
          return Array.from(working.invitations.values())
            .filter((i) => i.merchantId === merchantId)
            .map(clone);
        },
        async getIdempotencyKey(keyId) {
          return clone(working.idempotencyKeys.get(keyId) ?? null);
        },
        async setIdempotencyKey(record) {
          working.idempotencyKeys.set(record.keyId, clone(record));
        },
        async appendAuditLog(log) {
          const list = working.auditLogs.get(log.merchantId) ?? [];
          list.unshift(clone(log));
          working.auditLogs.set(log.merchantId, list);
        },
        async listAuditLogsForMerchant(merchantId) {
          return clone(working.auditLogs.get(merchantId) ?? []);
        },
      };

      const result = await fn(tx);

      // Atomic commit on success
      store.users = working.users;
      store.merchants = working.merchants;
      store.stores = working.stores;
      store.memberships = working.memberships;
      store.invitations = working.invitations;
      store.idempotencyKeys = working.idempotencyKeys;
      store.auditLogs = working.auditLogs;

      return result;
    },
  };

  return { repo, store };
}
