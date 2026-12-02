// Admin SDK Transactional Repository for Cloud Functions v2 / User-Owned GCP Projects
// Note: Requires IAM permissions (automatically present in deployed Cloud Functions v2;
// Starter Tier AI Studio preview uses client SDK + Firestore rules + server ID token verification).

import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type {
  AuditLogDoc,
  IdempotencyKeyDoc,
  InvitationDoc,
  MembershipDoc,
  MerchantDoc,
  StoreDoc,
  UserProfileDoc,
} from '../src/shared';
import type { FoundationRepository, FoundationTransaction } from './repository';

function getAdminDb(): Firestore {
  const app =
    getApps().length > 0 ? getApp() : initializeApp({ projectId: firebaseConfig.projectId });
  const dbId = firebaseConfig.firestoreDatabaseId;
  return dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);
}

function serializeTimestamps<T>(docData: FirebaseFirestore.DocumentData | undefined): T | null {
  if (!docData) return null;
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(docData)) {
    if (v instanceof Timestamp) {
      copy[k] = v.toDate().toISOString();
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      copy[k] = serializeTimestamps(v as FirebaseFirestore.DocumentData);
    } else {
      copy[k] = v;
    }
  }
  return copy as T;
}

export function createFirestoreAdminRepository(): FoundationRepository {
  const db = getAdminDb();

  return {
    async runTransaction<T>(fn: (tx: FoundationTransaction) => Promise<T>): Promise<T> {
      return db.runTransaction(async (fsTx) => {
        const tx: FoundationTransaction = {
          async getUser(uid) {
            const snap = await fsTx.get(db.doc(`users/${uid}`));
            return snap.exists ? serializeTimestamps<UserProfileDoc>(snap.data()) : null;
          },
          async setUser(user) {
            fsTx.set(db.doc(`users/${user.uid}`), user);
          },
          async getMerchant(merchantId) {
            const snap = await fsTx.get(db.doc(`merchants/${merchantId}`));
            return snap.exists ? serializeTimestamps<MerchantDoc>(snap.data()) : null;
          },
          async setMerchant(merchant) {
            fsTx.set(db.doc(`merchants/${merchant.merchantId}`), merchant);
          },
          async listMerchantsOwnedBy(uid) {
            const snaps = await fsTx.get(
              db.collection('merchants').where('ownerUid', '==', uid)
            );
            return snaps.docs
              .map((d) => serializeTimestamps<MerchantDoc>(d.data())!)
              .filter((m) => m.status !== 'archived');
          },
          async getStore(merchantId, storeId) {
            const snap = await fsTx.get(db.doc(`merchants/${merchantId}/stores/${storeId}`));
            return snap.exists ? serializeTimestamps<StoreDoc>(snap.data()) : null;
          },
          async setStore(storeDoc) {
            fsTx.set(
              db.doc(`merchants/${storeDoc.merchantId}/stores/${storeDoc.storeId}`),
              storeDoc
            );
          },
          async listStoresForMerchant(merchantId) {
            const snaps = await fsTx.get(db.collection(`merchants/${merchantId}/stores`));
            return snaps.docs.map((d) => serializeTimestamps<StoreDoc>(d.data())!);
          },
          async getMembership(merchantId, uid) {
            const snap = await fsTx.get(db.doc(`memberships/${merchantId}_${uid}`));
            return snap.exists ? serializeTimestamps<MembershipDoc>(snap.data()) : null;
          },
          async setMembership(membership) {
            fsTx.set(db.doc(`memberships/${membership.membershipId}`), membership);
          },
          async listMembershipsForMerchant(merchantId) {
            const snaps = await fsTx.get(
              db.collection('memberships').where('merchantId', '==', merchantId)
            );
            return snaps.docs.map((d) => serializeTimestamps<MembershipDoc>(d.data())!);
          },
          async getInvitation(invitationId) {
            const snap = await fsTx.get(db.doc(`invitations/${invitationId}`));
            return snap.exists ? serializeTimestamps<InvitationDoc>(snap.data()) : null;
          },
          async setInvitation(invitation) {
            fsTx.set(db.doc(`invitations/${invitation.invitationId}`), invitation);
          },
          async listInvitationsForMerchant(merchantId) {
            const snaps = await fsTx.get(
              db.collection('invitations').where('merchantId', '==', merchantId)
            );
            return snaps.docs.map((d) => serializeTimestamps<InvitationDoc>(d.data())!);
          },
          async getIdempotencyKey(keyId) {
            const snap = await fsTx.get(db.doc(`idempotency_keys/${keyId}`));
            return snap.exists ? serializeTimestamps<IdempotencyKeyDoc>(snap.data()) : null;
          },
          async setIdempotencyKey(record) {
            fsTx.set(db.doc(`idempotency_keys/${record.keyId}`), record);
          },
          async appendAuditLog(log: AuditLogDoc) {
            fsTx.set(
              db.doc(`merchants/${log.merchantId}/audit_logs/${log.logId}`),
              log
            );
          },
          async listAuditLogsForMerchant(merchantId) {
            const snaps = await fsTx.get(
              db.collection(`merchants/${merchantId}/audit_logs`).orderBy('createdAt', 'desc').limit(100)
            );
            return snaps.docs.map((d) => serializeTimestamps<AuditLogDoc>(d.data())!);
          },
        };
        return fn(tx);
      });
    },
  };
}
