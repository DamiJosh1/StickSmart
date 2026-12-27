import {
  doc,
  runTransaction,
  serverTimestamp,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { REQUIRE_EMAIL_VERIFICATION } from '../features/auth/authFlags';
import {
  AccountDeletionInputSchema,
  AppDomainError,
  ArchiveStoreInputSchema,
  CreateStoreInputSchema,
  createReferenceId,
  normalizeText,
  parseStrictInput,
  UpdateBusinessProfileSchema,
  UpdateStoreInputSchema,
  type StoreDoc,
} from '../shared';
import { authService } from './authService';
import { billingService } from './billingService';
import { getStoreState, setStoreState, simulateDelay } from './dataStore';
import { persistWorkspaceDoc, persistWorkspaceDocs, type AppOperationalCollection, type WorkspaceWriteOp } from './workspaceFirestoreService';
import type { Merchant, MerchantPreferences, TransactionSyncState } from '../types';

export const settingsService = {
  async updateBusinessProfile(
    merchantId: string,
    profile: Pick<Merchant, 'name' | 'businessType' | 'location' | 'currency' | 'timezone'>
  ): Promise<Merchant> {
    const state = getStoreState();
    if (!profile.name.trim()) {
      throw new Error('Business name is required.');
    }

    if (state.isDemoMode) {
      await simulateDelay(150);
      let updatedMerchant: Merchant | undefined;
      setStoreState((prev) => ({
        ...prev,
        merchants: prev.merchants.map((m) => {
          if (m.id !== merchantId) return m;
          updatedMerchant = {
            ...m,
            name: profile.name.trim(),
            businessType: profile.businessType.trim(),
            location: profile.location.trim(),
            currency: profile.currency.trim() || 'NGN',
            timezone: profile.timezone.trim() || 'Africa/Lagos',
          };
          return updatedMerchant;
        }),
      }));
      if (!updatedMerchant) throw new Error('Business profile not found.');
      return updatedMerchant;
    }

    const fbUser = auth.currentUser;
    if (!fbUser) throw new AppDomainError('UNAUTHENTICATED', 'Authentication required.');
    billingService.assertWritable(merchantId, 'update business profile');

    const currentUiMerchant = state.merchants.find((m) => m.id === merchantId);
    if (!currentUiMerchant) throw new AppDomainError('NOT_FOUND', 'Business workspace not found.');

    if (profile.currency.trim().toUpperCase() !== currentUiMerchant.currency.toUpperCase()) {
      throw new AppDomainError(
        'CURRENCY_IMMUTABLE',
        'Base currency cannot be changed after business setup to protect ledger consistency.'
      );
    }

    const payload = parseStrictInput(UpdateBusinessProfileSchema, {
      merchantId,
      businessName: profile.name.trim(),
      country: currentUiMerchant.country,
      timezone: profile.timezone.trim() || currentUiMerchant.timezone,
    });
    const actorMem = state.memberships.find((m) => m.merchantId === merchantId && m.uid === fbUser.uid);

    try {
      await runTransaction(db, async (tx) => {
        tx.update(doc(db, 'merchants', merchantId), {
          businessName: payload.businessName,
          businessNameNormalized: normalizeText(payload.businessName!),
          timezone: payload.timezone,
          updatedAt: serverTimestamp(),
        });
        const logId = createReferenceId('log');
        tx.set(doc(db, `merchants/${merchantId}/audit_logs`, logId), {
          logId,
          merchantId,
          actorUid: fbUser.uid,
          actorRoleId: actorMem?.roleId ?? 'owner',
          action: 'business.updated',
          target: { collection: 'merchants', id: merchantId },
          summary: `Updated business profile for "${payload.businessName}".`,
          changes: {
            before: { businessName: currentUiMerchant.name, timezone: currentUiMerchant.timezone },
            after: { businessName: payload.businessName, timezone: payload.timezone },
          },
          source: 'web',
          requestId: createReferenceId('req'),
          createdAt: serverTimestamp(),
        });
      });

      const updated: Merchant = {
        ...currentUiMerchant,
        name: payload.businessName ?? currentUiMerchant.name,
        businessType: profile.businessType.trim(),
        location: profile.location.trim(),
        timezone: payload.timezone ?? currentUiMerchant.timezone,
      };
      setStoreState((prev) => ({
        ...prev,
        merchants: prev.merchants.map((m) => (m.id === merchantId ? updated : m)),
      }));
      return updated;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `merchants/${merchantId}`, auth);
    }
  },

  async createStore(input: {
    merchantId: string;
    name: string;
    code?: string;
    address?: string;
    phone?: string;
  }): Promise<StoreDoc> {
    const state = getStoreState();
    const payload = parseStrictInput(CreateStoreInputSchema, {
      clientRequestId: createReferenceId('strreq'),
      merchantId: input.merchantId,
      name: input.name,
      ...(input.code?.trim() ? { code: input.code.trim() } : {}),
      ...(input.address?.trim() ? { address: input.address.trim() } : {}),
      ...(input.phone?.trim() ? { phone: input.phone.trim() } : {}),
    });

    const existingStores = state.stores.filter((s) => s.merchantId === payload.merchantId);
    const nameNormalized = normalizeText(payload.name);
    if (existingStores.some((s) => s.status === 'active' && s.nameNormalized === nameNormalized)) {
      throw new AppDomainError('CONFLICT', 'An active store with this name already exists.');
    }

    if (state.isDemoMode) {
      const storeDoc: StoreDoc = {
        storeId: createReferenceId('str'),
        merchantId: payload.merchantId,
        name: payload.name,
        nameNormalized,
        code: payload.code,
        address: payload.address,
        phone: payload.phone,
        isPrimary: false,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdByUid: state.user?.id ?? 'demo',
        updatedByUid: state.user?.id ?? 'demo',
      };
      setStoreState((prev) => ({ ...prev, stores: [...prev.stores, storeDoc] }));
      return storeDoc;
    }

    const fbUser = auth.currentUser;
    if (!fbUser || (REQUIRE_EMAIL_VERIFICATION && !fbUser.emailVerified)) {
      throw new AppDomainError('EMAIL_NOT_VERIFIED', 'Verified sign-in is required.');
    }
    billingService.assertWithinQuota(payload.merchantId, 'stores');

    const actorMem = state.memberships.find(
      (m) => m.merchantId === payload.merchantId && m.uid === fbUser.uid
    );
    const storeId = createReferenceId('str');
    const keyId = `store_${fbUser.uid}_${payload.clientRequestId}`;
    const activeCount = existingStores.filter((s) => s.status === 'active').length;

    try {
      await runTransaction(db, async (tx) => {
        const merchantSnap = await tx.get(doc(db, 'merchants', payload.merchantId));
        if (!merchantSnap.exists()) throw new AppDomainError('NOT_FOUND', 'Merchant not found.');

        tx.set(doc(db, `merchants/${payload.merchantId}/stores`, storeId), {
          storeId,
          merchantId: payload.merchantId,
          name: payload.name,
          nameNormalized,
          ...(payload.code ? { code: payload.code } : {}),
          ...(payload.address ? { address: payload.address } : {}),
          ...(payload.phone ? { phone: payload.phone } : {}),
          isPrimary: false,
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdByUid: fbUser.uid,
          updatedByUid: fbUser.uid,
        });

        tx.update(doc(db, 'merchants', payload.merchantId), {
          counters: {
            ...merchantSnap.data().counters,
            storeCount: activeCount + 1,
          },
          updatedAt: serverTimestamp(),
        });

        tx.set(doc(db, 'idempotency_keys', keyId), {
          keyId,
          scope: 'store',
          uid: fbUser.uid,
          clientRequestId: payload.clientRequestId,
          status: 'completed',
          result: { storeId },
          createdAt: serverTimestamp(),
          expiresAt: Timestamp.fromDate(new Date(Date.now() + 7 * 24 * 3600 * 1000)),
        });

        const logId = createReferenceId('log');
        tx.set(doc(db, `merchants/${payload.merchantId}/audit_logs`, logId), {
          logId,
          merchantId: payload.merchantId,
          storeId,
          actorUid: fbUser.uid,
          actorRoleId: actorMem?.roleId ?? 'owner',
          action: 'store.created',
          target: { collection: 'stores', id: storeId },
          summary: `Added branch store "${payload.name}".`,
          changes: { after: { name: payload.name } },
          source: 'web',
          requestId: payload.clientRequestId,
          createdAt: serverTimestamp(),
        });
      });

      const now = new Date().toISOString();
      return {
        storeId,
        merchantId: payload.merchantId,
        name: payload.name,
        nameNormalized,
        code: payload.code,
        address: payload.address,
        phone: payload.phone,
        isPrimary: false,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        createdByUid: fbUser.uid,
        updatedByUid: fbUser.uid,
      };
    } catch (error) {
      if (error instanceof AppDomainError) throw error;
      handleFirestoreError(error, OperationType.WRITE, `merchants/${payload.merchantId}/stores`, auth);
    }
  },

  async updateStore(input: {
    merchantId: string;
    storeId: string;
    name: string;
    code?: string;
    address?: string;
    phone?: string;
  }): Promise<void> {
    const state = getStoreState();
    const payload = parseStrictInput(UpdateStoreInputSchema, input);
    const nameNormalized = normalizeText(payload.name);

    const siblings = state.stores.filter((s) => s.merchantId === payload.merchantId);
    if (
      siblings.some(
        (s) => s.storeId !== payload.storeId && s.status === 'active' && s.nameNormalized === nameNormalized
      )
    ) {
      throw new AppDomainError('CONFLICT', 'Another active store already uses that name.');
    }

    if (state.isDemoMode) {
      setStoreState((prev) => ({
        ...prev,
        stores: prev.stores.map((s) =>
          s.storeId === payload.storeId
            ? {
                ...s,
                name: payload.name,
                nameNormalized,
                code: payload.code,
                address: payload.address,
                phone: payload.phone,
                updatedAt: new Date().toISOString(),
              }
            : s
        ),
      }));
      return;
    }

    const fbUser = auth.currentUser;
    if (!fbUser) throw new AppDomainError('UNAUTHENTICATED', 'Authentication required.');
    billingService.assertWritable(payload.merchantId, 'update store details');
    const actorMem = state.memberships.find(
      (m) => m.merchantId === payload.merchantId && m.uid === fbUser.uid
    );

    try {
      await runTransaction(db, async (tx) => {
        tx.update(doc(db, `merchants/${payload.merchantId}/stores`, payload.storeId), {
          name: payload.name,
          nameNormalized,
          ...(payload.code !== undefined ? { code: payload.code } : {}),
          ...(payload.address !== undefined ? { address: payload.address } : {}),
          ...(payload.phone !== undefined ? { phone: payload.phone } : {}),
          updatedAt: serverTimestamp(),
          updatedByUid: fbUser.uid,
        });
        const logId = createReferenceId('log');
        tx.set(doc(db, `merchants/${payload.merchantId}/audit_logs`, logId), {
          logId,
          merchantId: payload.merchantId,
          storeId: payload.storeId,
          actorUid: fbUser.uid,
          actorRoleId: actorMem?.roleId ?? 'owner',
          action: 'store.updated',
          target: { collection: 'stores', id: payload.storeId },
          summary: `Updated store "${payload.name}".`,
          changes: { after: { name: payload.name } },
          source: 'web',
          requestId: createReferenceId('req'),
          createdAt: serverTimestamp(),
        });
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `merchants/${payload.merchantId}/stores/${payload.storeId}`,
        auth
      );
    }
  },

  async archiveStore(merchantId: string, storeId: string): Promise<void> {
    const state = getStoreState();
    const input = parseStrictInput(ArchiveStoreInputSchema, { merchantId, storeId });
    const merchantStores = state.stores.filter((s) => s.merchantId === merchantId);
    const activeStores = merchantStores.filter((s) => s.status === 'active');
    const target = merchantStores.find((s) => s.storeId === storeId);

    if (!target) throw new AppDomainError('NOT_FOUND', 'Store not found.');
    if (target.isPrimary || activeStores.length <= 1) {
      throw new AppDomainError(
        'LAST_ACTIVE_STORE_BLOCKED',
        'You cannot archive the primary or last remaining active store.'
      );
    }

    if (state.isDemoMode) {
      setStoreState((prev) => ({
        ...prev,
        stores: prev.stores.map((s) =>
          s.storeId === storeId ? { ...s, status: 'archived', updatedAt: new Date().toISOString() } : s
        ),
      }));
      return;
    }

    const fbUser = auth.currentUser;
    if (!fbUser) throw new AppDomainError('UNAUTHENTICATED', 'Authentication required.');
    billingService.assertWritable(input.merchantId, 'archive branch store');
    const actorMem = state.memberships.find((m) => m.merchantId === merchantId && m.uid === fbUser.uid);

    try {
      await runTransaction(db, async (tx) => {
        const merchantSnap = await tx.get(doc(db, 'merchants', input.merchantId));
        if (!merchantSnap.exists()) throw new AppDomainError('NOT_FOUND', 'Merchant not found.');

        tx.update(doc(db, `merchants/${input.merchantId}/stores`, input.storeId), {
          status: 'archived',
          updatedAt: serverTimestamp(),
          updatedByUid: fbUser.uid,
        });
        tx.update(doc(db, 'merchants', input.merchantId), {
          counters: {
            ...merchantSnap.data().counters,
            storeCount: Math.max(1, activeStores.length - 1),
          },
          updatedAt: serverTimestamp(),
        });

        const logId = createReferenceId('log');
        tx.set(doc(db, `merchants/${input.merchantId}/audit_logs`, logId), {
          logId,
          merchantId: input.merchantId,
          storeId: input.storeId,
          actorUid: fbUser.uid,
          actorRoleId: actorMem?.roleId ?? 'owner',
          action: 'store.archived',
          target: { collection: 'stores', id: input.storeId },
          summary: `Archived branch store "${target.name}".`,
          changes: { before: { status: 'active' }, after: { status: 'archived' } },
          source: 'web',
          requestId: createReferenceId('req'),
          createdAt: serverTimestamp(),
        });
      });
    } catch (error) {
      if (error instanceof AppDomainError) throw error;
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `merchants/${merchantId}/stores/${storeId}`,
        auth
      );
    }
  },

  async updatePreferences(
    merchantId: string,
    partialPrefs: Partial<MerchantPreferences>
  ): Promise<Merchant> {
    await simulateDelay(150);
    if (!getStoreState().isDemoMode) {
      billingService.assertWritable(merchantId, 'update business preferences');
    }
    let updatedMerchant: Merchant | undefined;
    setStoreState((prev) => ({
      ...prev,
      merchants: prev.merchants.map((m) => {
        if (m.id !== merchantId) return m;
        updatedMerchant = {
          ...m,
          preferences: {
            ...m.preferences,
            ...partialPrefs,
          },
        };
        return updatedMerchant;
      }),
    }));
    if (!updatedMerchant) throw new Error('Business settings not found.');
    if (!getStoreState().isDemoMode) {
      await persistWorkspaceDoc(merchantId, 'app_preferences', 'default', {
        id: 'default',
        merchantId,
        preferences: updatedMerchant.preferences,
        updatedAt: new Date().toISOString(),
      });
    }
    return updatedMerchant;
  },

  async updateAccountProfile(input: {
    name: string;
    avatarDataUrl?: string | null;
  }): Promise<void> {
    const cleanName = input.name.trim();
    if (!cleanName) {
      throw new Error('Full name is required.');
    }
    const initials = cleanName
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

    const avatarProvided = input.avatarDataUrl !== undefined;
    const nextAvatar = avatarProvided ? input.avatarDataUrl ?? '' : undefined;

    if (!getStoreState().isDemoMode && auth.currentUser) {
      const uid = auth.currentUser.uid;
      try {
        await updateDoc(doc(db, 'users', uid), {
          displayName: cleanName,
          ...(avatarProvided ? { avatarDataUrl: nextAvatar } : {}),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`, auth);
      }
    }

    setStoreState((prev) => ({
      ...prev,
      user: prev.user
        ? {
            ...prev.user,
            name: cleanName,
            avatarInitials: initials || 'US',
            ...(avatarProvided ? { avatarUrl: nextAvatar || undefined } : {}),
          }
        : null,
    }));
  },

  async updateAccountName(name: string, _email: string): Promise<void> {
    await this.updateAccountProfile({ name });
  },

  async deactivateAccount(): Promise<void> {
    if (getStoreState().isDemoMode || !auth.currentUser) {
      await authService.logout();
      return;
    }
    const uid = auth.currentUser.uid;
    try {
      await updateDoc(doc(db, 'users', uid), {
        status: 'deactivated',
        updatedAt: serverTimestamp(),
      });
      await authService.logout();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`, auth);
    }
  },

  async requestAccountDeletion(confirmationText: string, currentPassword?: string): Promise<void> {
    const state = getStoreState();
    if (state.isDemoMode || !auth.currentUser) {
      throw new Error('Account deletion applies only to registered Firebase accounts.');
    }
    const uid = auth.currentUser.uid;
    const ownedMerchant = state.memberships.find(
      (m) => m.uid === uid && m.roleId === 'owner' && m.status === 'active'
    );
    if (ownedMerchant) {
      const bizName =
        state.merchants.find((m) => m.id === ownedMerchant.merchantId)?.name ?? 'your business';
      throw new AppDomainError(
        'SOLE_OWNER_BLOCKED',
        `Transfer ownership of "${bizName}" before deleting your account.`
      );
    }

    const recentTs = await authService.reauthenticateCurrentUser(currentPassword);
    parseStrictInput(AccountDeletionInputSchema, {
      confirmationText,
      recentAuthTimestampMs: recentTs,
    });

    try {
      await updateDoc(doc(db, 'users', uid), {
        status: 'pending_deletion',
        updatedAt: serverTimestamp(),
      });
      await authService.logout();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`, auth);
    }
  },

  async syncPendingTransactions(): Promise<{ syncedCount: number; failedCount: number }> {
    const state = getStoreState();
    setStoreState((prev) => ({ ...prev, connectionStatus: 'Syncing' }));
    await simulateDelay(300);

    const failMsg =
      'Could not reach server during sync check. Retrying will not duplicate records.';

    if (state.simulateSyncFailure) {
      const markFailed = <T extends { syncState: TransactionSyncState; syncError?: string }>(
        list: T[]
      ): T[] =>
        list.map((item) =>
          item.syncState === 'Pending sync'
            ? { ...item, syncState: 'Sync failed', syncError: failMsg }
            : item
        );

      const countPendingOrFailed = (list: { syncState: TransactionSyncState }[]) =>
        list.filter((i) => i.syncState === 'Pending sync' || i.syncState === 'Sync failed').length;

      const failedCount =
        countPendingOrFailed(state.sales) +
        countPendingOrFailed(state.unallocatedSales) +
        countPendingOrFailed(state.customerPayments) +
        countPendingOrFailed(state.purchases) +
        countPendingOrFailed(state.expenses) +
        countPendingOrFailed(state.refunds) +
        countPendingOrFailed(state.stockLosses);

      setStoreState((prev) => ({
        ...prev,
        connectionStatus: 'Online',
        sales: markFailed(prev.sales),
        unallocatedSales: prev.unallocatedSales.map((u) =>
          u.syncState === 'Pending sync' ? { ...u, syncState: 'Sync failed' } : u
        ),
        customerPayments: prev.customerPayments.map((p) =>
          p.syncState === 'Pending sync' ? { ...p, syncState: 'Sync failed' } : p
        ),
        purchases: markFailed(prev.purchases),
        expenses: prev.expenses.map((e) =>
          e.syncState === 'Pending sync' ? { ...e, syncState: 'Sync failed' } : e
        ),
        refunds: prev.refunds.map((r) =>
          r.syncState === 'Pending sync' ? { ...r, syncState: 'Sync failed' } : r
        ),
        stockLosses: prev.stockLosses.map((l) =>
          l.syncState === 'Pending sync' ? { ...l, syncState: 'Sync failed' } : l
        ),
      }));

      return { syncedCount: 0, failedCount };
    }

    const processedSet = new Set(state.processedIdempotencyKeys);
    let newlySyncedCount = 0;

    const processCollection = <
      T extends {
        id: string;
        syncState: TransactionSyncState;
        idempotencyKey?: string;
        syncError?: string;
      }
    >(
      items: T[]
    ): T[] =>
      items.map((item) => {
        if (item.syncState === 'Synced') return item;
        const key = item.idempotencyKey || `rec_${item.id}`;
        if (!processedSet.has(key)) {
          processedSet.add(key);
          newlySyncedCount += 1;
        }
        return {
          ...item,
          syncState: 'Synced',
          syncError: undefined,
        };
      });

    const nextSales = processCollection(state.sales);
    const nextUnallocated = processCollection(state.unallocatedSales);
    const nextCustomerPayments = processCollection(state.customerPayments);
    const nextPurchases = processCollection(state.purchases);
    const nextExpenses = processCollection(state.expenses);
    const nextRefunds = processCollection(state.refunds);
    const nextLosses = processCollection(state.stockLosses);

    setStoreState((prev) => ({
      ...prev,
      connectionStatus: 'Online',
      processedIdempotencyKeys: Array.from(processedSet),
      sales: nextSales,
      unallocatedSales: nextUnallocated,
      customerPayments: nextCustomerPayments,
      purchases: nextPurchases,
      expenses: nextExpenses,
      refunds: nextRefunds,
      stockLosses: nextLosses,
    }));

    if (!state.isDemoMode && state.activeMerchantId && newlySyncedCount > 0) {
      const mId = state.activeMerchantId;
      const writes: WorkspaceWriteOp[] = [];
      const addChanged = <T extends { id: string; merchantId: string }>(
        col: AppOperationalCollection,
        prevList: { id: string; syncState: TransactionSyncState }[],
        nextList: T[]
      ) => {
        const prevPendingIds = new Set(
          prevList.filter((i) => i.syncState !== 'Synced').map((i) => i.id)
        );
        for (const item of nextList) {
          if (item.merchantId === mId && prevPendingIds.has(item.id)) {
            writes.push({
              collectionName: col,
              docId: item.id,
              data: item as unknown as Record<string, unknown>,
            });
          }
        }
      };
      addChanged('app_sales', state.sales, nextSales);
      addChanged('app_unallocated_sales', state.unallocatedSales, nextUnallocated);
      addChanged('app_customer_payments', state.customerPayments, nextCustomerPayments);
      addChanged('app_purchases', state.purchases, nextPurchases);
      addChanged('app_expenses', state.expenses, nextExpenses);
      addChanged('app_refunds', state.refunds, nextRefunds);
      addChanged('app_stock_losses', state.stockLosses, nextLosses);
      if (writes.length > 0) {
        await persistWorkspaceDocs(mId, writes);
      }
    }

    return { syncedCount: newlySyncedCount, failedCount: 0 };
  },
};
