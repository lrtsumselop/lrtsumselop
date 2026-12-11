import React, { useEffect, useState } from 'react';
import {
  ROLE_LABELS,
  isLegacyNataruFallback
} from '../constants/initialData';
import {
  addClassification,
  addStation,
  adminCreateUserAccount,
  importDummySeasonData,
  removeClassification,
  removeStation,
  removeUserInvite,
  removeUserProfile,
  renameStation,
  resetAllTransactionalData,
  saveSettings,
  seedInitialData,
  updateUserRole
} from '../services/firestoreService';
import {
  Classification,
  DailyRecord,
  Incident,
  MainSettings,
  PoskoMode,
  Station,
  UserInvite,
  UserProfile,
  UserRole
} from '../types';

interface MasterDataViewProps {
  stations: Station[];
  classifications: Classification[];
  settings: MainSettings;
  dailyMap: Record<string, DailyRecord>;
  incidents: Incident[];
  users: UserProfile[];
  invites: UserInvite[];
  currentUid: string;
  onToast: (msg: string) => void;
}

export const MasterDataView: React.FC<MasterDataViewProps> = ({
  stations,
  classifications,
  settings,
  dailyMap,
  incidents,
  users,
  invites,
  currentUid,
  onToast
}) => {
  const [growthPct, setGrowthPct] = useState<string>(
    String(settings.growthPct)
  );
  const [seatsPerTrain, setSeatsPerTrain] = useState<string>(
    String(settings.seatsPerTrain)
  );
  const [decPrePosko, setDecPrePosko] = useState<string>(
    String(settings.decPrePosko ?? 0)
  );

  const getEffectiveFormDefaults = (s: MainSettings) => {
    const mode = s.poskoMode || 'nataru';
    if (mode === 'nataru' && isLegacyNataruFallback(s)) {
      return {
        mode,
        poskoTitle: s.poskoTitle || '',
        customStartDate: '2026-12-11',
        customDays: '32',
        period1Label: 'Periode Pra Nataru',
        period2Label: 'Periode Nataru',
        period3Label: 'Periode Pasca Nataru',
        period1Days: '7',
        period2Days: '18'
      };
    }
    return {
      mode,
      poskoTitle: s.poskoTitle || '',
      customStartDate:
        s.customStartDate || (mode === 'nataru' ? '2026-12-11' : '2027-03-21'),
      customDays: String(s.customDays ?? (mode === 'nataru' ? 32 : 22)),
      period1Label:
        s.period1Label ||
        (mode === 'nataru' ? 'Periode Pra Nataru' : 'Periode Arus Mudik'),
      period2Label:
        s.period2Label ||
        (mode === 'nataru' ? 'Periode Nataru' : 'Periode Arus Balik'),
      period3Label:
        s.period3Label ||
        (mode === 'nataru' ? 'Periode Pasca Nataru' : 'Periode Pasca'),
      period1Days: String(s.period1Days ?? (mode === 'nataru' ? 7 : 11)),
      period2Days: String(s.period2Days ?? (mode === 'nataru' ? 18 : 11))
    };
  };

  const initialForm = getEffectiveFormDefaults(settings);

  // Multi-Posko profile state
  const [poskoMode, setPoskoMode] = useState<PoskoMode>(initialForm.mode);
  const [poskoTitle, setPoskoTitle] = useState<string>(initialForm.poskoTitle);
  const [customStartDate, setCustomStartDate] = useState<string>(
    initialForm.customStartDate
  );
  const [customDays, setCustomDays] = useState<string>(initialForm.customDays);
  const [period1Label, setPeriod1Label] = useState<string>(
    initialForm.period1Label
  );
  const [period2Label, setPeriod2Label] = useState<string>(
    initialForm.period2Label
  );
  const [period3Label, setPeriod3Label] = useState<string>(
    initialForm.period3Label
  );
  const [period1Days, setPeriod1Days] = useState<string>(
    initialForm.period1Days
  );
  const [period2Days, setPeriod2Days] = useState<string>(
    initialForm.period2Days
  );

  const [newStation, setNewStation] = useState('');
  const [newClassification, setNewClassification] = useState('');
  const [editingStationId, setEditingStationId] = useState<string | null>(null);
  const [editingStationName, setEditingStationName] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('pet');
  const [userFormErr, setUserFormErr] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setGrowthPct(String(settings.growthPct));
    setSeatsPerTrain(String(settings.seatsPerTrain));
    setDecPrePosko(String(settings.decPrePosko ?? 0));
    const next = getEffectiveFormDefaults(settings);
    setPoskoMode(next.mode);
    setPoskoTitle(next.poskoTitle);
    setCustomStartDate(next.customStartDate);
    setCustomDays(next.customDays);
    setPeriod1Label(next.period1Label);
    setPeriod2Label(next.period2Label);
    setPeriod3Label(next.period3Label);
    setPeriod1Days(next.period1Days);
    setPeriod2Days(next.period2Days);
  }, [settings]);

  const buildNextSettings = (overrides?: Partial<MainSettings>): MainSettings => ({
    growthPct: Number(growthPct) || 0,
    seatsPerTrain: Math.max(1, Math.round(Number(seatsPerTrain) || 332)),
    decPrePosko: Math.max(0, Math.round(Number(decPrePosko) || 0)),
    dummySeeded: settings.dummySeeded ?? false,
    poskoMode,
    poskoTitle: poskoTitle.trim(),
    customStartDate: customStartDate.trim(),
    customDays: Math.min(45, Math.max(7, Math.round(Number(customDays) || 22))),
    period1Label: period1Label.trim(),
    period2Label: period2Label.trim(),
    period3Label: period3Label.trim(),
    period1Days: Math.min(30, Math.max(1, Math.round(Number(period1Days) || 11))),
    period2Days: Math.min(35, Math.max(1, Math.round(Number(period2Days) || 11))),
    ...overrides
  });

  const handleSaveSettings = async (overrides?: Partial<MainSettings>, toastMsg = 'Pengaturan disimpan') => {
    setBusy(true);
    try {
      await saveSettings(buildNextSettings(overrides));
      onToast(toastMsg);
    } catch {
      onToast('Gagal menyimpan pengaturan');
    } finally {
      setBusy(false);
    }
  };

  const applyNataruDefaultsToForm = () => {
    setPoskoTitle('');
    setCustomStartDate('2026-12-11');
    setCustomDays('32');
    setPeriod1Label('Periode Pra Nataru');
    setPeriod2Label('Periode Nataru');
    setPeriod3Label('Periode Pasca Nataru');
    setPeriod1Days('7');
    setPeriod2Days('18');
  };

  const handleSwitchMode = (nextMode: PoskoMode) => {
    setPoskoMode(nextMode);
    if (nextMode === 'nataru') {
      if (settings.poskoMode === 'nataru' && !isLegacyNataruFallback(settings)) {
        const cur = getEffectiveFormDefaults(settings);
        setPoskoTitle(cur.poskoTitle);
        setCustomStartDate(cur.customStartDate);
        setCustomDays(cur.customDays);
        setPeriod1Label(cur.period1Label);
        setPeriod2Label(cur.period2Label);
        setPeriod3Label(cur.period3Label);
        setPeriod1Days(cur.period1Days);
        setPeriod2Days(cur.period2Days);
      } else {
        applyNataruDefaultsToForm();
      }
    } else if (nextMode === 'lebaran') {
      if (!poskoTitle.trim() || poskoTitle.includes('Posko Angkutan Reguler') || poskoTitle.includes('Nataru')) {
        setPoskoTitle('Angkutan Lebaran 2027');
      }
      setPeriod1Label('Periode Arus Mudik');
      setPeriod2Label('Periode Arus Balik');
      setPeriod3Label('Periode Pasca Lebaran');
      setCustomStartDate('2027-03-21');
      setCustomDays('22');
      setPeriod1Days('11');
      setPeriod2Days('11');
    } else if (nextMode === 'custom') {
      if (!poskoTitle.trim() || poskoTitle.includes('Lebaran') || poskoTitle.includes('Nataru')) {
        setPoskoTitle('Posko Angkutan Reguler');
      }
      setPeriod1Label('Periode Awal');
      setPeriod2Label('Periode Puncak');
      setPeriod3Label('Periode Penutupan');
      if (!customStartDate || customStartDate === '2026-12-11' || customStartDate === '2027-03-21') {
        setCustomStartDate('2027-06-15');
      }
      setCustomDays('14');
      setPeriod1Days('5');
      setPeriod2Days('6');
    }
  };

  const handleAddStation = async () => {
    const trimmed = newStation.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const nextOrder =
        stations.length > 0
          ? Math.max(...stations.map((s) => s.order)) + 1
          : 1;
      await addStation(trimmed, nextOrder);
      setNewStation('');
      onToast('Stasiun ditambahkan');
    } catch {
      onToast('Gagal menambah stasiun');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStationName = async (st: Station) => {
    const trimmed = editingStationName.trim();
    if (!trimmed) {
      setEditingStationId(null);
      return;
    }
    try {
      await renameStation(st.id, trimmed, st.order);
      setEditingStationId(null);
      onToast('Nama stasiun diperbarui');
    } catch {
      onToast('Gagal mengubah nama stasiun');
    }
  };

  const handleAddClassification = async () => {
    const trimmed = newClassification.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const nextOrder =
        classifications.length > 0
          ? Math.max(...classifications.map((c) => c.order)) + 1
          : 1;
      await addClassification(trimmed, nextOrder);
      setNewClassification('');
      onToast('Klasifikasi ditambahkan');
    } catch {
      onToast('Gagal menambah klasifikasi');
    } finally {
      setBusy(false);
    }
  };

  const handleSeedDefaults = async () => {
    setBusy(true);
    try {
      await seedInitialData(true);
      onToast('Data awal master & histori disinkronkan ke Firestore');
    } catch {
      onToast('Gagal menyinkronkan data awal');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateUser = async () => {
    setUserFormErr('');
    const cleanEmail = newUserEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setUserFormErr(
        'Masukkan alamat email yang valid (mis. rendi@instansi.id).'
      );
      return;
    }
    if (newUserPassword && newUserPassword.length < 6) {
      setUserFormErr(
        'Jika mengisi kata sandi, minimal 6 karakter (atau kosongkan agar pengguna membuat/memakai sandinya sendiri).'
      );
      return;
    }

    setBusy(true);
    try {
      const res = await adminCreateUserAccount(
        cleanEmail,
        newUserPassword,
        newUserName,
        newUserRole
      );
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPassword('');
      if (res.status === 'created') {
        onToast('Akun pengguna dibuat dan langsung aktif untuk login');
      } else if (res.status === 'linked') {
        onToast('Akun Firebase terhubung ke sistem dan siap login');
      } else {
        onToast(
          'Undangan disimpan. Pengguna bisa login dengan sandi Firebase-nya atau tab Aktivasi Akun.'
        );
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/invalid-email') {
        setUserFormErr('Format email tidak valid.');
      } else if (code === 'auth/operation-not-allowed') {
        setUserFormErr(
          'Aktifkan Email/Password terlebih dahulu di Firebase Console.'
        );
      } else {
        setUserFormErr(
          (err as Error)?.message || 'Gagal mendaftarkan pengguna.'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="mst">
      <div className="box">
        <h2>
          <span className="mi">event_note</span>Profil Posko Aktif (Multi-Posko)
        </h2>
        <p style={{ fontSize: 12.5, color: 'var(--mut)', marginTop: -4, marginBottom: 12 }}>
          Sistem mendukung berbagai musim operasional kereta api sepanjang tahun tanpa menghapus data historis maupun data harian yang tersimpan.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 mb-4">
          {(
            [
              {
                id: 'nataru' as const,
                title: 'Natal & Tahun Baru (Nataru)',
                desc: 'Default 32 hari (11 Des s.d. 11 Jan, dapat diubah) · Histori 2019–2025 & proyeksi'
              },
              {
                id: 'lebaran' as const,
                title: 'Angkutan Lebaran (Idulfitri)',
                desc: 'Arus Mudik & Arus Balik · Rentang tanggal & durasi posko fleksibel'
              },
              {
                id: 'custom' as const,
                title: 'Posko Kustom / Reguler',
                desc: 'Libur panjang, event khusus, atau monitoring posko 7–45 hari'
              }
            ]
          ).map((opt) => {
            const active = poskoMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSwitchMode(opt.id)}
                className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                  active
                    ? 'bg-[#eaf3fe] border-[#1565d8] ring-2 ring-[#1565d8]/20'
                    : 'bg-white border-[#cfe0f5] hover:bg-[#f7faff]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[13px] font-extrabold text-[#0b2a5b]">
                    {opt.title}
                  </span>
                  {active && (
                    <span
                      className="mi text-[#1565d8]"
                      style={{ fontSize: 18 }}
                    >
                      check_circle
                    </span>
                  )}
                </div>
                <div className="text-[11.5px] text-[#5c6f8c] leading-snug">
                  {opt.desc}
                </div>
              </button>
            );
          })}
        </div>

        <div className="p-3.5 rounded-xl bg-[#f7faff] border border-[#dce8f8] mb-3 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="field-label">
                Judul Posko / Infografis{' '}
                {poskoMode === 'nataru' ? '(Opsional)' : ''}
              </label>
              <input
                type="text"
                className="nataru-input"
                placeholder={
                  poskoMode === 'nataru'
                    ? 'Otomatis: Angkutan Natal & Tahun Baru'
                    : 'mis. Angkutan Lebaran 2027'
                }
                value={poskoTitle}
                onChange={(e) => setPoskoTitle(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">Tanggal Mulai Posko</label>
              <input
                type="date"
                className="nataru-input"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">Total Durasi (7–45 Hari)</label>
              <input
                type="number"
                min={7}
                max={45}
                className="nataru-input"
                value={customDays}
                onChange={(e) => setCustomDays(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="field-label">Label Sub-Periode 1</label>
              <input
                type="text"
                className="nataru-input"
                value={period1Label}
                onChange={(e) => setPeriod1Label(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">Durasi Periode 1 (Hari)</label>
              <input
                type="number"
                min={1}
                max={30}
                className="nataru-input"
                value={period1Days}
                onChange={(e) => setPeriod1Days(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">Label Sub-Periode 2</label>
              <input
                type="text"
                className="nataru-input"
                value={period2Label}
                onChange={(e) => setPeriod2Label(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">Durasi Periode 2 (Hari)</label>
              <input
                type="number"
                min={1}
                max={35}
                className="nataru-input"
                value={period2Days}
                onChange={(e) => setPeriod2Days(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">Label Sisa / Periode 3</label>
              <input
                type="text"
                className="nataru-input"
                value={period3Label}
                onChange={(e) => setPeriod3Label(e.target.value)}
              />
            </div>
          </div>

          {poskoMode === 'nataru' && (
            <p className="text-[11.5px] text-[#5c6f8c] m-0">
              Mode Nataru tetap menjaga perbandingan historis 2019–2025 &amp; proyeksi otomatis sesuai tanggal kalender yang dipilih.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {poskoMode === 'nataru' && (
            <button
              type="button"
              className="btn sec"
              disabled={busy}
              onClick={() => {
                applyNataruDefaultsToForm();
                handleSaveSettings(
                  {
                    poskoMode: 'nataru',
                    poskoTitle: '',
                    customStartDate: '2026-12-11',
                    customDays: 32,
                    period1Label: 'Periode Pra Nataru',
                    period2Label: 'Periode Nataru',
                    period3Label: 'Periode Pasca Nataru',
                    period1Days: 7,
                    period2Days: 18
                  },
                  'Nataru dikembalikan ke standar 32 hari (11 Des–11 Jan)'
                );
              }}
            >
              <span className="mi">restart_alt</span>Standar 32 Hari (11 Des–11 Jan)
            </button>
          )}
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() =>
              handleSaveSettings(undefined, 'Profil Posko aktif disimpan')
            }
          >
            <span className="mi">save</span>Simpan Profil Posko
          </button>
        </div>
      </div>

      <div className="box">
        <h2>
          <span className="mi">tune</span>Pengaturan Prediksi &amp; Basis Bulanan
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label className="field-label">Faktor kenaikan (%)</label>
            <input
              type="number"
              step="0.5"
              className="nataru-input"
              value={growthPct}
              onChange={(e) => setGrowthPct(e.target.value)}
              onBlur={() => handleSaveSettings(undefined, 'Pengaturan prediksi disimpan')}
            />
          </div>
          <div>
            <label className="field-label">Kursi per KA</label>
            <input
              type="number"
              min={1}
              className="nataru-input"
              value={seatsPerTrain}
              onChange={(e) => setSeatsPerTrain(e.target.value)}
              onBlur={() => handleSaveSettings(undefined, 'Pengaturan prediksi disimpan')}
            />
          </div>
          <div>
            <label className="field-label">Penumpang 1–10 Des (Pra-Posko)</label>
            <input
              type="number"
              min={0}
              className="nataru-input"
              value={decPrePosko}
              onChange={(e) => setDecPrePosko(e.target.value)}
              onBlur={() => handleSaveSettings(undefined, 'Pengaturan prediksi disimpan')}
            />
          </div>
          <div>
            <button
              type="button"
              className="btn w-full justify-center"
              disabled={busy}
              onClick={() => handleSaveSettings(undefined, 'Pengaturan prediksi disimpan')}
            >
              <span className="mi">save</span>Simpan Pengaturan
            </button>
          </div>
        </div>
      </div>

      <div className="box">
        <h2>
          <span className="mi">location_city</span>Master Stasiun
        </h2>
        <div className="nataru-row" style={{ borderBottom: 0, paddingTop: 0 }}>
          <input
            type="text"
            className="nataru-input"
            placeholder="Nama stasiun baru"
            value={newStation}
            onChange={(e) => setNewStation(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAddStation();
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={handleAddStation}
          >
            <span className="mi">add</span>Tambah
          </button>
        </div>

        <div className="rt mt-2">
          <table>
            <thead>
              <tr>
                <th style={{ width: 56 }}>No</th>
                <th>Nama</th>
                <th className="r" style={{ width: 110 }}>
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody>
              {stations.map((st, idx) => (
                <tr key={st.id}>
                  <td>{idx + 1}</td>
                  <td>
                    {editingStationId === st.id ? (
                      <div className="flex gap-2 items-center">
                        <input
                          type="text"
                          className="nataru-input"
                          style={{ padding: '5px 9px' }}
                          value={editingStationName}
                          onChange={(e) =>
                            setEditingStationName(e.target.value)
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveStationName(st);
                            if (e.key === 'Escape') setEditingStationId(null);
                          }}
                          autoFocus
                        />
                        <button
                          type="button"
                          className="ib"
                          title="Simpan"
                          onClick={() => handleSaveStationName(st)}
                        >
                          <span className="mi">check</span>
                        </button>
                      </div>
                    ) : (
                      <b>{st.name}</b>
                    )}
                  </td>
                  <td className="r nw">
                    <button
                      type="button"
                      className="ib"
                      title="Ubah nama"
                      onClick={() => {
                        setEditingStationId(st.id);
                        setEditingStationName(st.name);
                      }}
                    >
                      <span className="mi">edit</span>
                    </button>
                    <button
                      type="button"
                      className="ib dn"
                      title="Hapus"
                      onClick={async () => {
                        await removeStation(st.id);
                        onToast('Stasiun dihapus');
                      }}
                    >
                      <span className="mi">delete</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="box">
        <h2>
          <span className="mi">category</span>Klasifikasi Gangguan
        </h2>
        <div className="nataru-row" style={{ borderBottom: 0, paddingTop: 0 }}>
          <input
            type="text"
            className="nataru-input"
            placeholder="Klasifikasi baru"
            value={newClassification}
            onChange={(e) => setNewClassification(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAddClassification();
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={handleAddClassification}
          >
            <span className="mi">add</span>Tambah
          </button>
        </div>

        <div className="rt mt-2">
          <table>
            <thead>
              <tr>
                <th style={{ width: 56 }}>No</th>
                <th>Nama</th>
                <th className="r" style={{ width: 80 }}>
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody>
              {classifications.map((kl, idx) => (
                <tr key={kl.id}>
                  <td>{idx + 1}</td>
                  <td>
                    <b>{kl.name}</b>
                  </td>
                  <td className="r">
                    <button
                      type="button"
                      className="ib dn"
                      title="Hapus"
                      onClick={async () => {
                        await removeClassification(kl.id);
                        onToast('Klasifikasi dihapus');
                      }}
                    >
                      <span className="mi">delete</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ fontSize: 12, color: 'var(--mut)', marginTop: 10 }}>
          Sarana, Prasarana, dan Persinyalan merupakan kategori utama; kategori
          lain dapat disesuaikan sesuai kebutuhan operasional posko.
        </p>
      </div>

      <div className="box">
        <h2>
          <span className="mi">manage_accounts</span>Manajemen Pengguna (Super Admin)
        </h2>
        <p style={{ fontSize: 12, color: 'var(--mut)', marginTop: -4, marginBottom: 12 }}>
          Tambahkan akun pengguna langsung dari sini tanpa perlu ke Firebase Console. Isi kata sandi min. 6 karakter untuk membuat akun siap pakai, atau kosongkan jika akun sudah ada di Firebase / ingin diaktivasi sendiri oleh pengguna.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.15fr_1.3fr_1.05fr_0.85fr_auto] gap-3 items-end mb-3">
          <div>
            <label className="field-label">Nama Lengkap</label>
            <input
              type="text"
              className="nataru-input"
              placeholder="mis. Rendi Pratama"
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label">Email Login</label>
            <input
              type="email"
              className="nataru-input"
              placeholder="rendi@instansi.id"
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label">Kata Sandi (Opsional)</label>
            <input
              type="password"
              className="nataru-input"
              placeholder="Min. 6 karakter"
              value={newUserPassword}
              onChange={(e) => setNewUserPassword(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label">Peran</label>
            <select
              className="nataru-select"
              value={newUserRole}
              onChange={(e) => setNewUserRole(e.target.value as UserRole)}
            >
              <option value="pet">Petugas</option>
              <option value="pim">Pimpinan</option>
              <option value="adm">Admin</option>
            </select>
          </div>
          <div>
            <button
              type="button"
              className="btn w-full justify-center"
              disabled={busy}
              onClick={handleCreateUser}
            >
              <span className="mi">person_add</span>Daftarkan Akun
            </button>
          </div>
        </div>

        {userFormErr && (
          <div className="mb-3 rounded-xl bg-[#fdecec] border border-[#f5c2c2] px-3 py-2 text-xs font-semibold text-[#b91c1c]">
            {userFormErr}
          </div>
        )}

        <div className="rt">
          <table>
            <thead>
              <tr>
                <th style={{ width: 56 }}>No</th>
                <th>Nama</th>
                <th>Email</th>
                <th style={{ width: 160 }}>Peran</th>
                <th className="r" style={{ width: 70 }}>
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody>
              {users.length ? (
                users.map((u, idx) => (
                  <tr key={u.uid}>
                    <td>{idx + 1}</td>
                    <td>
                      <b>{u.displayName}</b>
                      {u.uid === currentUid && (
                        <span className="tg" style={{ marginLeft: 6 }}>
                          Anda
                        </span>
                      )}
                    </td>
                    <td>{u.email}</td>
                    <td>
                      <select
                        className="nataru-select sm"
                        value={u.role}
                        onChange={async (e) => {
                          const nextRole = e.target.value as UserRole;
                          await updateUserRole(u.uid, u.displayName, nextRole);
                          onToast(
                            `Peran ${u.displayName} diubah ke ${ROLE_LABELS[nextRole]}`
                          );
                        }}
                      >
                        <option value="adm">Admin</option>
                        <option value="pet">Petugas</option>
                        <option value="pim">Pimpinan</option>
                      </select>
                    </td>
                    <td className="r">
                      {u.uid !== currentUid && (
                        <button
                          type="button"
                          className="ib dn"
                          title="Cabut akses pengguna"
                          onClick={async () => {
                            await removeUserProfile(u.uid);
                            onToast(`Akses ${u.displayName} dicabut`);
                          }}
                        >
                          <span className="mi">delete</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={5}
                    style={{ textAlign: 'center', color: 'var(--mut)' }}
                  >
                    Belum ada daftar pengguna aktif.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {invites.length > 0 && (
          <div className="mt-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5c6f8c] mb-2">
              Menunggu Login / Aktivasi Pertama ({invites.length})
            </h3>
            <div className="rt">
              <table>
                <thead>
                  <tr>
                    <th>Nama</th>
                    <th>Email</th>
                    <th style={{ width: 140 }}>Peran</th>
                    <th className="r" style={{ width: 70 }}>
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {invites.map((inv) => (
                    <tr key={inv.id}>
                      <td>
                        <b>{inv.displayName}</b>
                      </td>
                      <td>{inv.email}</td>
                      <td>
                        <span className="tg">{ROLE_LABELS[inv.role]}</span>
                      </td>
                      <td className="r">
                        <button
                          type="button"
                          className="ib dn"
                          title="Batalkan undangan"
                          onClick={async () => {
                            await removeUserInvite(inv.id);
                            onToast(`Undangan ${inv.email} dihapus`);
                          }}
                        >
                          <span className="mi">delete</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="mt-3 flex items-center justify-between flex-wrap gap-2">
          <small style={{ color: 'var(--mut)' }}>
            UID Anda: <code>{currentUid}</code>
          </small>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn sec"
              disabled={busy}
              onClick={handleSeedDefaults}
            >
              <span className="mi">cloud_sync</span>Isi Ulang Master &amp; Histori
            </button>
            <button
              type="button"
              className="btn sec"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await importDummySeasonData(2026, stations, settings, true);
                  onToast('Data dummy Posko 2026/2027 berhasil diimpor');
                } catch {
                  onToast('Gagal mengimpor data dummy');
                } finally {
                  setBusy(false);
                }
              }}
            >
              <span className="mi">upload_file</span>Import Dummy 2026/2027
            </button>
            <button
              type="button"
              className="btn s"
              disabled={busy}
              onClick={() => setConfirmReset(true)}
            >
              <span className="mi">restart_alt</span>Reset Semua Data
            </button>
          </div>
        </div>
      </div>

      {confirmReset && (
        <div
          className="md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmReset(false);
          }}
        >
          <div className="mb">
            <h2>Reset Semua Data?</h2>
            <p className="text-sm text-[#5c6f8c] mb-4">
              Semua data harian penumpang, perjalanan KA, seluruh catatan
              gangguan, angka penumpang 1–10 Desember, serta data histori
              2019–2025 akan dikosongkan ke 0. Master stasiun, klasifikasi,
              pengaturan posko, dan akun user tetap aman (histori dapat diisi
              ulang kapan saja lewat tombol Isi Ulang Master &amp; Histori).
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                className="btn sec"
                onClick={() => setConfirmReset(false)}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn"
                style={{ background: 'var(--dn)' }}
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await resetAllTransactionalData(settings, true);
                    setConfirmReset(false);
                    onToast('Semua data berhasil direset');
                  } catch {
                    onToast('Gagal mereset data');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <span className="mi">delete_sweep</span>Ya, Kosongkan Semua
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
