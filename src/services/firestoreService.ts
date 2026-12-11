import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  User
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch
} from 'firebase/firestore';
import { buildDummySeasonPayload } from '../constants/dummyData';
import {
  DEFAULT_CLASSIFICATIONS,
  DEFAULT_SETTINGS,
  DEFAULT_STATIONS,
  INITIAL_HISTORY
} from '../constants/initialData';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  provisionAuthUserAsAdmin
} from '../firebase';
import {
  Classification,
  DailyRecord,
  HistoryMap,
  HistorySeason,
  Incident,
  MainSettings,
  PoskoMode,
  Station,
  TripData,
  UserInvite,
  UserProfile,
  UserRole
} from '../types';

const BOOTSTRAP_ADMIN_EMAIL = 'lrtsumselop@gmail.com';
let activeBootstrapPromise: Promise<void> | null = null;

export function emailToInviteId(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 128);
}

export async function bootstrapFirstAdmin(
  email: string,
  password: string,
  displayName: string
): Promise<void> {
  const cleanEmail = email.trim().slice(0, 160);
  const cleanName = (
    displayName.trim() ||
    cleanEmail.split('@')[0] ||
    'Super Admin'
  ).slice(0, 100);

  let createdNewUser: User | null = null;
  const run = async () => {
    let targetUser: User;
    try {
      const cred = await createUserWithEmailAndPassword(
        auth,
        cleanEmail,
        password
      );
      targetUser = cred.user;
      createdNewUser = cred.user;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        const cred = await signInWithEmailAndPassword(
          auth,
          cleanEmail,
          password
        );
        targetUser = cred.user;
      } else {
        throw err;
      }
    }

    try {
      const existingSnap = await getDoc(doc(db, 'users', targetUser.uid));
      if (!existingSnap.exists()) {
        const batch = writeBatch(db);
        batch.set(doc(db, 'users', targetUser.uid), {
          email: cleanEmail,
          displayName: cleanName,
          role: 'adm',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        batch.set(doc(db, 'settings', 'main'), {
          growthPct: DEFAULT_SETTINGS.growthPct,
          seatsPerTrain: DEFAULT_SETTINGS.seatsPerTrain,
          updatedAt: serverTimestamp()
        });
        await batch.commit();
        await seedInitialData(false);
      }
    } catch (err) {
      if (createdNewUser) {
        await createdNewUser.delete().catch(() => {});
      }
      throw err;
    }
  };

  activeBootstrapPromise = run().finally(() => {
    activeBootstrapPromise = null;
  });
  return activeBootstrapPromise;
}

export async function waitForBootstrap(): Promise<void> {
  if (activeBootstrapPromise) {
    await activeBootstrapPromise.catch(() => {});
  }
}

export async function activateInvitedUser(
  email: string,
  password: string
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase().slice(0, 160);
  const invId = emailToInviteId(cleanEmail);
  let createdNewUser: User | null = null;

  const run = async () => {
    let targetUser: User;
    try {
      const cred = await createUserWithEmailAndPassword(
        auth,
        cleanEmail,
        password
      );
      targetUser = cred.user;
      createdNewUser = cred.user;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        const cred = await signInWithEmailAndPassword(
          auth,
          cleanEmail,
          password
        );
        targetUser = cred.user;
      } else {
        throw err;
      }
    }

    try {
      const userRef = doc(db, 'users', targetUser.uid);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) return;

      const invSnap = await getDoc(doc(db, 'user_invites', invId));
      if (!invSnap.exists()) {
        throw new Error(
          'Email ini belum diundang oleh Admin di Master Data. Minta Admin mendaftarkan email Anda terlebih dahulu.'
        );
      }

      const invData = invSnap.data();
      const invRole = (invData.role as UserRole) || 'pet';
      const invName = String(
        invData.displayName || cleanEmail.split('@')[0] || 'Pengguna'
      ).slice(0, 100);

      await setDoc(userRef, {
        email: cleanEmail,
        displayName: invName,
        role: invRole,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      await deleteDoc(doc(db, 'user_invites', invId)).catch(() => {});
    } catch (err) {
      if (createdNewUser) {
        await createdNewUser.delete().catch(() => {});
      } else {
        await auth.signOut().catch(() => {});
      }
      throw err;
    }
  };

  activeBootstrapPromise = run().finally(() => {
    activeBootstrapPromise = null;
  });
  return activeBootstrapPromise;
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  await waitForBootstrap();
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid: user.uid,
        email: String(data.email || user.email || ''),
        displayName: String(data.displayName || user.displayName || 'Pengguna'),
        role: (data.role as UserRole) || 'pim',
        createdAt: data.createdAt,
        updatedAt: data.updatedAt
      };
    }

    const displayName = (
      user.displayName ||
      (user.email ? user.email.split('@')[0] : 'Super Admin')
    ).slice(0, 100);
    const cleanEmail = (user.email || '').slice(0, 160);

    const isBootstrap =
      user.email === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified === true;

    if (isBootstrap) {
      await setDoc(ref, {
        email: cleanEmail,
        displayName,
        role: 'adm',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      return {
        uid: user.uid,
        email: cleanEmail,
        displayName,
        role: 'adm'
      };
    }

    // Check if Admin pre-registered / invited this email
    if (cleanEmail) {
      const invId = emailToInviteId(cleanEmail);
      try {
        const invSnap = await getDoc(doc(db, 'user_invites', invId));
        if (invSnap.exists()) {
          const invData = invSnap.data();
          const invRole = (invData.role as UserRole) || 'pet';
          const invName = String(invData.displayName || displayName).slice(0, 100);
          await setDoc(ref, {
            email: cleanEmail,
            displayName: invName,
            role: invRole,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          await deleteDoc(doc(db, 'user_invites', invId)).catch(() => {});
          return {
            uid: user.uid,
            email: cleanEmail,
            displayName: invName,
            role: invRole
          };
        }
      } catch {
        // Ignore and proceed to first-admin check
      }
    }

    // One-time atomic initialization when logging in with the first user created in Firebase Console
    try {
      const batch = writeBatch(db);
      batch.set(ref, {
        email: cleanEmail,
        displayName,
        role: 'adm',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      batch.set(doc(db, 'settings', 'main'), {
        growthPct: DEFAULT_SETTINGS.growthPct,
        seatsPerTrain: DEFAULT_SETTINGS.seatsPerTrain,
        decPrePosko: 0,
        dummySeeded: false,
        updatedAt: serverTimestamp()
      });
      await batch.commit();
      await seedInitialData(false);
      return {
        uid: user.uid,
        email: cleanEmail,
        displayName,
        role: 'adm'
      };
    } catch {
      throw new Error(
        `Akun (${user.email || user.uid}) belum didaftarkan oleh Admin di Master Data. Minta Admin mendaftarkan email Anda terlebih dahulu.`
      );
    }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('belum didaftarkan oleh Admin')
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function seedInitialData(force = false): Promise<boolean> {
  const settingsRef = doc(db, 'settings', 'main');
  const firstStationRef = doc(db, 'stations', 'st_1');
  try {
    if (!force) {
      const existingStation = await getDoc(firstStationRef);
      if (existingStation.exists()) {
        return false;
      }
    }

    const settingsSnap = await getDoc(settingsRef);
    const batch = writeBatch(db);

    if (!settingsSnap.exists()) {
      batch.set(settingsRef, {
        growthPct: DEFAULT_SETTINGS.growthPct,
        seatsPerTrain: DEFAULT_SETTINGS.seatsPerTrain,
        decPrePosko: DEFAULT_SETTINGS.decPrePosko ?? 0,
        dummySeeded: false,
        updatedAt: serverTimestamp()
      });
    }

    DEFAULT_STATIONS.forEach((st) => {
      batch.set(doc(db, 'stations', st.id), {
        name: st.name,
        order: st.order,
        updatedAt: serverTimestamp()
      });
    });

    DEFAULT_CLASSIFICATIONS.forEach((kl) => {
      batch.set(doc(db, 'classifications', kl.id), {
        name: kl.name,
        order: kl.order,
        updatedAt: serverTimestamp()
      });
    });

    Object.entries(INITIAL_HISTORY).forEach(([yearId, val]) => {
      if (yearId === 'renop2026') {
        batch.set(doc(db, 'history', yearId), { k: val.k });
      } else {
        batch.set(doc(db, 'history', yearId), { p: val.p, k: val.k });
      }
    });

    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/main');
  }
}

export function subscribeStations(
  onData: (stations: Station[]) => void
): () => void {
  const q = query(collection(db, 'stations'), orderBy('order', 'asc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list: Station[] = snap.docs.map((d) => ({
        id: d.id,
        name: String(d.data().name || ''),
        order: Number(d.data().order || 0)
      }));
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'stations')
  );
}

export function subscribeClassifications(
  onData: (items: Classification[]) => void
): () => void {
  const q = query(
    collection(db, 'classifications'),
    orderBy('order', 'asc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: Classification[] = snap.docs.map((d) => ({
        id: d.id,
        name: String(d.data().name || ''),
        order: Number(d.data().order || 0)
      }));
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'classifications')
  );
}

export function subscribeSettings(
  onData: (settings: MainSettings | null) => void
): () => void {
  const ref = doc(db, 'settings', 'main');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      onData({
        growthPct: Number(data.growthPct ?? DEFAULT_SETTINGS.growthPct),
        seatsPerTrain: Number(data.seatsPerTrain ?? DEFAULT_SETTINGS.seatsPerTrain),
        decPrePosko: Number(data.decPrePosko ?? 0),
        dummySeeded: Boolean(data.dummySeeded ?? false),
        poskoMode: (data.poskoMode as PoskoMode) || 'nataru',
        poskoTitle: String(data.poskoTitle || ''),
        customStartDate: String(data.customStartDate || ''),
        customDays: Number(data.customDays || DEFAULT_SETTINGS.customDays || 22),
        period1Label: String(data.period1Label || ''),
        period2Label: String(data.period2Label || ''),
        period3Label: String(data.period3Label || ''),
        period1Days: Number(data.period1Days || DEFAULT_SETTINGS.period1Days || 11),
        period2Days: Number(data.period2Days || DEFAULT_SETTINGS.period2Days || 11)
      });
    },
    (error) => handleFirestoreError(error, OperationType.GET, 'settings/main')
  );
}

export function subscribeDailyRecords(
  onData: (records: Record<string, DailyRecord>) => void
): () => void {
  const q = query(collection(db, 'daily'), limit(400));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, DailyRecord> = {};
      snap.docs.forEach((d) => {
        const data = d.data();
        const tripRaw = (data.trip || {}) as Partial<TripData>;
        const rg = Number(tripRaw.rg || 0);
        const tb = Number(tripRaw.tb || 0);
        map[d.id] = {
          dateKey: d.id,
          passengers: (data.passengers as Record<string, number>) || {},
          trip: {
            sa: Number(tripRaw.sa || 0),
            rg,
            tb,
            bt: Number(tripRaw.bt || 0),
            dt: Number(tripRaw.dt || 0),
            total: Number(tripRaw.total ?? rg + tb)
          },
          updatedBy: String(data.updatedBy || '')
        };
      });
      onData(map);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'daily')
  );
}

export function subscribeIncidents(
  onData: (incidents: Incident[]) => void
): () => void {
  const q = query(collection(db, 'incidents'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const list: Incident[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          date: String(data.date || ''),
          classification: String(data.classification || ''),
          time: String(data.time || ''),
          location: String(data.location || ''),
          trainNo: String(data.trainNo || ''),
          description: String(data.description || ''),
          followUp: String(data.followUp || ''),
          updatedBy: String(data.updatedBy || '')
        };
      });
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'incidents')
  );
}

export function subscribeHistory(
  onData: (history: HistoryMap) => void
): () => void {
  const q = query(collection(db, 'history'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        onData({});
        return;
      }
      const map: HistoryMap = {};
      snap.docs.forEach((d) => {
        const data = d.data() as HistorySeason;
        map[d.id] = {
          ...(Array.isArray(data.p) ? { p: data.p.map(Number) } : {}),
          k: Array.isArray(data.k) ? data.k.map(Number) : []
        };
      });
      onData(map);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'history')
  );
}

export function subscribeUsers(
  onData: (users: UserProfile[]) => void
): () => void {
  const q = query(collection(db, 'users'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list: UserProfile[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          uid: d.id,
          email: String(data.email || ''),
          displayName: String(data.displayName || ''),
          role: (data.role as UserRole) || 'pim'
        };
      });
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'users')
  );
}

export function subscribeUserInvites(
  onData: (invites: UserInvite[]) => void
): () => void {
  const q = query(collection(db, 'user_invites'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list: UserInvite[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          email: String(data.email || ''),
          displayName: String(data.displayName || ''),
          role: (data.role as UserRole) || 'pet'
        };
      });
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'user_invites')
  );
}

export async function saveDailyRecord(
  dateKey: string,
  passengers: Record<string, number>,
  trip: TripData
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Pengguna belum login.');
  const path = `daily/${dateKey}`;
  try {
    const cleanPassengers: Record<string, number> = {};
    Object.entries(passengers).forEach(([k, v]) => {
      const num = Math.max(0, Math.round(Number(v) || 0));
      if (k && Number.isFinite(num)) {
        cleanPassengers[k] = num;
      }
    });

    const rg = Math.max(0, Math.round(Number(trip.rg) || 0));
    const tb = Math.max(0, Math.round(Number(trip.tb) || 0));
    const cleanTrip: TripData = {
      sa: Math.max(0, Math.round(Number(trip.sa) || 0)),
      rg,
      tb,
      bt: Math.max(0, Math.round(Number(trip.bt) || 0)),
      dt: Math.max(0, Math.round(Number(trip.dt) || 0)),
      total: rg + tb
    };

    await setDoc(doc(db, 'daily', dateKey), {
      passengers: cleanPassengers,
      trip: cleanTrip,
      updatedBy: uid,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDailyAndIncidents(
  dateKey: string,
  incidentIds: string[]
): Promise<void> {
  const path = `daily/${dateKey}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'daily', dateKey));
    incidentIds.forEach((id) => {
      batch.delete(doc(db, 'incidents', id));
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createIncident(
  payload: Omit<Incident, 'id' | 'updatedBy'>
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Pengguna belum login.');
  const id = `inc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `incidents/${id}`;
  try {
    await setDoc(doc(db, 'incidents', id), {
      date: payload.date.slice(0, 10),
      classification: payload.classification.trim().slice(0, 80),
      time: payload.time.trim().slice(0, 10),
      location: payload.location.trim().slice(0, 80),
      trainNo: payload.trainNo.trim().slice(0, 40),
      description: payload.description.trim().slice(0, 1000),
      followUp: payload.followUp.trim().slice(0, 1000),
      updatedBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeIncident(id: string): Promise<void> {
  const path = `incidents/${id}`;
  try {
    await deleteDoc(doc(db, 'incidents', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function buildSettingsPayload(settings: MainSettings): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    growthPct: Number(settings.growthPct) || 0,
    seatsPerTrain: Math.max(1, Math.round(Number(settings.seatsPerTrain) || 332)),
    decPrePosko: Math.max(0, Math.round(Number(settings.decPrePosko ?? 0) || 0)),
    dummySeeded: Boolean(settings.dummySeeded ?? false),
    updatedAt: serverTimestamp()
  };
  if (settings.poskoMode) payload.poskoMode = settings.poskoMode;
  if (settings.poskoTitle != null) payload.poskoTitle = String(settings.poskoTitle).slice(0, 80);
  if (settings.customStartDate != null) {
    const sd = String(settings.customStartDate).trim();
    payload.customStartDate = /^\d{4}-\d{2}-\d{2}$/.test(sd) ? sd : '';
  }
  if (settings.customDays != null) {
    payload.customDays = Math.min(45, Math.max(7, Math.round(Number(settings.customDays) || 22)));
  }
  if (settings.period1Label != null) payload.period1Label = String(settings.period1Label).slice(0, 40);
  if (settings.period2Label != null) payload.period2Label = String(settings.period2Label).slice(0, 40);
  if (settings.period3Label != null) payload.period3Label = String(settings.period3Label).slice(0, 40);
  if (settings.period1Days != null) {
    payload.period1Days = Math.min(30, Math.max(1, Math.round(Number(settings.period1Days) || 11)));
  }
  if (settings.period2Days != null) {
    payload.period2Days = Math.min(35, Math.max(1, Math.round(Number(settings.period2Days) || 11)));
  }
  return payload;
}

export async function saveSettings(settings: MainSettings): Promise<void> {
  const path = 'settings/main';
  try {
    await setDoc(doc(db, 'settings', 'main'), buildSettingsPayload(settings));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function importDummySeasonData(
  seasonYear: number,
  stations: Station[],
  currentSettings: MainSettings,
  isAdminUser: boolean
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Pengguna belum login.');
  const payload = buildDummySeasonPayload(seasonYear, stations);
  const path = `daily/${seasonYear}-12-11`;
  try {
    const batch = writeBatch(db);
    payload.dailyRecords.forEach((rec) => {
      batch.set(doc(db, 'daily', rec.dateKey), {
        passengers: rec.passengers,
        trip: rec.trip,
        updatedBy: uid,
        updatedAt: serverTimestamp()
      });
    });

    payload.incidents.forEach((inc) => {
      batch.set(doc(db, 'incidents', inc.id), {
        date: inc.date,
        classification: inc.classification,
        time: inc.time,
        location: inc.location,
        trainNo: inc.trainNo,
        description: inc.description,
        followUp: inc.followUp,
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    });

    if (isAdminUser) {
      batch.set(
        doc(db, 'settings', 'main'),
        buildSettingsPayload({
          ...currentSettings,
          decPrePosko: payload.decPrePosko,
          dummySeeded: true
        })
      );
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function resetSeasonData(
  dailyKeysToDelete: string[],
  incidentIdsToDelete: string[],
  currentSettings: MainSettings,
  isAdminUser: boolean
): Promise<void> {
  const path = 'daily';
  try {
    const ops: (() => void)[] = [];
    let batch = writeBatch(db);
    let count = 0;

    const commitAndReset = async () => {
      if (count > 0) {
        await batch.commit();
        batch = writeBatch(db);
        count = 0;
      }
    };

    for (const k of dailyKeysToDelete) {
      batch.delete(doc(db, 'daily', k));
      count++;
      if (count >= 400) await commitAndReset();
    }

    for (const id of incidentIdsToDelete) {
      batch.delete(doc(db, 'incidents', id));
      count++;
      if (count >= 400) await commitAndReset();
    }

    if (isAdminUser) {
      batch.set(
        doc(db, 'settings', 'main'),
        buildSettingsPayload({
          ...currentSettings,
          decPrePosko: 0,
          dummySeeded: true
        })
      );
      count++;
    }

    void ops;
    await commitAndReset();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resetAllTransactionalData(
  currentSettings: MainSettings,
  isAdminUser: boolean
): Promise<void> {
  const path = 'daily';
  try {
    const deleteAllInCollection = async (
      colName: 'daily' | 'incidents' | 'history'
    ) => {
      while (true) {
        const snap = await getDocs(query(collection(db, colName), limit(400)));
        if (snap.empty) break;
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
        if (snap.size < 400) break;
      }
    };

    await deleteAllInCollection('daily');
    await deleteAllInCollection('incidents');
    await deleteAllInCollection('history');

    const settingsRef = doc(db, 'settings', 'main');
    const settingsSnap = await getDoc(settingsRef);
    if (settingsSnap.exists()) {
      await updateDoc(settingsRef, {
        decPrePosko: 0,
        dummySeeded: true,
        updatedAt: serverTimestamp()
      });
    } else if (isAdminUser) {
      await setDoc(
        settingsRef,
        buildSettingsPayload({
          ...currentSettings,
          decPrePosko: 0,
          dummySeeded: true
        })
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addStation(name: string, order: number): Promise<void> {
  const id = `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `stations/${id}`;
  try {
    await setDoc(doc(db, 'stations', id), {
      name: name.trim().slice(0, 80),
      order,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function renameStation(id: string, name: string, order: number): Promise<void> {
  const path = `stations/${id}`;
  try {
    await updateDoc(doc(db, 'stations', id), {
      name: name.trim().slice(0, 80),
      order,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeStation(id: string): Promise<void> {
  const path = `stations/${id}`;
  try {
    await deleteDoc(doc(db, 'stations', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addClassification(name: string, order: number): Promise<void> {
  const id = `kl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `classifications/${id}`;
  try {
    await setDoc(doc(db, 'classifications', id), {
      name: name.trim().slice(0, 80),
      order,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeClassification(id: string): Promise<void> {
  const path = `classifications/${id}`;
  try {
    await deleteDoc(doc(db, 'classifications', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateUserRole(
  uid: string,
  displayName: string,
  role: UserRole
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: displayName.trim().slice(0, 100) || 'Pengguna',
      role,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminCreateUserAccount(
  email: string,
  password: string,
  displayName: string,
  role: UserRole
): Promise<{ status: 'created' | 'linked' | 'invited' }> {
  const cleanEmail = email.trim().toLowerCase().slice(0, 160);
  const cleanName = (displayName.trim() || cleanEmail.split('@')[0] || 'Pengguna').slice(0, 100);
  const invId = emailToInviteId(cleanEmail);

  // If password is provided (>=6), create or link Firebase Auth user directly; otherwise create invite
  const prov =
    password.length >= 6
      ? await provisionAuthUserAsAdmin(cleanEmail, password)
      : { uid: null, status: 'invite_only' as const };

  if (prov.uid) {
    const path = `users/${prov.uid}`;
    try {
      const userRef = doc(db, 'users', prov.uid);
      const existingSnap = await getDoc(userRef);
      if (existingSnap.exists()) {
        await updateDoc(userRef, {
          displayName: cleanName,
          role,
          updatedAt: serverTimestamp()
        });
      } else {
        await setDoc(userRef, {
          email: cleanEmail,
          displayName: cleanName,
          role,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }
      await deleteDoc(doc(db, 'user_invites', invId)).catch(() => {});
      return { status: prov.status === 'linked' ? 'linked' : 'created' };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  // Fallback to user_invites so user can sign in with existing Auth password or register on Login page
  const invPath = `user_invites/${invId}`;
  try {
    const invRef = doc(db, 'user_invites', invId);
    const invSnap = await getDoc(invRef);
    if (invSnap.exists()) {
      await updateDoc(invRef, {
        email: cleanEmail,
        displayName: cleanName,
        role,
        updatedAt: serverTimestamp()
      });
    } else {
      await setDoc(invRef, {
        email: cleanEmail,
        displayName: cleanName,
        role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
    return { status: 'invited' };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, invPath);
  }
}

export async function removeUserInvite(id: string): Promise<void> {
  const path = `user_invites/${id}`;
  try {
    await deleteDoc(doc(db, 'user_invites', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeUserProfile(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
