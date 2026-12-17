import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  buildDailyAnalysis,
  buildPeriodSummaries,
  buildSeries,
  dateKey,
  getEffectiveDecPrePosko,
  HF,
  HR,
  MF,
  N,
  rangeStats,
  resolvePoskoConfig,
  resolveStoredPoskoConfig,
  sumPassengers
} from '../constants/initialData';
import {
  createIncident,
  deleteDailyAndIncidents,
  removeIncident,
  resetAllTransactionalData,
  saveDailyRecord,
  saveHistoricalDay,
  saveHistoricalSeasons,
  saveSettings
} from '../services/firestoreService';
import { HistoricalImportItem, parseHistoricalWorkbooks } from '../utils/importHistoricalWorkbooks';
import {
  Classification,
  DailyRecord,
  HistoryMap,
  Incident,
  MainSettings,
  Station,
  TripData,
  UserRole,
  PoskoConfig,
  PoskoConfigMap
} from '../types';

interface RekapViewProps {
  role: UserRole;
  stations: Station[];
  classifications: Classification[];
  dailyMap: Record<string, DailyRecord>;
  incidents: Incident[];
  history: HistoryMap;
  settings: MainSettings;
  poskoConfig?: PoskoConfig;
  poskoConfigs?: PoskoConfigMap;
  onToast: (msg: string) => void;
}

type ModalState =
  | { type: 'closed' }
  | { type: 'view'; dateKey: string }
  | { type: 'edit'; dateKey: string }
  | { type: 'new' }
  | { type: 'delete'; dateKey: string }
  | { type: 'resetSeason' };

const MONTHS_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
];

function fmtExcelShortDateDt(dt: Date, withYear = false): string {
  const base = `${dt.getDate()} ${MONTHS_EN[dt.getMonth()]}`;
  return withYear ? `${base} ${dt.getFullYear()}` : base;
}

export const RekapView: React.FC<RekapViewProps> = ({
  role,
  stations,
  classifications,
  dailyMap,
  incidents,
  history,
  settings,
  poskoConfig,
  poskoConfigs,
  onToast
}) => {
  const canEdit = role === 'adm' || role === 'pet';
  const isAdmin = role === 'adm';
  const [seasonYear, setSeasonYear] = useState<number>(2026);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [modal, setModal] = useState<ModalState>({ type: 'closed' });
  const [saving, setSaving] = useState(false);
  const [importPreview, setImportPreview] = useState<HistoricalImportItem[] | null>(null);
  const [importing, setImporting] = useState(false);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (poskoConfig) setSeasonYear(poskoConfig.year);
  }, [poskoConfig?.id, poskoConfig?.year]);

  const [decPreInput, setDecPreInput] = useState<string>(
    String(settings.decPrePosko ?? 0)
  );

  useEffect(() => {
    setDecPreInput(String(settings.decPrePosko ?? 0));
  }, [settings.decPrePosko]);

  const posko = useMemo(() => {
    if (poskoConfig?.year === seasonYear) return resolveStoredPoskoConfig(poskoConfig);
    const modePrefix = poskoConfig?.type === 'lebaran' || settings.poskoMode === 'lebaran' ? 'lebaran' : 'nataru';
    const matched = poskoConfigs?.[`${modePrefix}_${seasonYear}`];
    return matched ? resolveStoredPoskoConfig(matched) : resolvePoskoConfig(settings, seasonYear);
  }, [settings, seasonYear, poskoConfig, poskoConfigs]);
  const isNataru = posko.mode === 'nataru';
  const totalDays = posko.totalDays;

  // Edit / New modal form state
  const [formDate, setFormDate] = useState<string>('');
  const [formPassengers, setFormPassengers] = useState<Record<string, string>>(
    {}
  );
  const [formTrip, setFormTrip] = useState<Record<string, string>>({
    sa: '',
    rg: '',
    tb: '',
    bt: '',
    dt: ''
  });
  const [historyPassengerInput, setHistoryPassengerInput] = useState('');
  const [historyTripsInput, setHistoryTripsInput] = useState('');
  const [historyCapacityInput, setHistoryCapacityInput] = useState('');
  const [incClass, setIncClass] = useState<string>('');
  const [incTime, setIncTime] = useState<string>('');
  const [incLoc, setIncLoc] = useState<string>('');
  const [incTrain, setIncTrain] = useState<string>('');
  const [incDesc, setIncDesc] = useState<string>('');

  const histKeySeason = posko.mode === 'lebaran' ? `lebaran_${seasonYear}` : String(seasonYear);
  const hasHistYear = Boolean(history[histKeySeason]?.p);
  const isHistoricalSeason = (isNataru || posko.mode === 'lebaran') && hasHistYear;
  const compYear = seasonYear - 1;
  const effectiveDecPrePosko = getEffectiveDecPrePosko(
    seasonYear,
    settings.decPrePosko ?? 0,
    hasHistYear
  );

  const seasonSeries = useMemo(
    () => buildSeries(seasonYear, history, dailyMap, settings),
    [seasonYear, history, dailyMap, settings]
  );
  const compSeries = useMemo(
    () => buildSeries(compYear, history, dailyMap, settings),
    [compYear, history, dailyMap, settings]
  );

  const dailyAnalysis = useMemo(
    () =>
      buildDailyAnalysis(
        seasonYear,
        seasonSeries.p,
        compSeries.p,
        effectiveDecPrePosko,
        posko.dayDate,
        totalDays,
        hasHistYear
      ),
    [
      seasonYear,
      seasonSeries.p,
      compSeries.p,
      effectiveDecPrePosko,
      posko,
      totalDays,
      hasHistYear
    ]
  );

  const periodSummaries = useMemo(
    () => buildPeriodSummaries(seasonSeries.p, effectiveDecPrePosko, posko),
    [seasonSeries.p, effectiveDecPrePosko, posko]
  );

  const periodLabelForDay = (d: number): string => {
    if (d <= posko.period1.b) return posko.period1.title;
    if (d <= posko.period2.b) return posko.period2.title;
    return posko.period3?.title || posko.period2.title;
  };

  const rowsData = useMemo(() => {
    let totalPax = 0;
    let totalTrip = 0;
    let filledDays = 0;
    let totalInc = 0;

    const rows = Array.from({ length: totalDays }, (_, d) => {
      const dtObj = posko.dayDate(d);
      const k = dateKey(dtObj);
      const rec = isHistoricalSeason ? undefined : dailyMap[k];
      const dayInc = isHistoricalSeason
        ? []
        : incidents.filter((x) => x.date === k);
      const gCount = dayInc.length;
      const analysis = dailyAnalysis[d];

      const pax = seasonSeries.p[d] ?? 0;
      const hasPnp = seasonSeries.p[d] != null && pax > 0;
      const t = rec?.trip;
      const T = isHistoricalSeason
        ? seasonSeries.k[d] || 0
        : t
        ? (t.rg || 0) + (t.tb || 0)
        : 0;
      const hasTrip = isHistoricalSeason
        ? T > 0
        : !!t && (t.sa > 0 || t.rg > 0 || t.tb > 0 || t.bt > 0 || t.dt > 0);

      const hasAny = hasPnp || hasTrip || gCount > 0;
      const sc: 'ok' | 'pt' | 'em' =
        hasPnp && hasTrip ? 'ok' : hasAny ? 'pt' : 'em';
      const sl = { ok: 'Lengkap', pt: 'Sebagian', em: 'Kosong' }[sc];

      if (hasPnp) totalPax += pax;
      totalTrip += T;
      if (hasAny) filledDays++;
      totalInc += gCount;

      return {
        d,
        k,
        dtObj,
        rec,
        T,
        pax,
        analysis,
        gCount,
        dayInc,
        hasAny,
        sc,
        sl
      };
    });

    return { rows, totalPax, totalTrip, filledDays, totalInc };
  }, [
    totalDays,
    posko,
    isHistoricalSeason,
    dailyMap,
    incidents,
    dailyAnalysis,
    seasonSeries
  ]);

  const filteredRows = useMemo(
    () =>
      statusFilter
        ? rowsData.rows.filter((r) => r.sc === statusFilter)
        : rowsData.rows,
    [rowsData.rows, statusFilter]
  );

  const openEditOrNew = (type: 'edit' | 'new', k?: string) => {
    const targetKey = k || dateKey(posko.dayDate(0));
    if (isHistoricalSeason && type === 'edit') {
      const dayIndex = rowsData.rows.find((row) => row.k === targetKey)?.d ?? 0;
      setHistoryPassengerInput(seasonSeries.p[dayIndex] == null ? '' : String(seasonSeries.p[dayIndex]));
      setHistoryTripsInput(String(seasonSeries.k[dayIndex] ?? 0));
      setHistoryCapacityInput(String(seasonSeries.capacity[dayIndex] ?? 0));

      const rec = dailyMap[targetKey];
      const pMap: Record<string, string> = {};
      stations.forEach((st) => {
        const val = rec?.passengers?.[st.id] ?? rec?.passengers?.[st.name];
        pMap[st.id] = val != null && val !== 0 ? String(val) : '';
      });
      setFormPassengers(pMap);

      const t = rec?.trip;
      setFormTrip({
        sa: t && t.sa ? String(t.sa) : '',
        rg: t && t.rg ? String(t.rg) : '',
        tb: t && t.tb ? String(t.tb) : '',
        bt: t && t.bt ? String(t.bt) : '',
        dt: t && t.dt ? String(t.dt) : ''
      });

      setModal({ type: 'edit', dateKey: targetKey });
      return;
    }
    setFormDate(targetKey);
    const rec = dailyMap[targetKey];
    const pMap: Record<string, string> = {};
    stations.forEach((st) => {
      const val = rec?.passengers?.[st.id] ?? rec?.passengers?.[st.name];
      pMap[st.id] = val != null && val !== 0 ? String(val) : '';
    });
    setFormPassengers(pMap);

    const t = rec?.trip;
    setFormTrip({
      sa: t && t.sa ? String(t.sa) : '',
      rg: t && t.rg ? String(t.rg) : '',
      tb: t && t.tb ? String(t.tb) : '',
      bt: t && t.bt ? String(t.bt) : '',
      dt: t && t.dt ? String(t.dt) : ''
    });

    setIncClass('');
    setIncTime('');
    setIncLoc('');
    setIncTrain('');
    setIncDesc('');
    setModal(
      type === 'new' ? { type: 'new' } : { type: 'edit', dateKey: targetKey }
    );
  };

  const handleSaveModal = async () => {
    const targetKey =
      modal.type === 'new'
        ? formDate
        : modal.type === 'edit'
        ? modal.dateKey
        : '';
    if (!targetKey) {
      onToast('Pilih tanggal');
      return;
    }
    setSaving(true);
    try {
      const paxPayload: Record<string, number> = {};
      stations.forEach((st) => {
        const raw = formPassengers[st.id];
        if (raw !== '' && raw != null) {
          paxPayload[st.id] = Math.max(0, Math.round(Number(raw) || 0));
        }
      });
      const hasStationPax = Object.keys(paxPayload).length > 0;

      const rg = Math.max(0, Math.round(Number(formTrip.rg) || 0));
      const tb = Math.max(0, Math.round(Number(formTrip.tb) || 0));
      const tripPayload: TripData = {
        sa: Math.max(0, Math.round(Number(formTrip.sa) || 0)),
        rg,
        tb,
        bt: Math.max(0, Math.round(Number(formTrip.bt) || 0)),
        dt: Math.max(0, Math.round(Number(formTrip.dt) || 0)),
        total: rg + tb
      };
      const hasTripDetail =
        tripPayload.sa > 0 ||
        tripPayload.rg > 0 ||
        tripPayload.tb > 0 ||
        tripPayload.bt > 0 ||
        tripPayload.dt > 0;

      if (isHistoricalSeason && modal.type === 'edit') {
        const dayIndex = rowsData.rows.find((row) => row.k === targetKey)?.d ?? -1;
        if (dayIndex < 0) throw new Error('Tanggal historis tidak ditemukan.');
        const finalPax = hasStationPax
          ? Object.values(paxPayload).reduce((a, b) => a + b, 0)
          : historyPassengerInput.trim() === ''
          ? null
          : Number(historyPassengerInput);
        await saveHistoricalDay(histKeySeason, dayIndex, {
          passengers: finalPax,
          trips: Number(historyTripsInput),
          capacity: Number(historyCapacityInput)
        });
        if (hasStationPax || hasTripDetail) {
          await saveDailyRecord(targetKey, paxPayload, tripPayload);
        }
        setModal({ type: 'closed' });
        onToast('Data historis tersimpan');
        return;
      }

      await saveDailyRecord(targetKey, paxPayload, tripPayload);
      setModal({ type: 'closed' });
      onToast('Data tersimpan');
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal menyimpan data');
    } finally {
      setSaving(false);
    }
  };

  const handleHistoricalWorkbookSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    setImporting(true);
    try {
      const parsed = await parseHistoricalWorkbooks(files);
      setImportPreview(parsed);
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Workbook tidak dapat dibaca.');
    } finally {
      setImporting(false);
    }
  };

  const handleSaveHistoricalImport = async () => {
    if (!importPreview?.length) return;
    setImporting(true);
    try {
      await saveHistoricalSeasons(importPreview.map(({ id, p, k, capacity, seatsPerTrain }) => ({
        id, p, k, capacity, seatsPerTrain
      })));
      onToast(`Berhasil mengimpor ${importPreview.length} tahun historis.`);
      setImportPreview(null);
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Gagal mengimpor data historis.');
    } finally {
      setImporting(false);
    }
  };

  const handleAddModalIncident = async (targetKey: string) => {
    if (!incClass || !incLoc) {
      onToast('Pilih klasifikasi dan lokasi gangguan terlebih dahulu');
      return;
    }
    if (!incDesc.trim()) {
      onToast('Isi uraian gangguan');
      return;
    }
    setSaving(true);
    try {
      await createIncident({
        date: targetKey,
        classification: incClass,
        time: incTime,
        location: incLoc,
        trainNo: incTrain,
        description: incDesc.trim(),
        followUp: ''
      });
      setIncDesc('');
      setIncTrain('');
      onToast('Gangguan ditambahkan');
    } catch {
      onToast('Gagal menambah gangguan');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDay = async (targetKey: string) => {
    setSaving(true);
    try {
      const ids = incidents
        .filter((x) => x.date === targetKey)
        .map((x) => x.id);
      await deleteDailyAndIncidents(targetKey, ids);
      setModal({ type: 'closed' });
      onToast('Data dihapus');
    } catch {
      onToast('Gagal menghapus data');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDecPrePosko = async () => {
    if (!isAdmin) return;
    const clean = Math.max(0, Math.round(Number(decPreInput) || 0));
    setSaving(true);
    try {
      await saveSettings({
        ...settings,
        decPrePosko: clean
      });
      onToast('Basis penumpang 1–10 Des disimpan');
    } catch {
      onToast('Gagal menyimpan basis Desember');
    } finally {
      setSaving(false);
    }
  };

  const handleResetSeason = async () => {
    setSaving(true);
    try {
      await resetAllTransactionalData();
      setModal({ type: 'closed' });
      onToast('Semua data berhasil dikosongkan');
    } catch {
      onToast('Gagal mereset data');
    } finally {
      setSaving(false);
    }
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    if (isNataru) {
      const activeSeason = seasonYear;
      const activeComp = activeSeason - 1;
      const matrixYears = [2019, 2020, 2021, 2022, 2023, 2024, 2025];
      const activeInBase = activeSeason <= 2025;
      const displayYears = activeInBase
        ? matrixYears
        : [...matrixYears, activeSeason];

      const seriesByYear = new Map<number, (number | null)[]>();
      displayYears.forEach((yr) => {
        seriesByYear.set(yr, buildSeries(yr, history, dailyMap, settings).p);
      });

      const aoa: (string | number | XLSX.CellObject | null)[][] = [];
      const r1: (string | null)[] = ['Hari', ''];
      displayYears.forEach((yr) => {
        r1.push(String(yr), '');
      });
      r1.push('Analisa', '', '', '');
      aoa.push(r1);

      const r2: string[] = ['', ''];
      displayYears.forEach(() => {
        r2.push('Tgl', 'Pnp');
      });
      r2.push('Kumulatif Posko', 'Kumulatif Bulan', 'H-1', String(activeComp));
      aoa.push(r2);

      const activeYearIdx = displayYears.indexOf(activeSeason);
      const activePnpColIdx = 2 + activeYearIdx * 2 + 1;
      const activePnpCol = XLSX.utils.encode_col(activePnpColIdx);
      const compYearIdx = displayYears.indexOf(activeComp);
      const compPnpCol =
        compYearIdx >= 0 ? XLSX.utils.encode_col(2 + compYearIdx * 2 + 1) : '';
      const analStartIdx = 2 + displayYears.length * 2;
      const colCumMonth = XLSX.utils.encode_col(analStartIdx + 1);

      const r3: (string | number | null)[] = Array(analStartIdx + 4).fill('');
      r3[0] = `Jumlah Penumpang Bulan Desember (Tgl 1 s.d 10 Desember ${activeSeason}) ->`;
      r3[analStartIdx + 1] = effectiveDecPrePosko;
      aoa.push(r3);

      let firstJanExcelRow: number | null = null;
      let lastDecExcelRow: number | null = null;

      for (let d = 0; d < totalDays; d++) {
        const excelRow = d + 4;
        const prevExcelRow = excelRow - 1;
        const activeDt = posko.dayDate(d);
        if (activeDt.getMonth() === 11) {
          lastDecExcelRow = excelRow;
        } else if (firstJanExcelRow == null && activeDt.getMonth() === 0) {
          firstJanExcelRow = excelRow;
        }

        const row: (string | number | XLSX.CellObject | null)[] = [
          d === posko.period1.a
            ? posko.period1.title.replace(/^Periode\s+/i, '')
            : d === posko.period2.a
            ? posko.period2.title.replace(/^Periode\s+/i, '')
            : posko.period3 && d === posko.period3.a
            ? posko.period3.title.replace(/^Periode\s+/i, '')
            : '',
          posko.dayHLabel(d)
        ];

        displayYears.forEach((yr) => {
          const yrPosko = resolvePoskoConfig(settings, yr);
          const val = seriesByYear.get(yr)?.[d] ?? null;
          row.push(fmtExcelShortDateDt(yrPosko.dayDate(d), yr >= 2025));
          row.push(val != null ? val : '');
        });

        row.push({
          t: 'n',
          f: `IF(${activePnpCol}${excelRow}="","",SUM($${activePnpCol}$4:${activePnpCol}${excelRow}))`,
          z: '#,##0'
        });

        if (activeDt.getMonth() === 11) {
          row.push({
            t: 'n',
            f: `IF(${activePnpCol}${excelRow}="","",$${colCumMonth}$3+SUM($${activePnpCol}$4:${activePnpCol}${excelRow}))`,
            z: '#,##0'
          });
        } else {
          const janStart = firstJanExcelRow ?? excelRow;
          row.push({
            t: 'n',
            f: `IF(${activePnpCol}${excelRow}="","",SUM($${activePnpCol}$${janStart}:${activePnpCol}${excelRow}))`,
            z: '#,##0'
          });
        }

        if (d === 0) {
          const refEst =
            hasHistYear &&
            activeSeason === 2025 &&
            activeDt.getMonth() === 11 &&
            activeDt.getDate() === 11
              ? 12050
              : null;
          row.push(
            refEst && seriesByYear.get(activeSeason)?.[0] != null
              ? { t: 'n', f: `(${activePnpCol}4-${refEst})/${refEst}`, z: '0%' }
              : ''
          );
        } else {
          row.push({
            t: 'n',
            f: `IF(OR(${activePnpCol}${excelRow}="",${activePnpCol}${prevExcelRow}="",${activePnpCol}${prevExcelRow}=0),"",(${activePnpCol}${excelRow}-${activePnpCol}${prevExcelRow})/${activePnpCol}${prevExcelRow})`,
            z: '0%'
          });
        }

        if (compPnpCol) {
          row.push({
            t: 'n',
            f: `IF(OR(${activePnpCol}${excelRow}="",${compPnpCol}${excelRow}="",${compPnpCol}${excelRow}=0),"",(${activePnpCol}${excelRow}-${compPnpCol}${excelRow})/${compPnpCol}${excelRow})`,
            z: '0%'
          });
        } else {
          row.push('');
        }

        aoa.push(row);
      }

      const lastExcelRow = 3 + totalDays;
      const p1StartRow = 4 + posko.period1.a;
      const p1EndRow = 4 + posko.period1.b;
      const p2StartRow = 4 + posko.period2.a;
      const p2EndRow = 4 + posko.period2.b;
      const p3StartRow = posko.period3 ? 4 + posko.period3.a : null;
      const p3EndRow = posko.period3 ? 4 + posko.period3.b : null;

      const addSummaryMatrixRow = (
        col1: string,
        col2: string,
        fn: 'SUM' | 'AVERAGE',
        startRow: number,
        endRow: number,
        includePoskoAnalisa = false,
        includeYoY = false
      ) => {
        const r: (string | number | XLSX.CellObject | null)[] = ['', col1];
        displayYears.forEach((_, idx) => {
          const pCol = XLSX.utils.encode_col(2 + idx * 2 + 1);
          r.push(col2);
          r.push({
            t: 'n',
            f: `IFERROR(${fn}(${pCol}${startRow}:${pCol}${endRow}),"")`,
            z: '#,##0'
          });
        });

        const targetRow = aoa.length + 1;
        r.push(
          includePoskoAnalisa
            ? { t: 'n', f: `${activePnpCol}${targetRow}`, z: '#,##0' }
            : ''
        );
        r.push('');
        r.push('');
        if (includeYoY && compPnpCol) {
          r.push({
            t: 'n',
            f: `IFERROR((${activePnpCol}${targetRow}-${compPnpCol}${targetRow})/${compPnpCol}${targetRow},"")`,
            z: '0.0%'
          });
        } else {
          r.push('');
        }
        aoa.push(r);
      };

      const p1Short = `- ${posko.period1.title.replace(/^Periode\s+/i, '')}`;
      const p2Short = `- ${posko.period2.title.replace(/^Periode\s+/i, '')}`;
      const p3Short = posko.period3
        ? `- ${posko.period3.title.replace(/^Periode\s+/i, '')}`
        : null;

      addSummaryMatrixRow('Jumlah', 'Kumulatif', 'SUM', 4, lastExcelRow, true, true);
      addSummaryMatrixRow('', p1Short, 'SUM', p1StartRow, p1EndRow, false, true);
      addSummaryMatrixRow('', p2Short, 'SUM', p2StartRow, p2EndRow, false, true);
      if (p3Short && p3StartRow && p3EndRow) {
        addSummaryMatrixRow('', p3Short, 'SUM', p3StartRow, p3EndRow, false, true);
      }

      addSummaryMatrixRow(
        'Rata-Rata',
        'Kumulatif',
        'AVERAGE',
        4,
        lastExcelRow,
        false,
        true
      );
      addSummaryMatrixRow('', p1Short, 'AVERAGE', p1StartRow, p1EndRow, false, true);
      addSummaryMatrixRow('', p2Short, 'AVERAGE', p2StartRow, p2EndRow, false, true);
      if (p3Short && p3StartRow && p3EndRow) {
        addSummaryMatrixRow('', p3Short, 'AVERAGE', p3StartRow, p3EndRow, false, true);
      }

      if (lastDecExcelRow != null) {
        const rDec: (string | number | XLSX.CellObject | null)[] = Array(
          analStartIdx + 4
        ).fill('');
        rDec[0] = `Jumlah Penumpang Bulan Desember (Tgl 1 s.d 31 Desember ${activeSeason}) ->`;
        rDec[analStartIdx + 1] = {
          t: 'n',
          f: `$${colCumMonth}$3+SUM(${activePnpCol}4:${activePnpCol}${lastDecExcelRow})`,
          z: '#,##0'
        };
        aoa.push(rDec);
      }

      if (firstJanExcelRow != null) {
        const rJan: (string | number | XLSX.CellObject | null)[] = Array(
          analStartIdx + 4
        ).fill('');
        rJan[0] = `Jumlah Penumpang Bulan Januari (${posko.dayDate(lastExcelRow - 4).getDate()} Jan ${activeSeason + 1}) ->`;
        rJan[analStartIdx + 1] = {
          t: 'n',
          f: `SUM(${activePnpCol}${firstJanExcelRow}:${activePnpCol}${lastExcelRow})`,
          z: '#,##0'
        };
        aoa.push(rJan);
      }

      const wsMatrix = XLSX.utils.aoa_to_sheet(aoa);
      const merges: XLSX.Range[] = [];
      displayYears.forEach((_, idx) => {
        const c = 2 + idx * 2;
        merges.push({ s: { r: 0, c }, e: { r: 0, c: c + 1 } });
      });
      merges.push({
        s: { r: 0, c: analStartIdx },
        e: { r: 0, c: analStartIdx + 3 }
      });
      wsMatrix['!merges'] = merges;
      wsMatrix['!cols'] = [
        { wch: 15 },
        { wch: 11 },
        ...displayYears.flatMap(() => [{ wch: 11 }, { wch: 12 }]),
        { wch: 16 },
        { wch: 16 },
        { wch: 9 },
        { wch: 9 }
      ];
      XLSX.utils.book_append_sheet(wb, wsMatrix, 'Perbandingan Multi-Tahun');

      const rekapHeader = [
        'Periode',
        'Tanggal',
        'Hari',
        'H',
        'Total Penumpang',
        'Kumulatif Posko',
        'Kumulatif Bulan',
        '% H-1',
        `% vs ${activeComp}`,
        'Perjalanan Reguler',
        'Perjalanan Tambahan',
        'Total Perjalanan',
        'Sarana Operasi',
        'KA Berangkat Tepat',
        '% Berangkat Tepat',
        'KA Datang Tepat',
        '% Datang Tepat',
        'Jumlah Gangguan'
      ];
      const rekapAoa: (string | number | XLSX.CellObject | null)[][] = [
        rekapHeader,
        [
          'Pra-Posko',
          `1–10 Des ${activeSeason}`,
          '-',
          '-',
          '',
          '',
          effectiveDecPrePosko,
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          ''
        ]
      ];

      let rekapFirstJanRow: number | null = null;
      for (let d = 0; d < totalDays; d++) {
        const dtObj = posko.dayDate(d);
        const k = dateKey(dtObj);
        const rec = isHistoricalSeason ? undefined : dailyMap[k];
        const t = rec?.trip;
        const tripTotal = isHistoricalSeason
          ? seasonSeries.k[d] || 0
          : t
          ? (t.rg || 0) + (t.tb || 0)
          : 0;
        const pax = seasonSeries.p[d];
        const compPax = compSeries.p[d];
        const dayInc = isHistoricalSeason
          ? []
          : incidents.filter((x) => x.date === k);
        const rowNum = d + 3;
        const prevRow = rowNum - 1;
        if (rekapFirstJanRow == null && dtObj.getMonth() === 0) {
          rekapFirstJanRow = rowNum;
        }

        rekapAoa.push([
          periodLabelForDay(d).replace(/^Periode\s+/i, ''),
          k,
          HF[dtObj.getDay()],
          posko.dayHLabel(d),
          pax != null ? pax : '',
          { t: 'n', f: `IF(E${rowNum}="","",SUM($E$3:E${rowNum}))`, z: '#,##0' },
          dtObj.getMonth() === 11
            ? {
                t: 'n',
                f: `IF(E${rowNum}="","",$G$2+SUM($E$3:E${rowNum}))`,
                z: '#,##0'
              }
            : {
                t: 'n',
                f: `IF(E${rowNum}="","",SUM($E$${rekapFirstJanRow ?? rowNum}:E${rowNum}))`,
                z: '#,##0'
              },
          d > 0
            ? {
                t: 'n',
                f: `IF(OR(E${rowNum}="",E${prevRow}="",E${prevRow}=0),"",(E${rowNum}-E${prevRow})/E${prevRow})`,
                z: '0.0%'
              }
            : '',
          compPax != null && compPax > 0
            ? {
                t: 'n',
                f: `IF(E${rowNum}="","",(E${rowNum}-${compPax})/${compPax})`,
                z: '0.0%'
              }
            : '',
          isHistoricalSeason ? seasonSeries.k[d] : t ? t.rg : '',
          isHistoricalSeason ? 0 : t ? t.tb : '',
          tripTotal > 0
            ? { t: 'n', f: `SUM(J${rowNum}:K${rowNum})`, z: '#,##0' }
            : '',
          t ? t.sa : '',
          t ? t.bt : '',
          t && tripTotal > 0
            ? { t: 'n', f: `IFERROR(N${rowNum}/L${rowNum},"")`, z: '0.0%' }
            : '',
          t ? t.dt : '',
          t && tripTotal > 0
            ? { t: 'n', f: `IFERROR(P${rowNum}/L${rowNum},"")`, z: '0.0%' }
            : '',
          dayInc.length
        ]);
      }

      const rekapEndRow = totalDays + 2;
      const rekapSumRow = rekapEndRow + 1;
      rekapAoa.push([
        'Ringkasan',
        'Jumlah Kumulatif',
        '',
        '',
        { t: 'n', f: `SUM(E3:E${rekapEndRow})`, z: '#,##0' },
        { t: 'n', f: `E${rekapSumRow}`, z: '#,##0' },
        '',
        '',
        '',
        { t: 'n', f: `SUM(J3:J${rekapEndRow})`, z: '#,##0' },
        { t: 'n', f: `SUM(K3:K${rekapEndRow})`, z: '#,##0' },
        { t: 'n', f: `SUM(L3:L${rekapEndRow})`, z: '#,##0' },
        '',
        { t: 'n', f: `SUM(N3:N${rekapEndRow})`, z: '#,##0' },
        { t: 'n', f: `IFERROR(N${rekapSumRow}/L${rekapSumRow},"")`, z: '0.0%' },
        { t: 'n', f: `SUM(P3:P${rekapEndRow})`, z: '#,##0' },
        { t: 'n', f: `IFERROR(P${rekapSumRow}/L${rekapSumRow},"")`, z: '0.0%' },
        { t: 'n', f: `SUM(R3:R${rekapEndRow})`, z: '#,##0' }
      ]);
      rekapAoa.push([
        'Ringkasan',
        'Rata-Rata Harian',
        '',
        '',
        { t: 'n', f: `IFERROR(AVERAGE(E3:E${rekapEndRow}),"")`, z: '#,##0' },
        '',
        '',
        '',
        '',
        { t: 'n', f: `IFERROR(AVERAGE(J3:J${rekapEndRow}),"")`, z: '#,##0.0' },
        { t: 'n', f: `IFERROR(AVERAGE(K3:K${rekapEndRow}),"")`, z: '#,##0.0' },
        { t: 'n', f: `IFERROR(AVERAGE(L3:L${rekapEndRow}),"")`, z: '#,##0.0' },
        '',
        '',
        '',
        '',
        '',
        ''
      ]);

      const wsRekap = XLSX.utils.aoa_to_sheet(rekapAoa);
      wsRekap['!cols'] = [
        { wch: 14 },
        { wch: 14 },
        { wch: 10 },
        { wch: 7 },
        { wch: 16 },
        { wch: 16 },
        { wch: 16 },
        { wch: 10 },
        { wch: 12 },
        { wch: 16 },
        { wch: 18 },
        { wch: 15 },
        { wch: 14 },
        { wch: 16 },
        { wch: 15 },
        { wch: 15 },
        { wch: 14 },
        { wch: 15 }
      ];
      XLSX.utils.book_append_sheet(wb, wsRekap, 'Rekap Harian');
    } else {
      // Multi-Posko (Lebaran / Custom) Excel with live SUM/AVERAGE/IFERROR formulas
      const rekapHeader = [
        'Periode',
        'Tanggal',
        'Hari',
        'H',
        'Total Penumpang',
        'Kumulatif Posko',
        '% H-1',
        'Perjalanan Reguler',
        'Perjalanan Tambahan',
        'Total Perjalanan',
        'Sarana Operasi',
        'KA Berangkat Tepat',
        '% Berangkat Tepat',
        'KA Datang Tepat',
        '% Datang Tepat',
        'Jumlah Gangguan'
      ];
      const rekapAoa: (string | number | XLSX.CellObject | null)[][] = [
        rekapHeader
      ];

      for (let d = 0; d < totalDays; d++) {
        const dtObj = posko.dayDate(d);
        const k = dateKey(dtObj);
        const rec = dailyMap[k];
        const t = rec?.trip;
        const tripTotal = t ? (t.rg || 0) + (t.tb || 0) : 0;
        const pax = seasonSeries.p[d];
        const dayInc = incidents.filter((x) => x.date === k);
        const rowNum = d + 2;
        const prevRow = rowNum - 1;

        rekapAoa.push([
          periodLabelForDay(d),
          k,
          HF[dtObj.getDay()],
          posko.dayHLabel(d),
          pax != null ? pax : '',
          { t: 'n', f: `IF(E${rowNum}="","",SUM($E$2:E${rowNum}))`, z: '#,##0' },
          d > 0
            ? {
                t: 'n',
                f: `IF(OR(E${rowNum}="",E${prevRow}="",E${prevRow}=0),"",(E${rowNum}-E${prevRow})/E${prevRow})`,
                z: '0.0%'
              }
            : '',
          t ? t.rg : '',
          t ? t.tb : '',
          tripTotal > 0
            ? { t: 'n', f: `SUM(H${rowNum}:I${rowNum})`, z: '#,##0' }
            : '',
          t ? t.sa : '',
          t ? t.bt : '',
          t && tripTotal > 0
            ? { t: 'n', f: `IFERROR(L${rowNum}/J${rowNum},"")`, z: '0.0%' }
            : '',
          t ? t.dt : '',
          t && tripTotal > 0
            ? { t: 'n', f: `IFERROR(N${rowNum}/J${rowNum},"")`, z: '0.0%' }
            : '',
          dayInc.length
        ]);
      }

      const endDataRow = totalDays + 1;
      const sumRowNum = endDataRow + 1;
      rekapAoa.push([
        'Ringkasan',
        'Jumlah Kumulatif',
        '',
        '',
        { t: 'n', f: `SUM(E2:E${endDataRow})`, z: '#,##0' },
        { t: 'n', f: `E${sumRowNum}`, z: '#,##0' },
        '',
        { t: 'n', f: `SUM(H2:H${endDataRow})`, z: '#,##0' },
        { t: 'n', f: `SUM(I2:I${endDataRow})`, z: '#,##0' },
        { t: 'n', f: `SUM(J2:J${endDataRow})`, z: '#,##0' },
        '',
        { t: 'n', f: `SUM(L2:L${endDataRow})`, z: '#,##0' },
        { t: 'n', f: `IFERROR(L${sumRowNum}/J${sumRowNum},"")`, z: '0.0%' },
        { t: 'n', f: `SUM(N2:N${endDataRow})`, z: '#,##0' },
        { t: 'n', f: `IFERROR(N${sumRowNum}/J${sumRowNum},"")`, z: '0.0%' },
        { t: 'n', f: `SUM(P2:P${endDataRow})`, z: '#,##0' }
      ]);
      rekapAoa.push([
        'Ringkasan',
        'Rata-Rata Harian',
        '',
        '',
        { t: 'n', f: `IFERROR(AVERAGE(E2:E${endDataRow}),"")`, z: '#,##0' },
        '',
        '',
        { t: 'n', f: `IFERROR(AVERAGE(H2:H${endDataRow}),"")`, z: '#,##0.0' },
        { t: 'n', f: `IFERROR(AVERAGE(I2:I${endDataRow}),"")`, z: '#,##0.0' },
        { t: 'n', f: `IFERROR(AVERAGE(J2:J${endDataRow}),"")`, z: '#,##0.0' },
        '',
        '',
        '',
        '',
        '',
        ''
      ]);

      const wsRekap = XLSX.utils.aoa_to_sheet(rekapAoa);
      wsRekap['!cols'] = [
        { wch: 18 },
        { wch: 14 },
        { wch: 10 },
        { wch: 7 },
        { wch: 16 },
        { wch: 16 },
        { wch: 10 },
        { wch: 16 },
        { wch: 18 },
        { wch: 15 },
        { wch: 14 },
        { wch: 16 },
        { wch: 15 },
        { wch: 15 },
        { wch: 14 },
        { wch: 15 }
      ];
      XLSX.utils.book_append_sheet(wb, wsRekap, 'Rekap Harian');
    }

    // Sheet Stasiun & Gangguan (Shared across all modes)
    const sheetB: Record<string, string | number>[] = [];
    const sheetG: Record<string, string | number>[] = [];

    if (!isHistoricalSeason) {
      for (let d = 0; d < totalDays; d++) {
        const dtObj = posko.dayDate(d);
        const k = dateKey(dtObj);
        const rec = dailyMap[k];
        const dayInc = incidents.filter((x) => x.date === k);

        if (rec && Object.keys(rec.passengers || {}).length > 0) {
          const row: Record<string, string | number> = { Tanggal: k };
          stations.forEach((st) => {
            const val = rec.passengers[st.id] ?? rec.passengers[st.name];
            row[st.name] = val ?? '';
          });
          sheetB.push(row);
        }

        dayInc.forEach((x) => {
          sheetG.push({
            Tanggal: k,
            Klasifikasi: x.classification,
            Jam: x.time,
            Lokasi: x.location,
            KA: x.trainNo,
            Uraian: x.description,
            'Tindak Lanjut': x.followUp
          });
        });
      }
    }

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(sheetB.length ? sheetB : [{ Tanggal: '' }]),
      'Penumpang per Stasiun'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(sheetG.length ? sheetG : [{ Tanggal: '' }]),
      'Gangguan'
    );

    const fileName = isNataru
      ? `Rekap_Nataru_${seasonYear}_${seasonYear + 1}.xlsx`
      : `Rekap_${posko.shortName.replace(/\s+/g, '_')}.xlsx`;
    XLSX.writeFile(wb, fileName);
    onToast('File Excel (dengan rumus) berhasil diunduh');
  };

  const fmtPct = (v: number | null | undefined, digits = 0) => {
    if (v == null || Number.isNaN(v)) return '–';
    const prefix = v > 0 ? '+' : '';
    return `${prefix}${v.toLocaleString('id-ID', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    })}%`;
  };

  const seasonOptions = [2027, 2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019];

  return (
    <section id="rkp">
      <div className="bar">
        <div className="bar-group">
          <span className="tg" style={{ fontSize: 12, padding: '5px 10px' }}>Posko aktif · {posko.shortName}</span>
          <label htmlFor="rs">{isNataru ? 'Musim' : 'Tahun'}</label>
          <select
            id="rs"
            className="nataru-select"
            value={seasonYear}
            onChange={(e) => setSeasonYear(Number(e.target.value))}
          >
            {seasonOptions.map((y) => (
              <option key={y} value={y}>
                {isNataru ? `${y}/${y + 1}` : y}{' '}
                {y <= 2025 && (isNataru || posko.mode === 'lebaran')
                  ? '(Histori)'
                  : ''}
              </option>
            ))}
          </select>

          <label htmlFor="rf">Status</label>
          <select
            id="rf"
            className="nataru-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">Semua Status</option>
            <option value="ok">Lengkap</option>
            <option value="pt">Sebagian</option>
            <option value="em">Kosong</option>
          </select>
        </div>

        <div className="hint flex-wrap">
          {isAdmin && (
            <>
              <input
                ref={importFileRef}
                type="file"
                accept=".xlsx,.xls"
                multiple
                hidden
                onChange={handleHistoricalWorkbookSelect}
              />
              <button
                type="button"
                className="btn sec"
                disabled={importing || saving}
                onClick={() => importFileRef.current?.click()}
              >
                <span className="mi">upload_file</span>
                {importing ? 'Membaca Excel…' : 'Impor Excel Historis'}
              </button>
            </>
          )}
          {canEdit && !isHistoricalSeason && (
            <>
              <button
                type="button"
                className="btn"
                disabled={saving}
                onClick={() => openEditOrNew('new')}
              >
                <span className="mi">add</span>Tambah Data
              </button>
              <button
                type="button"
                className="btn s"
                disabled={saving}
                title="Kosongkan seluruh total data inputan"
                onClick={() => setModal({ type: 'resetSeason' })}
              >
                <span className="mi">restart_alt</span>Reset Input Semua Tahun
              </button>
            </>
          )}

          <button
            type="button"
            className="btn"
            style={{ background: '#0f9d58' }}
            onClick={handleExportExcel}
          >
            <span className="mi">download</span>Ekspor Excel
          </button>
        </div>
      </div>

      <div className="chips">
        <div>
          <span className="mi">fact_check</span>
          <span>
            Hari terisi
            <b>
              {rowsData.filledDays} / {totalDays}
            </b>
          </span>
        </div>
        <div>
          <span className="mi">groups</span>
          <span>
            Kumulatif Posko<b>{N(rowsData.totalPax)}</b>
          </span>
        </div>
        <div>
          <span className="mi">route</span>
          <span>
            Total perjalanan<b>{N(rowsData.totalTrip)}</b>
          </span>
        </div>
        <div>
          <span className="mi">warning</span>
          <span>
            Gangguan<b>{rowsData.totalInc}</b>
          </span>
        </div>
      </div>

      {isNataru ? (
        <div className="subbar mb-3">
          <div className="subbar-card">
            <small>
              <span className="mi">schedule</span>
              {posko.period1.title} ({posko.dayShort(posko.period1.a)}–
              {posko.dayShort(posko.period1.b)})
            </small>
            <b>
              {periodSummaries.praNataru
                ? N(periodSummaries.praNataru.sum)
                : '–'}
            </b>
            <span className="meta">
              Rerata:{' '}
              {periodSummaries.praNataru
                ? `${N(periodSummaries.praNataru.avg)}/hari`
                : '–'}
            </span>
          </div>

          <div className="subbar-card">
            <small>
              <span className="mi">train</span>
              {posko.period2.title} ({posko.dayShort(posko.period2.a)}–
              {posko.dayShort(posko.period2.b)})
            </small>
            <b>
              {periodSummaries.nataru ? N(periodSummaries.nataru.sum) : '–'}
            </b>
            <span className="meta">
              Rerata:{' '}
              {periodSummaries.nataru
                ? `${N(periodSummaries.nataru.avg)}/hari`
                : '–'}
            </span>
          </div>

          <div className="subbar-card">
            <small>
              <span className="mi">event_repeat</span>
              {posko.period3 ? (
                <>
                  {posko.period3.title} ({posko.dayShort(posko.period3.a)}–
                  {posko.dayShort(posko.period3.b)})
                </>
              ) : (
                'Puncak Harian'
              )}
            </small>
            <b>
              {posko.period3
                ? periodSummaries.pascaNataru
                  ? N(periodSummaries.pascaNataru.sum)
                  : '–'
                : periodSummaries.totalPosko
                ? N(periodSummaries.totalPosko.pk)
                : '–'}
            </b>
            <span className="meta">
              {posko.period3 ? (
                <>
                  Rerata:{' '}
                  {periodSummaries.pascaNataru
                    ? `${N(periodSummaries.pascaNataru.avg)}/hari`
                    : '–'}
                </>
              ) : periodSummaries.totalPosko ? (
                posko.dayShort(periodSummaries.totalPosko.pi)
              ) : (
                'Belum ada data'
              )}
            </span>
          </div>

          <div className="subbar-card">
            <small>
              <span className="mi">calendar_month</span>Kumulatif Bulan Des &amp;
              Jan
            </small>
            <b>
              {periodSummaries.decTotal != null
                ? N(periodSummaries.decTotal)
                : '–'}{' '}
              <span className="text-xs font-semibold text-[#5c6f8c]">
                /{' '}
                {periodSummaries.janTotal != null
                  ? N(periodSummaries.janTotal)
                  : '–'}
              </span>
            </b>
            {isAdmin && !isHistoricalSeason ? (
              <div className="flex items-center gap-1.5 mt-1">
                <span className="text-[11px] font-semibold text-[#5c6f8c] whitespace-nowrap">
                  1–10 Des:
                </span>
                <input
                  type="number"
                  min={0}
                  className="nataru-input"
                  style={{
                    minHeight: 26,
                    padding: '2px 7px',
                    fontSize: 11.5,
                    borderRadius: 7,
                    width: 96
                  }}
                  value={decPreInput}
                  onChange={(e) => setDecPreInput(e.target.value)}
                  onBlur={handleSaveDecPrePosko}
                />
                <button
                  type="button"
                  className="ib"
                  style={{ marginLeft: 0, padding: 4 }}
                  title="Simpan basis 1–10 Des"
                  disabled={saving}
                  onClick={handleSaveDecPrePosko}
                >
                  <span className="mi" style={{ fontSize: 15 }}>
                    check
                  </span>
                </button>
              </div>
            ) : (
              <span className="meta">
                Basis 1–10 Des:{' '}
                {effectiveDecPrePosko > 0 ? N(effectiveDecPrePosko) : '–'}
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="subbar mb-3">
          <div className="subbar-card">
            <small>
              <span className="mi">schedule</span>
              {posko.period1.title} ({posko.dayShort(posko.period1.a)}–
              {posko.dayShort(posko.period1.b)})
            </small>
            <b>
              {periodSummaries.praNataru
                ? N(periodSummaries.praNataru.sum)
                : '–'}
            </b>
            <span className="meta">
              Rerata:{' '}
              {periodSummaries.praNataru
                ? `${N(periodSummaries.praNataru.avg)}/hari`
                : '–'}
            </span>
          </div>

          <div className="subbar-card">
            <small>
              <span className="mi">train</span>
              {posko.period2.title} ({posko.dayShort(posko.period2.a)}–
              {posko.dayShort(posko.period2.b)})
            </small>
            <b>
              {periodSummaries.nataru ? N(periodSummaries.nataru.sum) : '–'}
            </b>
            <span className="meta">
              Rerata:{' '}
              {periodSummaries.nataru
                ? `${N(periodSummaries.nataru.avg)}/hari`
                : '–'}
            </span>
          </div>

          <div className="subbar-card">
            <small>
              <span className="mi">
                {posko.period3 ? 'event_repeat' : 'trending_up'}
              </span>
              {posko.period3 ? posko.period3.title : 'Puncak Harian'}
            </small>
            <b>
              {posko.period3
                ? periodSummaries.pascaNataru
                  ? N(periodSummaries.pascaNataru.sum)
                  : '–'
                : periodSummaries.totalPosko
                ? N(periodSummaries.totalPosko.pk)
                : '–'}
            </b>
            <span className="meta">
              {posko.period3
                ? periodSummaries.pascaNataru
                  ? `Rerata: ${N(periodSummaries.pascaNataru.avg)}/hari`
                  : '–'
                : periodSummaries.totalPosko
                ? `Tgl: ${posko.dayShort(periodSummaries.totalPosko.pi)}`
                : '–'}
            </span>
          </div>

          <div className="subbar-card">
            <small>
              <span className="mi">calendar_month</span>Kumulatif Keseluruhan
            </small>
            <b>
              {periodSummaries.totalPosko
                ? N(periodSummaries.totalPosko.sum)
                : '–'}
            </b>
            <span className="meta">
              Rerata harian:{' '}
              {periodSummaries.totalPosko
                ? `${N(periodSummaries.totalPosko.avg)}/hari`
                : '–'}
            </span>
          </div>
        </div>
      )}

      <div className="rt">
        <table>
          <thead>
            <tr>
              {!isNataru && <th>Periode</th>}
              <th>Tanggal</th>
              <th>Hari</th>
              <th>H</th>
              <th className="r">Penumpang</th>
              <th className="r">Kum. Posko</th>
              {isNataru && <th className="r">Kum. Bulan</th>}
              <th className="r">% H-1</th>
              {isNataru && <th className="r">% vs {compYear}</th>}
              <th className="r">Perjalanan</th>
              <th className="r">Sarana</th>
              <th className="r">Tepat Berangkat</th>
              <th className="r">Tepat Datang</th>
              <th className="r">Gangguan</th>
              <th>Status</th>
              {(!isHistoricalSeason || isAdmin) && <th className="r">Aksi</th>}
            </tr>
          </thead>
          <tbody>
            {filteredRows.length ? (
              filteredRows.map((row) => {
                const t = row.rec?.trip;
                const { cumPosko, cumMonth, pctPrevDay, pctCompYear } =
                  row.analysis;
                return (
                  <tr key={row.k} className={row.hasAny ? '' : 'mu'}>
                    {!isNataru && (
                      <td className="nw">{periodLabelForDay(row.d)}</td>
                    )}
                    <td>
                      {row.dtObj.toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric'
                      })}
                    </td>
                    <td>{HR[row.dtObj.getDay()]}</td>
                    <td>{posko.dayHLabel(row.d)}</td>
                    <td className="r">
                      <b>{row.pax > 0 ? N(row.pax) : '–'}</b>
                    </td>
                    <td className="r">
                      {cumPosko != null ? N(cumPosko) : '–'}
                    </td>
                    {isNataru && (
                      <td className="r">
                        {cumMonth != null ? N(cumMonth) : '–'}
                      </td>
                    )}
                    <td
                      className="r"
                      style={{
                        fontWeight: 700,
                        color:
                          pctPrevDay == null
                            ? undefined
                            : pctPrevDay >= 0
                            ? 'var(--up)'
                            : 'var(--dn)'
                      }}
                    >
                      {fmtPct(pctPrevDay, 0)}
                    </td>
                    {isNataru && (
                      <td
                        className="r"
                        style={{
                          fontWeight: 700,
                          color:
                            pctCompYear == null
                              ? undefined
                              : pctCompYear >= 0
                              ? 'var(--up)'
                              : 'var(--dn)'
                        }}
                      >
                        {fmtPct(pctCompYear, 0)}
                      </td>
                    )}
                    <td className="r">{row.T > 0 ? N(row.T) : '–'}</td>
                    <td className="r">{t ? t.sa : '–'}</td>
                    <td className="r">
                      {t && row.T > 0
                        ? `${((t.bt / row.T) * 100).toFixed(1)}%`
                        : '–'}
                    </td>
                    <td className="r">
                      {t && row.T > 0
                        ? `${((t.dt / row.T) * 100).toFixed(1)}%`
                        : '–'}
                    </td>
                    <td className="r">{row.gCount || '–'}</td>
                    <td>
                      <span className={`bd ${row.sc}`}>{row.sl}</span>
                    </td>
                    {isHistoricalSeason ? (isAdmin && (
                      <td className="r nw">
                        <button
                          type="button"
                          className="ib"
                          style={{ marginLeft: 0 }}
                          title="Edit data historis"
                          aria-label={`Edit data historis ${row.dtObj.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}`}
                          onClick={() => openEditOrNew('edit', row.k)}
                        >
                          <span className="mi">edit</span>
                        </button>
                      </td>
                    )) : (
                      <td className="r nw">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            className="ib"
                            style={{ marginLeft: 0 }}
                            title="Detail"
                            onClick={() =>
                              setModal({ type: 'view', dateKey: row.k })
                            }
                          >
                            <span className="mi">visibility</span>
                          </button>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                className="ib"
                                style={{ marginLeft: 0 }}
                                title={row.hasAny ? 'Edit' : 'Input'}
                                onClick={() => openEditOrNew('edit', row.k)}
                              >
                                <span className="mi">
                                  {row.hasAny ? 'edit' : 'add_circle'}
                                </span>
                              </button>
                              {row.hasAny && (
                                <button
                                  type="button"
                                  className="ib dn"
                                  style={{ marginLeft: 0 }}
                                  title="Hapus"
                                  onClick={() =>
                                    setModal({ type: 'delete', dateKey: row.k })
                                  }
                                >
                                  <span className="mi">delete</span>
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })
            ) : (
              <tr>
                <td
                  colSpan={isNataru ? (isHistoricalSeason ? 14 : 15) : 14}
                  style={{
                    textAlign: 'center',
                    color: 'var(--mut)',
                    padding: 18
                  }}
                >
                  Tidak ada data
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={isNataru ? 3 : 4}>Jumlah · Kumulatif Posko</td>
              <td className="r">{N(rowsData.totalPax)}</td>
              <td className="r">{N(rowsData.totalPax)}</td>
              {isNataru && (
                <td className="r">
                  {periodSummaries.decTotal != null
                    ? `Des ${N(periodSummaries.decTotal)}`
                    : '–'}
                </td>
              )}
              <td className="r">–</td>
              {isNataru && (
                <td className="r">
                  {(() => {
                    const compTot = periodSummaries.totalPosko
                      ? compSeries.p
                          .slice(0, totalDays)
                          .reduce<number>(
                            (s, v, idx) =>
                              seasonSeries.p[idx] != null && v != null
                                ? s + v
                                : s,
                            0
                          )
                      : 0;
                    return compTot > 0 && rowsData.totalPax > 0
                      ? fmtPct(
                          ((rowsData.totalPax - compTot) / compTot) * 100,
                          1
                        )
                      : '–';
                  })()}
                </td>
              )}
              <td className="r">{N(rowsData.totalTrip)}</td>
              <td colSpan={3} />
              <td className="r">{rowsData.totalInc}</td>
              <td colSpan={isHistoricalSeason ? 1 : 2} />
            </tr>
            <tr>
              <td colSpan={isNataru ? 3 : 4}>Rata-Rata Harian · Kumulatif</td>
              <td className="r">
                {periodSummaries.totalPosko
                  ? N(periodSummaries.totalPosko.avg)
                  : '–'}
              </td>
              <td className="r" colSpan={2}>
                {isNataru ? (
                  <>
                    Pra:{' '}
                    {periodSummaries.praNataru
                      ? N(periodSummaries.praNataru.avg)
                      : '–'}{' '}
                    · Nataru:{' '}
                    {periodSummaries.nataru
                      ? N(periodSummaries.nataru.avg)
                      : '–'}{' '}
                    · Pasca:{' '}
                    {periodSummaries.pascaNataru
                      ? N(periodSummaries.pascaNataru.avg)
                      : '–'}
                  </>
                ) : (
                  <>
                    P1:{' '}
                    {periodSummaries.praNataru
                      ? N(periodSummaries.praNataru.avg)
                      : '–'}{' '}
                    · P2:{' '}
                    {periodSummaries.nataru
                      ? N(periodSummaries.nataru.avg)
                      : '–'}
                    {periodSummaries.pascaNataru
                      ? ` · P3: ${N(periodSummaries.pascaNataru.avg)}`
                      : ''}
                  </>
                )}
              </td>
              <td colSpan={isNataru ? (isHistoricalSeason ? 8 : 9) : 7} />
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Modal */}
      {modal.type !== 'closed' && (
        <div
          className="md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModal({ type: 'closed' });
          }}
        >
          <div className="mb">
            {modal.type === 'resetSeason' && (
              <>
                <h2>Reset semua input harian lintas tahun?</h2>
                <p className="text-sm text-[#5c6f8c] mb-4">
                  Seluruh data input harian penumpang, perjalanan KA, dan
                  catatan gangguan akan dihapus untuk semua tahun. Data
                  historis pembanding, pengaturan posko beserta Renop/Kapasitas,
                  stasiun, klasifikasi, dan akun pengguna tetap tersimpan.
                </p>
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    className="btn sec"
                    onClick={() => setModal({ type: 'closed' })}
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{ background: 'var(--dn)' }}
                    disabled={saving}
                    onClick={handleResetSeason}
                  >
                    <span className="mi">delete_sweep</span>
                    {saving ? 'Mereset...' : 'Ya, Kosongkan Data'}
                  </button>
                </div>
              </>
            )}

            {modal.type === 'delete' && (
              <>
                <h2>Hapus data {modal.dateKey}?</h2>
                <p className="text-sm text-[#5c6f8c] mb-4">
                  Data penumpang, perjalanan, dan gangguan tanggal ini akan
                  dihapus permanen dari database.
                </p>
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    className="btn sec"
                    onClick={() => setModal({ type: 'closed' })}
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{ background: 'var(--dn)' }}
                    disabled={saving}
                    onClick={() => handleDeleteDay(modal.dateKey)}
                  >
                    Ya, hapus
                  </button>
                </div>
              </>
            )}

            {modal.type === 'view' &&
              (() => {
                const k = modal.dateKey;
                const rec = dailyMap[k];
                const a = rec?.passengers || {};
                const t = rec?.trip;
                const T = t ? (t.rg || 0) + (t.tb || 0) : 0;
                const tp = sumPassengers(a);
                const x = new Date(`${k}T00:00`);
                const di = Math.round(
                  (x.getTime() - posko.startDate.getTime()) / 864e5
                );
                const g = incidents.filter((inc) => inc.date === k);
                const hasPnp = Object.values(a).some((v) => Number(v) > 0);
                const hasTrip =
                  !!t &&
                  (t.sa > 0 || t.rg > 0 || t.tb > 0 || t.bt > 0 || t.dt > 0);
                const sc =
                  hasPnp && hasTrip
                    ? 'ok'
                    : hasPnp || hasTrip || g.length
                    ? 'pt'
                    : 'em';
                const sl = { ok: 'Lengkap', pt: 'Sebagian', em: 'Kosong' }[sc];
                const pc = (v: number) =>
                  T ? `${((v / T) * 100).toFixed(1)}%` : '–';

                return (
                  <>
                    <div className="dh">
                      <div>
                        <small>
                          DETAIL DATA HARIAN ·{' '}
                          {di >= 0 && di < totalDays ? posko.dayHLabel(di) : k}
                        </small>
                        <h2>
                          {HF[x.getDay()]}, {x.getDate()} {MF[x.getMonth()]}{' '}
                          {x.getFullYear()}
                        </h2>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`bd ${sc}`}>{sl}</span>
                        <button
                          type="button"
                          className="ib"
                          style={{ marginLeft: 0 }}
                          title="Tutup"
                          onClick={() => setModal({ type: 'closed' })}
                        >
                          <span className="mi">close</span>
                        </button>
                      </div>
                    </div>

                    <div className="kp">
                      <div>
                        <small>Total penumpang</small>
                        <b>{tp ? N(tp) : '–'}</b>
                      </div>
                      <div>
                        <small>Total perjalanan</small>
                        <b>{T || '–'}</b>
                      </div>
                      <div>
                        <small>Tepat berangkat</small>
                        <b>{pc(t?.bt || 0)}</b>
                      </div>
                      <div>
                        <small>Tepat datang</small>
                        <b>{pc(t?.dt || 0)}</b>
                      </div>
                      <div>
                        <small>Gangguan</small>
                        <b>{g.length}</b>
                      </div>
                    </div>

                    <div className="dg">
                      <div className="dp">
                        <h4>Penumpang per Stasiun</h4>
                        <table className="nataru-table">
                          <thead>
                            <tr>
                              <th>Stasiun</th>
                              <th className="r">Penumpang</th>
                              <th className="r">Kontribusi</th>
                            </tr>
                          </thead>
                          <tbody>
                            {stations.map((st) => {
                              const v = a[st.id] ?? a[st.name];
                              return (
                                <tr key={st.id}>
                                  <td>{st.name}</td>
                                  <td className="r">
                                    <b>{v == null ? '–' : N(v)}</b>
                                  </td>
                                  <td className="r">
                                    {v && tp ? (
                                      <>
                                        <span className="lf-track">
                                          <span
                                            className="lf-fill"
                                            style={{
                                              width: `${Math.min(
                                                (v / tp) * 100,
                                                100
                                              )}%`,
                                              background: 'var(--blue)'
                                            }}
                                          />
                                        </span>
                                        {((v / tp) * 100).toFixed(1)}%
                                      </>
                                    ) : (
                                      '–'
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="dp">
                        <h4>Perjalanan KA</h4>
                        <div className="kv">
                          Sarana operasi<b>{t?.sa ?? '–'} trainset</b>
                        </div>
                        <div className="kv">
                          Perjalanan reguler<b>{t?.rg ?? '–'}</b>
                        </div>
                        <div className="kv">
                          Perjalanan tambahan<b>{t?.tb ?? '–'}</b>
                        </div>
                        <div className="kv">
                          Total perjalanan<b>{T || '–'}</b>
                        </div>
                        <div className="kv">
                          KA berangkat tepat
                          <b>
                            {t?.bt ?? '–'} ({pc(t?.bt || 0)})
                          </b>
                        </div>
                        <div className="kv">
                          KA datang tepat
                          <b>
                            {t?.dt ?? '–'} ({pc(t?.dt || 0)})
                          </b>
                        </div>
                      </div>
                    </div>

                    <h4>Gangguan Perjalanan ({g.length})</h4>
                    {g.length ? (
                      g.map((inc) => (
                        <div className="gc" key={inc.id}>
                          <span className="tg">{inc.classification}</span>
                          <b>{inc.location}</b> · {inc.time || '-'}
                          {inc.trainNo ? ` · ${inc.trainNo}` : ''}
                          <br />
                          {inc.description}
                          {inc.followUp && (
                            <>
                              <br />
                              <small>Tindak lanjut: {inc.followUp}</small>
                            </>
                          )}
                        </div>
                      ))
                    ) : (
                      <small style={{ color: 'var(--mut)' }}>
                        Tidak ada gangguan tercatat.
                      </small>
                    )}

                    <div className="flex gap-2 mt-4 justify-end">
                      {canEdit && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => openEditOrNew('edit', k)}
                        >
                          <span className="mi">edit</span>Edit
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn sec"
                        onClick={() => setModal({ type: 'closed' })}
                      >
                        Tutup
                      </button>
                    </div>
                  </>
                );
              })()}

            {(modal.type === 'edit' || modal.type === 'new') && (
              <>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 style={{ margin: 0 }}>
                    {isHistoricalSeason ? 'Edit Data Historis' : `${modal.type === 'new' ? 'Tambah' : 'Edit'} Data Harian`}
                  </h2>
                  <button
                    type="button"
                    className="ib"
                    style={{ marginLeft: 0 }}
                    title="Tutup"
                    onClick={() => setModal({ type: 'closed' })}
                  >
                    <span className="mi">close</span>
                  </button>
                </div>

                {modal.type === 'new' ? (
                  <div className="mb-3 max-w-[240px]">
                    <label className="field-label">Tanggal</label>
                    <input
                      type="date"
                      className="nataru-input"
                      value={formDate}
                      onChange={(e) => setFormDate(e.target.value)}
                    />
                  </div>
                ) : (
                  (() => {
                    const dt = new Date(`${modal.dateKey}T00:00`);
                    return (
                      <div className="date-badge mb-3">
                        <span className="mi">event</span>
                        {HF[dt.getDay()]}, {dt.getDate()} {MF[dt.getMonth()]}{' '}
                        {dt.getFullYear()}
                      </div>
                    );
                  })()
                )}

                {isHistoricalSeason && (
                  <>
                    <p className="text-sm text-[#526b8c]">Ubah nilai historis yang diimpor. Rincian penumpang per stasiun, ketepatan perjalanan, dan gangguan di bawah bersifat opsional (kosong) dan dapat dilengkapi kapan saja.</p>
                    <div className="g">
                      <div>
                        <label>Total penumpang</label>
                        <input type="number" min="0" step="1" className="nataru-input" value={historyPassengerInput} onChange={(e) => setHistoryPassengerInput(e.target.value)} placeholder="Kosong jika tidak tersedia" />
                      </div>
                      <div>
                        <label>Total perjalanan</label>
                        <input type="number" min="0" step="1" className="nataru-input" value={historyTripsInput} onChange={(e) => setHistoryTripsInput(e.target.value)} />
                      </div>
                      <div>
                        <label>Kapasitas tempat duduk</label>
                        <input type="number" min="0" step="1" className="nataru-input" value={historyCapacityInput} onChange={(e) => setHistoryCapacityInput(e.target.value)} />
                      </div>
                    </div>
                  </>
                )}
                <>
                <h4>Penumpang per stasiun</h4>
                <div className="g">
                  {stations.map((st) => (
                    <div key={st.id}>
                      <label>{st.name}</label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        placeholder="0"
                        className="nataru-input"
                        value={formPassengers[st.id] ?? ''}
                        onChange={(e) =>
                          setFormPassengers((prev) => ({
                            ...prev,
                            [st.id]: e.target.value
                          }))
                        }
                      />
                    </div>
                  ))}
                </div>

                <h4>Perjalanan KA</h4>
                <div className="g">
                  {[
                    ['sa', 'Sarana operasi'],
                    ['rg', 'Reguler'],
                    ['tb', 'Tambahan'],
                    ['bt', 'Berangkat tepat'],
                    ['dt', 'Datang tepat']
                  ].map(([code, label]) => (
                    <div key={code}>
                      <label>{label}</label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        placeholder="0"
                        className="nataru-input"
                        value={formTrip[code] ?? ''}
                        onChange={(e) =>
                          setFormTrip((prev) => ({
                            ...prev,
                            [code]: e.target.value
                          }))
                        }
                      />
                    </div>
                  ))}
                </div>

                {modal.type === 'edit' && (
                  <>
                    <h4>Gangguan</h4>
                    <div>
                      {(() => {
                        const list = incidents.filter(
                          (x) => x.date === modal.dateKey
                        );
                        if (!list.length) {
                          return (
                            <small style={{ color: 'var(--mut)' }}>
                              Tidak ada gangguan.
                            </small>
                          );
                        }
                        return list.map((x) => (
                          <div className="nataru-row" key={x.id}>
                            <span>
                              <b>{x.classification}</b> · {x.time || '-'} ·{' '}
                              {x.location}
                              {x.trainNo ? ` · ${x.trainNo}` : ''}
                              <br />
                              <small>
                                {x.description}
                                {x.followUp ? ` → ${x.followUp}` : ''}
                              </small>
                            </span>
                            <button
                              type="button"
                              className="btn s"
                              onClick={async () => {
                                await removeIncident(x.id);
                                onToast('Gangguan dihapus');
                              }}
                            >
                              <span className="mi">delete</span>
                            </button>
                          </div>
                        ));
                      })()}
                    </div>

                    <div className="g mt-2">
                      <div>
                        <label>Klasifikasi</label>
                        <select
                          className="nataru-select"
                          value={incClass}
                          onChange={(e) => setIncClass(e.target.value)}
                        >
                          <option value="" disabled hidden>-</option>
                          {classifications.map((c) => (
                            <option key={c.id} value={c.name}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label>Jam</label>
                        <input
                          type="time"
                          className="nataru-input"
                          value={incTime}
                          onChange={(e) => setIncTime(e.target.value)}
                        />
                      </div>
                      <div>
                        <label>Lokasi</label>
                        <select
                          className="nataru-select"
                          value={incLoc}
                          onChange={(e) => setIncLoc(e.target.value)}
                        >
                          <option value="" disabled hidden>-</option>
                          {stations.map((s) => (
                            <option key={s.id} value={s.name}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label>KA</label>
                        <input
                          type="text"
                          className="nataru-input"
                          placeholder="mis. KA 125"
                          value={incTrain}
                          onChange={(e) => setIncTrain(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="mt-3">
                      <label className="field-label">Uraian Gangguan</label>
                      <textarea
                        rows={2}
                        className="nataru-textarea"
                        placeholder="Tuliskan uraian gangguan..."
                        value={incDesc}
                        onChange={(e) => setIncDesc(e.target.value)}
                      />
                    </div>
                    <button
                      type="button"
                      className="btn mt-2"
                      disabled={saving}
                      onClick={() => handleAddModalIncident(modal.dateKey)}
                    >
                      <span className="mi">add_circle</span>Tambah gangguan
                    </button>
                  </>
                )}
                </>

                <div className="flex gap-2 mt-4 justify-end">
                  <button
                    type="button"
                    className="btn"
                    disabled={saving}
                    onClick={handleSaveModal}
                  >
                    <span className="mi">save</span>
                    {saving ? 'Menyimpan...' : 'Simpan'}
                  </button>
                  <button
                    type="button"
                    className="btn sec"
                    onClick={() => setModal({ type: 'closed' })}
                  >
                    Batal
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {importPreview && (
        <div className="md" onClick={(event) => {
          if (event.target === event.currentTarget && !importing) setImportPreview(null);
        }}>
          <div className="mb" style={{ maxWidth: 720 }}>
            <h2>Pratinjau Impor Historis</h2>
            <p className="text-sm text-[#526b8c]">
              File Excel menjadi sumber untuk tahun yang tercantum. Nilai penumpang, perjalanan, dan kapasitas pada tahun tersebut akan menggantikan data lama; prediksi tetap dipertahankan. Nataru memakai 32 hari (H-20–H+10), sedangkan Lebaran memakai 34 hari sesuai urutan baris pada sumbu historis.
            </p>
            <div className="overflow-auto rounded-xl border border-[#dce8f8]">
              <table className="w-full text-sm">
                <thead><tr><th className="p-2 text-left">Posko / tahun</th><th className="p-2 text-left">File</th><th className="p-2 text-right">Pnp terisi</th><th className="p-2 text-right">Total KA</th><th className="p-2 text-right">Total kapasitas</th></tr></thead>
                <tbody>
                  {importPreview.map((item) => (
                    <tr key={item.id} style={{ borderTop: '1px solid var(--line)' }}>
                      <td className="p-2">{item.mode === 'nataru' ? 'Nataru' : 'Lebaran'} {item.year}</td>
                      <td className="p-2">{item.sourceFile}</td>
                      <td className="p-2 text-right">{item.passengerValues}/{item.p.length}{item.missingPassengers ? ` · ${item.missingPassengers} kosong` : ''}</td>
                      <td className="p-2 text-right">{N(item.k.reduce((sum, value) => sum + value, 0))}</td>
                      <td className="p-2 text-right">{N(item.capacity.reduce((sum, value) => sum + value, 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-2 mt-4 justify-end">
              <button type="button" className="btn sec" disabled={importing} onClick={() => setImportPreview(null)}>Batal</button>
              <button type="button" className="btn" disabled={importing} onClick={() => void handleSaveHistoricalImport()}>
                <span className="mi">save</span>{importing ? 'Menyimpan…' : `Impor ${importPreview.length} Tahun`}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
