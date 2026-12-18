import { DailyRecord, HistoryMap, MainSettings, PlanMap, PoskoConfig } from '../types';

export const DEFAULT_STATIONS = [
  'Sta Bandara',
  'Sta Asrama Haji',
  'Sta Punti Kayu',
  'Sta RSUD',
  'Sta Garuda Dempo',
  'Sta Demang',
  'Sta Bumi Sriwijaya',
  'Sta Dishub',
  'Sta Cinde',
  'Sta Ampera',
  'Sta Polresta',
  'Sta Jakabaring',
  'Sta DJKA'
].map((name, i) => ({
  id: `st_${i + 1}`,
  name,
  order: i + 1
}));

export const DEFAULT_CLASSIFICATIONS = [
  'Sarana',
  'Prasarana',
  'Persinyalan',
  'Kelistrikan',
  'Operasional',
  'Keamanan',
  'Cuaca/Bencana',
  'Sistem Informasi',
  'Lain-lain'
].map((name, i) => ({
  id: `kl_${i + 1}`,
  name,
  order: i + 1
}));

export const DEFAULT_SETTINGS: MainSettings = {
  growthPct: 3,
  seatsPerTrain: 332,
  decPrePosko: 0,
  dummySeeded: false,
  poskoMode: 'nataru',
  poskoTitle: '',
  customStartDate: `${new Date().getFullYear()}-12-11`,
  customDays: 32,
  period1Label: 'Periode Pra Nataru',
  period2Label: 'Periode Nataru',
  period3Label: 'Periode Pasca Nataru',
  period1Days: 7,
  period2Days: 18
};

export const LOAD_FACTOR_SEATS_PER_TRAIN = 332;

export const DEC_PRE_POSKO_HISTORY: Record<number, number> = {
  2025: 122349
};

export const DEC_10_REF_HISTORY: Record<number, number> = {
  2025: 12050
};

export const HR = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
export const HF = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
export const BL = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const MF = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

export const N = (v: number | null | undefined): string =>
  v == null || Number.isNaN(v) ? '–' : Math.round(v).toLocaleString('id-ID');

export const seasonDate = (y: number, d: number): Date => new Date(y, 11, 11 + d);

export const dateKey = (x: Date): string =>
  `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;

/** Start offset from the saved H-17 anchor for a Lebaran display window. */
export function getLebaranStartOffset(totalDays: number): number {
  const days = Math.min(45, Math.max(7, Math.round(Number(totalDays) || 22)));
  // The 22-day DJKA view starts at H-10. Longer custom windows extend back
  // from H+17; the workbook's 34-day chart therefore starts at H-15.
  return days <= 22 ? 7 : Math.max(0, 36 - days);
}

export function getLebaranStartLabel(totalDays: number): string {
  return `H-${17 - getLebaranStartOffset(totalDays)}`;
}

export const dm = (y: number, d: number): string => {
  const x = seasonDate(y, d);
  return `${x.getDate()} ${BL[x.getMonth()]}`;
};

export const hl = (i: number): string =>
  i < 20 ? `H-${20 - i}` : i === 20 ? 'H1' : i === 21 ? 'H2' : `H+${i - 21}`;

export const sumPassengers = (p?: Record<string, number>): number =>
  Object.values(p || {}).reduce((a, b) => a + (Number(b) || 0), 0);

export interface SeriesResult {
  p: (number | null)[];
  k: number[];
  rg: number[];
  tb: number[];
  capacity: number[];
}

export function getHistorySeason(
  key: string,
  history: HistoryMap
): HistoryMap[string] | undefined {
  return history[key];
}

export interface NataruSeriesSpec {
  customStartDate?: string;
  totalDays?: number;
}

function calendarDayDiff(a: Date, b: Date): number {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcA - utcB) / 864e5);
}

export function isLegacyNataruFallback(settings?: Partial<MainSettings>): boolean {
  if (!settings) return true;
  const start = (settings.customStartDate || '').trim();
  const p1Label = (settings.period1Label || '').trim();
  return (
    !start ||
    (start === '2027-03-21' && (!p1Label || p1Label === 'Periode Arus Mudik'))
  );
}

export function resolveNataruStartDate(
  mainYear: number,
  settings?: Partial<MainSettings>
): Date {
  if (!settings || isLegacyNataruFallback(settings)) {
    return seasonDate(mainYear, 0);
  }
  const parsed = parseLocalDate(
    settings.customStartDate || '',
    seasonDate(mainYear, 0)
  );
  const m = parsed.getMonth();
  const day = parsed.getDate();
  const yr = m >= 6 ? mainYear : mainYear + 1;
  return new Date(yr, m, day);
}

export function buildSeries(
  y: number,
  history: HistoryMap,
  dailyMap: Record<string, DailyRecord>,
  nataruSpec?: Partial<MainSettings>,
  preferHistorical = false
): SeriesResult {
  const mode = nataruSpec?.poskoMode || 'nataru';
  const p: (number | null)[] = [];
  const k: number[] = [];
  const rg: number[] = [];
  const tb: number[] = [];
  const capacity: number[] = [];

  if (mode === 'lebaran') {
    const totalDays = Math.min(45, Math.max(7, Math.round(Number(nataruSpec?.customDays) || 22)));
    const histKey = `lebaran_${y}`;
    const histY = getHistorySeason(histKey, history);
    const lebDate = resolveLebaranStartDate(y, nataruSpec || {});
    // A history array with exactly the selected duration is already aligned to
    // the displayed range (for example the Excel 34-day H-15…H+17 sheet).
    // Longer legacy arrays retain their H-17-based offset convention.
    const histOffset = histY?.p?.length === totalDays ? 0 : getLebaranStartOffset(totalDays);
    for (let d = 0; d < totalDays; d++) {
      // Actual input uses the configured calendar date. The H-17 offset only
      // applies to legacy arrays that were stored on an H-17-based axis.
      // Infographics may be explicitly sourced from the imported workbook,
      // including when the selected year also has operational daily records.
      if (lebDate.configured && !(preferHistorical && histY?.p)) {
        const actualDate = new Date(lebDate.date.getFullYear(), lebDate.date.getMonth(), lebDate.date.getDate() + d);
        const actual = dailyMap[dateKey(actualDate)];
        if (actual) {
          const pax = sumPassengers(actual.passengers);
          p.push(pax > 0 ? pax : null);
          const rgVal = Number(actual.trip?.rg) || 0;
          const tbVal = Number(actual.trip?.tb) || 0;
          const totalTrip = Number(actual.trip?.total) || rgVal + tbVal;
          k.push(totalTrip);
          rg.push(rgVal || Math.max(0, totalTrip - tbVal));
          tb.push(tbVal);
          capacity.push(totalTrip * (nataruSpec?.seatsPerTrain || 332));
          continue;
        }
      }
      if (histY?.p) {
        const hi = d + histOffset;
        if (hi >= 0 && hi < histY.p.length) {
          const kv = histY.k[hi] ?? 0;
          p.push(histY.p[hi] ?? null);
          k.push(kv);
          rg.push(histY.rg?.[hi] ?? kv);
          tb.push(histY.tb?.[hi] ?? 0);
          capacity.push(
            histY.capacity?.[hi] ?? kv * (histY.seatsPerTrain || nataruSpec?.seatsPerTrain || 332)
          );
        } else {
          p.push(null);
          k.push(0);
          rg.push(0);
          tb.push(0);
          capacity.push(0);
        }
      } else {
        p.push(null);
        k.push(0);
        rg.push(0);
        tb.push(0);
        capacity.push(0);
      }
    }
    return { p, k, rg, tb, capacity };
  }

  if (mode === 'custom') {
    const totalDays = Math.min(45, Math.max(7, Math.round(Number(nataruSpec?.customDays) || 14)));
    const parsed = parseLocalDate(nataruSpec?.customStartDate || '', new Date(y, 5, 15));
    const yearStartDt = new Date(y, parsed.getMonth(), parsed.getDate());
    return buildCustomRangeSeries(yearStartDt, totalDays, dailyMap, nataruSpec?.seatsPerTrain);
  }

  const histY = getHistorySeason(String(y), history);
  const useCustom = nataruSpec && !isLegacyNataruFallback(nataruSpec);
  const totalDays = useCustom
    ? Math.min(45, Math.max(7, Math.round(Number(nataruSpec?.customDays) || 32)))
    : 32;
  const startDt = resolveNataruStartDate(y, nataruSpec);
  const baseDec11 = seasonDate(y, 0);

  for (let d = 0; d < totalDays; d++) {
    const dt = new Date(
      startDt.getFullYear(),
      startDt.getMonth(),
      startDt.getDate() + d
    );
    const histIdx = calendarDayDiff(dt, baseDec11);

    if (histY?.p) {
      if (histIdx >= 0 && histIdx < histY.p.length) {
        const kv = histY.k[histIdx] ?? 0;
        p.push(histY.p[histIdx] ?? null);
        k.push(kv);
        rg.push(histY.rg?.[histIdx] ?? kv);
        tb.push(histY.tb?.[histIdx] ?? 0);
        capacity.push(
          histY.capacity?.[histIdx] ?? kv * (histY.seatsPerTrain || nataruSpec?.seatsPerTrain || 332)
        );
      } else {
        p.push(null);
        k.push(0);
        rg.push(0);
        tb.push(0);
        capacity.push(0);
      }
    } else {
      const kk = dateKey(dt);
      const rec = dailyMap[kk];
      const pax = rec ? sumPassengers(rec.passengers) : 0;
      p.push(rec && pax > 0 ? pax : null);
      const rgVal = rec?.trip?.rg || 0;
      const tbVal = rec?.trip?.tb || 0;
      const totalTrip = rec?.trip ? rec.trip.total || rgVal + tbVal : 0;
      if (totalTrip > 0) {
        k.push(totalTrip);
        capacity.push(totalTrip * (nataruSpec?.seatsPerTrain || 332));
        if (rgVal > 0 || tbVal > 0) {
          rg.push(rgVal);
          tb.push(tbVal);
        } else {
          rg.push(totalTrip);
          tb.push(0);
        }
      } else {
        k.push(0);
        rg.push(0);
        tb.push(0);
        capacity.push(0);
      }
    }
  }
  return { p, k, rg, tb, capacity };
}

export function buildPrediction(
  y: number,
  history: HistoryMap,
  dailyMap: Record<string, DailyRecord>,
  growthPct: number,
  nataruSpec?: Partial<MainSettings>,
  plans: PlanMap = {},
  preferHistorical = false
): (number | null)[] {
  const mode = nataruSpec?.poskoMode || 'nataru';
  const f = 1 + growthPct / 100;

  // Read any configured prediction series from Firestore for the selected season.
  const histKey = mode === 'lebaran' ? `lebaran_${y}` : String(y);
  const customPred =
    plans[`${mode === 'nataru' ? 'nataru' : 'lebaran'}_${y}`]?.pred ??
    getHistorySeason(histKey, history)?.pred;
  if (customPred && customPred.length > 0) {
    const totalDays = Math.min(45, Math.max(7, Math.round(Number(nataruSpec?.customDays) || (mode === 'nataru' ? 32 : 22))));
    const offset = mode === 'lebaran' && customPred.length >= 35 && totalDays < 35 ? 7 : 0;
    return customPred.slice(offset, offset + totalDays).map((v) => (v != null ? v : null));
  }

  if (mode === 'lebaran') {
    const a = buildSeries(y - 1, history, dailyMap, nataruSpec, preferHistorical).p;
    if (nataruSpec?.dayOfWeekAlign) {
      // Shift index to align day-of-week (e.g. Hijri shifts ~11 days, ~1-2 weekdays)
      return a.map((_, d) => {
        const ref = a[d] ?? null;
        return ref != null ? ref * f : null;
      });
    }
    return a.map((v) => (v != null ? v * f : null));
  }

  if (mode === 'custom') {
    const a = buildSeries(y - 1, history, dailyMap, nataruSpec, preferHistorical).p;
    return a.map((v) => (v != null ? v * f : null));
  }

  const a = buildSeries(y - 1, history, dailyMap, nataruSpec, preferHistorical).p;
  const b = buildSeries(y - 2, history, dailyMap, nataruSpec, preferHistorical).p;
  return a.map((_, d) => {
    const vals = [a[d], b[d]].filter((x): x is number => x != null);
    return vals.length ? (vals.reduce((s, x) => s + x, 0) / vals.length) * f : null;
  });
}

export function buildNormalBaseline(
  mainYear: number,
  posko: ResolvedPoskoConfig,
  mainSeriesP: (number | null)[],
  history: HistoryMap,
  dailyMap: Record<string, DailyRecord>
): RangeStat | null {
  if (posko.mode === 'nataru') {
    return rangeStats(mainSeriesP, posko.period1.a, posko.period1.b);
  }
  if (posko.mode === 'lebaran') {
    if (!posko.dateConfigured && !history[`lebaran_${mainYear}`]?.p) return null;
    const vals: (number | null)[] = [];
    const histKey = `lebaran_${mainYear}`;
    const histY = history[histKey];
    if (histY?.p) {
      const h1Index = posko.h1Date
        ? calendarDayDiff(posko.h1Date, posko.startDate)
        : 17 - getLebaranStartOffset(posko.totalDays);
      const hasDisplayedRangeArray = histY.p.length === posko.totalDays;
      for (let hOffset = -17; hOffset <= -11; hOffset++) {
        const displayIndex = h1Index + hOffset;
        if (hasDisplayedRangeArray && displayIndex >= 0 && displayIndex < posko.totalDays) {
          vals.push(histY.p[displayIndex] ?? null);
          continue;
        }
        if (!hasDisplayedRangeArray) {
          vals.push(histY.p[hOffset + 17] ?? null);
          continue;
        }
        const dt = new Date(posko.h1Date || posko.startDate);
        dt.setDate(dt.getDate() + hOffset);
        const rec = dailyMap[dateKey(dt)];
        const pax = rec ? sumPassengers(rec.passengers) : 0;
        vals.push(rec && pax > 0 ? pax : null);
      }
    } else {
      const anchorOffset = getLebaranStartOffset(posko.totalDays);
      const anchorDate = new Date(
        posko.startDate.getFullYear(),
        posko.startDate.getMonth(),
        posko.startDate.getDate() - anchorOffset
      );
      for (let i = 0; i < 7; i++) {
        const dt = new Date(
          anchorDate.getFullYear(),
          anchorDate.getMonth(),
          anchorDate.getDate() + i
        );
        const rec = dailyMap[dateKey(dt)];
        const pax = rec ? sumPassengers(rec.passengers) : 0;
        vals.push(rec && pax > 0 ? pax : null);
      }
    }
    return rangeStats(vals, 0, vals.length - 1);
  }
  const normalDays = Math.max(0, posko.normalDays || 0);
  if (normalDays > 0) {
    const vals: (number | null)[] = [];
    for (let i = normalDays; i >= 1; i--) {
      const dt = new Date(
        posko.startDate.getFullYear(),
        posko.startDate.getMonth(),
        posko.startDate.getDate() - i
      );
      const rec = dailyMap[dateKey(dt)];
      const pax = rec ? sumPassengers(rec.passengers) : 0;
      vals.push(rec && pax > 0 ? pax : null);
    }
    return rangeStats(vals, 0, vals.length - 1);
  }
  return rangeStats(mainSeriesP, posko.period1.a, posko.period1.b);
}

export interface RangeStat {
  pk: number;
  pi: number;
  sum: number;
  n: number;
  avg: number;
}

export function rangeStats(s: (number | null)[], a: number, b: number): RangeStat | null {
  const v: [number, number][] = [];
  for (let i = a; i <= b; i++) {
    if (s[i] != null) v.push([i, s[i] as number]);
  }
  if (!v.length) return null;
  const pk = v.reduce((m, x) => (x[1] > m[1] ? x : m));
  const sum = v.reduce((acc, x) => acc + x[1], 0);
  return {
    pk: pk[1],
    pi: pk[0],
    sum,
    n: v.length,
    avg: sum / v.length
  };
}

export function pairStats(
  s: (number | null)[],
  r: (number | null)[],
  a: number,
  b: number
): { sum: number; avg: number } | null {
  let t = 0;
  let n = 0;
  for (let i = a; i <= b; i++) {
    if (s[i] != null && r[i] != null) {
      t += r[i] as number;
      n++;
    }
  }
  return n ? { sum: t, avg: t / n } : null;
}

export function catmullRomPath(pts: ([number, number] | null)[]): string {
  let d = '';
  let run: [number, number][] = [];
  const clampY = (yVal: number, yA: number, yB: number) =>
    Math.min(Math.max(yVal, Math.min(yA, yB)), Math.max(yA, yB));
  const flush = () => {
    if (run.length > 1) {
      d += `M${run[0][0]},${run[0][1]}`;
      for (let i = 0; i < run.length - 1; i++) {
        const p0 = run[i - 1] || run[i];
        const p1 = run[i];
        const p2 = run[i + 1];
        const p3 = run[i + 2] || p2;
        const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
        const cp1y = clampY(p1[1] + (p2[1] - p0[1]) / 6, p1[1], p2[1]);
        const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
        const cp2y = clampY(p2[1] - (p3[1] - p1[1]) / 6, p1[1], p2[1]);
        d += `C${cp1x},${cp1y} ${cp2x},${cp2y} ${p2[0]},${p2[1]}`;
      }
    }
    run = [];
  };
  pts.forEach((p) => (p ? run.push(p) : flush()));
  flush();
  return d;
}

export interface DailyAnalysisRow {
  d: number;
  pax: number | null;
  cumPosko: number | null;
  cumMonth: number | null;
  pctPrevDay: number | null;
  pctCompYear: number | null;
}

export function getEffectiveDecPrePosko(
  year: number,
  settingsDecPrePosko = 0,
  hasHistYear = true
): number {
  if (year <= 2025) {
    return hasHistYear ? DEC_PRE_POSKO_HISTORY[year] ?? 0 : 0;
  }
  return Math.max(0, Math.round(settingsDecPrePosko || 0));
}

export function buildDailyAnalysis(
  year: number,
  series: (number | null)[],
  compSeries: (number | null)[],
  decPrePosko: number,
  dayDateFn?: (d: number) => Date,
  totalDays?: number,
  hasHistYear = true
): DailyAnalysisRow[] {
  let runPosko = 0;
  let runMonth = decPrePosko;
  let prevMonth: number | null = null;
  const days = totalDays ?? series.length;
  const getDt = dayDateFn || ((d: number) => seasonDate(year, d));

  return Array.from({ length: days }, (_, d) => {
    const pax = series[d] ?? null;
    const dt = getDt(d);
    const curMonth = dt.getMonth();
    if (prevMonth !== null && curMonth !== prevMonth) {
      runMonth = 0;
    }
    prevMonth = curMonth;
    let cumPosko: number | null = null;
    let cumMonth: number | null = null;

    if (pax != null) {
      runPosko += pax;
      cumPosko = runPosko;
      runMonth += pax;
      cumMonth = runMonth;
    }

    let pctPrevDay: number | null = null;
    if (pax != null) {
      if (d === 0 && dt.getMonth() === 11 && dt.getDate() === 11 && hasHistYear) {
        const dec10 = DEC_10_REF_HISTORY[year];
        if (dec10 && dec10 > 0) {
          pctPrevDay = ((pax - dec10) / dec10) * 100;
        }
      } else if (d > 0) {
        const prev = series[d - 1];
        if (prev != null && prev > 0) {
          pctPrevDay = ((pax - prev) / prev) * 100;
        }
      }
    }

    const comp = compSeries[d];
    const pctCompYear =
      pax != null && comp != null && comp > 0
        ? ((pax - comp) / comp) * 100
        : null;

    return {
      d,
      pax,
      cumPosko,
      cumMonth,
      pctPrevDay,
      pctCompYear
    };
  });
}

export interface PeriodSummarySet {
  praNataru: RangeStat | null;
  nataru: RangeStat | null;
  pascaNataru: RangeStat | null;
  totalPosko: RangeStat | null;
  decTotal: number | null;
  janTotal: number | null;
}

export function buildPeriodSummaries(
  series: (number | null)[],
  decPrePosko: number,
  posko?: ResolvedPoskoConfig
): PeriodSummarySet {
  const totalDays = posko ? posko.totalDays : series.length;
  const p1 = posko?.period1 || { a: 0, b: 6 };
  const p2 = posko?.period2 || { a: 7, b: 24 };
  const p3 = posko ? posko.period3 : { a: 25, b: 31 };

  const praNataru = rangeStats(series, p1.a, p1.b);
  const nataru = rangeStats(series, p2.a, p2.b);
  const pascaNataru = p3 ? rangeStats(series, p3.a, p3.b) : null;
  const totalPosko = rangeStats(series, 0, totalDays - 1);

  let decSum = 0;
  let decHas = false;
  let janSum = 0;
  let janHas = false;

  for (let d = 0; d < totalDays; d++) {
    const val = series[d];
    if (val == null) continue;
    if (posko) {
      const m = posko.dayDate(d).getMonth();
      if (m === 11) {
        decSum += val;
        decHas = true;
      } else if (m === 0) {
        janSum += val;
        janHas = true;
      }
    } else {
      if (d <= 20) {
        decSum += val;
        decHas = true;
      } else {
        janSum += val;
        janHas = true;
      }
    }
  }

  return {
    praNataru,
    nataru,
    pascaNataru,
    totalPosko,
    decTotal: decHas ? decSum + decPrePosko : decPrePosko > 0 ? decPrePosko : null,
    janTotal: janHas ? janSum : null
  };
}

export interface PoskoPeriodDef {
  title: string;
  a: number;
  b: number;
  color: string;
}

export interface ResolvedPoskoConfig {
  mode: 'nataru' | 'lebaran' | 'custom';
  title: string;
  shortName: string;
  totalDays: number;
  startDate: Date;
  endDate: Date;
  h1Date?: Date;
  dateConfigured: boolean;
  period1: PoskoPeriodDef;
  period2: PoskoPeriodDef;
  period3: PoskoPeriodDef | null;
  normalDays: number;
  normalLabel: string;
  dayDate: (d: number) => Date;
  dayShort: (d: number) => string;
  dayHLabel: (d: number) => string;
  hasHistoricalComparison: boolean;
}

/** Convert a saved, year-specific config into the date/phase model used by views. */
export function resolveStoredPoskoConfig(config: PoskoConfig): ResolvedPoskoConfig {
  const totalDays = Math.round(Number(config.durationDays));
  const phaseDays = [config.phase1Days, config.phase2Days, config.phase3Days].map((n) => Math.max(0, Math.round(Number(n) || 0)));
  if (totalDays < 7 || totalDays > 45 || phaseDays.reduce((sum, days) => sum + days, 0) !== totalDays) {
    throw new Error('Konfigurasi posko tidak valid: durasi fase harus sama dengan durasi posko.');
  }
  const startDate = parseLocalDate(config.startDate, new Date(NaN));
  if (Number.isNaN(startDate.getTime()) || dateKey(startDate) !== config.startDate) {
    throw new Error('Konfigurasi posko tidak valid: tanggal mulai harus berformat YYYY-MM-DD.');
  }
  const h1Date = config.type === 'nataru'
    ? new Date(config.year, 11, 31)
    : config.anchorDate
      ? parseLocalDate(config.anchorDate, new Date(NaN))
      : undefined;
  if (config.type === 'lebaran' && (!h1Date || Number.isNaN(h1Date.getTime()) || dateKey(h1Date) !== config.anchorDate)) {
    throw new Error('Tanggal Hari H Lebaran harus diatur.');
  }
  if (h1Date && calendarDayDiff(h1Date, startDate) < 0) throw new Error('Tanggal H1 tidak boleh sebelum tanggal mulai posko.');
  if (h1Date && calendarDayDiff(h1Date, startDate) >= totalDays) throw new Error('Tanggal H1 harus berada di dalam rentang posko.');
  const dayDate = (index: number) => new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + index);
  const endDate = dayDate(totalDays - 1);
  if (dateKey(endDate) !== config.endDate) throw new Error('Tanggal akhir tidak sesuai dengan durasi posko.');
  const phase1Days = phaseDays[0];
  const phase2Days = phaseDays[1];
  const phase3Days = phaseDays[2];
  const phase1Label = config.phase1Label.trim() || 'Periode 1';
  const phase2Label = config.phase2Label.trim() || 'Periode 2';
  const phase3Label = config.phase3Label.trim() || 'Periode 3';
  const titleText = config.title.trim() || `${config.type === 'nataru' ? 'Nataru' : config.type === 'lebaran' ? 'Lebaran' : 'Posko Reguler'} ${config.year}`;
  const mode = config.type === 'regular' ? 'custom' : config.type;
  const labelAt = (index: number) => {
    if (!h1Date) return `Hari ${index + 1}`;
    const h1Index = calendarDayDiff(h1Date, startDate);
    if (index < h1Index) return `H-${h1Index - index}`;
    if (index === h1Index) return 'H1';
    if (index === h1Index + 1) return 'H2';
    return `H+${index - h1Index - 1}`;
  };
  let phaseStart = 0;
  const phases = phaseDays.map((days, index) => {
    const phase = { days, start: phaseStart, label: [phase1Label, phase2Label, phase3Label][index] };
    phaseStart += days;
    return phase;
  });
  const phaseOne = phases[0];
  const phaseTwo = phases[1];
  const phaseThree = phases[2];
  return {
    mode,
    title: `Infografis ${titleText}`,
    shortName: titleText,
    totalDays,
    startDate,
    endDate,
    ...(h1Date ? { h1Date } : {}),
    dateConfigured: true,
    period1: { title: phaseOne.label, a: phaseOne.start, b: phaseOne.start + phaseOne.days - 1, color: '#38a3f5' },
    period2: { title: phaseTwo.label, a: phaseTwo.start, b: phaseTwo.start + phaseTwo.days - 1, color: '#1d6fe0' },
    period3: phaseThree.days > 0
      ? { title: phaseThree.label, a: phaseThree.start, b: phaseThree.start + phaseThree.days - 1, color: '#0b5fd0' }
      : null,
    normalDays: mode === 'lebaran' ? 7 : 0,
    normalLabel: mode === 'lebaran' ? 'H-17 s.d. H-11' : phase1Label,
    dayDate,
    dayShort: (index) => {
      const date = dayDate(index);
      return `${date.getDate()} ${BL[date.getMonth()]}`;
    },
    dayHLabel: labelAt,
    hasHistoricalComparison: mode !== 'custom'
  };
}

export function settingsForPoskoConfig(config: PoskoConfig, base: MainSettings): MainSettings {
  const mode = config.type === 'regular' ? 'custom' : config.type;
  const idKey = `${config.type}_${config.year}`;
  return {
    ...base,
    poskoMode: mode,
    poskoTitle: config.title,
    customStartDate: config.startDate,
    customDays: config.durationDays,
    period1Label: config.phase1Label,
    period1Days: config.phase1Days,
    period2Label: config.phase2Label,
    period2Days: config.phase2Days,
    period3Label: config.phase3Label,
    ...(mode === 'lebaran'
      ? { periodRangeStartDates: { ...base.periodRangeStartDates, [idKey]: config.startDate } }
      : {})
  };
}

export function parseLocalDate(iso: string, fallback: Date): Date {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return fallback;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return Number.isNaN(dt.getTime()) ? fallback : dt;
}

function resolveLebaranStartDate(
  year: number,
  settings: Partial<MainSettings>
): { date: Date; configured: boolean } {
  const rangeStart = settings.periodRangeStartDates?.[`lebaran_${year}`] || '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(rangeStart)) {
    const date = parseLocalDate(rangeStart, new Date(year, 2, 11));
    if (date.getFullYear() === year) return { date, configured: true };
  }
  const iso = settings.periodStartDates?.[`lebaran_${year}`] || '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const legacyH17 = parseLocalDate(iso, new Date(year, 2, 11));
    if (legacyH17.getFullYear() === year) {
      const offset = getLebaranStartOffset(Number(settings.customDays) || 22);
      return { date: new Date(year, legacyH17.getMonth(), legacyH17.getDate() + offset), configured: true };
    }
  }
  return { date: new Date(year, 2, 11), configured: false };
}

export function resolvePoskoConfig(
  settings: MainSettings,
  mainYear: number
): ResolvedPoskoConfig {
  const mode = settings.poskoMode || 'nataru';
  if (mode === 'nataru') {
    const legacyFallback = isLegacyNataruFallback(settings);
    const totalDays = legacyFallback
      ? 32
      : Math.min(45, Math.max(7, Math.round(Number(settings.customDays) || 32)));
    const startDate = resolveNataruStartDate(mainYear, settings);
    const dayDate = (d: number) =>
      new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + d);
    const endDate = dayDate(totalDays - 1);

    const p1Len = legacyFallback
      ? Math.min(7, totalDays - 1)
      : Math.min(
          totalDays - 1,
          Math.max(1, Math.round(Number(settings.period1Days) || 7))
        );
    const remainingAfterP1 = totalDays - p1Len;
    const p2Len = legacyFallback
      ? Math.min(18, remainingAfterP1)
      : Math.min(
          remainingAfterP1,
          Math.max(1, Math.round(Number(settings.period2Days) || remainingAfterP1))
        );

    const p1End = p1Len - 1;
    const p2Start = p1Len;
    const p2End = Math.min(totalDays - 1, p2Start + p2Len - 1);
    const p3Start = p2End + 1;

    const p1Label = legacyFallback
      ? 'Periode Pra Nataru'
      : settings.period1Label?.trim() || 'Periode Pra Nataru';
    const p2Label = legacyFallback
      ? 'Periode Nataru'
      : settings.period2Label?.trim() || 'Periode Nataru';
    const p3Label = legacyFallback
      ? 'Periode Pasca Nataru'
      : settings.period3Label?.trim() || 'Periode Pasca Nataru';

    const customTitle = settings.poskoTitle?.trim();
    const cleanedTitle = customTitle
      ? customTitle.replace(/^infografis\s+/i, '')
      : '';
    const title = cleanedTitle
      ? `Infografis ${cleanedTitle}`
      : `Infografis Angkutan Natal ${mainYear} & Tahun Baru ${mainYear + 1}`;
    const shortName = cleanedTitle || `Nataru ${mainYear}/${mainYear + 1}`;

    const dec31 = new Date(mainYear, 11, 31);
    const h1Offset = calendarDayDiff(dec31, startDate);
    const hCenter = h1Offset >= 0 && h1Offset < totalDays ? h1Offset : p1End;

    return {
      mode: 'nataru',
      title,
      shortName,
      totalDays,
      startDate,
      endDate,
      dateConfigured: true,
      period1: {
        title: p1Label,
        a: 0,
        b: p1End,
        color: '#38a3f5'
      },
      period2: {
        title: p2Label,
        a: p2Start,
        b: p2End,
        color: '#1d6fe0'
      },
      period3:
        p3Start < totalDays
          ? {
              title: p3Label,
              a: p3Start,
              b: totalDays - 1,
              color: '#0b5fd0'
            }
          : null,
      normalDays: 0,
      normalLabel: p1Label,
      dayDate,
      dayShort: (d) => {
        const dt = dayDate(d);
        return `${dt.getDate()} ${BL[dt.getMonth()]}`;
      },
      dayHLabel: (d) => {
        if (d < hCenter) return `H-${hCenter - d}`;
        if (d === hCenter) return 'H1';
        if (d === hCenter + 1) return 'H2';
        return `H+${d - (hCenter + 1)}`;
      },
      hasHistoricalComparison: true
    };
  }

  const totalDays = Math.min(
    45,
    Math.max(7, Math.round(Number(settings.customDays) || (mode === 'lebaran' ? 22 : 14)))
  );
  const fallbackStart =
    mode === 'lebaran' ? new Date(mainYear, 2, 11) : new Date(mainYear, 5, 15);
  const lebaranStart = mode === 'lebaran'
    ? resolveLebaranStartDate(mainYear, settings)
    : undefined;
  const parsedStart = parseLocalDate(settings.customStartDate || '', fallbackStart);
  const startDate = lebaranStart
    ? lebaranStart.date
    : new Date(mainYear, parsedStart.getMonth(), parsedStart.getDate());
  const dayDate = (d: number) =>
    new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + d);
  const endDate = dayDate(totalDays - 1);

  const p1Len = Math.min(
    totalDays - 1,
    Math.max(1, Math.round(Number(settings.period1Days) || Math.floor(totalDays / 2)))
  );
  const remainingAfterP1 = totalDays - p1Len;
  const p2Len = Math.min(
    remainingAfterP1,
    Math.max(1, Math.round(Number(settings.period2Days) || remainingAfterP1))
  );

  const p1Label =
    settings.period1Label?.trim() ||
    (mode === 'lebaran' ? 'Periode Arus Mudik' : 'Periode Awal');
  const p2Label =
    settings.period2Label?.trim() ||
    (mode === 'lebaran' ? 'Periode Arus Balik' : 'Periode Utama');
  const p3Label =
    settings.period3Label?.trim() ||
    (mode === 'lebaran' ? 'Periode Pasca Lebaran' : 'Periode Akhir');

  const p1End = p1Len - 1;
  const p2Start = p1Len;
  const p2End = Math.min(totalDays - 1, p2Start + p2Len - 1);
  const p3Start = p2End + 1;

  const customTitle = settings.poskoTitle?.trim();
  const title =
    mode === 'lebaran'
      ? `Infografis ${customTitle || `Angkutan Lebaran ${startDate.getFullYear()}`}`
      : `Infografis ${customTitle || `Posko Angkutan KA ${startDate.getFullYear()}`}`;
  const shortName =
    mode === 'lebaran'
      ? customTitle || `Lebaran ${startDate.getFullYear()}`
      : customTitle || `Posko ${startDate.getFullYear()}`;
  const normalDays = mode === 'lebaran' ? 7 : Math.max(0, Math.round(Number(settings.normalDays) || 0));
  const normalLabel = mode === 'lebaran' ? 'H-17 s.d. H-11' : p1Label;
  const h1Index = 17 - getLebaranStartOffset(totalDays);
  const h1Date = mode === 'lebaran' && lebaranStart?.configured
    ? dayDate(h1Index)
    : undefined;

  return {
    mode,
    title,
    shortName,
    totalDays,
    startDate,
    endDate,
    ...(h1Date ? { h1Date } : {}),
    dateConfigured: lebaranStart?.configured ?? Boolean(settings.customStartDate),
    period1: {
      title: p1Label,
      a: 0,
      b: p1End,
      color: '#38a3f5'
    },
    period2: {
      title: p2Label,
      a: p2Start,
      b: p2End,
      color: '#1d6fe0'
    },
    period3:
      p3Start < totalDays
        ? {
            title: p3Label,
            a: p3Start,
            b: totalDays - 1,
            color: '#0b5fd0'
          }
        : null,
    normalDays,
    normalLabel,
    dayDate,
    dayShort: (d) => {
      if (mode === 'lebaran' && !lebaranStart?.configured) return '—';
      const dt = dayDate(d);
      return `${dt.getDate()} ${BL[dt.getMonth()]}`;
    },
    dayHLabel: (d) => {
      const hCenter = mode === 'lebaran'
        ? 17 - getLebaranStartOffset(totalDays)
        : p1End;
      if (d < hCenter) return `H-${hCenter - d}`;
      if (d === hCenter) return 'H1';
      if (d === hCenter + 1) return 'H2';
      return `H+${d - (hCenter + 1)}`;
    },
    hasHistoricalComparison: true
  };
}

export function buildCustomRangeSeries(
  startDate: Date,
  totalDays: number,
  dailyMap: Record<string, DailyRecord>,
  seatsPerTrain = 332
): SeriesResult {
  const p: (number | null)[] = [];
  const k: number[] = [];
  const rg: number[] = [];
  const tb: number[] = [];
  const capacity: number[] = [];

  for (let d = 0; d < totalDays; d++) {
    const dt = new Date(
      startDate.getFullYear(),
      startDate.getMonth(),
      startDate.getDate() + d
    );
    const kk = dateKey(dt);
    const rec = dailyMap[kk];
    const pax = rec ? sumPassengers(rec.passengers) : 0;
    p.push(rec && pax > 0 ? pax : null);
    const rgVal = rec?.trip?.rg || 0;
    const tbVal = rec?.trip?.tb || 0;
    const totalTrip = rec?.trip ? rec.trip.total || rgVal + tbVal : 0;
    if (totalTrip > 0) {
      k.push(totalTrip);
      capacity.push(totalTrip * seatsPerTrain);
      if (rgVal > 0 || tbVal > 0) {
        rg.push(rgVal);
        tb.push(tbVal);
      } else {
        rg.push(totalTrip);
        tb.push(0);
      }
    } else {
      k.push(0);
      rg.push(0);
      tb.push(0);
      capacity.push(0);
    }
  }

  return { p, k, rg, tb, capacity };
}

export const ROLE_LABELS: Record<'adm' | 'pet' | 'pim', string> = {
  adm: 'Admin',
  pet: 'Petugas',
  pim: 'Pimpinan'
};
