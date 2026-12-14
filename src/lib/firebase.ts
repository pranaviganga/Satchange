import {initializeApp} from 'firebase/app';
import {getAuth, GoogleAuthProvider} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {ChangeAnalysisRecord, UserProfile} from '../types/satchange';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({prompt: 'select_account'});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserProfile(profile: {
  uid: string;
  fullName: string;
  email: string;
  username: string;
  authProvider: 'password' | 'google';
}): Promise<void> {
  const path = `users/${profile.uid}`;
  const cleanFullName = profile.fullName.trim().slice(0, 100) || 'SatChange Researcher';
  const cleanEmail = profile.email.trim().slice(0, 160);
  const rawUsername = profile.username.trim().replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 40);
  const cleanUsername = rawUsername.length >= 2 ? rawUsername : `user_${profile.uid.slice(0, 6)}`;

  try {
    const existing = await getDoc(doc(db, 'users', profile.uid));
    if (existing.exists()) {
      await setDoc(
        doc(db, 'users', profile.uid),
        {
          fullName: cleanFullName,
          username: cleanUsername,
          updatedAt: serverTimestamp(),
        },
        {merge: true},
      );
    } else {
      await setDoc(doc(db, 'users', profile.uid), {
        uid: profile.uid,
        fullName: cleanFullName,
        email: cleanEmail,
        username: cleanUsername,
        authProvider: profile.authProvider,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listUserAnalyses(uid: string): Promise<ChangeAnalysisRecord[]> {
  const path = 'analyses';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const ts = data.createdAt as {toDate?: () => Date} | undefined;
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        locationName: String(data.locationName ?? ''),
        latitude: Number(data.latitude ?? 0),
        longitude: Number(data.longitude ?? 0),
        date1: String(data.date1 ?? ''),
        date2: String(data.date2 ?? ''),
        release1Date: String(data.release1Date ?? ''),
        release2Date: String(data.release2Date ?? ''),
        changePercentage: Number(data.changePercentage ?? 0),
        changeType: data.changeType as ChangeAnalysisRecord['changeType'],
        severity: data.severity as ChangeAnalysisRecord['severity'],
        changedRegionsCount: Number(data.changedRegionsCount ?? 0),
        classBreakdown: data.classBreakdown as ChangeAnalysisRecord['classBreakdown'],
        preprocessingSummary: data.preprocessingSummary as ChangeAnalysisRecord['preprocessingSummary'],
        thumbnailEarlier: String(data.thumbnailEarlier ?? ''),
        thumbnailRecent: String(data.thumbnailRecent ?? ''),
        thumbnailChangeMap: String(data.thumbnailChangeMap ?? ''),
        changedPolygons: Array.isArray(data.changedPolygons)
          ? (data.changedPolygons as ChangeAnalysisRecord['changedPolygons'])
          : [],
        createdAtIso: ts?.toDate ? ts.toDate().toISOString() : new Date().toISOString(),
      };
    });
  } catch (error) {
    // Fallback if composite index on (ownerId, createdAt) is still building
    if (error instanceof Error && error.message.toLowerCase().includes('index')) {
      try {
        const fallbackQ = query(
          collection(db, path),
          where('ownerId', '==', uid),
          limit(100),
        );
        const snap = await getDocs(fallbackQ);
        const items = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const ts = data.createdAt as {toDate?: () => Date} | undefined;
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? uid),
            locationName: String(data.locationName ?? ''),
            latitude: Number(data.latitude ?? 0),
            longitude: Number(data.longitude ?? 0),
            date1: String(data.date1 ?? ''),
            date2: String(data.date2 ?? ''),
            release1Date: String(data.release1Date ?? ''),
            release2Date: String(data.release2Date ?? ''),
            changePercentage: Number(data.changePercentage ?? 0),
            changeType: data.changeType as ChangeAnalysisRecord['changeType'],
            severity: data.severity as ChangeAnalysisRecord['severity'],
            changedRegionsCount: Number(data.changedRegionsCount ?? 0),
            classBreakdown: data.classBreakdown as ChangeAnalysisRecord['classBreakdown'],
            preprocessingSummary: data.preprocessingSummary as ChangeAnalysisRecord['preprocessingSummary'],
            thumbnailEarlier: String(data.thumbnailEarlier ?? ''),
            thumbnailRecent: String(data.thumbnailRecent ?? ''),
            thumbnailChangeMap: String(data.thumbnailChangeMap ?? ''),
            changedPolygons: Array.isArray(data.changedPolygons)
              ? (data.changedPolygons as ChangeAnalysisRecord['changedPolygons'])
              : [],
            createdAtIso: ts?.toDate ? ts.toDate().toISOString() : new Date().toISOString(),
          };
        });
        items.sort((a, b) => (b.createdAtIso ?? '').localeCompare(a.createdAtIso ?? ''));
        return items;
      } catch (innerError) {
        handleFirestoreError(innerError, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveUserAnalysis(
  record: Omit<ChangeAnalysisRecord, 'id' | 'createdAtIso'>,
): Promise<string> {
  const analysisId = `sc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `analyses/${analysisId}`;
  try {
    await setDoc(doc(db, 'analyses', analysisId), {
      ownerId: record.ownerId,
      locationName: record.locationName.trim().slice(0, 200),
      latitude: Math.max(-90, Math.min(90, Number(record.latitude))),
      longitude: Math.max(-180, Math.min(180, Number(record.longitude))),
      date1: record.date1.slice(0, 10),
      date2: record.date2.slice(0, 10),
      release1Date: record.release1Date.slice(0, 40),
      release2Date: record.release2Date.slice(0, 40),
      changePercentage: Math.max(0, Math.min(100, Number(record.changePercentage))),
      changeType: record.changeType,
      severity: record.severity,
      changedRegionsCount: Math.max(0, Math.min(500, Math.round(record.changedRegionsCount))),
      classBreakdown: record.classBreakdown,
      preprocessingSummary: record.preprocessingSummary,
      thumbnailEarlier: record.thumbnailEarlier.slice(0, 199000),
      thumbnailRecent: record.thumbnailRecent.slice(0, 199000),
      thumbnailChangeMap: record.thumbnailChangeMap.slice(0, 199000),
      changedPolygons: record.changedPolygons.slice(0, 12),
      createdAt: serverTimestamp(),
    });
    return analysisId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteUserAnalysis(analysisId: string): Promise<void> {
  const path = `analyses/${analysisId}`;
  try {
    await deleteDoc(doc(db, 'analyses', analysisId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
