import React, { useEffect, useMemo, useState } from 'react';
import { dateKey, getLebaranStartOffset, LOAD_FACTOR_SEATS_PER_TRAIN } from '../constants/initialData';
import { deletePoskoConfiguration, resetAllPoskoConfigurations, savePoskoConfiguration, subscribePoskoPlan } from '../services/firestoreService';
import { MainSettings, OperatingPlan, PlannedDay, PoskoConfig, PoskoConfigMap, PoskoConfigType } from '../types';

interface MultiPoskoConfigViewProps {
  configs: PoskoConfigMap;
  selectedPoskoId: string;
  legacyPlans: Record<string, OperatingPlan>;
  settings: MainSettings;
  onSelectPosko: (id: string) => void;
  onToast: (message: string) => void;
}

const TYPE_NAMES: Record<PoskoConfigType, string> = {
  nataru: 'Nataru',
  lebaran: 'Lebaran',
  regular: 'Reguler / Kustom'
};

const MANUAL_FIELD_STYLE: React.CSSProperties = {
  backgroundColor: '#eff6ff',
  borderColor: '#7cb4f5'
};

const AUTO_FIELD_STYLE: React.CSSProperties = {
  backgroundColor: '#f1f5f9',
  borderColor: '#d7e0eb',
  color: '#52657d'
};

const INVALID_FIELD_STYLE: React.CSSProperties = {
  backgroundColor: '#fff1f2',
  borderColor: '#e11d48',
  boxShadow: '0 0 0 2px rgb(225 29 72 / 12%)'
};

function legacyTypeMatches(type: PoskoConfigType, settings: MainSettings): boolean {
  const legacyType: PoskoConfigType = settings.poskoMode === 'custom' ? 'regular' : settings.poskoMode || 'nataru';
  return legacyType === type;
}

function toISODate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function addDays(iso: string, count: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, month - 1, day + count);
  return dateKey(date);
}

function slug(value: string): string {
  const result = value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return result || 'posko_baru';
}

function defaults(type: PoskoConfigType, year: number) {
  if (type === 'nataru') return {
    title: `Posko Nataru ${year}/${year + 1}`, startDate: toISODate(year, 12, 11), duration: 32,
    anchorDate: toISODate(year, 12, 31), p1Label: 'Periode Pra Nataru', p1Days: 7,
    p2Label: 'Periode Nataru', p2Days: 18, p3Label: 'Periode Pasca Nataru'
  };
  if (type === 'lebaran') return {
    title: `Angkutan Lebaran ${year}`, startDate: '', duration: 34,
    anchorDate: '', p1Label: 'Periode Pra Angleb', p1Days: 7,
    p2Label: 'Periode Angleb', p2Days: 18, p3Label: 'Periode Pasca Angleb'
  };
  return {
    title: `Posko Reguler ${year}`, startDate: '', duration: 14,
    anchorDate: '', p1Label: 'Periode Posko', p1Days: 7,
    p2Label: 'Periode Lanjutan', p2Days: 7, p3Label: 'Periode 3'
  };
}

export const MultiPoskoConfigView: React.FC<MultiPoskoConfigViewProps> = ({
  configs, selectedPoskoId, legacyPlans, settings, onSelectPosko, onToast
}) => {
  const activeConfig = configs[selectedPoskoId];
  const defaultType: PoskoConfigType = activeConfig?.type || (settings.poskoMode === 'custom' ? 'regular' : settings.poskoMode || 'nataru');
  const [type, setType] = useState<PoskoConfigType>(defaultType);
  const [year, setYear] = useState(activeConfig?.year || 2026);
  const [eventName, setEventName] = useState('');
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState('');
  const [anchorDate, setAnchorDate] = useState('');
  const [duration, setDuration] = useState('32');
  const [phase1Label, setPhase1Label] = useState('');
  const [phase1Days, setPhase1Days] = useState('7');
  const [phase2Label, setPhase2Label] = useState('');
  const [phase2Days, setPhase2Days] = useState('18');
  const [phase3Label, setPhase3Label] = useState('');
  const [rows, setRows] = useState<PlannedDay[]>([]);
  const [rowsPoskoId, setRowsPoskoId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingRows, setLoadingRows] = useState(false);
  const [legacyImported, setLegacyImported] = useState(false);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (!activeConfig) return;
    setType(activeConfig.type);
    setYear(activeConfig.year);
  }, [selectedPoskoId, activeConfig?.id]);

  const poskoId = type === 'regular'
    ? `regular_${year}_${slug(eventName || title)}`
    : `${type}_${year}`;
  const existing = configs[poskoId];
  const phase3Days = Math.round(Number(duration) || 0) - (Math.round(Number(phase1Days) || 0) + Math.round(Number(phase2Days) || 0));
  const validRange = /^\d{4}-\d{2}-\d{2}$/.test(startDate) && Number(startDate.slice(0, 4)) === year;
  const days = useMemo(() => validRange && Number(duration) >= 1 && Number(duration) <= 45
    ? Array.from({ length: Math.max(0, Math.round(Number(duration))) }, (_, index) => addDays(startDate, index))
    : [], [duration, startDate, validRange]);
  const rowMap = useMemo(() => Object.fromEntries((rowsPoskoId === poskoId ? rows : []).map((row) => {
    const hasRenop = Number.isInteger(row.regular) && row.regular >= 0 && Number.isInteger(row.additional) && row.additional >= 0;
    return [row.date, { ...row, capacity: hasRenop ? (row.regular + row.additional) * LOAD_FACTOR_SEATS_PER_TRAIN : NaN }];
  })), [rows, rowsPoskoId, poskoId]);
  const legacyPlan = legacyPlans[poskoId];
  const phaseEnd = days.length ? days[days.length - 1] : '';
  const missingCells = days.reduce((count, date) => {
    const row = rowMap[date];
    return count + (row ? (['regular', 'additional'] as const).filter((field) => !Number.isInteger(row[field]) || row[field] < 0).length : 2);
  }, 0);
  const dateLabel = (iso: string) => {
    if (!iso) return '—';
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  useEffect(() => {
    const preset = defaults(type, year);
    if (existing) {
      setTitle(existing.title);
      // The stable identifier is the ID suffix, not the editable display title.
      setEventName(type === 'regular' ? existing.id.slice(`regular_${existing.year}_`.length) : '');
      setStartDate(existing.startDate);
      setAnchorDate(existing.anchorDate || '');
      setDuration(String(existing.durationDays));
      setPhase1Label(existing.phase1Label);
      setPhase1Days(String(existing.phase1Days));
      setPhase2Label(existing.phase2Label);
      setPhase2Days(String(existing.phase2Days));
      setPhase3Label(existing.phase3Label);
    } else {
      setTitle(preset.title);
      setEventName(type === 'regular' ? `event_${year}_baru` : '');
      setStartDate(preset.startDate);
      setAnchorDate(preset.anchorDate);
      setDuration(String(preset.duration));
      setPhase1Label(preset.p1Label);
      setPhase1Days(String(preset.p1Days));
      setPhase2Label(preset.p2Label);
      setPhase2Days(String(preset.p2Days));
      setPhase3Label(preset.p3Label);
    }
    setRows([]);
    setRowsPoskoId(poskoId);
    setLegacyImported(false);
    setValidationAttempted(false);
  // Initialize the form when the posko identity changes, but don't reset a
  // user's in-progress edits on every Firestore snapshot for that same ID.
  }, [existing?.id, type, year]);

  useEffect(() => {
    if (!existing) {
      setRows([]);
      setRowsPoskoId('');
      setLoadingRows(false);
      return;
    }
    setLoadingRows(true);
    setRows([]);
    setRowsPoskoId(existing.id);
    const unsub = subscribePoskoPlan(existing.id, existing.startDate, existing.endDate, (savedRows) => {
      setRows(savedRows);
      setRowsPoskoId(existing.id);
      setLoadingRows(false);
    });
    return unsub;
  }, [existing]);

  const setRow = (date: string, field: 'regular' | 'additional' | 'predictedPassengers', value: string) => {
    if (rowsPoskoId !== poskoId) {
      setRowsPoskoId(poskoId);
      setRows([]);
    }
    setRows((current) => {
      const ownRows = rowsPoskoId === poskoId ? current : [];
      const found = ownRows.find((row) => row.date === date);
      const next: PlannedDay = found
        ? { ...found, [field]: value === '' ? NaN : Number(value) }
        : { date, regular: NaN, additional: NaN, capacity: NaN, [field]: value === '' ? NaN : Number(value) };
      return [...ownRows.filter((row) => row.date !== date), next].sort((a, b) => a.date.localeCompare(b.date));
    });
  };

  const importLegacy = () => {
    if (!legacyPlan) return;
    const offset = type === 'lebaran'
      ? getLebaranStartOffset(Number(duration)) - getLebaranStartOffset(legacyPlan.k.length)
      : 0;
    const importedRows = days.flatMap((date, index) => {
      const source = index + offset;
      if (source < 0 || source >= legacyPlan.k.length) return [];
      return [{
        date,
        regular: legacyPlan.rg?.[source] == null ? NaN : Number(legacyPlan.rg[source]),
        additional: legacyPlan.tb?.[source] == null ? NaN : Number(legacyPlan.tb[source]),
        capacity: 0,
        ...(legacyPlan.pred?.[source] != null ? { predictedPassengers: Number(legacyPlan.pred[source]) } : {})
      }];
    });
    setRows(importedRows);
    setRowsPoskoId(poskoId);
    setLegacyImported(true);
  };

  const importLegacyProfile = () => {
    const legacyType: PoskoConfigType = settings.poskoMode === 'custom' ? 'regular' : settings.poskoMode || 'nataru';
    if (legacyType !== type) {
      onToast(`Profil lama yang tersimpan adalah ${TYPE_NAMES[legacyType]}; pilih jenis tersebut untuk meninjau profil lama.`);
      return;
    }
    setTitle(settings.poskoTitle || defaults(type, year).title);
    setDuration(String(settings.customDays || (type === 'nataru' ? 32 : type === 'lebaran' ? 22 : 14)));
    setPhase1Label(settings.period1Label || defaults(type, year).p1Label);
    setPhase1Days(String(settings.period1Days || defaults(type, year).p1Days));
    setPhase2Label(settings.period2Label || defaults(type, year).p2Label);
    setPhase2Days(String(settings.period2Days || defaults(type, year).p2Days));
    setPhase3Label(settings.period3Label || defaults(type, year).p3Label);
    if (type === 'lebaran') {
      const savedRangeStart = settings.periodRangeStartDates?.[`lebaran_${year}`];
      const oldH17 = settings.periodStartDates?.[`lebaran_${year}`];
      if (savedRangeStart) setStartDate(savedRangeStart);
      else if (oldH17) {
        const [y, m, d] = oldH17.split('-').map(Number);
        setStartDate(dateKey(new Date(y, m - 1, d + getLebaranStartOffset(Number(settings.customDays) || 22))));
      }
      onToast('Profil lama dimuat untuk ditinjau. Isi tanggal H1 Lebaran sebelum menyimpan.');
    } else {
      setStartDate(settings.customStartDate || defaults(type, year).startDate);
      onToast('Profil lama dimuat untuk ditinjau. Periksa tahun, tanggal, durasi, dan periode sebelum menyimpan.');
    }
  };

  const save = async () => {
    setValidationAttempted(true);
    const total = Math.round(Number(duration));
    const firstPhase = Math.round(Number(phase1Days));
    const secondPhase = Math.round(Number(phase2Days));
    const missingRequired = [
      !Number.isInteger(year) || year < 2000 || year > 2100,
      !title.trim(),
      !validRange,
      !Number.isInteger(Number(duration)) || total < 7 || total > 45,
      type === 'lebaran' && !/^\d{4}-\d{2}-\d{2}$/.test(anchorDate),
      type === 'regular' && (!eventName.trim() || slug(eventName).length < 3),
      !phase1Label.trim(),
      !Number.isInteger(Number(phase1Days)) || firstPhase < 1,
      !phase2Label.trim(),
      !Number.isInteger(Number(phase2Days)) || secondPhase < 1
    ].filter(Boolean).length;
    if (missingRequired || missingCells) {
      onToast(`Belum bisa disimpan: ${missingRequired + missingCells} isian wajib masih kosong atau tidak valid. Lengkapi kolom merah; isi 0 jika memang nihil.`);
      return;
    }
    if (!validRange || !days.length || total < 7 || total > 45) {
      onToast(`Isi tanggal mulai ${TYPE_NAMES[type]} ${year} dan durasi 7–45 hari.`);
      return;
    }
    if (firstPhase < 1 || secondPhase < 1 || phase3Days < 0 || firstPhase + secondPhase > total) {
      onToast('Jumlah hari periode tidak boleh melebihi durasi posko.');
      return;
    }
    if (type === 'lebaran' && !/^\d{4}-\d{2}-\d{2}$/.test(anchorDate)) {
      onToast(`Tanggal Hari H Lebaran belum terbaca. Pilih ulang tanggal H1 (nilai saat ini: ${anchorDate || 'kosong'}).`);
      return;
    }
    if (type === 'regular' && !title.trim()) {
      onToast('Isi nama posko Reguler/Kustom.');
      return;
    }
    if (!title.trim() || title.trim().length > 100) {
      onToast('Judul posko wajib diisi dan maksimal 100 karakter.');
      return;
    }
    if ([phase1Label, phase2Label, phase3Label].some((label) => label.trim().length > 60)) {
      onToast('Label periode maksimal 60 karakter.');
      return;
    }
    if (type === 'regular' && (!eventName.trim() || slug(eventName).length < 3)) {
      onToast('Nama singkat ID posko Reguler minimal 3 karakter.');
      return;
    }
    const completeRows = days.map((date) => rowMap[date]);
    const missing = completeRows.findIndex((row) => !row || ![row.regular, row.additional, row.capacity].every((value) => Number.isInteger(value) && value >= 0));
    if (missing >= 0) {
      onToast(`Lengkapi Reguler, Tambahan, dan Kapasitas pada ${dateLabel(days[missing])}. Gunakan 0 bila memang tidak ada.`);
      return;
    }
    const rowsToSave = completeRows as PlannedDay[];
    const endDate = days[days.length - 1];
    const config: PoskoConfig = {
      id: poskoId,
      type,
      year,
      title: title.trim(),
      startDate,
      endDate,
      durationDays: total,
      ...((type === 'lebaran' || anchorDate) ? { anchorDate } : {}),
      phase1Label: phase1Label.trim() || 'Periode 1', phase1Days: firstPhase,
      phase2Label: phase2Label.trim() || 'Periode 2', phase2Days: secondPhase,
      phase3Label: phase3Label.trim() || 'Periode 3', phase3Days,
      schemaVersion: 1
    };
    setBusy(true);
    try {
      await savePoskoConfiguration(config, rowsToSave);
      onSelectPosko(config.id);
      onToast(`${config.title} disimpan bersama ${total} hari Renop, kapasitas, dan prediksi per tanggal yang diisi.`);
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal menyimpan konfigurasi posko.');
    } finally {
      setBusy(false);
    }
  };

  const resetPoskoConfigurations = async () => {
    setResetting(true);
    try {
      await resetAllPoskoConfigurations();
      setConfirmReset(false);
      setRows([]);
      setRowsPoskoId('');
      onSelectPosko('__legacy__');
      onToast('Semua konfigurasi dan Renop/Kapasitas posko berhasil dihapus. Data harian dan histori tetap tersimpan.');
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal menghapus konfigurasi posko.');
    } finally {
      setResetting(false);
    }
  };

  const existingForType = Object.values(configs).filter((config) => config.type === type).sort((a, b) => a.year - b.year);
  const configOptionLabel = (config: PoskoConfig) => {
    if (config.type === 'regular') return `${config.title} · ${config.year}`;
    if (config.type === 'nataru') return `Nataru ${config.year}/${config.year + 1}`;
    return `Lebaran ${config.year}`;
  };
  const newYearForType = Math.min(2100, Math.max(new Date().getFullYear(), ...existingForType.map((config) => config.year)) + 1);

  return (
    <div className="box">
      <h2><span className="mi">event_note</span>Konfigurasi Multi-Posko</h2>
      <p style={{ fontSize: 12.5, color: 'var(--mut)', marginTop: -4 }}>
        Dashboard selalu mengikuti Posko aktif. Pilih konfigurasi tersimpan untuk mengaktifkannya; menyimpan konfigurasi baru juga langsung menjadikannya aktif.
      </p>
      <div className={`flex flex-wrap items-center gap-2 rounded-xl border p-3 mb-4 text-sm ${activeConfig ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
        <span className="mi" aria-hidden="true">{activeConfig ? 'check_circle' : 'info'}</span>
        <strong>Posko aktif:</strong>
        <span>{activeConfig ? `${activeConfig.title} · ${configOptionLabel(activeConfig)}` : 'Belum ada konfigurasi tersimpan; dashboard memakai pengaturan lama.'}</span>
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#dce8f8] bg-white p-3 mb-4 text-sm">
        <span className="font-bold text-[#0b2a5b]">Panduan warna:</span>
        <span className="inline-flex items-center gap-2"><i className="inline-block h-5 w-5 rounded border border-[#7cb4f5] bg-[#eff6ff]" />Biru muda = wajib diisi atau bisa diedit</span>
        <span className="inline-flex items-center gap-2"><i className="inline-block h-5 w-5 rounded border border-[#d7e0eb] bg-[#f1f5f9]" />Abu-abu = dihitung/dibuat otomatis</span>
        <span className="text-xs text-[#5c6f8c]">Isi Reguler dan Tambahan per tanggal. Kapasitas otomatis = Total Renop × {LOAD_FACTOR_SEATS_PER_TRAIN} kursi per TS.</span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 mb-4">
        {(['nataru', 'lebaran', 'regular'] as PoskoConfigType[]).map((item) => {
          const isActiveType = activeConfig?.type === item;
          const isEditingType = type === item;
          const selectedStyle = isActiveType
            ? 'bg-[#1565d8] border-[#0b4fb3] ring-2 ring-[#1565d8]/35 shadow-md'
            : isEditingType
            ? 'bg-[#eaf3fe] border-[#7cb4f5] ring-2 ring-[#7cb4f5]/25'
            : 'bg-white border-[#cfe0f5] hover:bg-[#eaf3fe] hover:border-[#7cb4f5]';
          return (
            <button key={item} type="button" onClick={() => setType(item)} aria-pressed={isEditingType} className={`text-left p-3 rounded-xl border-2 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1565d8]/30 ${selectedStyle}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`font-extrabold ${isActiveType ? 'text-white' : 'text-[#0b2a5b]'}`}>{TYPE_NAMES[item]}</span>
                {isActiveType
                  ? <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">AKTIF</span>
                  : isEditingType && <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#47658d]">SEDANG DIEDIT</span>}
              </div>
              <div className={`text-xs ${isActiveType ? 'text-blue-50' : 'text-[#5c6f8c]'}`}>{Object.values(configs).filter((config) => config.type === item).length} konfigurasi tersimpan</div>
            </button>
          );
        })}
      </div>
      <div className="flex justify-end mb-4">
        <button type="button" className="btn s" disabled={busy || resetting} onClick={() => setConfirmReset(true)}>
          <span className="mi">delete_sweep</span>Reset Semua Konfigurasi Posko
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4 items-end">
        <div>
          <label className="field-label">Pilih konfigurasi tersimpan</label>
          <select className="nataru-input" value={existing ? poskoId : '__new__'} onChange={(event) => {
            if (event.target.value === '__new__') {
              if (type === 'regular') {
                setEventName(`event_${Date.now().toString(36)}`);
                setTitle(defaults(type, year).title);
              }
              setYear(newYearForType);
              return;
            }
            const chosen = configs[event.target.value];
            if (chosen) {
              setYear(chosen.year);
              if (chosen.type === 'regular') setEventName(chosen.id.slice(`regular_${chosen.year}_`.length));
              onSelectPosko(chosen.id);
            }
          }}>
            <option value="__new__">Buat konfigurasi baru…</option>
            {existingForType.map((config) => <option key={config.id} value={config.id}>{configOptionLabel(config)} · {config.id === selectedPoskoId ? 'AKTIF' : 'NONAKTIF'}</option>)}
          </select>
        </div>
        <div>
          <label className="field-label">{type === 'regular' ? 'Tahun posko' : 'Tahun/periode awal'}</label>
          <select className="nataru-input" value={year} onChange={(event) => setYear(Number(event.target.value))}>
            {Array.from({ length: 17 }, (_, i) => 2019 + i).map((y) => (
              <option key={y} value={y}>
                {type === 'nataru' ? `${y}/${y + 1}` : y}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-label">ID konfigurasi</label>
          <div className="nataru-input" style={AUTO_FIELD_STYLE}>{poskoId} · otomatis</div>
        </div>
      </div>

      <div className="p-4 rounded-xl bg-[#f7faff] border border-[#dce8f8] mb-4">
        <h3 className="m-0 mb-3 text-[#0b2a5b]">1. Periode Posko</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div><label className="field-label">Nama / judul posko *</label><input className="nataru-input" style={validationAttempted && !title.trim() ? INVALID_FIELD_STYLE : MANUAL_FIELD_STYLE} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          {type === 'regular' && <div><label className="field-label">Nama singkat untuk ID (unik) *</label><input className="nataru-input" style={validationAttempted && (!eventName.trim() || slug(eventName).length < 3) ? INVALID_FIELD_STYLE : MANUAL_FIELD_STYLE} value={eventName} onChange={(e) => setEventName(e.target.value)} placeholder="mis. libur_panjang_juni" /></div>}
          <div><label className="field-label">Tanggal mulai ditampilkan *</label><input type="date" className="nataru-input" style={validationAttempted && !validRange ? INVALID_FIELD_STYLE : MANUAL_FIELD_STYLE} value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
          {type === 'lebaran' && <div><label className="field-label">Tanggal Hari H Lebaran / H1 *</label><input type="date" className="nataru-input" style={validationAttempted && !/^\d{4}-\d{2}-\d{2}$/.test(anchorDate) ? INVALID_FIELD_STYLE : MANUAL_FIELD_STYLE} value={anchorDate} onChange={(e) => setAnchorDate(e.target.value)} /><small className="text-xs text-[#5c6f8c]">Tanggal Idulfitri, untuk menghitung label H- dan H+.</small></div>}
          {type === 'regular' && <div><label className="field-label">Tanggal acuan (opsional)</label><input type="date" className="nataru-input" style={MANUAL_FIELD_STYLE} value={anchorDate} onChange={(e) => setAnchorDate(e.target.value)} /></div>}
          <div><label className="field-label">Durasi posko (7–45 hari) *</label><input type="number" min="7" max="45" step="1" className="nataru-input" style={validationAttempted && (!Number.isInteger(Number(duration)) || Number(duration) < 7 || Number(duration) > 45) ? INVALID_FIELD_STYLE : MANUAL_FIELD_STYLE} value={duration} onChange={(e) => setDuration(e.target.value)} /></div>
        </div>
        {type === 'regular' && <p className="text-xs text-[#5c6f8c] mb-0 mt-2">ID Reguler mengikuti nama posko; gunakan nama yang sama untuk membuka konfigurasi yang sudah tersimpan.</p>}
      </div>

      <div className="p-4 rounded-xl bg-[#f7faff] border border-[#dce8f8] mb-4">
        <h3 className="m-0 mb-3 text-[#0b2a5b]">2. Pembagian Periode</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div><label className="field-label">Nama periode 1 *</label><input className="nataru-input" style={validationAttempted && !phase1Label.trim() ? INVALID_FIELD_STYLE : MANUAL_FIELD_STYLE} value={phase1Label} onChange={(e) => setPhase1Label(e.target.value)} /></div>
          <div><label className="field-label">Jumlah hari periode 1 *</label><input type="number" min="1" max={duration} step="1" className="nataru-input" style={validationAttempted && (!Number.isInteger(Number(phase1Days)) || Number(phase1Days) < 1) ? INVALID_FIELD_STYLE : MANUAL_FIELD_STYLE} value={phase1Days} onChange={(e) => setPhase1Days(e.target.value)} /></div>
          <div><label className="field-label">Nama periode 2 *</label><input className="nataru-input" style={validationAttempted && !phase2Label.trim() ? INVALID_FIELD_STYLE : MANUAL_FIELD_STYLE} value={phase2Label} onChange={(e) => setPhase2Label(e.target.value)} /></div>
          <div><label className="field-label">Jumlah hari periode 2 *</label><input type="number" min="1" max={duration} step="1" className="nataru-input" style={validationAttempted && (!Number.isInteger(Number(phase2Days)) || Number(phase2Days) < 1) ? INVALID_FIELD_STYLE : MANUAL_FIELD_STYLE} value={phase2Days} onChange={(e) => setPhase2Days(e.target.value)} /></div>
          <div><label className="field-label">Nama periode 3 / sisa</label><input className="nataru-input" style={MANUAL_FIELD_STYLE} value={phase3Label} onChange={(e) => setPhase3Label(e.target.value)} /></div>
          <div><label className="field-label">Jumlah hari periode 3 · Otomatis</label><div className="nataru-input" style={AUTO_FIELD_STYLE}>{phase3Days >= 0 ? phase3Days : 'Periksa durasi'}</div></div>
          <div className="sm:col-span-2 flex items-end text-sm text-[#5c6f8c]">Jumlah periode: {phase1Days || 0} + {phase2Days || 0} + {Math.max(0, phase3Days)} = {Number(phase1Days || 0) + Number(phase2Days || 0) + Math.max(0, phase3Days)} hari</div>
        </div>
      </div>

      <div className="p-4 rounded-xl bg-[#f7faff] border border-[#dce8f8] mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div><h3 className="m-0 text-[#0b2a5b]">3. Prediksi Penumpang, Rencana Operasi &amp; Kapasitas</h3><p className="text-xs text-[#5c6f8c] mb-0">Total Renop = Reguler + Tambahan. Kapasitas otomatis = Total Renop × {LOAD_FACTOR_SEATS_PER_TRAIN} kursi/TS.</p></div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn sec" onClick={() => {
              setRows(days.map((date) => ({ date, regular: 0, additional: 0, capacity: 0 })));
              setRowsPoskoId(poskoId);
            }} disabled={!days.length || busy}>Isi 0 untuk semua tanggal</button>
            {legacyTypeMatches(type, settings) && !existing && <button type="button" className="btn sec" onClick={importLegacyProfile}>Muat profil lama untuk ditinjau</button>}
            {legacyPlan && <button type="button" className="btn sec" onClick={importLegacy} disabled={!days.length}>Muat Renop lama untuk ditinjau</button>}
          </div>
        </div>
        {legacyImported && <p className="text-xs p-2 rounded bg-amber-50 text-amber-900">Angka dari rencana lama dimuat menurut urutannya. Periksa tanggal dan nilai sebelum menyimpan.</p>}
        {type === 'lebaran' && <p className="text-xs p-2 rounded bg-blue-50 text-blue-900">Contoh Excel: 6 Mar–8 Apr 2026, H1 21 Mar, 34 hari, pembagian 7 + 18 + 9 hari.</p>}
        <div style={{ maxHeight: 460, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 10 }}>
          <table className="w-full text-sm">
            <thead style={{ position: 'sticky', top: 0, background: 'var(--surface)', zIndex: 1 }}><tr><th className="p-2 text-left">Tanggal / label H</th><th className="p-2">Prediksi Volpen</th><th className="p-2">Reguler (KA)</th><th className="p-2">Tambahan (KA)</th><th className="p-2">Total Renop</th><th className="p-2">Kapasitas Penumpang</th></tr></thead>
            <tbody>{days.map((date, index) => {
              const row = rowMap[date];
              const anchor = type === 'nataru' ? toISODate(year, 12, 31) : anchorDate;
              const anchorIndex = anchor ? Math.round((new Date(`${anchor}T00:00:00`).getTime() - new Date(`${startDate}T00:00:00`).getTime()) / 86400000) : -1;
              const hLabel = anchorIndex < 0 ? `Hari ${index + 1}` : index < anchorIndex ? `H-${anchorIndex - index}` : index === anchorIndex ? 'H1' : index === anchorIndex + 1 ? 'H2' : `H+${index - anchorIndex - 1}`;
              const segment = index < Number(phase1Days) ? phase1Label : index < Number(phase1Days) + Number(phase2Days) ? phase2Label : phase3Label;
              const input = (field: 'regular' | 'additional' | 'predictedPassengers', label: string, optional = false) => {
                const value = row?.[field];
                const invalid = !optional && (!Number.isInteger(value) || Number(value) < 0);
                return <input aria-label={`${label} ${date}`} className="nataru-input text-right" style={validationAttempted && invalid ? INVALID_FIELD_STYLE : MANUAL_FIELD_STYLE} type="number" min="0" step="1" value={Number.isFinite(value) ? value : ''} onChange={(e) => setRow(date, field, e.target.value)} />;
              };
              const totalRenop = row && Number.isFinite(row.regular) && Number.isFinite(row.additional) ? row.regular + row.additional : '—';
              const capacity = Number.isFinite(row?.capacity) ? row?.capacity.toLocaleString('id-ID') : '—';
              return <tr key={date} style={{ borderTop: '1px solid var(--line)' }}><td className="p-2 whitespace-nowrap" style={AUTO_FIELD_STYLE}>{dateLabel(date)}<br /><span className="text-xs text-[#5c6f8c]">{hLabel} · {segment} · otomatis</span></td><td className="p-2">{input('predictedPassengers', 'Prediksi Volpen', true)}</td><td className="p-2">{input('regular', 'Renop Reguler *')}</td><td className="p-2">{input('additional', 'Renop Tambahan *')}</td><td className="p-2 text-center font-semibold" style={AUTO_FIELD_STYLE}>{totalRenop}<br /><span className="text-xs font-normal">otomatis</span></td><td className="p-2 text-center font-semibold" style={AUTO_FIELD_STYLE}>{capacity}<br /><span className="text-xs font-normal">otomatis · {LOAD_FACTOR_SEATS_PER_TRAIN}/TS</span></td></tr>;
            })}</tbody>
          </table>
          {!days.length && <p className="p-4 text-sm text-[#8a3b00]">Pilih tanggal mulai dan durasi untuk membentuk baris rencana.</p>}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-[#5c6f8c]">
          <div>Rentang: {validRange ? `${dateLabel(startDate)} – ${dateLabel(phaseEnd)} · ${days.length} hari` : 'Tanggal belum lengkap'}{loadingRows ? ' · Memuat Renop tersimpan…' : existing ? ' · Profil tersimpan' : ' · Konfigurasi baru'}</div>
          <div>{phase1Label || 'Periode 1'}: {dateLabel(days[0] || '')} – {dateLabel(days[Math.max(0, Number(phase1Days) - 1)] || '')} · {phase2Label || 'Periode 2'}: {dateLabel(days[Number(phase1Days)] || '')} – {dateLabel(days[Math.max(0, Number(phase1Days) + Number(phase2Days) - 1)] || '')}{phase3Days > 0 ? ` · ${phase3Label || 'Periode 3'}: ${dateLabel(days[Number(phase1Days) + Number(phase2Days)] || '')} – ${dateLabel(phaseEnd)}` : ''}</div>
          <div className={missingCells ? 'text-amber-800' : 'text-emerald-700'}>{missingCells ? `${missingCells} nilai Renop belum diisi; isi 0 hanya bila memang nihil.` : 'Semua Renop terisi; kapasitas dihitung otomatis.'}</div>
        </div>
        <button type="button" className="btn" disabled={busy || loadingRows || !days.length} onClick={save}><span className="mi">{busy ? 'progress_activity' : 'save'}</span>{busy ? 'Menyimpan & mengaktifkan…' : 'Simpan & Aktifkan Posko'}</button>
      </div>

      <div className="mt-6 p-4 rounded-xl bg-white border border-[#dce8f8]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="m-0 text-[#0b2a5b] text-sm font-bold flex items-center gap-1.5">
            <span className="mi text-[18px] text-[#1565d8]">table_rows</span>
            Daftar Konfigurasi {TYPE_NAMES[type]} Tersimpan ({Object.values(configs).filter((c) => c.type === type).length})
          </h3>
        </div>
        {Object.values(configs).filter((c) => c.type === type).length === 0 ? (
          <p className="text-sm text-[#5c6f8c] m-0">Belum ada konfigurasi {TYPE_NAMES[type]} yang tersimpan.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-[#f7faff] text-[#5c6f8c] text-xs uppercase text-left border-b border-[#dce8f8]">
                  <th className="p-2.5">Jenis</th>
                  <th className="p-2.5">Tahun &amp; Periode</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {Object.values(configs)
                  .filter((c) => c.type === type)
                  .sort((a, b) => b.year - a.year || a.type.localeCompare(b.type))
                  .map((cfg) => {
                    const isActive = cfg.id === selectedPoskoId;
                    const yearText = cfg.type === 'nataru' ? `${cfg.year}/${cfg.year + 1}` : String(cfg.year);
                    return (
                      <tr key={cfg.id} className="border-b border-[#eef4fc] hover:bg-[#f8fbff]">
                        <td className="p-2.5 font-semibold text-[#0b2a5b]">{TYPE_NAMES[cfg.type]}</td>
                        <td className="p-2.5 text-[#334155]">
                          <div className="font-semibold">{yearText}</div>
                          <div className="text-xs text-[#64748b]">
                            {dateLabel(cfg.startDate)} – {dateLabel(cfg.endDate)}
                          </div>
                        </td>
                        <td className="p-2.5">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${
                              isActive ? 'bg-[#e6f4ea] text-[#137333]' : 'bg-[#f1f5f9] text-[#64748b]'
                            }`}
                          >
                            {isActive ? 'AKTIF' : 'NONAKTIF'}
                          </span>
                        </td>
                        <td className="p-2.5 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            className="btn sec"
                            style={{ padding: '4px 10px', fontSize: 12 }}
                            onClick={() => {
                              setType(cfg.type);
                              setYear(cfg.year);
                              if (cfg.type === 'regular') {
                                setEventName(cfg.id.slice(`regular_${cfg.year}_`.length));
                              }
                              onSelectPosko(cfg.id);
                              onToast(`Memuat ${TYPE_NAMES[cfg.type]} ${yearText}`);
                            }}
                          >
                            {isActive ? 'Edit' : 'Aktifkan'}
                          </button>
                          <button
                            type="button"
                            className="btn sec"
                            style={{ padding: '4px 10px', fontSize: 12, color: '#c62828', borderColor: '#f5c6cb' }}
                            onClick={async () => {
                              if (!window.confirm(`Hapus konfigurasi ${TYPE_NAMES[cfg.type]} ${yearText}?`)) return;
                              try {
                                await deletePoskoConfiguration(cfg.id);
                                if (isActive) onSelectPosko('__legacy__');
                                onToast(`Konfigurasi ${TYPE_NAMES[cfg.type]} ${yearText} dihapus`);
                              } catch (err) {
                                onToast(err instanceof Error ? err.message : 'Gagal menghapus konfigurasi');
                              }
                            }}
                          >
                            Hapus
                          </button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {confirmReset && <div className="md" onClick={(event) => { if (event.target === event.currentTarget && !resetting) setConfirmReset(false); }}>
        <div className="mb">
          <h2>Hapus semua konfigurasi posko?</h2>
          <p className="text-sm text-[#5c6f8c] mb-4">Semua profil Nataru, Lebaran, Reguler/Kustom beserta Renop, kapasitas, dan prediksi rencananya akan dihapus permanen. Data input harian, data historis, stasiun, klasifikasi, dan akun tetap tersimpan.</p>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn sec" disabled={resetting} onClick={() => setConfirmReset(false)}>Batal</button>
            <button type="button" className="btn" style={{ background: 'var(--dn)' }} disabled={resetting} onClick={() => void resetPoskoConfigurations()}>
              <span className="mi">delete_sweep</span>{resetting ? 'Menghapus…' : 'Ya, Hapus Semua Konfigurasi'}
            </button>
          </div>
        </div>
      </div>}
    </div>
  );
};
