import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildDailyAnalysis,
  buildNormalBaseline,
  buildPeriodSummaries,
  buildPrediction,
  buildSeries,
  catmullRomPath,
  dateKey,
  DEFAULT_CLASSIFICATIONS,
  DEFAULT_STATIONS,
  getEffectiveDecPrePosko,
  getLebaranStartOffset,
  getHistorySeason,
  HF,
  HR,
  MF,
  N,
  pairStats,
  rangeStats,
  resolvePoskoConfig,
  resolveStoredPoskoConfig
} from '../constants/initialData';
import { DailyRecord, HistoryMap, Incident, MainSettings, PlanMap, PoskoConfig } from '../types';
import { exportDashboardPdf, PdfCardItem, PdfSubCardItem } from '../utils/exportPdf';

interface DashboardViewProps {
  history: HistoryMap;
  plans: PlanMap;
  dailyMap: Record<string, DailyRecord>;
  incidents: Incident[];
  settings: MainSettings;
  poskoConfig?: PoskoConfig;
  onToast?: (msg: string) => void;
}

interface DeltaProps {
  a: number | null | undefined;
  b: number | null | undefined;
  label: string;
}

const calendarDayOffset = (date: Date, start: Date) =>
  Math.round(
    (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) -
      Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) /
      86400000
  );

const DeltaLine: React.FC<DeltaProps> = ({ a, b, label }) => {
  if (a == null || b == null || !b) {
    return (
      <div className="d">
        <span className="d-pct">–</span>
        <span className="d-lbl">{label}</span>
      </div>
    );
  }
  const pct = ((a - b) / b) * 100;
  const up = pct >= 0;
  return (
    <div className={`d ${up ? 'u' : 'n'}`}>
      <span className="d-pct">
        <span className="mi">{up ? 'arrow_upward' : 'arrow_downward'}</span>
        <span>
          {Math.abs(pct).toLocaleString('id-ID', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
          })}
          %
        </span>
      </span>
      <span className="d-lbl">{label}</span>
    </div>
  );
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  history,
  plans,
  dailyMap,
  incidents,
  settings,
  poskoConfig,
  onToast
}) => {
  const [mainYear, setMainYear] = useState<number>(() => new Date().getFullYear());
  const [compYear, setCompYear] = useState<number>(() => new Date().getFullYear() - 1);
  const [layers, setLayers] = useState({
    pred: true,
    comp: true,
    cap: true,
    bar: true
  });
  const [showLabelMain, setShowLabelMain] = useState(true);
  const [showLabelPred, setShowLabelPred] = useState(true);
  const [showLabelComp, setShowLabelComp] = useState(true);
  const [pdfBusy, setPdfBusy] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (poskoConfig) setMainYear(poskoConfig.year);
  }, [poskoConfig?.id, poskoConfig?.year]);

  const posko = useMemo(
    () => poskoConfig?.year === mainYear ? resolveStoredPoskoConfig(poskoConfig) : resolvePoskoConfig(settings, mainYear),
    [settings, mainYear, poskoConfig]
  );
  const isNataru = posko.mode === 'nataru';
  const totalDays = posko.totalDays;
  const histKeyMain = posko.mode === 'lebaran' ? `lebaran_${mainYear}` : String(mainYear);
  const hasHistYear = Boolean(getHistorySeason(histKeyMain, history)?.p);

  const years = useMemo(() => {
    const available = new Set<number>([new Date().getFullYear(), mainYear]);
    if (poskoConfig) available.add(poskoConfig.year);
    Object.keys(history).forEach((id) => {
      const match = id.match(/(?:^|_)(\d{4})(?:_|$)/);
      if (match) available.add(Number(match[1]));
    });
    Object.keys(plans).forEach((id) => {
      const match = id.match(/(?:^|_)(\d{4})(?:_|$)/);
      if (match) available.add(Number(match[1]));
    });
    Object.keys(dailyMap).forEach((date) => {
      const year = Number(date.slice(0, 4));
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && year >= 1900 && year <= 2100) available.add(year);
    });
    return [...available].filter((year) => year >= 1900 && year <= 2100).sort((a, b) => a - b);
  }, [history, plans, dailyMap, poskoConfig, mainYear]);

  // A comparison year must have data and precede the selected target year.
  const comparisonYears = useMemo(() => {
    const withData = years.filter(
      (year) =>
        year < mainYear &&
        buildSeries(year, history, dailyMap, settings, true).p.some((value) => value != null)
    );
    return withData.length > 0 ? withData : years.filter((year) => year < mainYear);
  }, [years, mainYear, history, dailyMap, settings]);

  useEffect(() => {
    if (comparisonYears.length && !comparisonYears.includes(compYear)) {
      setCompYear(comparisonYears[comparisonYears.length - 1]);
    }
  }, [comparisonYears, compYear]);

  const M = useMemo(
    () => buildSeries(mainYear, history, dailyMap, settings, true),
    [mainYear, history, dailyMap, settings]
  );
  const O = useMemo(
    () => buildSeries(compYear, history, dailyMap, settings, true),
    [compYear, history, dailyMap, settings]
  );
  const baseP = useMemo(
    () => buildPrediction(mainYear, history, dailyMap, settings.growthPct, settings, plans, true),
    [mainYear, history, dailyMap, settings, plans]
  );
  const configuredRenopPlan = useMemo(
    () => {
      const key = poskoConfig?.year === mainYear
        ? poskoConfig.id
        : `${isNataru ? 'nataru' : posko.mode === 'lebaran' ? 'lebaran' : 'custom'}_${mainYear}`;
      const plan = plans[key];
      if (!plan) return undefined;
      const offset = plan.days
        ? 0
        : isNataru
        ? 0
        : getLebaranStartOffset(totalDays) - getLebaranStartOffset(plan.k.length);
      const align = (values?: number[]) =>
        Array.from({ length: totalDays }, (_, index) => {
          const sourceIndex = index + offset;
          return sourceIndex >= 0 && sourceIndex < (values?.length || 0)
            ? Number(values?.[sourceIndex]) || 0
            : 0;
        });
      const alignPrediction = (values?: (number | null)[]) =>
        Array.from({ length: totalDays }, (_, index) => {
          const sourceIndex = index + offset;
          if (sourceIndex < 0 || sourceIndex >= (values?.length || 0)) return null;
          const value = values?.[sourceIndex];
          return value == null ? null : Number(value) || 0;
        });
      return {
        ...plan,
        k: align(plan.k),
        rg: align(plan.rg),
        tb: align(plan.tb),
        capacity: align(plan.capacity),
        pred: plan.pred ? alignPrediction(plan.pred) : undefined
      };
    },
    [isNataru, mainYear, plans, totalDays, poskoConfig, posko.mode]
  );
  // For a configured posko, saved daily values are the source for the chart.
  const renopPlan = configuredRenopPlan;
  const P = useMemo(() => {
    if (poskoConfig) {
      const dailyConfigPred = renopPlan?.days?.map((day) => day.predictedPassengers);
      if (dailyConfigPred?.length === totalDays &&
        dailyConfigPred.every((value) => value != null && Number.isFinite(value) && value >= 0)) {
        return dailyConfigPred as number[];
      }
      return baseP;
    }
    const customPred = renopPlan?.pred;
    if (customPred && customPred.some((v) => v != null && Number.isFinite(v))) {
      return Array.from({ length: totalDays }, (_, d) => customPred[d] ?? null);
    }
    return baseP;
  }, [poskoConfig, renopPlan, totalDays, baseP]);
  const renopSeries = renopPlan?.k ?? [];
  const renopReguler = renopPlan?.rg ?? [];
  const renopTambahan = renopPlan?.tb ?? [];
  const renopCapacity = renopPlan?.capacity ?? [];
  const actualDailyTrips = useMemo(
    () =>
      hasHistYear ? [] : Array.from({ length: totalDays }, (_, d) => {
        if (posko.mode === 'lebaran' && !posko.dateConfigured) {
          return { rg: 0, tb: 0, total: 0 };
        }
        const trip = dailyMap[dateKey(posko.dayDate(d))]?.trip;
        const rg = Number(trip?.rg) || 0;
        const tb = Number(trip?.tb) || 0;
        return { rg, tb, total: Number(trip?.total) || rg + tb };
      }),
    [dailyMap, posko, totalDays, hasHistYear]
  );
  const predictionPeakIndex = useMemo(
    () =>
      P.reduce<number>(
        (peak, value, index) =>
          value != null && (peak < 0 || value > (P[peak] ?? -1)) ? index : peak,
        -1
      ),
    [P]
  );

  const R = M.p;
  const lastIdx = useMemo(() => {
    let idx = -1;
    R.forEach((v, i) => {
      if (v != null) idx = i;
    });
    return idx;
  }, [R]);

  const hasR = lastIdx >= 0;
  const OP = O.p;
  const nrm = useMemo(
    () => buildNormalBaseline(mainYear, posko, R, history, dailyMap),
    [mainYear, posko, R, history, dailyMap]
  );
  const nv = nrm ? nrm.avg : null;

  const li = hasR ? lastIdx : 0;
  const allStats = rangeStats(R, 0, totalDays - 1);
  const oaStats = hasR ? pairStats(R, OP, 0, totalDays - 1) : null;
  const Rl = hasR ? R[li] : null;
  const paStats = hasR ? pairStats(R, P, 0, totalDays - 1) : null;
  const ocStats = hasR ? pairStats(R, OP, 0, totalDays - 1) : null;

  const effectiveDecPrePosko = getEffectiveDecPrePosko(
    mainYear,
    settings.decPrePosko ?? 0,
    hasHistYear
  );
  const periodSummaries = useMemo(
    () => buildPeriodSummaries(R, effectiveDecPrePosko, posko),
    [R, effectiveDecPrePosko, posko]
  );

  const dailyAnalysis = useMemo(
    () =>
      buildDailyAnalysis(
        mainYear,
        R,
        OP,
        effectiveDecPrePosko,
        posko.dayDate,
        totalDays,
        hasHistYear
      ),
    [mainYear, R, OP, effectiveDecPrePosko, posko, totalDays, hasHistYear]
  );
  const lastDayAnalysis = hasR ? dailyAnalysis[li] : undefined;
  const prevDayVal = hasR && li > 0 ? R[li - 1] : null;
  const lastDayDiff =
    Rl != null && prevDayVal != null ? Rl - prevDayVal : null;
  const lastDayPctPrev = lastDayAnalysis?.pctPrevDay ?? null;

  const pascaCompPair =
    posko.period3 && hasR
      ? pairStats(R, OP, posko.period3.a, posko.period3.b)
      : null;
  const pascaYoY =
    periodSummaries.pascaNataru &&
    pascaCompPair &&
    pascaCompPair.sum > 0
      ? ((periodSummaries.pascaNataru.sum - pascaCompPair.sum) /
          pascaCompPair.sum) *
        100
      : null;

  const periodCards = [posko.period1, posko.period2];
  const compLabel = `dari Tahun ${compYear}`;
  const predLabel = `dari Prediksi ${mainYear}`;
  const normLabel = 'dari Kondisi Normal*';

  // Month brackets for X-axis (works for 1, 2, or 3 months seamlessly)
  const monthGroups = useMemo(() => {
    if (posko.mode === 'lebaran' && !posko.dateConfigured) {
      return [{ key: 'unconfigured', label: 'TANGGAL BELUM DIATUR', startIdx: 0, endIdx: totalDays - 1 }];
    }
    const groups: {
      key: string;
      label: string;
      startIdx: number;
      endIdx: number;
    }[] = [];
    for (let d = 0; d < totalDays; d++) {
      const dt = posko.dayDate(d);
      const key = `${dt.getFullYear()}-${dt.getMonth()}`;
      const label = `${MF[dt.getMonth()].toUpperCase()} ${dt.getFullYear()}`;
      const last = groups[groups.length - 1];
      if (last && last.key === key) {
        last.endIdx = d;
      } else {
        groups.push({ key, label, startIdx: d, endIdx: d });
      }
    }
    return groups;
  }, [posko, totalDays]);

  // Chart calculations
  const chartData = useMemo(() => {
    const L = 76;
    const Rr = 62;
    const T = 26;
    const H = 400;
    const W = 1240;
    const lineHeight = H * 0.6;
    const lineBottom = T + lineHeight;
    const barTop = T + H * 0.65;
    const barHeight = T + H - barTop;
    const bw = (W - L - Rr) / totalDays;
    const X = (d: number) => L + (d + 0.5) * bw;

    const visibleCompP: (number | null)[] = layers.comp
      ? O.p
      : [];
    const visiblePredP: (number | null)[] = layers.pred
      ? P
      : [];

    const allVals = [
      ...M.p.filter((v): v is number => v != null),
      ...visibleCompP.filter((v): v is number => v != null),
      ...visiblePredP.filter((v): v is number => v != null),
      ...(layers.cap ? (renopCapacity.length ? renopCapacity : M.capacity).filter((capacity) => capacity > 0) : [])
    ];
    const rawMx = allVals.length ? Math.max(...allVals) : 0;
    const mx = rawMx > 0 ? rawMx * 1.15 : 5000;
    const u =
      mx > 60000
        ? 20000
        : mx > 30000
        ? 10000
        : mx > 10000
        ? 5000
        : mx > 4000
        ? 1000
        : 500;
    const top = Math.max(1000, Math.ceil(mx / u) * u);
    const y = (v: number) => T + lineHeight * (1 - v / top);

    const hasRenopBars = renopSeries.some((k) => k > 0);
    const hasActualDailyTrips = actualDailyTrips.some((trip) => trip.total > 0);
    const hasAnyTrips =
      M.k.some((k) => k > 0) || hasRenopBars || hasActualDailyTrips;
    const maxTripValue = hasRenopBars
      ? Math.max(0, ...renopSeries)
      : Math.max(
          0,
          ...M.k.map((trips, day) =>
            Math.max(trips, (M.rg[day] ?? trips) + (M.tb[day] ?? 0))
          )
        );
    // Keep passenger lines and trip bars in separate vertical lanes. Both axes
    // remain linear, and the trip axis leaves headroom above its largest bar.
    const rawTripTick = maxTripValue > 0 ? maxTripValue / (5 * 0.9) : 10;
    const tickMagnitude = 10 ** Math.floor(Math.log10(rawTripTick));
    const normalizedTripTick = rawTripTick / tickMagnitude;
    const niceTripTick =
      (normalizedTripTick <= 1 ? 1
        : normalizedTripTick <= 2 ? 2
        : normalizedTripTick <= 2.5 ? 2.5
        : normalizedTripTick <= 5 ? 5
        : 10) * tickMagnitude;
    const kt = maxTripValue <= 125 ? 125 : niceTripTick * 5;
    const yk = (v: number) => T + H - (v / kt) * barHeight;

    const capacitySeries = renopCapacity.length ? renopCapacity : M.capacity;
    const capPts: ([number, number] | null)[] = capacitySeries.map((capacity, d) =>
      capacity > 0 ? [X(d), y(capacity)] : null
    );
    const capSinglePts = capPts
      .map((pt, d) =>
        pt != null && capPts[d - 1] == null && capPts[d + 1] == null ? pt : null
      )
      .filter((pt): pt is [number, number] => pt !== null);
    const toPts = (arr: (number | null)[]): ([number, number] | null)[] =>
      arr.map((v, d) => (v == null ? null : [X(d), y(v)]));

    const pm = M.p.reduce<number>(
      (m, v, i) => (v != null && (m < 0 || v > (M.p[m] ?? -1)) ? i : m),
      -1
    );
    const po = O.p.reduce<number>(
      (m, v, i) => (v != null && (m < 0 || v > (O.p[m] ?? -1)) ? i : m),
      -1
    );
    const hasTambahan = hasRenopBars
      ? renopTambahan.some((value) => value > 0) || actualDailyTrips.some((trip) => trip.tb > 0)
      : M.tb.some((v) => v > 0);
    const hasChartData = hasR || hasAnyTrips;

    const legendItems = [
      {
        type: 'line' as const,
        color: '#10223f',
        label: hasRenopBars
          ? `Kapasitas Tempat Duduk (Renop ${mainYear})`
          : `Kapasitas Tempat Duduk ${mainYear}`,
        dash: '7 5',
        key: 'cap' as const
      },
      {
        type: 'line' as const,
        color: '#a855f7',
        label: `Prediksi Volpen ${mainYear}`,
        dash: '7 5',
        key: 'pred' as const
      },
      ...(hasR
        ? [{
        type: 'dotline' as const,
        color: '#1749f5',
        label: `Volpen ${mainYear}`,
        dash: '',
        key: null
        }]
        : []),
      ...(O.p.some((v) => v != null)
        ? [{
        type: 'line' as const,
        color: '#e6a700',
        label: `Volpen ${compYear}`,
        dash: '',
        key: 'comp' as const
        }]
        : []),
      ...(hasRenopBars
        ? [
            {
              type: 'bar' as const,
              color: '#1e88e5',
              label: `Perjalanan KA Reguler (Renop ${mainYear})`,
              dash: '',
              key: 'bar' as const
            },
            ...(renopTambahan.some((v) => v > 0)
              ? [{
                  type: 'bar' as const,
                  color: '#4fb3f6',
                  label: `Perjalanan KA Tambahan (Renop ${mainYear})`,
                  dash: '',
                  key: 'bar' as const
                }]
              : [])
          ]
        : []),
      ...(!hasRenopBars && hasTambahan
        ? [
            {
              type: 'bar' as const,
              color: '#4fb3f6',
              label: 'Perjalanan KA Tambahan',
              dash: '',
              key: 'bar' as const
            }
          ]
        : []),
      ...(!hasRenopBars
        ? [{
        type: 'bar' as const,
        color: '#1565d8',
        label: 'Perjalanan KA Reguler',
        dash: '',
        key: 'bar' as const
          }]
        : [])
    ].filter((item) => !item.key || layers[item.key]);

    const legendWidths = legendItems.map(
      (it) => (it.type === 'bar' ? 19 : 27) + it.label.length * 5.7 + 18
    );
    const legendAvailableW = W - L - Rr;
    const legendRows: number[][] = [[]];
    let legendRowWidth = 0;
    legendWidths.forEach((width, index) => {
      if (legendRowWidth > 0 && legendRowWidth + width > legendAvailableW) {
        legendRows.push([]);
        legendRowWidth = 0;
      }
      legendRows[legendRows.length - 1].push(index);
      legendRowWidth += width;
    });
    const legendPositions = new Array<{ x: number; y: number }>(legendItems.length);
    legendRows.forEach((row, rowIndex) => {
      const rowWidth = row.reduce((sum, index) => sum + legendWidths[index], 0);
      let x = L + (legendAvailableW - rowWidth) / 2;
      row.forEach((index) => {
        legendPositions[index] = { x, y: T + H + 102 + rowIndex * 22 };
        x += legendWidths[index];
      });
    });
    const svgHeight = Math.max(560, T + H + 102 + legendRows.length * 22 + 8);

    return {
      L,
      Rr,
      T,
      H,
      lineBottom,
      barTop,
      barHeight,
      W,
      bw,
      X,
      top,
      y,
      kt,
      yk,
      hasChartData,
      hasRenopBars,
      capPath: catmullRomPath(capPts),
      capSinglePts,
      predPath: catmullRomPath(toPts(visiblePredP)),
      compPath: catmullRomPath(toPts(visibleCompP)),
      mainPath: catmullRomPath(toPts(M.p)),
      pm,
      po,
      legendItems,
      legendPositions,
      svgHeight
    };
  }, [
    M,
    O,
    renopSeries,
    renopCapacity,
    actualDailyTrips,
    P,
    hasR,
    hasHistYear,
    isNataru,
    mainYear,
    compYear,
    posko.shortName,
    posko.mode,
    settings.seatsPerTrain,
    layers,
    totalDays
  ]);

  // Bottom panels computations
  const panelData = useMemo(() => {
    const busyDays = M.p
      .map((v, i) => (v != null ? ([v, i] as [number, number]) : null))
      .filter((x): x is [number, number] => x !== null)
      .sort((a, b) => b[0] - a[0])
      .slice(0, 5);

    const ks = M.k
      .map((k, i) =>
        R[i] != null && k > 0
          ? ([k, R[i] as number, M.capacity[i] || k * settings.seatsPerTrain] as [number, number, number])
          : null
      )
      .filter((x): x is [number, number, number] => x !== null);

    const totalPerka = M.k.reduce((a, b) => a + b, 0);

    const totalCapValid = ks.reduce((a, x) => a + x[2], 0);
    const lfAvg =
      ks.length && totalCapValid > 0
        ? (ks.reduce((a, x) => a + x[1], 0) / totalCapValid) * 100
        : null;

    const startKey = posko.dateConfigured ? dateKey(posko.startDate) : '';
    const endKey = posko.dateConfigured ? dateKey(posko.endDate) : '';
    const seasonIncidents = incidents.filter(
      (x) => x.date >= startKey && x.date <= endKey
    ).filter((x) => x.classification !== 'Tidak Ada');
    const byClass: Record<string, number> = {};
    DEFAULT_CLASSIFICATIONS.forEach((cls) => {
      byClass[cls.name] = 0;
    });
    seasonIncidents.forEach((x) => {
      if (x.classification === 'Tidak Ada') return;
      byClass[x.classification] = (byClass[x.classification] || 0) + 1;
    });

    let sumBt = 0;
    let sumDt = 0;
    let sumTotalTrip = 0;
    Object.entries(dailyMap).forEach(([k, rec]) => {
      if (k >= startKey && k <= endKey && rec.trip) {
        const dayTotal =
          rec.trip.total || (rec.trip.rg || 0) + (rec.trip.tb || 0);
        sumBt += rec.trip.bt || 0;
        sumDt += rec.trip.dt || 0;
        sumTotalTrip += dayTotal;
      }
    });

    const peakDay = busyDays[0];
    const highLfCount = M.k.reduce((cnt, k, i) => {
      const pax = R[i];
      const cap = M.capacity[i] || k * settings.seatsPerTrain;
      return pax != null && k > 0 && cap > 0 && pax / cap >= 0.9
        ? cnt + 1
        : cnt;
    }, 0);
    const filledCount = R.filter((v) => v != null).length;

    return {
      busyDays,
      peakDay,
      totalPerka,
      lfAvg,
      seasonIncidents,
      byClass,
      sumBt,
      sumDt,
      sumTotalTrip,
      highLfCount,
      filledCount
    };
  }, [M, R, posko.startDate, posko.endDate, settings.seatsPerTrain, incidents, dailyMap]);

  const toggleLayer = (k: 'pred' | 'comp' | 'cap' | 'bar') => {
    setLayers((prev) => ({ ...prev, [k]: !prev[k] }));
  };

  const swapYears = () => {
    setMainYear(compYear);
    setCompYear(mainYear);
  };

  const headerSubtitle = posko.mode === 'lebaran' && !posko.dateConfigured
    ? `Tanggal awal rentang Lebaran ${mainYear} belum diatur · Dibandingkan Tahun ${compYear}`
    : `Periode ${posko.startDate.getDate()} ${MF[posko.startDate.getMonth()]} ${posko.startDate.getFullYear()} s.d. ${posko.endDate.getDate()} ${MF[posko.endDate.getMonth()]} ${posko.endDate.getFullYear()} · Dibandingkan Tahun ${compYear}`;

  const holidayMarkers = useMemo(() => {
    if (posko.mode === 'nataru') {
      const list: { idx: number; label: string }[] = [];
      for (let d = 0; d < totalDays; d++) {
        const dt = posko.dayDate(d);
        if (dt.getMonth() === 11 && dt.getDate() === 25) {
          list.push({ idx: d, label: 'Natal' });
        } else if (dt.getMonth() === 0 && dt.getDate() === 1) {
          list.push({ idx: d, label: 'Tahun Baru' });
        }
      }
      return list;
    }
    if (posko.mode === 'lebaran') {
      if (!posko.dateConfigured || !posko.h1Date) return [];
      const h1 = calendarDayOffset(posko.h1Date, posko.startDate);
      if (h1 < 0 || h1 >= totalDays) return [];
      const list = [{ idx: h1, label: 'Idulfitri H1' }];
      if (h1 + 1 < totalDays) {
        list.push({ idx: h1 + 1, label: 'Idulfitri H2' });
      }
      return list;
    }
    return [];
  }, [posko, totalDays]);

  const chartBands = useMemo(() => {
    const arr: { a: number; b: number; fill: string; label: string }[] = [
      {
        a: posko.period1.a,
        b: posko.period1.b,
        fill: '#e6f2fe',
        label: posko.period1.title
      },
      {
        a: posko.period2.a,
        b: posko.period2.b,
        fill: '#d8e8fc',
        label: posko.period2.title
      }
    ];
    if (posko.period3) {
      arr.push({
        a: posko.period3.a,
        b: posko.period3.b,
        fill: '#e6f2fe',
        label: posko.period3.title
      });
    }
    return arr;
  }, [posko]);

  const handleExportPdf = async () => {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      const calcPct = (
        a: number | null | undefined,
        b: number | null | undefined
      ): number | null => {
        if (a == null || b == null || !b) return null;
        return ((a - b) / b) * 100;
      };

      const cardRgbMap: Record<string, [number, number, number]> = {
        '#38a3f5': [56, 163, 245],
        '#1d6fe0': [29, 111, 224]
      };

      const pdfCards: PdfCardItem[] = [
        ...periodCards.map<PdfCardItem>(({ title, a, b, color }) => {
          const x = rangeStats(R, a, b);
          const o = hasR ? pairStats(R, OP, a, b) : null;
          const pp = hasR ? pairStats(R, P, a, b) : null;
          const showNorm = posko.normalDays > 0 || a > 0;
          return {
            title,
            dateLabel: `${posko.dayShort(a)} s.d. ${posko.dayShort(
              b
            )} ${posko.dayDate(b).getFullYear()}`,
            colorRgb: cardRgbMap[color] || [29, 111, 224],
            flex: 1,
            metrics: [
              {
                title: 'Puncak Harian',
                value: x ? N(x.pk) : '-',
                deltas: x
                  ? [
                      {
                        pct: calcPct(x.pk, OP[x.pi]),
                        label: compLabel,
                        tone: 'comp'
                      },
                      {
                        pct: hasR ? calcPct(x.pk, P[x.pi]) : null,
                        label: predLabel,
                        tone: 'pred'
                      }
                    ]
                  : [],
                footnote: x
                  ? `${HF[posko.dayDate(x.pi).getDay()]}, ${posko.dayShort(
                      x.pi
                    )} ${posko.dayDate(x.pi).getFullYear()}`
                  : 'Belum ada data'
              },
              {
                title: 'Rerata Harian',
                value: x ? N(x.avg) : '-',
                deltas: x
                  ? [
                      {
                        pct: calcPct(x.avg, o?.avg),
                        label: compLabel,
                        tone: 'comp'
                      },
                      {
                        pct: hasR ? calcPct(x.avg, pp?.avg) : null,
                        label: predLabel,
                        tone: 'pred'
                      },
                      {
                        pct: calcPct(x.avg, showNorm ? nv : null),
                        label: normLabel,
                        tone: 'norm'
                      }
                    ]
                  : [],
                footnote: 'penumpang per hari'
              }
            ]
          };
        }),
        {
          title: 'Periode Keseluruhan',
          dateLabel: `${posko.dayShort(0)} s.d. ${posko.dayShort(
            totalDays - 1
          )} ${posko.endDate.getFullYear()}`,
          colorRgb: [11, 95, 208],
          flex: 1.5,
          metrics: [
            {
              title: 'Hari Terakhir',
              value: N(Rl),
              deltas: hasR
                ? [
                    {
                      pct: calcPct(Rl, OP[li]),
                      label: compLabel,
                      tone: 'comp' as const
                    },
                    {
                      pct: calcPct(Rl, P[li]),
                      label: predLabel,
                      tone: 'pred' as const
                    }
                  ]
                : [],
              footnote: hasR
                ? `${HF[posko.dayDate(li).getDay()]}, ${posko.dayShort(
                    li
                  )} ${posko.dayDate(li).getFullYear()}`
                : 'Belum ada data'
            },
            {
              title: 'Rerata Harian',
              value: allStats ? N(allStats.avg) : '-',
              deltas: allStats
                ? [
                    {
                      pct: calcPct(allStats.avg, oaStats?.avg),
                      label: compLabel,
                      tone: 'comp' as const
                    },
                    {
                      pct: hasR ? calcPct(allStats.avg, paStats?.avg) : null,
                      label: predLabel,
                      tone: 'pred' as const
                    },
                    {
                      pct: calcPct(allStats.avg, nv),
                      label: normLabel,
                      tone: 'norm' as const
                    }
                  ]
                : [],
              footnote: allStats ? `cakupan ${allStats.n} hari` : 'Belum ada data'
            },
            {
              title: 'Kumulatif',
              value: allStats ? N(allStats.sum) : '-',
              deltas: allStats
                ? [
                    {
                      pct: calcPct(allStats.sum, ocStats?.sum),
                      label: compLabel,
                      tone: 'comp' as const
                    },
                    {
                      pct: hasR ? calcPct(allStats.sum, paStats?.sum) : null,
                      label: predLabel,
                      tone: 'pred' as const
                    }
                  ]
                : [],
              footnote: allStats ? 'total penumpang' : 'Belum ada data'
            }
          ]
        }
      ];

      const dayLabels = Array.from({ length: totalDays }, (_, i) => {
        const dt = posko.dayDate(i);
        return {
          short: posko.dayShort(i),
          dayShort: HR[dt.getDay()],
          dayFull: HF[dt.getDay()]
        };
      });

      const customSubCards: PdfSubCardItem[] | undefined = isNataru
        ? undefined
        : [
            {
              label: (posko.period3
                ? posko.period3.title
                : posko.period1.title
              ).toUpperCase(),
              value: posko.period3
                ? periodSummaries.pascaNataru
                  ? `${N(periodSummaries.pascaNataru.sum)} pnp`
                  : '-'
                : periodSummaries.praNataru
                ? `${N(periodSummaries.praNataru.sum)} pnp`
                : '-',
              meta: posko.period3
                ? periodSummaries.pascaNataru
                  ? `Rerata ${N(periodSummaries.pascaNataru.avg)}/hari`
                  : 'Belum ada data'
                : periodSummaries.praNataru
                ? `Rerata ${N(periodSummaries.praNataru.avg)}/hari`
                : 'Belum ada data',
              rgb: [11, 42, 91]
            },
            {
              label: 'PERTUMBUHAN HARIAN (VS H-1)',
              value:
                lastDayPctPrev != null
                  ? `${lastDayPctPrev >= 0 ? '+' : '-'}${Math.abs(
                      lastDayPctPrev
                    ).toLocaleString('id-ID', {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1
                    })}%`
                  : '-',
              meta:
                lastDayDiff != null
                  ? `Selisih ${lastDayDiff >= 0 ? '+' : ''}${N(lastDayDiff)} pnp`
                  : 'Banding hari sebelumnya',
              rgb:
                lastDayPctPrev == null
                  ? [11, 42, 91]
                  : lastDayPctPrev >= 0
                  ? [15, 157, 88]
                  : [229, 56, 59]
            },
            {
              label: posko.period2.title.toUpperCase(),
              value: periodSummaries.nataru
                ? `${N(periodSummaries.nataru.sum)} pnp`
                : '-',
              meta: periodSummaries.nataru
                ? `Rerata ${N(periodSummaries.nataru.avg)}/hari`
                : 'Belum ada data',
              rgb: [11, 42, 91]
            },
            {
              label: 'CAKUPAN & OKUPANSI',
              value: `${panelData.filledCount} / ${totalDays} hari`,
              meta:
                panelData.lfAvg != null
                  ? `Load factor rerata ${panelData.lfAvg.toFixed(1)}%`
                  : 'Belum ada data realisasi',
              rgb: [11, 42, 91]
            }
          ];

      await exportDashboardPdf({
        svgElement: svgRef.current,
        mainYear,
        compYear,
        hasR,
        lastIdx,
        settings,
        cards: pdfCards,
        busyDays: panelData.busyDays,
        perkaSeries: M.k,
        totalPerka: panelData.totalPerka,
        lfAvg: panelData.lfAvg,
        sumBt: panelData.sumBt,
        sumDt: panelData.sumDt,
        sumTotalTrip: panelData.sumTotalTrip,
        incidentCount: panelData.seasonIncidents.length,
        byClass: panelData.byClass,
        peakDay: panelData.peakDay,
        highLfCount: panelData.highLfCount,
        pascaTotal: periodSummaries.pascaNataru?.sum ?? null,
        pascaAvg: periodSummaries.pascaNataru?.avg ?? null,
        pascaYoY,
        lastDayVsPrevPct: lastDayPctPrev,
        lastDayDiff,
        decPrePosko: effectiveDecPrePosko,
        decTotal: periodSummaries.decTotal,
        janTotal: periodSummaries.janTotal,
        reportTitle: posko.title,
        reportSubtitle: headerSubtitle.replace('·', '|'),
        statusTagText:
          hasHistYear
            ? `Sumber spreadsheet historis ${mainYear}`
            : lastIdx < 0
            ? `Belum ada realisasi (${posko.shortName})`
            : `Realisasi s.d. ${posko.dayShort(lastIdx)} ${posko
                .dayDate(lastIdx)
                .getFullYear()}`,
        footnoteText:
          posko.mode === 'lebaran'
            ? `Ket: *) Periode kondisi normal adalah ${posko.normalLabel} (7 hari sebelum ${posko.period1.title}).`
            : `Ket: *) Periode kondisi normal adalah ${posko.dayShort(
                posko.period1.a
              )} s.d. ${posko.dayShort(posko.period1.b)} (rerata harian ${
                posko.period1.title
              } tahun utama).`,
        p2HeaderTitle: `Ringkasan Operasi & Analisis - ${posko.shortName}`,
        p2HeaderSubtitle: headerSubtitle.replace('·', '|'),
        subCards: customSubCards,
        dayLabels,
        noteTexts: isNataru
          ? undefined
          : [
              panelData.peakDay
                ? `Puncak harian tercatat ${N(panelData.peakDay[0])} penumpang pada ${
                    dayLabels[panelData.peakDay[1]].dayFull
                  }, ${dayLabels[panelData.peakDay[1]].short}.`
                : 'Belum ada realisasi penumpang yang masuk pada periode posko ini.',
              panelData.highLfCount
                ? `Terdapat ${panelData.highLfCount} hari dengan load factor >= 90% yang memerlukan perhatian kapasitas.`
                : 'Belum ada hari dengan load factor >= 90%.',
              `Profil Posko aktif: ${posko.shortName} (${totalDays} hari operasional). Konfigurasi posko dapat diubah kapan saja melalui Master Data.`
            ],
        topStations: (() => {
          const totals = new Map<string, number>();
          for (let d = 0; d < totalDays; d += 1) {
            const rec = dailyMap[dateKey(posko.dayDate(d))];
            if (!rec?.passengers) continue;
            Object.entries(rec.passengers).forEach(([stId, val]) => {
              const num = Number(val) || 0;
              if (num > 0) totals.set(stId, (totals.get(stId) || 0) + num);
            });
          }
          const grandTotal = Array.from(totals.values()).reduce((a, b) => a + b, 0);
          return Array.from(totals.entries())
            .map(([stId, total]) => ({
              name: DEFAULT_STATIONS.find((s) => s.id === stId)?.name ?? stId,
              total,
              sharePct: grandTotal > 0 ? ((total / grandTotal) * 100).toFixed(1) : '0.0'
            }))
            .sort((a, b) => b.total - a.total)
            .slice(0, 5);
        })(),
        sourceText: isNataru
          ? undefined
          : `Sumber: Data ${posko.shortName} (volume penumpang, perjalanan KA, dan gangguan). Kapasitas = jumlah perjalanan x ${settings.seatsPerTrain} kursi.`,
        fileName: isNataru
          ? `Infografis_Nataru_${mainYear}_${mainYear + 1}.pdf`
          : `Infografis_${posko.shortName.replace(/\s+/g, '_')}.pdf`
      });
      onToast?.('File PDF berhasil diunduh');
    } catch {
      onToast?.('Gagal mengekspor PDF');
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <section id="dash">
      <div className="bar noprint dashboard-filterbar">
        <div className="bar-group dashboard-filter-controls">
          <label htmlFor="sy">Tahun utama</label>
          <select
            id="sy"
            className="nataru-select"
            value={mainYear}
            onChange={(e) => setMainYear(Number(e.target.value))}
          >
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>

          <button
            type="button"
            className="ib"
            onClick={swapYears}
            title="Tukar tahun utama dan pembanding"
            style={{ padding: 7, marginLeft: 0 }}
          >
            <span className="mi">swap_horiz</span>
          </button>

          <label htmlFor="sc">Tahun pembanding</label>
          <select
            id="sc"
            className="nataru-select dashboard-comparison-select"
            value={compYear}
            onChange={(e) => setCompYear(Number(e.target.value))}
          >
            {comparisonYears.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <div className="bar-group dashboard-layer-filters">
          <label>Tampilkan di grafik</label>
          <button
            type="button"
            className={`ch ${layers.pred ? 'on' : ''}`}
            onClick={() => toggleLayer('pred')}
          >
            Prediksi
          </button>
          <button
            type="button"
            className={`ch ${layers.comp ? 'on' : ''}`}
            onClick={() => toggleLayer('comp')}
          >
            Pembanding {compYear}
          </button>
          <button
            type="button"
            className={`ch ${layers.cap ? 'on' : ''}`}
            onClick={() => toggleLayer('cap')}
          >
            Kapasitas
          </button>
          <button
            type="button"
            className={`ch ${layers.bar ? 'on' : ''}`}
            onClick={() => toggleLayer('bar')}
          >
            Perka
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#334155] bg-[#f8fbff] border border-[#dce8f8] rounded-lg px-2.5 py-1.5">
          <span className="font-bold text-[#0b2a5b]">Nominal:</span>
          <label className="inline-flex items-center gap-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showLabelMain}
              onChange={(e) => setShowLabelMain(e.target.checked)}
            />
            <span>Realisasi</span>
          </label>
          <label className="inline-flex items-center gap-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showLabelPred}
              onChange={(e) => setShowLabelPred(e.target.checked)}
            />
            <span>Prediksi</span>
          </label>
          <label className="inline-flex items-center gap-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showLabelComp}
              onChange={(e) => setShowLabelComp(e.target.checked)}
            />
            <span>Pembanding</span>
          </label>
        </div>

        <div className="hint dashboard-export">
          <button
            type="button"
            className="btn"
            disabled={pdfBusy}
            style={{
              padding: '7px 14px',
              minHeight: 36,
              fontSize: 12.5,
              borderRadius: 10
            }}
            onClick={handleExportPdf}
          >
            <span className="mi" style={{ fontSize: 17 }}>
              picture_as_pdf
            </span>
            {pdfBusy ? 'Membuat PDF...' : 'Ekspor PDF'}
          </button>
        </div>
      </div>

      <div className="poster">
        <div className="hd">
          <span className="mi">train</span>
          <div>
            <h1>{posko.title}</h1>
            <p>{headerSubtitle}</p>
          </div>
          <div className="tag">
            {hasHistYear ? (
              <>Sumber spreadsheet historis<br />Tahun {mainYear}</>
            ) : lastIdx < 0 ? (
              <>
                Belum ada data realisasi
                <br />
                Silakan input data harian
              </>
            ) : (
              <>
                Data realisasi s.d. {posko.dayShort(lastIdx)}{' '}
                {posko.dayDate(lastIdx).getFullYear()}
              </>
            )}
          </div>
        </div>
        {posko.mode === 'lebaran' && !posko.dateConfigured && (
          <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 text-amber-900 text-sm font-semibold">
            Tanggal awal rentang Lebaran {mainYear} belum dikonfigurasi. Atur tanggal mulai dan durasinya di Master Data → Rencana Operasi &amp; Kapasitas sebelum memakai tanggal dan penanda hari pada grafik.
          </div>
        )}

        <div className="poster-body">
          <div className="frame">
            {periodCards.map(({ title, a, b, color }) => {
              const x = rangeStats(R, a, b);
              const o = hasR ? pairStats(R, OP, a, b) : null;
              const pp = hasR ? pairStats(R, P, a, b) : null;
              const showNorm = posko.normalDays > 0 || a > 0;

              return (
                <div
                  key={title}
                  className="card"
                  style={{ '--c': color } as React.CSSProperties}
                >
                  <div className="pill">
                    <b>{title}</b>
                    <i>
                      {posko.dayShort(a)} s.d. {posko.dayShort(b)}{' '}
                      {posko.dayDate(b).getFullYear()}
                    </i>
                  </div>

                  <div className="mets">
                    <div className="m">
                      <b>
                        <span className="mi">trending_up</span>Puncak Harian
                      </b>
                      <div className="v">{x ? N(x.pk) : '–'}</div>
                      {x && (
                        <>
                          <DeltaLine
                            a={x.pk}
                            b={OP[x.pi]}
                            label={compLabel}
                          />
                          <DeltaLine
                            a={x.pk}
                            b={hasR ? P[x.pi] : null}
                            label={predLabel}
                          />
                        </>
                      )}
                      <small>
                        {x
                          ? `${HF[posko.dayDate(x.pi).getDay()]}, ${posko.dayShort(
                              x.pi
                            )} ${posko.dayDate(x.pi).getFullYear()}`
                          : 'Belum ada data'}
                      </small>
                    </div>

                    <div className="m">
                      <b>
                        <span className="mi">avg_pace</span>Rerata Harian
                      </b>
                      <div className="v">{x ? N(x.avg) : '–'}</div>
                      {x && (
                        <>
                          <DeltaLine
                            a={x.avg}
                            b={o?.avg}
                            label={compLabel}
                          />
                          <DeltaLine
                            a={x.avg}
                            b={hasR ? pp?.avg : null}
                            label={predLabel}
                          />
                          <DeltaLine
                            a={x.avg}
                            b={showNorm ? nv : null}
                            label={normLabel}
                          />
                        </>
                      )}
                      <small>{x ? 'penumpang per hari' : 'Belum ada data'}</small>
                    </div>
                  </div>
                </div>
              );
            })}

            <div
              className="card"
              style={{ '--c': '#0b5fd0' } as React.CSSProperties}
            >
              <div className="pill">
                <b>Periode Keseluruhan</b>
                <i>
                  {posko.dayShort(0)} s.d. {posko.dayShort(totalDays - 1)}{' '}
                  {posko.endDate.getFullYear()}
                </i>
              </div>

              <div className="mets">
                <div className="m">
                  <b>
                    <span className="mi">today</span>Hari Terakhir
                  </b>
                  <div className="v">{N(Rl)}</div>
                  {hasR && (
                    <>
                      <DeltaLine
                        a={Rl}
                        b={OP[li]}
                        label={compLabel}
                      />
                      <DeltaLine
                        a={Rl}
                        b={P[li]}
                        label={predLabel}
                      />
                    </>
                  )}
                  <small>
                    {hasR
                      ? `${HF[posko.dayDate(li).getDay()]}, ${posko.dayShort(
                          li
                        )} ${posko.dayDate(li).getFullYear()}`
                      : 'Belum ada data'}
                  </small>
                </div>

                <div className="m">
                  <b>
                    <span className="mi">avg_pace</span>Rerata Harian
                  </b>
                  <div className="v">{allStats ? N(allStats.avg) : '–'}</div>
                  {allStats && (
                    <>
                      <DeltaLine
                        a={allStats.avg}
                        b={oaStats?.avg}
                        label={compLabel}
                      />
                      <DeltaLine
                        a={allStats.avg}
                        b={hasR ? paStats?.avg : null}
                        label={predLabel}
                      />
                      <DeltaLine
                        a={allStats.avg}
                        b={nv}
                        label={normLabel}
                      />
                    </>
                  )}
                  <small>
                    {allStats ? `cakupan ${allStats.n} hari` : 'Belum ada data'}
                  </small>
                </div>

                <div className="m">
                  <b>
                    <span className="mi">groups</span>Kumulatif
                  </b>
                  <div className="v">{allStats ? N(allStats.sum) : '–'}</div>
                  {allStats && (
                    <>
                      <DeltaLine
                        a={allStats.sum}
                        b={ocStats?.sum}
                        label={compLabel}
                      />
                      <DeltaLine
                        a={allStats.sum}
                        b={hasR ? paStats?.sum : null}
                        label={predLabel}
                      />
                    </>
                  )}
                  <small>{allStats ? 'total penumpang' : 'Belum ada data'}</small>
                </div>
              </div>
            </div>
          </div>

          <div className="foot">
            {posko.mode === 'lebaran' ? (
              <>
                Ket: *) Periode kondisi normal adalah {posko.normalLabel} (7 hari sebelum {posko.period1.title}).
              </>
            ) : (
              <>
                Ket: *) Periode kondisi normal adalah{' '}
                {posko.dayShort(posko.period1.a)} s.d.{' '}
                {posko.dayShort(posko.period1.b)} (rerata harian{' '}
                {posko.period1.title} tahun utama).
              </>
            )}
          </div>

          <div className="chart">
            <svg
              ref={svgRef}
              viewBox={`0 0 1240 ${chartData.svgHeight}`}
              aria-label={`Grafik kombinasi ${posko.shortName}`}
            >
              <defs>
                <linearGradient id="gb" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#1565d8" />
                  <stop offset="100%" stopColor="#0b2a5b" />
                </linearGradient>
                {chartBands.map((band, index) => (
                  <clipPath key={`phase-label-clip-${index}`} id={`phase-label-clip-${index}`}>
                    <rect
                      x={chartData.L + band.a * chartData.bw + 2}
                      y={chartData.T}
                      width={Math.max(0, (band.b - band.a + 1) * chartData.bw - 4)}
                      height={30}
                    />
                  </clipPath>
                ))}
              </defs>

              {chartBands.map((band, index) => (
                <g key={`${band.a}-${band.b}-${band.label}`}>
                  <rect
                    x={chartData.L + band.a * chartData.bw}
                    y={chartData.T}
                    width={(band.b - band.a + 1) * chartData.bw}
                    height={chartData.H}
                    fill={band.fill}
                  />
                  <text
                    x={chartData.L + (band.a + band.b + 1) * chartData.bw / 2}
                    y={chartData.T + 15}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="700"
                    fill="#3e6296"
                    clipPath={`url(#phase-label-clip-${index})`}
                  >
                    {band.label}
                  </text>
                </g>
              ))}

              {[0, 1, 2, 3, 4, 5].map((i) => {
                const v = (chartData.top / 5) * i;
                const yPos = chartData.y(v);
                return (
                  <g key={i}>
                    <line
                      x1={chartData.L}
                      x2={chartData.W - chartData.Rr}
                      y1={yPos}
                      y2={yPos}
                      stroke={i === 0 ? '#cfe0f5' : '#ffffff'}
                      strokeWidth={i === 0 ? '1.4' : '1.3'}
                    />
                    <text
                      x={chartData.L - 10}
                      y={yPos + 4}
                      textAnchor="end"
                      fontSize="11"
                      fontWeight="600"
                      fill="#5c6f8c"
                    >
                      {N(v)}
                    </text>
                  </g>
                );
              })}

              {layers.bar && [0, 1, 2, 3, 4, 5].map((i) => {
                const value = (chartData.kt / 5) * i;
                const yPos = chartData.yk(value);
                return (
                  <g key={`trip-axis-${i}`}>
                    <line
                      x1={chartData.L}
                      x2={chartData.W - chartData.Rr}
                      y1={yPos}
                      y2={yPos}
                      stroke={i === 0 ? '#cfe0f5' : '#ffffff'}
                      strokeWidth={i === 0 ? '1.4' : '1.1'}
                    />
                    <text
                      x={chartData.W - chartData.Rr + 10}
                      y={yPos + 4}
                      textAnchor="start"
                      fontSize="11"
                      fontWeight="600"
                      fill="#5c6f8c"
                    >
                      {Math.round(value)}
                    </text>
                  </g>
                );
              })}

              <line
                x1={chartData.L}
                x2={chartData.L}
                y1={chartData.T}
                y2={chartData.lineBottom}
                stroke="#cfe0f5"
                strokeWidth="1.2"
              />
              {layers.bar && (
                <line
                  x1={chartData.W - chartData.Rr}
                  x2={chartData.W - chartData.Rr}
                  y1={chartData.barTop}
                  y2={chartData.T + chartData.H}
                  stroke="#cfe0f5"
                  strokeWidth="1.2"
                />
              )}

              <text
                transform={`translate(16 ${chartData.T + (chartData.lineBottom - chartData.T) / 2}) rotate(-90)`}
                textAnchor="middle"
                fontSize="11"
                fontWeight="700"
                fill="#0b2a5b"
              >
                Penumpang
              </text>
              {layers.bar && (
                <text
                  transform={`translate(${chartData.W - 14} ${
                  chartData.barTop + chartData.barHeight / 2
                  }) rotate(90)`}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="700"
                  fill="#0b2a5b"
                >
                  Jumlah KA (perka)
                </text>
              )}

              {layers.bar && chartData.hasRenopBars &&
                renopSeries.map((planK, d) => {
                  if (planK <= 0) return null;
                  const baseBottom = chartData.T + chartData.H;
                  const planTop = chartData.yk(planK);
                  const planRg = renopReguler[d] ?? planK;
                  const planTb = renopTambahan[d] ?? Math.max(0, planK - planRg);
                  const planRgTop = chartData.yk(planRg);
                  const planW = chartData.bw * 0.68;
                  const planX = chartData.X(d) - chartData.bw * 0.34;
                  const planRgHeight = Math.max(0, baseBottom - planRgTop);
                  const planTbHeight = Math.max(0, planRgTop - planTop);
                  const planPaxText = M.p[d] != null ? `${N(M.p[d])} penumpang · ` : '';

                  return (
                    <g key={`renop-bar-${d}`}>
                      <title>
                        {posko.dayShort(d)} {posko.dayDate(d).getFullYear()}: {planPaxText}
                        Renop Perka {mainYear} {planK} KA ({planRg} Reguler
                        {planTb > 0 ? ` + ${planTb} Tambahan` : ''})
                      </title>
                      <rect
                        x={planX}
                        y={planRgTop}
                        width={planW}
                        height={planRgHeight}
                        rx={planTb > 0 ? 0 : 2.5}
                        fill="url(#gb)"
                        opacity="1"
                        stroke="#ffffff"
                        strokeWidth="0.6"
                      />
                      {planTb > 0 && (
                        <rect
                          x={planX}
                          y={planTop}
                          width={planW}
                          height={planTbHeight}
                          rx="2.5"
                          fill="#4fb3f6"
                          stroke="#ffffff"
                          strokeWidth="0.6"
                        />
                      )}
                      {planRgHeight >= 15 && (
                        <text
                          x={planX + planW / 2}
                          y={planRgTop + 12}
                          textAnchor="middle"
                          fontSize="8.8"
                          fontWeight="700"
                          fill="#ffffff"
                        >
                          {planRg}
                        </text>
                      )}
                      {planTb > 0 && (
                        <text
                          x={planX + planW / 2}
                          y={planTbHeight >= 13 ? planTop + 10 : planTop - 3}
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="800"
                          fill="#0b2a5b"
                        >
                          {planTb}
                        </text>
                      )}
                    </g>
                  );
                })}

              {layers.bar && !chartData.hasRenopBars &&
                M.k.map((k, d) => {
                  if (k <= 0) return null;
                  const hasSplitInM = (M.tb[d] ?? 0) > 0;
                  const rg = hasSplitInM ? M.rg[d] : (renopReguler[d] ?? M.rg[d] ?? k);
                  const tb = hasSplitInM ? M.tb[d] : (renopTambahan[d] ?? M.tb[d] ?? Math.max(0, k - rg));
                  const baseBottom = chartData.T + chartData.H;
                  const yRgTop = chartData.yk(rg);
                  const yTotTop = chartData.yk(rg + tb);
                  const hRg = Math.max(0, baseBottom - yRgTop);
                  const hTb = Math.max(0, yRgTop - yTotTop);
                  const barX = chartData.X(d) - chartData.bw * 0.34;
                  const barW = chartData.bw * 0.68;
                  const barCenter = barX + barW / 2;
                  const paxTxt =
                    M.p[d] != null ? `${N(M.p[d])} penumpang · ` : '';

                  return (
                    <g key={`bar-${d}`}>
                      <title>
                        {posko.dayShort(d)} {posko.dayDate(d).getFullYear()}:{' '}
                        {paxTxt}
                        {rg} Reguler
                        {tb > 0 ? ` + ${tb} Tambahan` : ''} ({k} KA)
                      </title>
                      {rg > 0 && (
                        <>
                          <rect
                            x={barX}
                            y={yRgTop}
                            width={barW}
                            height={hRg}
                            rx={tb > 0 ? 0 : 2.5}
                            fill="url(#gb)"
                            opacity="1"
                            stroke="#ffffff"
                            strokeWidth="0.6"
                          />
                          {hRg >= 15 && (
                            <text
                              x={barCenter}
                              y={yRgTop + 12}
                              textAnchor="middle"
                              fontSize="8.8"
                              fontWeight="700"
                              fill="#ffffff"
                            >
                              {rg}
                            </text>
                          )}
                        </>
                      )}
                      {tb > 0 && (
                        <>
                          <rect
                            x={barX}
                            y={yTotTop}
                            width={barW}
                            height={hTb}
                            rx="2.5"
                            fill="#4fb3f6"
                            stroke="#ffffff"
                            strokeWidth="0.6"
                          />
                          <text
                            x={barCenter}
                            y={hTb >= 13 ? yTotTop + 10 : yTotTop - 3}
                            textAnchor="middle"
                            fontSize="8.5"
                            fontWeight="800"
                            fill="#0b2a5b"
                          >
                            {tb}
                          </text>
                        </>
                      )}
                      {rg > 0 && hRg < 15 && tb === 0 && (
                        <text
                          x={barCenter}
                          y={yRgTop - 4}
                          textAnchor="middle"
                          fontSize="8.8"
                          fontWeight="700"
                          fill="#0b2a5b"
                        >
                          {rg}
                        </text>
                      )}
                    </g>
                  );
                })}

              {holidayMarkers.map((hol) => (
                <g key={hol.label}>
                  <line
                    x1={chartData.X(hol.idx)}
                    x2={chartData.X(hol.idx)}
                    y1={chartData.T + 20}
                    y2={chartData.T + chartData.H}
                    stroke="#e5383b"
                    strokeDasharray="3 4"
                    strokeWidth="1.3"
                  />
                  <text
                    x={chartData.X(hol.idx)}
                    y={chartData.T + 30}
                    textAnchor="middle"
                    fontSize="9"
                    fontWeight="700"
                    fill="#e5383b"
                    stroke="#d8e8fc"
                    strokeWidth="3"
                    paintOrder="stroke"
                  >
                    {hol.label}
                  </text>
                </g>
              ))}

              {layers.cap && chartData.capPath && (
                <>
                  <path d={chartData.capPath} fill="none" stroke="#ffffff" strokeWidth="4.5" strokeDasharray="7 5" />
                  <path
                    d={chartData.capPath}
                    fill="none"
                    stroke="#10223f"
                    strokeWidth="1.9"
                    strokeDasharray="7 5"
                  />
                </>
              )}

              {layers.cap &&
                chartData.capSinglePts.map(([cx, cy], idx) => (
                  <line
                    key={`cap-single-${idx}`}
                    x1={cx - chartData.bw * 0.35}
                    x2={cx + chartData.bw * 0.35}
                    y1={cy}
                    y2={cy}
                    stroke="#10223f"
                    strokeWidth="2.2"
                    strokeDasharray="5 3"
                  />
                ))}

              {layers.pred && chartData.predPath && (
                <>
                  <path d={chartData.predPath} fill="none" stroke="#ffffff" strokeWidth="5.2" strokeDasharray="7 5" strokeLinecap="round" />
                  <path
                    d={chartData.predPath}
                    fill="none"
                    stroke="#a855f7"
                    strokeWidth="2.5"
                    strokeDasharray="7 5"
                    strokeLinecap="round"
                  />
                </>
              )}

              {layers.comp && chartData.compPath && (
                <>
                  <path d={chartData.compPath} fill="none" stroke="#ffffff" strokeWidth="5.3" strokeLinecap="round" />
                  <path
                    d={chartData.compPath}
                    fill="none"
                    stroke="#e6a700"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                  />
                </>
              )}

              {chartData.mainPath && (
                <>
                  <path d={chartData.mainPath} fill="none" stroke="#ffffff" strokeWidth="5.8" strokeLinecap="round" />
                  <path
                    d={chartData.mainPath}
                    fill="none"
                    stroke="#1749f5"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                </>
              )}

              {!chartData.hasChartData && (
                <g>
                  <rect
                    x={chartData.L + (chartData.W - chartData.L - chartData.Rr) / 2 - 175}
                    y={chartData.T + chartData.H / 2 - 20}
                    width="350"
                    height="36"
                    rx="10"
                    fill="#ffffff"
                    stroke="#cfe0f5"
                    strokeWidth="1.2"
                    opacity="0.94"
                  />
                  <text
                    x={chartData.L + (chartData.W - chartData.L - chartData.Rr) / 2}
                    y={chartData.T + chartData.H / 2 + 2}
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight="700"
                    fill="#5c6f8c"
                  >
                    Belum ada data realisasi untuk periode ini
                  </text>
                </g>
              )}

              {layers.pred &&
                P.map((v, d) => {
                  if (v == null) return null;
                  const cy = chartData.y(v);
                  const nextPrediction = d < P.length - 1 ? P[d + 1] : null;
                  const nextY = nextPrediction != null ? chartData.y(nextPrediction) : null;
                  const closeToNext = nextY != null && Math.abs(nextY - cy) < 15;
                  const closeToActual = M.p[d] != null && Math.abs(chartData.y(M.p[d] as number) - cy) < 18;
                  const isPeak = d === predictionPeakIndex;
                  const dy = cy < chartData.T + 26 ? 14 : closeToActual ? -18 : closeToNext ? -15 : -8;
                  return (
                    <g key={`pred-pt-${d}`}>
                      <circle
                        cx={chartData.X(d)}
                        cy={cy}
                        r={isPeak ? 4 : 2.8}
                        fill="#a855f7"
                        stroke="#ffffff"
                        strokeWidth="1.3"
                      />
                      <text
                        x={chartData.X(d)}
                        y={cy + dy}
                        textAnchor="middle"
                        fontSize={isPeak ? '10' : '8.2'}
                        fontWeight="800"
                        fill="#a855f7"
                        stroke="#ffffff"
                        strokeWidth="3.5"
                        paintOrder="stroke"
                      >
                        {N(v)}
                      </text>
                      {showLabelPred && (
                        <text
                          x={chartData.X(d)}
                          y={cy + dy}
                          textAnchor="middle"
                          fontSize={isPeak ? '10' : '8.2'}
                          fontWeight="800"
                          fill="#a855f7"
                          stroke="#ffffff"
                          strokeWidth="3.5"
                          paintOrder="stroke"
                        >
                          {N(v)}
                        </text>
                      )}
                    </g>
                  );
                })}

              {layers.comp &&
                O.p.map((v, d) => {
                  if (v == null) return null;
                  const cy = chartData.y(v);
                  const isPeak = d === chartData.po;
                  const dy = cy > chartData.T + chartData.H - 22 ? -9 : 13;
                  return (
                    <g key={`comp-pt-${d}`}>
                      <circle
                        cx={chartData.X(d)}
                        cy={cy}
                        r={isPeak ? 4 : 2.6}
                        fill="#e6a700"
                        stroke="#ffffff"
                        strokeWidth="1.3"
                      />
                      <text
                        x={chartData.X(d)}
                        y={cy + dy}
                        textAnchor="middle"
                        fontSize={isPeak ? '9.2' : '8'}
                        fontWeight="800"
                        fill="#d99b00"
                        stroke="#ffffff"
                        strokeWidth="3.5"
                        paintOrder="stroke"
                      >
                        {N(v)}
                      </text>
                      {showLabelComp && (
                        <text
                          x={chartData.X(d)}
                          y={cy + dy}
                          textAnchor="middle"
                          fontSize={isPeak ? '9.2' : '8'}
                          fontWeight="800"
                          fill="#d99b00"
                          stroke="#ffffff"
                          strokeWidth="3.5"
                          paintOrder="stroke"
                        >
                          {N(v)}
                        </text>
                      )}
                    </g>
                  );
                })}

              {M.p.map((v, d) => {
                if (v == null) return null;
                const cy = chartData.y(v);
                const prevV = d > 0 ? M.p[d - 1] : null;
                const prevY = prevV != null ? chartData.y(prevV) : null;
                const tooHigh = cy < chartData.T + 26;
                const nearPrev =
                  prevY != null && Math.abs(cy - prevY) < 13 && d % 2 === 1;
                const predictionY = P[d] != null ? chartData.y(P[d] as number) : null;
                const overlapsPrediction = predictionY != null && Math.abs(predictionY - cy) < 18;
                const dy = tooHigh ? 14 : overlapsPrediction ? 17 : nearPrev ? -15 : -8;
                const isPeak = d === chartData.pm;
                return (
                  <g key={`pt-${d}`}>
                    <circle
                      cx={chartData.X(d)}
                      cy={cy}
                      r={isPeak ? 4.4 : 3.1}
                      fill="#1749f5"
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    />
                    <text
                      x={chartData.X(d)}
                      y={cy + dy}
                      textAnchor="middle"
                      fontSize={isPeak ? '10' : '8.4'}
                      fontWeight={isPeak ? '800' : '700'}
                      fill="#1749f5"
                      stroke="#ffffff"
                      strokeWidth="3.5"
                      paintOrder="stroke"
                    >
                      {N(v)}
                    </text>
                    {showLabelMain && (
                      <text
                        x={chartData.X(d)}
                        y={cy + dy}
                        textAnchor="middle"
                        fontSize={isPeak ? '10' : '8.4'}
                        fontWeight={isPeak ? '800' : '700'}
                        fill="#1749f5"
                        stroke="#ffffff"
                        strokeWidth="3.5"
                        paintOrder="stroke"
                      >
                        {N(v)}
                      </text>
                    )}
                  </g>
                );
              })}

              {Array.from({ length: totalDays }, (_, d) => {
                const xDate = posko.dayDate(d);
                const w = xDate.getDay();
                const isHol = holidayMarkers.some((h) => h.idx === d);
                const isHolOrSun = w === 0 || isHol;
                const isSat = w === 6 && !isHolOrSun;
                const col = isHolOrSun ? '#e5383b' : '#0b2a5b';
                const by = chartData.T + chartData.H;
                const cx = chartData.X(d);
                const compactAxis = totalDays > 34;
                return (
                  <g key={`axis-${d}`}>
                    <text
                      x={cx}
                      y={by + 16}
                      textAnchor="middle"
                      fontSize={compactAxis ? '8.2' : '9.6'}
                      fontWeight="800"
                      fill={col}
                    >
                      {posko.dayShort(d)}
                    </text>
                    {(isHolOrSun || isSat) && (
                      <rect
                        x={cx - chartData.bw * 0.44}
                        y={by + 20}
                        width={chartData.bw * 0.88}
                        height={13}
                        rx="3.5"
                        fill={isHolOrSun ? '#e5383b' : '#fde8e8'}
                      />
                    )}
                    <text
                      x={cx}
                      y={by + 29.5}
                      textAnchor="middle"
                      fontSize={compactAxis ? '7.8' : '8.8'}
                      fontWeight="700"
                      fill={
                        isHolOrSun ? '#ffffff' : isSat ? '#c92a2a' : '#10223f'
                      }
                    >
                      {HR[w]}
                    </text>
                    <text
                      x={cx}
                      y={by + 44}
                      textAnchor="middle"
                      fontSize={compactAxis ? '7.6' : '8.5'}
                      fontWeight="600"
                      fill="#5c6f8c"
                    >
                      {posko.dayHLabel(d)}
                    </text>
                  </g>
                );
              })}

              {monthGroups.map((grp) => {
                const startX = chartData.L + grp.startIdx * chartData.bw + 4;
                const spanW = Math.max(
                  8,
                  (grp.endIdx - grp.startIdx + 1) * chartData.bw - 8
                );
                const midX =
                  chartData.L +
                  ((grp.startIdx + grp.endIdx + 1) / 2) * chartData.bw;
                const by = chartData.T + chartData.H;
                return (
                  <g key={grp.key}>
                    <path
                      d={`M${startX} ${by + 54}v5h${spanW}v-5`}
                      fill="none"
                      stroke="#8fb4e6"
                      strokeWidth="1.5"
                    />
                    <text
                      x={midX}
                      y={by + 74}
                      textAnchor="middle"
                      fontSize="10.5"
                      fontWeight="800"
                      fill="#0b2a5b"
                      letterSpacing="2"
                    >
                      {grp.label}
                    </text>
                  </g>
                );
              })}

              {chartData.legendItems.map((item, idx) => {
                const { x: startX, y: ly } = chartData.legendPositions[idx];
                return (
                  <g key={item.label}>
                    {item.type === 'bar' ? (
                      <rect
                        x={startX}
                        y={ly - 9}
                        width="14"
                        height="10"
                        rx="2"
                        fill={item.color}
                      />
                    ) : (
                      <>
                        <line
                          x1={startX}
                          x2={startX + 22}
                          y1={ly - 4}
                          y2={ly - 4}
                          stroke={item.color}
                          strokeWidth="2.8"
                          strokeDasharray={item.dash || undefined}
                        />
                        {item.type === 'dotline' && (
                          <circle
                            cx={startX + 11}
                            cy={ly - 4}
                            r="3.2"
                            fill={item.color}
                          />
                        )}
                      </>
                    )}
                    <text
                      x={startX + (item.type === 'bar' ? 19 : 27)}
                      y={ly}
                      fontSize="11"
                      fontWeight="600"
                      fill="#10223f"
                    >
                      {item.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {isNataru ? (
            <div className="subbar">
              <div className="subbar-card">
                <small>
                  <span className="mi">event_repeat</span>
                  {posko.period3 ? posko.period3.title : posko.period1.title} (
                  {posko.period3
                    ? `${posko.dayShort(posko.period3.a)}–${posko.dayShort(
                        posko.period3.b
                      )}`
                    : `${posko.dayShort(posko.period1.a)}–${posko.dayShort(
                        posko.period1.b
                      )}`}
                  )
                </small>
                <b>
                  {posko.period3
                    ? periodSummaries.pascaNataru
                      ? `${N(periodSummaries.pascaNataru.sum)} pnp`
                      : '–'
                    : periodSummaries.praNataru
                    ? `${N(periodSummaries.praNataru.sum)} pnp`
                    : '–'}
                </b>
                <span className="meta">
                  {posko.period3
                    ? periodSummaries.pascaNataru
                      ? `Rerata ${N(periodSummaries.pascaNataru.avg)}/hari${
                          pascaYoY != null
                            ? ` · ${pascaYoY >= 0 ? '+' : ''}${pascaYoY.toFixed(1)}% vs ${compYear}`
                            : ''
                        }`
                      : `Belum ada data ${posko.period3.title}`
                    : periodSummaries.praNataru
                    ? `Rerata ${N(periodSummaries.praNataru.avg)}/hari`
                    : `Belum ada data ${posko.period1.title}`}
                </span>
              </div>

              <div className="subbar-card">
                <small>
                  <span className="mi">compare_arrows</span>Pertumbuhan Harian (vs H-1)
                </small>
                <b
                  style={{
                    color:
                      lastDayPctPrev == null
                        ? 'var(--navy)'
                        : lastDayPctPrev >= 0
                        ? 'var(--up)'
                        : 'var(--dn)'
                  }}
                >
                  {lastDayPctPrev != null
                    ? `${lastDayPctPrev >= 0 ? '↑' : '↓'} ${Math.abs(
                        lastDayPctPrev
                      ).toLocaleString('id-ID', {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1
                      })}%`
                    : '–'}
                </b>
                <span className="meta">
                  {hasR
                    ? `${posko.dayShort(li)}${
                        lastDayDiff != null
                          ? ` (${lastDayDiff >= 0 ? '+' : ''}${N(lastDayDiff)} pnp)`
                          : ' · banding hari sebelumnya'
                      }`
                    : 'Belum ada data realisasi'}
                </span>
              </div>

              <div className="subbar-card">
                <small>
                  <span className="mi">calendar_month</span>Kumulatif Bulan Des {mainYear}
                </small>
                <b>
                  {periodSummaries.decTotal != null
                    ? N(periodSummaries.decTotal)
                    : '–'}
                </b>
                <span className="meta">
                  Termasuk 1–10 Des:{' '}
                  {effectiveDecPrePosko > 0 ? N(effectiveDecPrePosko) : 'belum diisi'}
                </span>
              </div>

              <div className="subbar-card">
                <small>
                  <span className="mi">date_range</span>Kumulatif Bulan Jan {mainYear + 1}
                </small>
                <b>
                  {periodSummaries.janTotal != null
                    ? N(periodSummaries.janTotal)
                    : '–'}
                </b>
                <span className="meta">
                  Cakupan Jan {mainYear + 1} (s.d. {posko.dayShort(totalDays - 1)})
                </span>
              </div>
            </div>
          ) : (
            <div className="subbar">
              <div className="subbar-card">
                <small>
                  <span className="mi">event_repeat</span>
                  {posko.period3 ? posko.period3.title : posko.period1.title}
                </small>
                <b>
                  {posko.period3
                    ? periodSummaries.pascaNataru
                      ? `${N(periodSummaries.pascaNataru.sum)} pnp`
                      : '–'
                    : periodSummaries.praNataru
                    ? `${N(periodSummaries.praNataru.sum)} pnp`
                    : '–'}
                </b>
                <span className="meta">
                  {posko.period3
                    ? periodSummaries.pascaNataru
                      ? `Rerata ${N(periodSummaries.pascaNataru.avg)}/hari`
                      : 'Belum ada data'
                    : periodSummaries.praNataru
                    ? `Rerata ${N(periodSummaries.praNataru.avg)}/hari`
                    : 'Belum ada data'}
                </span>
              </div>

              <div className="subbar-card">
                <small>
                  <span className="mi">compare_arrows</span>Pertumbuhan Harian (vs H-1)
                </small>
                <b
                  style={{
                    color:
                      lastDayPctPrev == null
                        ? 'var(--navy)'
                        : lastDayPctPrev >= 0
                        ? 'var(--up)'
                        : 'var(--dn)'
                  }}
                >
                  {lastDayPctPrev != null
                    ? `${lastDayPctPrev >= 0 ? '↑' : '↓'} ${Math.abs(
                        lastDayPctPrev
                      ).toLocaleString('id-ID', {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1
                      })}%`
                    : '–'}
                </b>
                <span className="meta">
                  {hasR
                    ? `${posko.dayShort(li)}${
                        lastDayDiff != null
                          ? ` (${lastDayDiff >= 0 ? '+' : ''}${N(lastDayDiff)} pnp)`
                          : ' · banding hari sebelumnya'
                      }`
                    : 'Belum ada data realisasi'}
                </span>
              </div>

              <div className="subbar-card">
                <small>
                  <span className="mi">train</span>
                  {posko.period2.title}
                </small>
                <b>
                  {periodSummaries.nataru
                    ? `${N(periodSummaries.nataru.sum)} pnp`
                    : '–'}
                </b>
                <span className="meta">
                  {periodSummaries.nataru
                    ? `Rerata ${N(periodSummaries.nataru.avg)}/hari`
                    : 'Belum ada data'}
                </span>
              </div>

              <div className="subbar-card">
                <small>
                  <span className="mi">fact_check</span>Cakupan &amp; Okupansi
                </small>
                <b>
                  {panelData.filledCount} / {totalDays} hari
                </b>
                <span className="meta">
                  Load factor rerata:{' '}
                  {panelData.lfAvg != null
                    ? `${panelData.lfAvg.toFixed(1)}%`
                    : '–'}
                </span>
              </div>
            </div>
          )}

          <div className="print-only print-p2-hd">
            <b>Ringkasan Operasi &amp; Analisis · {posko.shortName}</b>
            <span>{headerSubtitle}</span>
          </div>

          <div className="panels">
            <div className="pn">
              <h3>
                <span className="mi">leaderboard</span>5 Hari Tersibuk
              </h3>
              <table className="nataru-table">
                <thead>
                  <tr>
                    <th>Tanggal</th>
                    <th className="r">Penumpang</th>
                    <th className="r">Perka</th>
                    <th className="r">Load Factor</th>
                  </tr>
                </thead>
                <tbody>
                  {panelData.busyDays.length ? (
                    panelData.busyDays.map(([v, i]) => {
                      const perka = M.k[i] || 0;
                      const cap = perka * settings.seatsPerTrain;
                      const lf = perka > 0 && cap > 0 ? (v / cap) * 100 : null;
                      const barColor =
                        lf == null
                          ? '#8fb4e6'
                          : lf >= 90
                          ? '#e5383b'
                          : lf >= 70
                          ? '#1565d8'
                          : '#4fb3f6';
                      return (
                        <tr key={i}>
                          <td>
                            {HR[posko.dayDate(i).getDay()]},{' '}
                            {posko.dayShort(i)}
                          </td>
                          <td className="r">
                            <b>{N(v)}</b>
                          </td>
                          <td className="r">{perka > 0 ? perka : '–'}</td>
                          <td className="r">
                            {lf != null ? (
                              <>
                                <span className="lf-track">
                                  <span
                                    className="lf-fill"
                                    style={{
                                      width: `${Math.min(lf, 100)}%`,
                                      background: barColor
                                    }}
                                  />
                                </span>
                                <b>{lf.toFixed(0)}%</b>
                              </>
                            ) : (
                              '–'
                            )}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td
                        colSpan={4}
                        style={{ color: 'var(--mut)', padding: '10px 4px' }}
                      >
                        Belum ada realisasi pada posko ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="pn">
              <h3>
                <span className="mi">insights</span>Ringkasan Operasi
              </h3>
              <div className="kv">
                <span>Total perjalanan</span>
                <b>{N(panelData.totalPerka)} KA</b>
              </div>
              <div className="kv">
                <span>Load factor rerata</span>
                <b>
                  {panelData.lfAvg == null
                    ? '–'
                    : `${panelData.lfAvg.toFixed(1)}%`}
                </b>
              </div>
              <div className="kv">
                <span>Ketepatan berangkat</span>
                <b>
                  {panelData.sumTotalTrip
                    ? `${(
                        (panelData.sumBt / panelData.sumTotalTrip) *
                        100
                      ).toFixed(1)}%`
                    : '–'}
                </b>
              </div>
              <div className="kv">
                <span>Ketepatan datang</span>
                <b>
                  {panelData.sumTotalTrip
                    ? `${(
                        (panelData.sumDt / panelData.sumTotalTrip) *
                        100
                      ).toFixed(1)}%`
                    : '–'}
                </b>
              </div>
              <div className="kv">
                <span>Gangguan tercatat</span>
                <b>{panelData.seasonIncidents.length}</b>
              </div>
            </div>

            <div className="pn">
              <h3>
                <span className="mi">lightbulb</span>Catatan Analisis
              </h3>
              <ul>
                <li>
                  {panelData.peakDay ? (
                    <>
                      Puncak harian tercatat{' '}
                      <b>{N(panelData.peakDay[0])} penumpang</b> pada{' '}
                      {HF[posko.dayDate(panelData.peakDay[1]).getDay()]},{' '}
                      {posko.dayShort(panelData.peakDay[1])}.
                    </>
                  ) : (
                    'Belum ada realisasi penumpang yang masuk pada periode posko ini.'
                  )}
                </li>
                <li>
                  {panelData.highLfCount ? (
                    <>
                      Terdapat <b>{panelData.highLfCount} hari</b> dengan load
                      factor ≥ 90% yang memerlukan perhatian kapasitas.
                    </>
                  ) : (
                    'Belum ada hari dengan load factor ≥ 90%.'
                  )}
                </li>
                <li>
                  {isNataru ? (
                    <>
                      Prediksi memakai asumsi kenaikan{' '}
                      <b>{settings.growthPct}%</b> dari rerata 2 tahun
                      sebelumnya (dapat diubah di Master Data).
                    </>
                  ) : (
                    <>
                      Profil posko aktif: <b>{posko.shortName}</b> (
                      {totalDays} hari). Anda dapat beralih kembali ke mode
                      Nataru atau membuat Posko Kustom di Master Data.
                    </>
                  )}
                </li>
              </ul>
            </div>

            <div className="pn">
              <h3>
                <span className="mi">leaderboard</span>5 Stasiun Teramai
              </h3>
              {(() => {
                const totals = new Map<string, number>();
                for (let d = 0; d < totalDays; d += 1) {
                  const rec = dailyMap[dateKey(posko.dayDate(d))];
                  if (!rec?.passengers) continue;
                  Object.entries(rec.passengers).forEach(([stId, val]) => {
                    const num = Number(val) || 0;
                    if (num > 0) totals.set(stId, (totals.get(stId) || 0) + num);
                  });
                }
                const grandTotal = Array.from(totals.values()).reduce((a, b) => a + b, 0);
                const top5 = Array.from(totals.entries())
                  .map(([stId, total]) => ({
                    id: stId,
                    name:
                      DEFAULT_STATIONS.find((s) => s.id === stId)?.name ??
                      stId,
                    total
                  }))
                  .sort((a, b) => b.total - a.total)
                  .slice(0, 5);

                if (top5.length === 0) {
                  return (
                    <p className="text-xs text-[#64748b] m-0">
                      Belum ada data penumpang per stasiun pada periode posko ini.
                    </p>
                  );
                }

                const maxTotal = top5[0].total || 1;
                return (
                  <div className="space-y-2.5">
                    {top5.map((st, idx) => {
                      const share = grandTotal > 0 ? ((st.total / grandTotal) * 100).toFixed(1) : '0.0';
                      const barPct = Math.round((st.total / maxTotal) * 100);
                      return (
                        <div key={st.id}>
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="font-semibold text-[#0b2a5b]">
                              {idx + 1}. {st.name}
                            </span>
                            <span className="text-[#334155] font-bold">
                              {N(st.total)} <span className="font-normal text-[#64748b]">({share}%)</span>
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-[#e2e8f0] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#1565d8] rounded-full"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
            <div className="pn">
              <h3>
                <span className="mi">warning</span>Rekapitulasi Gangguan
              </h3>
              <table className="nataru-table" style={{ width: '100%', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>Klasifikasi</th>
                    <th className="r">Jumlah</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(panelData.byClass).length ? (
                    Object.entries(panelData.byClass).map(([cls, count]) => (
                      <tr key={cls}>
                        <td style={{ padding: '6px 4px' }}>{cls}</td>
                        <td style={{ padding: '6px 4px', textAlign: 'right', fontWeight: 700 }}>
                          {count}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={2} style={{ padding: '6px 4px', color: '#526b8c' }}>
                        Tidak ada gangguan tercatat.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="src">
          <b>Sumber:</b>{' '}
          {hasHistYear
            ? `Spreadsheet historis VOLPEN/PERKA ${mainYear} (volume penumpang, perjalanan KA, dan kapasitas).`
            : `Data ${posko.shortName} (volume penumpang, perjalanan KA, dan gangguan).`}{' '}
          {hasHistYear ? 'Ketepatan dan gangguan tetap memakai data operasional yang tersimpan.' : ''}{' '}
          {isNataru
            ? 'Prediksi = rerata 2 tahun sebelumnya × faktor pertumbuhan. '
            : ''}
          Kapasitas = jumlah perjalanan × {settings.seatsPerTrain} kursi.
        </div>
      </div>
    </section>
  );
};
