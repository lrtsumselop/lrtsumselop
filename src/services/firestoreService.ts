import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  User
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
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
  writeBatch,
  where
} from 'firebase/firestore';
import {
  DEFAULT_CLASSIFICATIONS,
  DEFAULT_SETTINGS,
  DEFAULT_STATIONS,
  dateKey,
  LOAD_FACTOR_SEATS_PER_TRAIN,
  resolveStoredPoskoConfig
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
  PlanMap,
  OperatingPlan,
  PlannedDay,
  PoskoConfig,
  PoskoConfigMap,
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
        // One-time, idempotent migration of the original placeholder labels.
        // Custom station names are kept, and station document IDs never change.
        const stationSnapshots = await Promise.all(
          DEFAULT_STATIONS.map((station) => getDoc(doc(db, 'stations', station.id)))
        );
        const migrationBatch = writeBatch(db);
        let migratedCount = 0;
        stationSnapshots.forEach((snapshot, index) => {
          if (!snapshot.exists()) return;
          const standardStation = DEFAULT_STATIONS[index];
          const currentName = String(snapshot.data().name || '').trim();
          if (currentName === `Stasiun ${standardStation.order}`) {
            migrationBatch.update(snapshot.ref, {
              name: standardStation.name,
              order: standardStation.order,
              updatedAt: serverTimestamp()
            });
            migratedCount++;
          }
        });
        if (migratedCount > 0) await migrationBatch.commit();
        return migratedCount > 0;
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

    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/main');
  }
}

/** Save the approved per-day operating plan independently from daily actuals. */
export async function saveRenopPlan(
  mode: 'nataru' | 'lebaran',
  year: number,
  regular: number[],
  additional: number[],
  capacity: number[]
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Pengguna belum login.');
  if (![regular, additional, capacity].every((values) =>
    values.length >= 7 && values.length <= 45 && values.every((value) => Number.isFinite(value) && value >= 0)
  )) throw new Error('Periksa kembali angka Renop dan kapasitas.');
  if (regular.length !== additional.length || regular.length !== capacity.length) {
    throw new Error('Jumlah hari pada semua kolom harus sama.');
  }
  const key = `${mode}_${year}`;
  const k = regular.map((value, index) => value + additional[index]);
  try {
    await setDoc(doc(db, 'plans', key), {
      k, rg: regular, tb: additional, capacity, updatedBy: uid,
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (error) {
    if ((error as { code?: string })?.code === 'permission-denied') {
      throw new Error('Firestore menolak penyimpanan rencana. Publikasikan firestore.rules terbaru dan pastikan UID ini memiliki role Admin.');
    }
    handleFirestoreError(error, OperationType.WRITE, `plans/${key}`);
  }
}

/** Copy legacy Renop documents into plans without deleting or overwriting history. */
export async function migrateLegacyRenopPlans(): Promise<number> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Pengguna belum login.');
  try {
    const historySnapshot = await getDocs(collection(db, 'history'));
    const legacyDocs = historySnapshot.docs.filter((item) =>
      /^renop\d{4}$/.test(item.id) || /^lebaran_renop\d{4}$/.test(item.id)
    );
    if (!legacyDocs.length) return 0;

    let batch = writeBatch(db);
    let pending = 0;
    let migrated = 0;
    for (const legacyDoc of legacyDocs) {
      const legacy = legacyDoc.data() as Record<string, unknown>;
      const isNataru = legacyDoc.id.startsWith('renop');
      const year = Number(legacyDoc.id.match(/(\d{4})$/)?.[1]);
      const planId = `${isNataru ? 'nataru' : 'lebaran'}_${year}`;
      const planRef = doc(db, 'plans', planId);
      const existingSnap = await getDoc(planRef);
      const existing = existingSnap.exists() ? existingSnap.data() : {};
      const copyArray = (field: 'k' | 'rg' | 'tb' | 'capacity' | 'pred') => {
        if (Array.isArray(existing[field])) return existing[field];
        if (Array.isArray(legacy[field])) return legacy[field];
        return undefined;
      };
      const k = copyArray('k');
      if (!Array.isArray(k)) continue;
      const payload: Record<string, unknown> = {
        k,
        updatedBy: uid,
        updatedAt: serverTimestamp()
      };
      (['rg', 'tb', 'capacity', 'pred'] as const).forEach((field) => {
        const values = copyArray(field);
        if (Array.isArray(values)) payload[field] = values;
      });
      batch.set(planRef, payload, { merge: true });
      migrated += 1;
      pending += 1;
      if (pending === 200) {
        await batch.commit();
        batch = writeBatch(db);
        pending = 0;
      }
    }
    if (pending) await batch.commit();
    return migrated;
  } catch (error) {
    if ((error as { code?: string })?.code === 'permission-denied') {
      throw new Error('Migrasi Renop ditolak Firestore. Publikasikan firestore.rules terbaru dan pastikan akun memiliki role Admin.');
    }
    handleFirestoreError(error, OperationType.WRITE, 'plans');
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
        activePoskoId: typeof data.activePoskoId === 'string' ? data.activePoskoId : '',
        poskoTitle: String(data.poskoTitle || ''),
        customStartDate: String(data.customStartDate || ''),
        periodStartDates: data.periodStartDates && typeof data.periodStartDates === 'object'
          ? Object.fromEntries(Object.entries(data.periodStartDates as Record<string, unknown>).filter(([, value]) => typeof value === 'string')) as Record<string, string>
          : {},
        periodRangeStartDates: data.periodRangeStartDates && typeof data.periodRangeStartDates === 'object'
          ? Object.fromEntries(Object.entries(data.periodRangeStartDates as Record<string, unknown>).filter(([, value]) => typeof value === 'string')) as Record<string, string>
          : {},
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
  const q = query(collection(db, 'history'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        onData({});
        return;
      }
      const map: HistoryMap = {};
      snap.docs.forEach((d) => {
        if (/^renop\d{4}$/.test(d.id) || /^lebaran_renop\d{4}$/.test(d.id)) return;
        const data = d.data() as HistorySeason;
        map[d.id] = {
          ...(Array.isArray(data.p) ? { p: data.p.map((value) => value == null ? null : Number(value)) } : {}),
          k: Array.isArray(data.k) ? data.k.map(Number) : [],
        ...(Array.isArray(data.pred) ? { pred: data.pred.map((value) => value == null ? null : Number(value)) } : {}),
          ...(Array.isArray(data.rg) ? { rg: data.rg.map(Number) } : {}),
          ...(Array.isArray(data.tb) ? { tb: data.tb.map(Number) } : {}),
          ...(Array.isArray(data.capacity) ? { capacity: data.capacity.map(Number) } : {}),
          ...(Number.isFinite(Number(data.seatsPerTrain))
            ? { seatsPerTrain: Number(data.seatsPerTrain) }
            : {})
        };
      });
      onData(map);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'history')
  );
}

export async function saveHistoricalDay(
  seasonId: string,
  dayIndex: number,
  values: { passengers: number | null; trips: number; capacity: number }
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Pengguna belum login.');
  const path = `history/${seasonId}`;
  try {
    const ref = doc(db, 'history', seasonId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error(`Data historis ${seasonId} tidak ditemukan.`);
    const current = snap.data();
    const p = Array.isArray(current.p) ? current.p.map((value) => value == null ? null : Number(value)) : [];
    const k = Array.isArray(current.k) ? current.k.map(Number) : [];
    const capacity = Array.isArray(current.capacity) ? current.capacity.map(Number) : [];
    if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= p.length || dayIndex >= k.length) {
      throw new Error('Indeks tanggal historis tidak valid.');
    }
    if ((values.passengers !== null && (!Number.isFinite(values.passengers) || values.passengers < 0)) ||
      !Number.isInteger(values.trips) || values.trips < 0 ||
      !Number.isInteger(values.capacity) || values.capacity < 0) {
      throw new Error('Nilai historis harus berupa bilangan bulat nol atau lebih.');
    }
    p[dayIndex] = values.passengers;
    k[dayIndex] = values.trips;
    if (capacity.length !== k.length) {
      while (capacity.length < k.length) capacity.push(0);
    }
    capacity[dayIndex] = values.capacity;
    await setDoc(ref, {
      p,
      k,
      capacity,
      updatedBy: uid,
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveHistoricalSeasons(
  seasons: Array<{ id: string; p: (number | null)[]; k: number[]; capacity: number[]; seatsPerTrain?: number }>
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Pengguna belum login.');
  if (!seasons.length || seasons.length > 100) throw new Error('Jumlah tahun impor tidak valid.');
  const batch = writeBatch(db);
  seasons.forEach((season) => {
    const validId = /^\d{4}$/.test(season.id) || /^lebaran_\d{4}$/.test(season.id);
    const length = season.p.length;
    if (!validId || length < 7 || length > 45 || season.k.length !== length || season.capacity.length !== length || typeof season.p[0] !== 'number') {
      throw new Error(`Data historis ${season.id} tidak valid atau tidak sejajar.`);
    }
    if (season.p.some((value) => value != null && (!Number.isFinite(value) || value < 0)) ||
      season.k.some((value) => !Number.isFinite(value) || value < 0) ||
      season.capacity.some((value) => !Number.isFinite(value) || value < 0)) {
      throw new Error(`Angka historis ${season.id} harus nol atau lebih.`);
    }
    batch.set(doc(db, 'history', season.id), {
      p: season.p,
      k: season.k,
      capacity: season.capacity,
      seatsPerTrain: Math.max(1, Math.min(5000, Math.round(Number(season.seatsPerTrain) || 332))),
      updatedBy: uid,
      updatedAt: serverTimestamp()
    }, { merge: true });
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'history (import Excel)');
  }
}

/** Expose old Renop docs for an explicit review/import in the new posko editor. */
export function subscribeLegacyRenopPlans(onData: (plans: PlanMap) => void): () => void {
  const q = query(collection(db, 'history'), limit(100));
  return onSnapshot(q, (snap) => {
    const plans: PlanMap = {};
    snap.docs.forEach((item) => {
      const nataruMatch = item.id.match(/^renop(\d{4})$/);
      const lebaranMatch = item.id.match(/^lebaran_renop(\d{4})$/);
      const match = nataruMatch || lebaranMatch;
      if (!match) return;
      const raw = item.data();
      if (!Array.isArray(raw.k)) return;
      const id = `${nataruMatch ? 'nataru' : 'lebaran'}_${match[1]}`;
      plans[id] = {
        k: raw.k.map(Number),
        ...(Array.isArray(raw.rg) ? { rg: raw.rg.map(Number) } : {}),
        ...(Array.isArray(raw.tb) ? { tb: raw.tb.map(Number) } : {}),
        ...(Array.isArray(raw.capacity) ? { capacity: raw.capacity.map(Number) } : {}),
        ...(Array.isArray(raw.pred) ? { pred: raw.pred.map((value) => value == null ? null : Number(value)) } : {})
      };
    });
    onData(plans);
  }, (error) => handleFirestoreError(error, OperationType.LIST, 'history (legacy Renop review)'));
}

function parsePoskoConfig(id: string, raw: Record<string, unknown>): PoskoConfig | null {
  if (raw.schemaVersion !== 1) return null;
  const type = raw.type;
  if (type !== 'nataru' && type !== 'lebaran' && type !== 'regular') return null;
  const config: PoskoConfig = {
    id,
    type,
    year: Number(raw.year),
    title: String(raw.title || ''),
    startDate: String(raw.startDate || ''),
    endDate: String(raw.endDate || ''),
    durationDays: Number(raw.durationDays),
    ...(typeof raw.anchorDate === 'string' ? { anchorDate: raw.anchorDate } : {}),
    phase1Label: String(raw.phase1Label || ''),
    phase1Days: Number(raw.phase1Days),
    phase2Label: String(raw.phase2Label || ''),
    phase2Days: Number(raw.phase2Days),
    phase3Label: String(raw.phase3Label || ''),
    phase3Days: Number(raw.phase3Days),
    schemaVersion: 1,
    ...(typeof raw.updatedBy === 'string' ? { updatedBy: raw.updatedBy } : {}),
    ...(raw.updatedAt ? { updatedAt: raw.updatedAt } : {})
  };
  try {
    resolveStoredPoskoConfig(config);
    return config;
  } catch {
    return null;
  }
}

export function subscribePoskoConfigs(
  onData: (configs: PoskoConfigMap) => void
): () => void {
  const q = query(collection(db, 'posko_configs'), limit(200));
  return onSnapshot(q, (snap) => {
    const configs: PoskoConfigMap = {};
    snap.docs.forEach((item) => {
      const config = parsePoskoConfig(item.id, item.data());
      if (config) configs[item.id] = config;
    });
    onData(configs);
  }, (error) => handleFirestoreError(error, OperationType.LIST, 'posko_configs'));
}

export function subscribePoskoPlan(
  poskoId: string,
  startDate: string,
  endDate: string,
  onData: (days: PlannedDay[]) => void
): () => void {
  if (!poskoId || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'posko_plans', poskoId, 'days'), where('date', '>=', startDate), where('date', '<=', endDate), orderBy('date', 'asc'), limit(45));
  return onSnapshot(q, (snap) => {
    const days = snap.docs.flatMap((item) => {
      const raw = item.data();
      const day: PlannedDay = {
        date: String(raw.date || item.id),
        regular: Number(raw.regular),
        additional: Number(raw.additional),
        capacity: Number(raw.capacity),
        ...(typeof raw.predictedPassengers === 'number' && Number.isFinite(raw.predictedPassengers)
          ? { predictedPassengers: raw.predictedPassengers }
          : {}),
        ...(typeof raw.updatedBy === 'string' ? { updatedBy: raw.updatedBy } : {}),
        ...(raw.updatedAt ? { updatedAt: raw.updatedAt } : {})
      };
      return /^\d{4}-\d{2}-\d{2}$/.test(day.date) &&
        [day.regular, day.additional, day.capacity].every((value) => Number.isFinite(value) && value >= 0)
        ? [day]
        : [];
    });
    onData(days);
  }, (error) => handleFirestoreError(error, OperationType.LIST, `posko_plans/${poskoId}/days`));
}

export async function savePoskoConfiguration(
  config: PoskoConfig,
  days: PlannedDay[]
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Pengguna belum login.');
  if (!/^(nataru|lebaran)_\d{4}$/.test(config.id) && !/^regular_\d{4}_[a-zA-Z0-9_-]{3,40}$/.test(config.id)) {
    throw new Error('ID posko tidak valid.');
  }
  if ((config.type === 'regular') !== config.id.startsWith('regular_')) {
    throw new Error('Jenis posko dan ID posko tidak cocok.');
  }
  if (config.type !== 'regular' && config.id !== `${config.type}_${config.year}`) {
    throw new Error('Tahun pada ID konfigurasi harus sama dengan tahun posko.');
  }
  if (config.type === 'regular' && !config.id.startsWith(`regular_${config.year}_`)) {
    throw new Error('Tahun pada ID konfigurasi Reguler harus sama dengan tahun posko.');
  }
  let resolved;
  try {
    resolved = resolveStoredPoskoConfig(config);
  } catch (error) {
    throw error instanceof Error ? error : new Error('Konfigurasi posko tidak valid.');
  }
  if (days.length !== config.durationDays) throw new Error('Jumlah baris Renop harus sama dengan durasi posko.');
  const expectedDates = days.map((_, index) => dateKey(resolved.dayDate(index)));
  const actualDates = days.map((day) => day.date);
  if (new Set(actualDates).size !== actualDates.length || actualDates.some((date, index) => date !== expectedDates[index])) {
    throw new Error('Tanggal Renop harus berurutan dan sama dengan rentang posko.');
  }
  if (days.some((day) => ![day.regular, day.additional, day.capacity].every((n) => Number.isInteger(n) && n >= 0))) {
    throw new Error('Renop dan kapasitas harus berupa bilangan bulat nol atau lebih.');
  }
  if (days.some((day) => day.capacity !== (day.regular + day.additional) * LOAD_FACTOR_SEATS_PER_TRAIN)) {
    throw new Error(`Kapasitas harus sama dengan Total Renop × ${LOAD_FACTOR_SEATS_PER_TRAIN} kursi per TS.`);
  }
  if (days.some((day) => day.predictedPassengers !== undefined &&
    (!Number.isInteger(day.predictedPassengers) || day.predictedPassengers < 0 || day.predictedPassengers > 10000000))) {
    throw new Error('Prediksi penumpang harus berupa bilangan bulat antara 0 dan 10.000.000.');
  }

  const configRef = doc(db, 'posko_configs', config.id);
  const planRef = doc(db, 'posko_plans', config.id);
  let existingConfig;
  let existingPlan;
  try {
    [existingConfig, existingPlan] = await Promise.all([getDoc(configRef), getDoc(planRef)]);
  } catch (error) {
    const code = (error as { code?: string })?.code;
    const message = error instanceof Error ? error.message : String(error);
    if (code === 'permission-denied' || message.includes('Missing or insufficient permissions')) {
      throw new Error(`Firestore menolak akses baca ${config.id}. Pastikan file firestore.rules terbaru sudah di-Publish pada database aplikasi dan users/${uid}.role bernilai adm.`);
    }
    handleFirestoreError(error, OperationType.GET, `posko_configs/${config.id} + posko_plans/${config.id}`);
  }
  const batch = writeBatch(db);
  const timestamp = serverTimestamp();
  // `id` is already the Firestore document ID; keep the document payload to
  // the fields allowed by isValidPoskoConfig in firestore.rules.
  const { id: _poskoId, ...configData } = config;
  batch.set(configRef, {
    ...configData,
    createdAt: existingConfig.exists() ? existingConfig.data().createdAt : timestamp,
    updatedBy: uid,
    updatedAt: timestamp
  });
  batch.set(planRef, {
    poskoId: config.id,
    schemaVersion: 1,
    rowCount: days.length,
    createdAt: existingPlan.exists() ? existingPlan.data().createdAt : timestamp,
    updatedBy: uid,
    updatedAt: timestamp
  });
  days.forEach((day) => {
    batch.set(doc(db, 'posko_plans', config.id, 'days', day.date), {
      date: day.date,
      regular: day.regular,
      additional: day.additional,
      capacity: day.capacity,
      ...(Number.isInteger(day.predictedPassengers) && (day.predictedPassengers as number) >= 0
        ? { predictedPassengers: day.predictedPassengers }
        : {}),
      updatedBy: uid,
      updatedAt: timestamp
    });
  });
  try {
    await batch.commit();
  } catch (error) {
    const code = (error as { code?: string })?.code;
    const message = error instanceof Error ? error.message : String(error);
    if (code === 'permission-denied' || message.includes('Missing or insufficient permissions')) {
      throw new Error(`Firestore menolak ${config.id}. Periksa role adm pada users/${uid} dan publikasikan firestore.rules untuk posko_configs/posko_plans.`);
    }
    handleFirestoreError(error, OperationType.WRITE, `posko_configs/${config.id} + posko_plans/${config.id}`);
  }
}

export function subscribePlans(onData: (plans: PlanMap) => void): () => void {
  const q = query(collection(db, 'plans'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const plans: PlanMap = {};
      snap.docs.forEach((d) => {
        const data = d.data() as OperatingPlan;
        if (!Array.isArray(data.k)) return;
        plans[d.id] = {
          k: data.k.map(Number),
          rg: Array.isArray(data.rg) ? data.rg.map(Number) : [],
          tb: Array.isArray(data.tb) ? data.tb.map(Number) : [],
          capacity: Array.isArray(data.capacity) ? data.capacity.map(Number) : [],
          ...(Array.isArray(data.pred) ? { pred: data.pred.map((value) => value == null ? null : Number(value)) } : {}),
          ...(data.updatedBy ? { updatedBy: String(data.updatedBy) } : {}),
          ...(data.updatedAt ? { updatedAt: data.updatedAt } : {})
        };
      });
      onData(plans);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'plans')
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
    const incData: Record<string, unknown> = {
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
    };
    if (payload.delayMinutes != null && !Number.isNaN(Number(payload.delayMinutes))) {
      incData.delayMinutes = Math.max(0, Math.round(Number(payload.delayMinutes)));
    }
    await setDoc(doc(db, 'incidents', id), incData);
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
  if (settings.activePoskoId != null) payload.activePoskoId = String(settings.activePoskoId).slice(0, 60);
  if (settings.poskoTitle != null) payload.poskoTitle = String(settings.poskoTitle).slice(0, 80);
  if (settings.customStartDate != null) {
    const sd = String(settings.customStartDate).trim();
    payload.customStartDate = /^\d{4}-\d{2}-\d{2}$/.test(sd) ? sd : '';
  }
  if (settings.periodStartDates != null) {
    payload.periodStartDates = Object.fromEntries(
      Object.entries(settings.periodStartDates)
        .filter(([key, value]) => /^(nataru|lebaran|custom)_\d{4}$/.test(key) && /^\d{4}-\d{2}-\d{2}$/.test(value))
        .slice(-50)
    );
  }
  // Do not send this newer field as an empty map during unrelated settings
  // saves. This keeps profile saves compatible until the deployed Firestore
  // rules include periodRangeStartDates; the date-save action sends it once set.
  if (settings.periodRangeStartDates && Object.keys(settings.periodRangeStartDates).length > 0) {
    payload.periodRangeStartDates = Object.fromEntries(
      Object.entries(settings.periodRangeStartDates)
        .filter(([key, value]) => /^(nataru|lebaran|custom)_\d{4}$/.test(key) && /^\d{4}-\d{2}-\d{2}$/.test(value))
        .slice(-50)
    );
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
  if (settings.normalDays != null) {
    payload.normalDays = Math.min(30, Math.max(0, Math.round(Number(settings.normalDays) || 0)));
  }
  if (settings.dayOfWeekAlign != null) payload.dayOfWeekAlign = Boolean(settings.dayOfWeekAlign);
  return payload;
}

export async function saveSettings(settings: MainSettings): Promise<void> {
  const path = 'settings/main';
  try {
    await setDoc(doc(db, 'settings', 'main'), buildSettingsPayload(settings), { merge: true });
  } catch (error) {
    if ((error as { code?: string })?.code === 'permission-denied') {
      throw new Error('Firestore menolak penyimpanan Profil Posko. Pastikan firestore.rules terbaru sudah dipublikasikan dan akun ini memiliki role Admin pada users/{uid}.');
    }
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

export async function resetAllTransactionalData(): Promise<void> {
  const path = 'daily';
  try {
    const deleteAllInCollection = async (colName: 'daily' | 'incidents') => {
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
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resetAllPoskoConfigurations(): Promise<void> {
  let currentOperation = OperationType.LIST;
  let currentPath = 'posko_plans';
  const deleteRefs = async (refs: Array<{ ref: ReturnType<typeof doc> }>) => {
    for (let start = 0; start < refs.length; start += 400) {
      const batch = writeBatch(db);
      const chunk = refs.slice(start, start + 400);
      currentOperation = OperationType.DELETE;
      currentPath = chunk.length === 1
        ? chunk[0].ref.path
        : `${chunk[0].ref.path} (+${chunk.length - 1} dokumen lain)`;
      chunk.forEach((item) => batch.delete(item.ref));
      await batch.commit();
    }
  };

  try {
    while (true) {
      currentOperation = OperationType.LIST;
      currentPath = 'posko_plans';
      const headersSnap = await getDocs(query(collection(db, 'posko_plans'), limit(400)));
      if (headersSnap.empty) break;
      for (const header of headersSnap.docs) {
        currentOperation = OperationType.LIST;
        currentPath = `posko_plans/${header.id}/days`;
        const daysSnap = await getDocs(collection(db, 'posko_plans', header.id, 'days'));
        await deleteRefs(daysSnap.docs);
      }
      await deleteRefs(headersSnap.docs);
    }

    for (const collectionName of ['plans', 'posko_configs'] as const) {
      while (true) {
        currentOperation = OperationType.LIST;
        currentPath = collectionName;
        const snap = await getDocs(query(collection(db, collectionName), limit(400)));
        if (snap.empty) break;
        await deleteRefs(snap.docs);
      }
    }
  } catch (error) {
    handleFirestoreError(error, currentOperation, currentPath);
  }
}

export async function deletePoskoConfiguration(id: string): Promise<void> {
  try {
    const daysSnap = await getDocs(collection(db, 'posko_plans', id, 'days'));
    if (!daysSnap.empty) {
      const batch = writeBatch(db);
      daysSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    const batch = writeBatch(db);
    batch.delete(doc(db, 'posko_plans', id));
    batch.delete(doc(db, 'posko_configs', id));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `posko_configs/${id}`);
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
