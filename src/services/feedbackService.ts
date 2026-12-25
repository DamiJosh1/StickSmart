import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';

export interface PublicFeedbackEntry {
  id: string;
  uid: string;
  authorName: string;
  authorAvatarUrl: string;
  businessName: string;
  roleLabel: string;
  rating: number;
  comment: string;
  status: 'published' | 'hidden';
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SubmitFeedbackInput {
  uid: string;
  authorName: string;
  authorAvatarUrl?: string;
  businessName: string;
  roleLabel: string;
  rating: number;
  comment: string;
}

const COLLECTION_NAME = 'public_feedback';

function toMillis(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (value && typeof value === 'object' && 'toMillis' in value && typeof (value as { toMillis: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return Date.now();
}

function mapFeedbackDoc(id: string, data: Record<string, unknown>): PublicFeedbackEntry | null {
  const rating = Number(data.rating);
  const authorName = typeof data.authorName === 'string' ? data.authorName.trim() : '';
  const comment = typeof data.comment === 'string' ? data.comment.trim() : '';
  if (!authorName || !comment || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return null;
  }
  return {
    id,
    uid: typeof data.uid === 'string' ? data.uid : id,
    authorName,
    authorAvatarUrl: typeof data.authorAvatarUrl === 'string' ? data.authorAvatarUrl.trim() : '',
    businessName: typeof data.businessName === 'string' ? data.businessName.trim() : '',
    roleLabel: typeof data.roleLabel === 'string' ? data.roleLabel.trim() : '',
    rating,
    comment,
    status: data.status === 'hidden' ? 'hidden' : 'published',
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

export function subscribePublishedFeedback(
  onUpdate: (entries: PublicFeedbackEntry[]) => void,
  onError?: (err: Error) => void,
  maxItems = 30
): Unsubscribe {
  const q = query(
    collection(db, COLLECTION_NAME),
    where('status', '==', 'published'),
    limit(Math.max(1, Math.min(maxItems, 50)))
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: PublicFeedbackEntry[] = [];
      snapshot.forEach((docSnap) => {
        const mapped = mapFeedbackDoc(docSnap.id, docSnap.data() as Record<string, unknown>);
        if (mapped && mapped.status === 'published') {
          items.push(mapped);
        }
      });
      items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error instanceof Error ? error : new Error('Unable to load reviews.'));
      }
    }
  );
}

export async function getMyFeedback(uid: string): Promise<PublicFeedbackEntry | null> {
  if (!uid) return null;
  const ref = doc(db, COLLECTION_NAME, uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return mapFeedbackDoc(snap.id, snap.data() as Record<string, unknown>);
}

export async function submitMyFeedback(input: SubmitFeedbackInput): Promise<void> {
  const uid = input.uid.trim();
  const authorName = input.authorName.trim().slice(0, 80);
  const authorAvatarUrl = (input.authorAvatarUrl ?? '').trim();
  const businessName = input.businessName.trim().slice(0, 100);
  const roleLabel = input.roleLabel.trim().slice(0, 60);
  const comment = input.comment.trim().slice(0, 400);
  const rating = Math.round(input.rating);

  if (!uid) {
    throw new Error('Please sign in to share your feedback.');
  }
  if (authorName.length < 2) {
    throw new Error('Please enter your name (at least 2 characters).');
  }
  if (roleLabel.length < 2) {
    throw new Error('Please enter your role (for example, Owner or Manager).');
  }
  if (businessName.length < 2) {
    throw new Error('Please enter your shop or business name.');
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error('Please choose a star rating from 1 to 5.');
  }
  if (comment.length < 10) {
    throw new Error('Please write at least 10 characters about your experience.');
  }

  const ref = doc(db, COLLECTION_NAME, uid);
  const existing = await getDoc(ref);

  const safeAvatarField =
    authorAvatarUrl && authorAvatarUrl.length <= 60000
      ? { authorAvatarUrl }
      : {};

  if (existing.exists()) {
    await updateDoc(ref, {
      id: uid,
      uid,
      authorName,
      ...safeAvatarField,
      businessName,
      roleLabel,
      rating,
      comment,
      status: 'published',
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      id: uid,
      uid,
      authorName,
      ...safeAvatarField,
      businessName,
      roleLabel,
      rating,
      comment,
      status: 'published',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
}

export async function deleteMyFeedback(uid: string): Promise<void> {
  if (!uid) return;
  await deleteDoc(doc(db, COLLECTION_NAME, uid));
}

export function computeAverageRating(entries: PublicFeedbackEntry[]): {
  average: number;
  count: number;
} {
  if (entries.length === 0) return { average: 0, count: 0 };
  const sum = entries.reduce((acc, item) => acc + item.rating, 0);
  return {
    average: Math.round((sum / entries.length) * 10) / 10,
    count: entries.length,
  };
}
