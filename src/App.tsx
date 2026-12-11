import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DashboardView } from './components/DashboardView';
import { InputHarianView } from './components/InputHarianView';
import { LoginPage } from './components/LoginPage';
import { MasterDataView } from './components/MasterDataView';
import { RekapView } from './components/RekapView';
import {
  DEFAULT_CLASSIFICATIONS,
  DEFAULT_SETTINGS,
  DEFAULT_STATIONS,
  INITIAL_HISTORY,
  resolvePoskoConfig,
  ROLE_LABELS
} from './constants/initialData';
import { auth } from './firebase';
import {
  ensureUserProfile,
  importDummySeasonData,
  seedInitialData,
  subscribeClassifications,
  subscribeDailyRecords,
  subscribeHistory,
  subscribeIncidents,
  subscribeSettings,
  subscribeStations,
  subscribeUserInvites,
  subscribeUsers,
  waitForBootstrap
} from './services/firestoreService';
import {
  ActiveView,
  Classification,
  DailyRecord,
  HistoryMap,
  Incident,
  MainSettings,
  Station,
  UserInvite,
  UserProfile
} from './types';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileError, setProfileError] = useState<string>('');

  const [activeView, setActiveView] = useState<ActiveView>('dash');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string>('');
  const toastTimerRef = useRef<number | null>(null);

  const [stations, setStations] = useState<Station[]>(DEFAULT_STATIONS);
  const [classifications, setClassifications] = useState<Classification[]>(
    DEFAULT_CLASSIFICATIONS
  );
  const [settings, setSettings] = useState<MainSettings>(DEFAULT_SETTINGS);
  const [dailyMap, setDailyMap] = useState<Record<string, DailyRecord>>({});
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [history, setHistory] = useState<HistoryMap>(INITIAL_HISTORY);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [invites, setInvites] = useState<UserInvite[]>([]);

  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [dailyLoaded, setDailyLoaded] = useState(false);

  const seededCheckRef = useRef<string | null>(null);
  const dummyCheckRef = useRef<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg('');
    }, 2200);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async () => {
      await waitForBootstrap();
      const current = auth.currentUser;
      setFirebaseUser(current);
      setProfileError('');
      if (!current) {
        setProfile(null);
        seededCheckRef.current = null;
        setAuthReady(true);
        return;
      }
      try {
        const userProf = await ensureUserProfile(current);
        setProfile(userProf);
      } catch (err) {
        setProfileError(
          err instanceof Error ? err.message : 'Gagal memuat profil pengguna.'
        );
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // Auto-seed initial master & history data once when Admin signs in
  useEffect(() => {
    if (!authReady || !firebaseUser || !profile) return;
    if (profile.role === 'adm' && seededCheckRef.current !== firebaseUser.uid) {
      seededCheckRef.current = firebaseUser.uid;
      seedInitialData(false).catch(() => {
        // Ignore silent seed skip if already initialized
      });
    }
  }, [authReady, firebaseUser, profile]);

  // Subscribe to operational Firestore collections once authenticated & profiled
  useEffect(() => {
    if (!authReady || !firebaseUser || !profile) return;

    setSettingsLoaded(false);
    setDailyLoaded(false);
    dummyCheckRef.current = null;

    const unsubStations = subscribeStations((list) => {
      if (list.length > 0) setStations(list);
    });
    const unsubClassifications = subscribeClassifications((list) => {
      if (list.length > 0) setClassifications(list);
    });
    const unsubSettings = subscribeSettings((s) => {
      if (s) setSettings(s);
      setSettingsLoaded(true);
    });
    const unsubDaily = subscribeDailyRecords((map) => {
      setDailyMap(map);
      setDailyLoaded(true);
    });
    const unsubIncidents = subscribeIncidents(setIncidents);
    const unsubHistory = subscribeHistory((h) => {
      if (Object.keys(h).length > 0) setHistory(h);
    });

    let unsubUsers = () => {};
    let unsubInvites = () => {};
    if (profile.role === 'adm') {
      unsubUsers = subscribeUsers(setUsers);
      unsubInvites = subscribeUserInvites(setInvites);
    } else {
      setUsers([]);
      setInvites([]);
    }

    return () => {
      unsubStations();
      unsubClassifications();
      unsubSettings();
      unsubDaily();
      unsubIncidents();
      unsubHistory();
      unsubUsers();
      unsubInvites();
    };
  }, [authReady, firebaseUser, profile]);

  // Auto-import dummy data once for Admin if Firestore has never been dummy-seeded & daily is empty
  useEffect(() => {
    if (!authReady || !firebaseUser || !profile) return;
    if (profile.role !== 'adm' || !settingsLoaded || !dailyLoaded) return;
    if (dummyCheckRef.current === firebaseUser.uid) return;
    dummyCheckRef.current = firebaseUser.uid;

    if (!settings.dummySeeded && Object.keys(dailyMap).length === 0) {
      importDummySeasonData(2026, stations, settings, true)
        .then(() => {
          showToast('Data dummy Posko 2026/2027 siap digunakan');
        })
        .catch(() => {
          // Ignore silent failure
        });
    }
  }, [
    authReady,
    firebaseUser,
    profile,
    settingsLoaded,
    dailyLoaded,
    settings,
    dailyMap,
    stations,
    showToast
  ]);

  // Keep activeView valid for user's role
  useEffect(() => {
    if (!profile) return;
    if (profile.role === 'pim' && (activeView === 'inp' || activeView === 'mst')) {
      setActiveView('dash');
    } else if (profile.role === 'pet' && activeView === 'mst') {
      setActiveView('dash');
    }
  }, [profile, activeView]);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f2f6fc]">
        <div className="flex items-center gap-3 text-[#0b2a5b] font-bold">
          <span className="mi" style={{ fontSize: 28, color: '#1565d8' }}>
            train
          </span>
          Memuat Sistem Posko Angkutan...
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <LoginPage />;
  }

  if (profileError || !profile) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#f2f6fc]">
        <div className="bg-white border border-[#cfe0f5] rounded-2xl max-w-md w-full p-6 shadow-sm">
          <h2 className="text-lg font-extrabold text-[#0b2a5b] mb-2">
            Memverifikasi Akun
          </h2>
          <p className="text-sm text-[#5c6f8c] mb-4">
            {profileError || 'Menyiapkan hak akses pengguna...'}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn"
              onClick={() => window.location.reload()}
            >
              <span className="mi">refresh</span>Coba Lagi
            </button>
            <button
              type="button"
              className="btn sec"
              onClick={() => signOut(auth)}
            >
              <span className="mi">logout</span>Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  const role = profile.role;
  const canInput = role === 'adm' || role === 'pet';
  const isAdmin = role === 'adm';
  const activePosko = resolvePoskoConfig(settings, 2026);
  const pageTitles: Record<ActiveView, [string, string]> = {
    dash: [
      'Dashboard Infografis',
      `Ringkasan operasional ${activePosko.shortName}`
    ],
    rkp: [
      'Rekap Data Harian',
      `Rekapitulasi penumpang, perjalanan KA, dan gangguan · ${activePosko.shortName}`
    ],
    inp: [
      'Input Data Harian',
      `Pencatatan harian penumpang, perjalanan KA, dan gangguan · ${activePosko.shortName}`
    ],
    mst: [
      'Master Data',
      'Pengaturan profil posko, prediksi, stasiun, klasifikasi, dan akun pengguna'
    ]
  };
  const [pageTitle, pageCrumb] = pageTitles[activeView];

  const handleNav = (view: ActiveView) => {
    setActiveView(view);
    setSidebarOpen(false);
  };

  return (
    <div className={`r-${role}`}>
      <aside className={`sb ${sidebarOpen ? 'open' : ''}`}>
        <div className="brand">
          <span className="mi">train</span>
          <div>
            Posko Angkutan
            <small>{activePosko.shortName}</small>
          </div>
        </div>

        <nav className="sb-nav">
          <h6>UTAMA</h6>
          <button
            type="button"
            className={activeView === 'dash' ? 'on' : ''}
            onClick={() => handleNav('dash')}
          >
            <span className="mi">monitoring</span>Dashboard
          </button>

          <h6>DATA TRANSAKSI</h6>
          <button
            type="button"
            className={activeView === 'rkp' ? 'on' : ''}
            onClick={() => handleNav('rkp')}
          >
            <span className="mi">table_chart</span>Rekap Data
          </button>

          {canInput && (
            <button
              type="button"
              className={activeView === 'inp' ? 'on' : ''}
              onClick={() => handleNav('inp')}
            >
              <span className="mi">edit_note</span>Input Harian
            </button>
          )}

          {isAdmin && (
            <>
              <h6>MASTER</h6>
              <button
                type="button"
                className={activeView === 'mst' ? 'on' : ''}
                onClick={() => handleNav('mst')}
              >
                <span className="mi">database</span>Master Data
              </button>
            </>
          )}
        </nav>

        <div className="sbf">
          <div className="px-1.5 mb-2.5">
            <div className="font-bold text-white text-[13px] truncate">
              {profile.displayName}
            </div>
            <div className="text-[11px] text-[#8fb4e6] truncate">
              {profile.email}
            </div>
            <div className="text-[11px] font-semibold text-[#cfe0f5] mt-1">
              Peran: {ROLE_LABELS[role]}
            </div>
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-white/25 bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer transition-colors"
          >
            <span className="mi" style={{ fontSize: 16 }}>
              logout
            </span>
            Keluar
          </button>
        </div>
      </aside>

      <div
        className={`scrim ${sidebarOpen ? 'on' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      <div className="wrap">
        <header className="top">
          <button
            type="button"
            className="burger"
            aria-label="Buka menu"
            onClick={() => setSidebarOpen(true)}
          >
            <span className="mi">menu</span>
          </button>
          <div>
            <h1>{pageTitle}</h1>
            <div className="crumb">{pageCrumb}</div>
          </div>
        </header>

        <main className="main-area">
          {activeView === 'dash' && (
            <DashboardView
              history={history}
              dailyMap={dailyMap}
              incidents={incidents}
              settings={settings}
              onToast={showToast}
            />
          )}

          {activeView === 'rkp' && (
            <RekapView
              role={role}
              stations={stations}
              classifications={classifications}
              dailyMap={dailyMap}
              incidents={incidents}
              history={history}
              settings={settings}
              onToast={showToast}
            />
          )}

          {activeView === 'inp' && canInput && (
            <InputHarianView
              stations={stations}
              classifications={classifications}
              dailyMap={dailyMap}
              incidents={incidents}
              settings={settings}
              onToast={showToast}
            />
          )}

          {activeView === 'mst' && isAdmin && (
            <MasterDataView
              stations={stations}
              classifications={classifications}
              settings={settings}
              dailyMap={dailyMap}
              incidents={incidents}
              users={users}
              invites={invites}
              currentUid={profile.uid}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {toastMsg && <div className="toast">{toastMsg}</div>}
    </div>
  );
}
