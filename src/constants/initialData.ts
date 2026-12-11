import { DailyRecord, HistoryMap, MainSettings } from '../types';

export const INITIAL_HISTORY: HistoryMap = {
  '2019': {
    p: [8365,7001,6932,10202,12142,9962,10225,9836,11169,9898,11655,14225,14974,14893,18250,14563,13065,19191,21489,18819,24705,42858,22175,17034,18463,16408,7867,7418,6242,6287,6985,8823],
    k: [74,74,74,74,74,74,78,74,74,74,74,72,74,74,74,74,74,74,74,74,88,88,88,88,88,88,88,88,88,88,88,88]
  },
  '2020': {
    p: [1528,1964,2604,1503,1735,1874,2254,1684,2272,2863,2307,2191,2201,2426,2614,3167,3462,2657,3069,3152,4658,9293,7423,6385,3366,3096,2567,2470,2661,3672,4783,3161],
    k: [42,42,42,42,42,42,42,42,42,42,42,42,42,42,42,42,42,42,42,42,42,90,90,90,90,90,90,90,90,90,90,90]
  },
  '2021': {
    p: [7620,8511,5783,5055,5758,5610,5316,7158,8526,6762,6211,6865,6373,5541,7197,9296,6658,6997,7400,7719,7708,15111,12443,6278,5703,5173,5368,5023,7014,8055,4474,5165],
    k: [88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88,88]
  },
  '2022': {
    p: [12583,10303,10010,9305,9940,8893,10777,13080,10546,10328,10765,11639,10701,14442,17576,14732,14176,14672,14605,14842,22254,33777,13181,10056,9701,8922,8811,10606,12837,8424,8362,8010],
    k: [94,94,94,94,94,94,94,94,94,94,94,94,94,94,94,94,94,94,94,94,104,94,94,94,94,94,94,94,94,94,94,94]
  },
  '2023': {
    p: [11253,10701,12017,11606,11101,11588,14539,12916,11783,12615,11823,12582,14924,19356,19032,16709,14789,14703,13870,17260,26905,36659,14619,10157,9855,9916,9958,12700,8544,7988,8452,8526],
    k: [94,94,94,94,94,94,94,94,94,94,94,94,94,94,94,94,94,94,94,94,94,102,94,94,94,94,94,94,94,94,94,94]
  },
  '2024': {
    p: [11791,11979,12014,14341,15203,14193,12184,11452,11714,11381,13201,15878,15825,14331,17366,13496,15407,17742,20180,16053,25291,34113,23238,14190,17044,15156,11000,9767,9505,9098,9947,11691],
    k: [94,94,94,102,102,94,94,94,94,94,102,102,94,94,102,94,94,102,102,94,110,102,94,94,102,102,94,94,94,94,94,94]
  },
  '2025': {
    p: [12411,15408,12808,13568,12102,11701,13034,12318,12558,13695,15052,20307,16355,15415,16078,15629,18316,19271,16374,17719,21687,37461,18705,17378,16787,11465,10823,10210,9710,9694,11376,12742],
    k: [94,98,94,94,94,94,94,94,94,94,102,94,94,94,102,94,94,94,94,94,110,106,102,102,102,94,94,94,94,94,94,94]
  },
  'renop2026': {
    k: [96,102,102,96,96,96,96,96,102,102,96,96,96,96,102,102,102,94,94,94,110,106,102,102,94,102,94,94,94,94,94,94]
  }
};

export const DEFAULT_STATIONS = Array.from({ length: 13 }, (_, i) => ({
  id: `st_${i + 1}`,
  name: `Stasiun ${i + 1}`,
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
  customStartDate: '2026-12-11',
  customDays: 32,
  period1Label: 'Periode Pra Nataru',
  period2Label: 'Periode Nataru',
  period3Label: 'Periode Pasca Nataru',
  period1Days: 7,
  period2Days: 18
};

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
  nataruSpec?: Partial<MainSettings>
): SeriesResult {
  const p: (number | null)[] = [];
  const k: number[] = [];
  const rg: number[] = [];
  const tb: number[] = [];
  const histY = history[String(y)];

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

    if (y <= 2025 && histY && histY.p) {
      if (histIdx >= 0 && histIdx < histY.p.length) {
        const kv = histY.k[histIdx] ?? 0;
        p.push(histY.p[histIdx] ?? null);
        k.push(kv);
        rg.push(kv);
        tb.push(0);
      } else {
        p.push(null);
        k.push(0);
        rg.push(0);
        tb.push(0);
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
      }
    }
  }
  return { p, k, rg, tb };
}

export function buildPrediction(
  y: number,
  history: HistoryMap,
  dailyMap: Record<string, DailyRecord>,
  growthPct: number,
  nataruSpec?: Partial<MainSettings>
): (number | null)[] {
  const a = buildSeries(y - 1, history, dailyMap, nataruSpec).p;
  const b = buildSeries(y - 2, history, dailyMap, nataruSpec).p;
  const f = 1 + growthPct / 100;
  return a.map((_, d) => {
    const vals = [a[d], b[d]].filter((x): x is number => x != null);
    return vals.length ? (vals.reduce((s, x) => s + x, 0) / vals.length) * f : null;
  });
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
  let runDec = decPrePosko;
  let runJan = 0;
  const days = totalDays ?? series.length;
  const getDt = dayDateFn || ((d: number) => seasonDate(year, d));

  return Array.from({ length: days }, (_, d) => {
    const pax = series[d] ?? null;
    const dt = getDt(d);
    const isFirstSeasonMonth = dt.getMonth() === 11;
    let cumPosko: number | null = null;
    let cumMonth: number | null = null;

    if (pax != null) {
      runPosko += pax;
      cumPosko = runPosko;
      if (isFirstSeasonMonth) {
        runDec += pax;
        cumMonth = runDec;
      } else {
        runJan += pax;
        cumMonth = runJan;
      }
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
  period1: PoskoPeriodDef;
  period2: PoskoPeriodDef;
  period3: PoskoPeriodDef | null;
  dayDate: (d: number) => Date;
  dayShort: (d: number) => string;
  dayHLabel: (d: number) => string;
  hasHistoricalComparison: boolean;
}

export function parseLocalDate(iso: string, fallback: Date): Date {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return fallback;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return Number.isNaN(dt.getTime()) ? fallback : dt;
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
    mode === 'lebaran' ? new Date(mainYear, 2, 21) : new Date(mainYear, 5, 15);
  const startDate = parseLocalDate(settings.customStartDate || '', fallbackStart);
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

  return {
    mode,
    title,
    shortName,
    totalDays,
    startDate,
    endDate,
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
    dayDate,
    dayShort: (d) => {
      const dt = dayDate(d);
      return `${dt.getDate()} ${BL[dt.getMonth()]}`;
    },
    dayHLabel: (d) => {
      const hCenter = p1End;
      if (d < hCenter) return `H-${hCenter - d}`;
      if (d === hCenter) return 'H1';
      if (d === hCenter + 1) return 'H2';
      return `H+${d - (hCenter + 1)}`;
    },
    hasHistoricalComparison: false
  };
}

export function buildCustomRangeSeries(
  startDate: Date,
  totalDays: number,
  dailyMap: Record<string, DailyRecord>
): SeriesResult {
  const p: (number | null)[] = [];
  const k: number[] = [];
  const rg: number[] = [];
  const tb: number[] = [];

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
    }
  }

  return { p, k, rg, tb };
}

export const ROLE_LABELS: Record<'adm' | 'pet' | 'pim', string> = {
  adm: 'Admin',
  pet: 'Petugas',
  pim: 'Pimpinan'
};
