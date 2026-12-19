import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DashboardView } from './components/DashboardView';
import { InputHarianView } from './components/InputHarianView';
import { LoginPage } from './components/LoginPage';
import { MasterDataView } from './components/MasterDataView';
import { MultiPoskoConfigView } from './components/MultiPoskoConfigView';
import { RekapView } from './components/RekapView';
import {
  DEFAULT_CLASSIFICATIONS,
  DEFAULT_SETTINGS,
  DEFAULT_STATIONS,
  resolvePoskoConfig,
  resolveStoredPoskoConfig,
  settingsForPoskoConfig,
  ROLE_LABELS
} from './constants/initialData';
import { auth } from './firebase';
import {
  ensureUserProfile,
  seedInitialData,
  subscribeClassifications,
  subscribeDailyRecords,
  subscribeHistory,
  subscribePlans,
  subscribeLegacyRenopPlans,
  subscribePoskoConfigs,
  subscribePoskoPlan,
  subscribeIncidents,
  subscribeSettings,
  subscribeStations,
  subscribeUserInvites,
  subscribeUsers,
  saveSettings,
  waitForBootstrap
} from './services/firestoreService';
import {
  ActiveView,
  Classification,
  DailyRecord,
  HistoryMap,
  Incident,
  MainSettings,
  PlanMap,
  PoskoConfigMap,
  PlannedDay,
  OperatingPlan,
  Station,
  UserInvite,
  UserProfile
} from './types';

export default function App() {
  const isLeadershipMonitorUrl = new URLSearchParams(window.location.search).get('monitor') === 'pimpinan' ||
    window.location.pathname.replace(/\/+$/, '') === '/monitor-pimpinan';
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
  const [history, setHistory] = useState<HistoryMap>({});
  const [plans, setPlans] = useState<PlanMap>({});
  const [legacyRenopPlans, setLegacyRenopPlans] = useState<PlanMap>({});
  const [poskoConfigs, setPoskoConfigs] = useState<PoskoConfigMap>({});
  const [poskoConfigsLoaded, setPoskoConfigsLoaded] = useState(false);
  const [selectedPoskoId, setSelectedPoskoId] = useState(() => {
    try { return window.localStorage.getItem('activePoskoId') || ''; } catch { return ''; }
  });
  const [selectedPlanState, setSelectedPlanState] = useState<{ poskoId: string; days: PlannedDay[] }>({ poskoId: '', days: [] });
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [invites, setInvites] = useState<UserInvite[]>([]);

  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [dailyLoaded, setDailyLoaded] = useState(false);

  const isLeadershipMonitor = isLeadershipMonitorUrl || profile?.role === 'pim';

  const seededCheckRef = useRef<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg('');
    }, 2200);
  }, []);

  const activatePosko = useCallback((id: string) => {
    if (profile?.role !== 'adm') {
      showToast('Pengaktifan Posko hanya dapat dilakukan Admin melalui Konfigurasi Posko.');
      return;
    }
    const validPoskoId = /^(nataru|lebaran)_\d{4}$|^regular_\d{4}_[a-zA-Z0-9_-]{3,40}$/.test(id);
    const activePoskoId = validPoskoId ? id : '';
    setSelectedPoskoId(activePoskoId || '__legacy__');
    setSettings((current) => ({ ...current, activePoskoId }));
    void saveSettings({ ...settings, activePoskoId }).catch((error) => {
      showToast(error instanceof Error ? error.message : 'Gagal menyimpan Posko aktif.');
    });
  }, [profile?.role, poskoConfigs, settings, showToast]);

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

  useEffect(() => {
    if (profile?.role !== 'pim' || isLeadershipMonitorUrl) return;
    const url = new URL(window.location.href);
    url.searchParams.set('monitor', 'pimpinan');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, [profile?.role, isLeadershipMonitorUrl]);

  // Ensure master lookup values exist; operational/history data stays in Firestore.
  useEffect(() => {
    if (!authReady || !firebaseUser || !profile) return;
    if (profile.role === 'adm' && seededCheckRef.current !== firebaseUser.uid) {
      seededCheckRef.current = firebaseUser.uid;
      seedInitialData(false)
        .then(() => showToast('Master sistem dimuat dari Firestore'))
        .catch((err) => {
          seededCheckRef.current = null;
          showToast(err instanceof Error ? err.message : 'Gagal memuat master sistem');
        });
    }
  }, [authReady, firebaseUser, profile, showToast]);

  // Subscribe to operational Firestore collections once authenticated & profiled
  useEffect(() => {
    if (!authReady || !firebaseUser || !profile) return;

    setSettingsLoaded(false);
    setDailyLoaded(false);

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
      setHistory(h);
    });
    const unsubPlans = subscribePlans(setPlans);
    const unsubLegacyRenopPlans = subscribeLegacyRenopPlans(setLegacyRenopPlans);
    const unsubPoskoConfigs = subscribePoskoConfigs((configs) => {
      setPoskoConfigs(configs);
      setPoskoConfigsLoaded(true);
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
      unsubPlans();
      unsubLegacyRenopPlans();
      unsubPoskoConfigs();
      unsubUsers();
      unsubInvites();
    };
  }, [authReady, firebaseUser, profile]);

  useEffect(() => {
    if (!poskoConfigsLoaded || !settingsLoaded) return;
    const savedActiveId = settings.activePoskoId || '';
    if (savedActiveId && poskoConfigs[savedActiveId]) {
      if (selectedPoskoId !== savedActiveId) setSelectedPoskoId(savedActiveId);
      return;
    }
    if (selectedPoskoId === '__legacy__') return;
    if (selectedPoskoId && poskoConfigs[selectedPoskoId]) {
      if ((!savedActiveId || !poskoConfigs[savedActiveId]) && profile?.role === 'adm') activatePosko(selectedPoskoId);
      return;
    }
    const preferredType = settings.poskoMode === 'custom' ? 'regular' : settings.poskoMode || 'nataru';
    const preferred = poskoConfigs[`${preferredType}_${new Date().getFullYear()}`];
    if (preferred) {
      if (profile?.role === 'adm') activatePosko(preferred.id);
      else setSelectedPoskoId(preferred.id);
      return;
    }
    const first = Object.values(poskoConfigs).sort((a, b) => b.year - a.year)[0];
    if (first) {
      if (profile?.role === 'adm') activatePosko(first.id);
      else setSelectedPoskoId(first.id);
    }
    else if (selectedPoskoId) setSelectedPoskoId('__legacy__');
  }, [poskoConfigs, poskoConfigsLoaded, selectedPoskoId, settingsLoaded, settings.activePoskoId, settings.poskoMode, profile?.role, activatePosko]);

  useEffect(() => {
    if (!selectedPoskoId) return;
    try { window.localStorage.setItem('activePoskoId', selectedPoskoId); } catch { /* storage may be disabled */ }
  }, [selectedPoskoId]);

  const activePoskoConfig = poskoConfigs[selectedPoskoId];
  useEffect(() => {
    if (!activePoskoConfig) {
      setSelectedPlanState({ poskoId: '', days: [] });
      return;
    }
    setSelectedPlanState({ poskoId: activePoskoConfig.id, days: [] });
    return subscribePoskoPlan(
      activePoskoConfig.id,
      activePoskoConfig.startDate,
      activePoskoConfig.endDate,
      (days) => setSelectedPlanState({ poskoId: activePoskoConfig.id, days })
    );
  }, [activePoskoConfig]);

  const viewSettings = activePoskoConfig
    ? settingsForPoskoConfig(activePoskoConfig, settings)
    : settings;
  const fallbackPoskoYear = new Date().getFullYear();
  const activePosko = activePoskoConfig
    ? resolveStoredPoskoConfig(activePoskoConfig)
    : resolvePoskoConfig(settings, fallbackPoskoYear);
  const viewPlans = { ...plans };
  if (activePoskoConfig) {
    delete viewPlans[activePoskoConfig.id];
    const selectedPlanDays = selectedPlanState.poskoId === activePoskoConfig.id ? selectedPlanState.days : [];
    const isComplete = selectedPlanDays.length === activePoskoConfig.durationDays &&
      selectedPlanDays.every((day, index) => {
        const start = new Date(`${activePoskoConfig.startDate}T00:00:00`);
        start.setDate(start.getDate() + index);
        const expected = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
        return day.date === expected;
      });
    if (isComplete) {
      const dayPred = selectedPlanDays.map((day) => day.predictedPassengers ?? null);
      const completeConfigPred = dayPred.every((value) => value != null && Number.isFinite(value) && value >= 0);
      const activePlan: OperatingPlan = {
        k: selectedPlanDays.map((day) => day.regular + day.additional),
        rg: selectedPlanDays.map((day) => day.regular),
        tb: selectedPlanDays.map((day) => day.additional),
        capacity: selectedPlanDays.map((day) => day.capacity),
        ...(completeConfigPred ? { pred: dayPred } : plans[activePoskoConfig.id]?.pred ? { pred: plans[activePoskoConfig.id].pred } : {}),
        days: selectedPlanDays
      };
      viewPlans[activePoskoConfig.id] = activePlan;
    }
  }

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
          Memuat Dashboard LRT Sumatera Selatan...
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

  if (isLeadershipMonitor) {
    if (role !== 'pim') {
      return (
        <div className="leadership-monitor-message">
          <div>
            <span className="mi" aria-hidden="true">lock</span>
            <h1>Akses khusus pimpinan</h1>
            <p>Masuk menggunakan akun yang memiliki peran Pimpinan untuk membuka dashboard monitor.</p>
            <button type="button" className="btn sec" onClick={() => signOut(auth)}>
              <span className="mi">logout</span>Keluar
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="leadership-monitor-page">
        <header className="leadership-monitor-heading">
          <div>
            <h1>Dashboard Pimpinan</h1>
            <p>Ringkasan operasional {activePosko.shortName}</p>
          </div>
          <button type="button" className="btn sec" onClick={() => signOut(auth)}>
            <span className="mi">logout</span>Keluar
          </button>
        </header>
        <main className="leadership-monitor-content">
          <DashboardView
            history={history}
            plans={viewPlans}
            poskoConfig={activePoskoConfig}
            dailyMap={dailyMap}
            incidents={incidents}
            settings={viewSettings}
            onToast={showToast}
          />
        </main>
        {toastMsg && <div className="toast">{toastMsg}</div>}
      </div>
    );
  }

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
    cfg: [
      'Konfigurasi Posko',
      'Atur periode posko, pembagian fase, Renop, dan kapasitas per tahun'
    ],
    mst: [
      'Master Data',
      'Pengaturan prediksi, stasiun, klasifikasi, dan akun pengguna'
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
            Dashboard LRT Sumatera Selatan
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

          <h6>DATA</h6>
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
              <h6>OPERASIONAL</h6>
              <button
                type="button"
                className={activeView === 'cfg' ? 'on' : ''}
                onClick={() => handleNav('cfg')}
              >
                <span className="mi">event_note</span>Konfigurasi Posko
              </button>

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
              plans={viewPlans}
              poskoConfig={activePoskoConfig}
              dailyMap={dailyMap}
              incidents={incidents}
              settings={viewSettings}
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
              settings={viewSettings}
              poskoConfig={activePoskoConfig}
              poskoConfigs={poskoConfigs}
              onToast={showToast}
            />
          )}

          {activeView === 'inp' && canInput && (
            <InputHarianView
              stations={stations}
              classifications={classifications}
              dailyMap={dailyMap}
              incidents={incidents}
              settings={viewSettings}
              poskoConfig={activePoskoConfig}
              onToast={showToast}
            />
          )}

          {activeView === 'mst' && isAdmin && (
            <MasterDataView
              stations={stations}
              classifications={classifications}
              settings={settings}
              users={users}
              invites={invites}
              currentUid={profile.uid}
              onToast={showToast}
            />
          )}

          {activeView === 'cfg' && isAdmin && (
            <MultiPoskoConfigView
              configs={poskoConfigs}
              selectedPoskoId={selectedPoskoId}
              legacyPlans={{ ...legacyRenopPlans, ...plans }}
              settings={settings}
              onSelectPosko={activatePosko}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {toastMsg && <div className="toast">{toastMsg}</div>}
    </div>
  );
}
