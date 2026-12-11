import React, { useMemo, useRef, useState } from 'react';
import {
  buildCustomRangeSeries,
  buildDailyAnalysis,
  buildPeriodSummaries,
  buildPrediction,
  buildSeries,
  catmullRomPath,
  dateKey,
  getEffectiveDecPrePosko,
  HF,
  HR,
  MF,
  N,
  pairStats,
  rangeStats,
  resolvePoskoConfig
} from '../constants/initialData';
import { DailyRecord, HistoryMap, Incident, MainSettings } from '../types';
import { exportDashboardPdf, PdfCardItem, PdfSubCardItem } from '../utils/exportPdf';

interface DashboardViewProps {
  history: HistoryMap;
  dailyMap: Record<string, DailyRecord>;
  incidents: Incident[];
  settings: MainSettings;
  onToast?: (msg: string) => void;
}

interface DeltaProps {
  a: number | null | undefined;
  b: number | null | undefined;
  label: string;
}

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
  dailyMap,
  incidents,
  settings,
  onToast
}) => {
  const [mainYear, setMainYear] = useState<number>(2026);
  const [compYear, setCompYear] = useState<number>(2025);
  const [layers, setLayers] = useState({
    pred: true,
    comp: true,
    cap: true,
    bar: true
  });
  const [pdfBusy, setPdfBusy] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const posko = useMemo(
    () => resolvePoskoConfig(settings, mainYear),
    [settings, mainYear]
  );
  const isNataru = posko.mode === 'nataru';
  const totalDays = posko.totalDays;

  const years = useMemo(() => {
    const arr: number[] = [];
    for (let y = 2019; y <= 2027; y++) arr.push(y);
    return arr;
  }, []);

  const M = useMemo(
    () =>
      isNataru
        ? buildSeries(mainYear, history, dailyMap, settings)
        : buildCustomRangeSeries(posko.startDate, totalDays, dailyMap),
    [isNataru, mainYear, history, dailyMap, settings, posko.startDate, totalDays]
  );
  const O = useMemo(
    () =>
      isNataru
        ? buildSeries(compYear, history, dailyMap, settings)
        : {
            p: Array(totalDays).fill(null) as (number | null)[],
            k: [] as number[],
            rg: [] as number[],
            tb: [] as number[]
          },
    [isNataru, compYear, history, dailyMap, settings, totalDays]
  );
  const P = useMemo(
    () =>
      isNataru
        ? buildPrediction(mainYear, history, dailyMap, settings.growthPct, settings)
        : (Array(totalDays).fill(null) as (number | null)[]),
    [isNataru, mainYear, history, dailyMap, settings, totalDays]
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
  const nrm = rangeStats(R, posko.period1.a, posko.period1.b);
  const nv = nrm ? nrm.avg : null;

  const li = hasR ? lastIdx : 0;
  const allStats = rangeStats(R, 0, totalDays - 1);
  const oaStats =
    isNataru && hasR ? pairStats(R, OP, 0, totalDays - 1) : null;
  const Rl = hasR ? R[li] : null;
  const paStats = isNataru && hasR ? pairStats(R, P, 0, totalDays - 1) : null;
  const ocStats = isNataru && hasR ? pairStats(R, OP, 0, totalDays - 1) : null;

  const hasHistYear = Boolean(history[String(mainYear)]?.p);
  const effectiveDecPrePosko = isNataru
    ? getEffectiveDecPrePosko(mainYear, settings.decPrePosko ?? 0, hasHistYear)
    : 0;
  const periodSummaries = useMemo(
    () =>
      isNataru
        ? buildPeriodSummaries(R, effectiveDecPrePosko, posko)
        : {
            praNataru: rangeStats(R, posko.period1.a, posko.period1.b),
            nataru: rangeStats(R, posko.period2.a, posko.period2.b),
            pascaNataru: posko.period3
              ? rangeStats(R, posko.period3.a, posko.period3.b)
              : null,
            totalPosko: rangeStats(R, 0, totalDays - 1),
            decTotal: null,
            janTotal: null
          },
    [isNataru, R, effectiveDecPrePosko, posko, totalDays]
  );

  const dailyAnalysis = useMemo(
    () =>
      isNataru
        ? buildDailyAnalysis(
            mainYear,
            R,
            OP,
            effectiveDecPrePosko,
            posko.dayDate,
            totalDays,
            hasHistYear
          )
        : [],
    [isNataru, mainYear, R, OP, effectiveDecPrePosko, posko, totalDays, hasHistYear]
  );
  const lastDayAnalysis = isNataru && hasR ? dailyAnalysis[li] : undefined;
  const prevDayVal = hasR && li > 0 ? R[li - 1] : null;
  const lastDayDiff =
    Rl != null && prevDayVal != null ? Rl - prevDayVal : null;
  const lastDayPctPrev = isNataru
    ? lastDayAnalysis?.pctPrevDay ?? null
    : Rl != null && prevDayVal != null && prevDayVal > 0
    ? ((Rl - prevDayVal) / prevDayVal) * 100
    : null;

  const pascaCompPair =
    isNataru && posko.period3 && hasR
      ? pairStats(R, OP, posko.period3.a, posko.period3.b)
      : null;
  const pascaYoY =
    isNataru &&
    periodSummaries.pascaNataru &&
    pascaCompPair &&
    pascaCompPair.sum > 0
      ? ((periodSummaries.pascaNataru.sum - pascaCompPair.sum) /
          pascaCompPair.sum) *
        100
      : null;

  const periodCards = [posko.period1, posko.period2];
  const compLabel = isNataru ? `dari Tahun ${compYear}` : 'dari Pembanding';
  const predLabel = isNataru ? `dari Prediksi ${mainYear}` : 'dari Target';
  const normLabel = isNataru
    ? 'dari Kondisi Normal*'
    : `dari ${posko.period1.title}*`;

  // Month brackets for X-axis (works for 1, 2, or 3 months seamlessly)
  const monthGroups = useMemo(() => {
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
    const H = 304;
    const W = 1240;
    const bw = (W - L - Rr) / totalDays;
    const X = (d: number) => L + (d + 0.5) * bw;

    const isHistoricalMain = isNataru && mainYear <= 2025 && hasHistYear;
    const visibleCompP: (number | null)[] =
      isNataru && layers.comp
        ? isHistoricalMain
          ? O.p
          : O.p.map((v, d) => (M.p[d] != null ? v : null))
        : [];
    const visiblePredP: (number | null)[] =
      isNataru && layers.pred
        ? isHistoricalMain
          ? P
          : P.map((v, d) => (M.p[d] != null ? v : null))
        : [];

    const allVals = [
      ...M.p.filter((v): v is number => v != null),
      ...visibleCompP.filter((v): v is number => v != null),
      ...visiblePredP.filter((v): v is number => v != null),
      ...(layers.cap
        ? M.k
            .filter((k) => k > 0)
            .map((k) => k * settings.seatsPerTrain)
        : [])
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
    const y = (v: number) => T + H * (1 - v / top);

    const hasAnyTrips = M.k.some((k) => k > 0);
    const kmax = hasAnyTrips ? Math.max(...M.k) : 1;
    const kt = hasAnyTrips
      ? Math.max(50, Math.ceil((kmax * 2.8) / 50) * 50)
      : 50;
    const yk = (v: number) => T + H * (1 - v / kt);

    const capPts: ([number, number] | null)[] = M.k.map((k, d) =>
      k > 0 ? [X(d), y(k * settings.seatsPerTrain)] : null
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

    const hasTambahan = M.tb.some((v) => v > 0);
    const hasChartData = hasR || hasAnyTrips;

    const legendItems = [
      {
        type: 'line' as const,
        color: '#10223f',
        label: isNataru
          ? `Kapasitas Tempat Duduk ${mainYear}`
          : 'Kapasitas Tempat Duduk',
        dash: '7 5',
        key: 'cap' as const
      },
      ...(isNataru
        ? [
            {
              type: 'line' as const,
              color: '#ff7a1a',
              label: `Prediksi Volpen ${mainYear}`,
              dash: '',
              key: 'pred' as const
            }
          ]
        : []),
      {
        type: 'dotline' as const,
        color: '#0b2a5b',
        label: isNataru ? `Volpen ${mainYear}` : `Volpen ${posko.shortName}`,
        dash: '',
        key: null
      },
      ...(isNataru
        ? [
            {
              type: 'line' as const,
              color: '#4fb3f6',
              label: `Volpen ${compYear}`,
              dash: '',
              key: 'comp' as const
            }
          ]
        : []),
      ...(hasTambahan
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
      {
        type: 'bar' as const,
        color: '#1565d8',
        label: 'Perjalanan KA Reguler',
        dash: '',
        key: 'bar' as const
      }
    ].filter((item) => !item.key || layers[item.key]);

    const itemWidths = legendItems.map(
      (it) => (it.type === 'bar' ? 20 : 28) + it.label.length * 6.0 + 20
    );
    const totalLegendW =
      itemWidths.reduce((s, w) => s + w, 0) - (legendItems.length ? 20 : 0);
    const legendStartX = Math.max(L, L + (W - L - Rr - totalLegendW) / 2);

    return {
      L,
      Rr,
      T,
      H,
      W,
      bw,
      X,
      top,
      y,
      kt,
      yk,
      hasChartData,
      capPath: catmullRomPath(capPts),
      capSinglePts,
      predPath: isNataru ? catmullRomPath(toPts(visiblePredP)) : '',
      compPath: isNataru ? catmullRomPath(toPts(visibleCompP)) : '',
      mainPath: catmullRomPath(toPts(M.p)),
      pm,
      po,
      legendItems,
      itemWidths,
      legendStartX
    };
  }, [
    M,
    O,
    P,
    hasR,
    hasHistYear,
    isNataru,
    mainYear,
    compYear,
    posko.shortName,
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
        R[i] != null && k > 0 ? ([k, R[i] as number] as [number, number]) : null
      )
      .filter((x): x is [number, number] => x !== null);

    const totalPerka = M.k.reduce((a, b) => a + b, 0);

    const totalCapValid = ks.reduce(
      (a, x) => a + x[0] * settings.seatsPerTrain,
      0
    );
    const lfAvg =
      ks.length && totalCapValid > 0
        ? (ks.reduce((a, x) => a + x[1], 0) / totalCapValid) * 100
        : null;

    const startKey = dateKey(posko.startDate);
    const endKey = dateKey(posko.endDate);
    const seasonIncidents = incidents.filter(
      (x) => x.date >= startKey && x.date <= endKey
    );
    const byClass: Record<string, number> = {};
    seasonIncidents.forEach((x) => {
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
      const cap = k * settings.seatsPerTrain;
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

  const headerSubtitle = isNataru
    ? `Periode ${posko.startDate.getDate()} ${MF[posko.startDate.getMonth()]} ${posko.startDate.getFullYear()} s.d. ${posko.endDate.getDate()} ${MF[posko.endDate.getMonth()]} ${posko.endDate.getFullYear()} · Dibandingkan Tahun ${compYear}`
    : `Periode ${posko.dayShort(0)} ${posko.startDate.getFullYear()} s.d. ${posko.dayShort(
        totalDays - 1
      )} ${posko.endDate.getFullYear()} (${totalDays} hari operasional)`;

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
      const h1 = posko.period1.b;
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
          const o =
            isNataru && hasR ? pairStats(R, OP, a, b) : null;
          const pp = isNataru && hasR ? pairStats(R, P, a, b) : null;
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
                        pct: isNataru ? calcPct(x.pk, OP[x.pi]) : null,
                        label: compLabel,
                        tone: 'comp'
                      },
                      {
                        pct: isNataru && hasR ? calcPct(x.pk, P[x.pi]) : null,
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
                        pct: isNataru ? calcPct(x.avg, o?.avg) : null,
                        label: compLabel,
                        tone: 'comp'
                      },
                      {
                        pct: isNataru && hasR ? calcPct(x.avg, pp?.avg) : null,
                        label: predLabel,
                        tone: 'pred'
                      },
                      {
                        pct: calcPct(x.avg, a > 0 ? nv : null),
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
                      pct: isNataru ? calcPct(Rl, OP[li]) : null,
                      label: compLabel,
                      tone: 'comp' as const
                    },
                    {
                      pct: isNataru ? calcPct(Rl, P[li]) : null,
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
                      pct: isNataru ? calcPct(allStats.avg, oaStats?.avg) : null,
                      label: compLabel,
                      tone: 'comp' as const
                    },
                    {
                      pct: isNataru && hasR ? calcPct(allStats.avg, paStats?.avg) : null,
                      label: predLabel,
                      tone: 'pred' as const
                    },
                    {
                      pct: isNataru ? calcPct(allStats.avg, nv) : null,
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
                      pct: isNataru ? calcPct(allStats.sum, ocStats?.sum) : null,
                      label: compLabel,
                      tone: 'comp' as const
                    },
                    {
                      pct: isNataru && hasR ? calcPct(allStats.sum, paStats?.sum) : null,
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
          lastIdx < 0
            ? `Belum ada realisasi (${posko.shortName})`
            : `Realisasi s.d. ${posko.dayShort(lastIdx)} ${posko
                .dayDate(lastIdx)
                .getFullYear()}`,
        footnoteText: isNataru
          ? `Ket: *) Periode kondisi normal adalah ${posko.dayShort(
              posko.period1.a
            )} s.d. ${posko.dayShort(posko.period1.b)} (rerata harian ${
              posko.period1.title
            } tahun utama).`
          : `Ket: *) Basis pembanding normal menggunakan rerata harian ${posko.period1.title}.`,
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

  let lx = chartData.legendStartX;
  const ly = chartData.T + chartData.H + 102;

  return (
    <section id="dash">
      <div className="bar noprint">
        {isNataru ? (
          <div className="bar-group">
            <label htmlFor="sy">Tahun utama</label>
            <select
              id="sy"
              className="nataru-select"
              value={mainYear}
              onChange={(e) => setMainYear(Number(e.target.value))}
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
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
              className="nataru-select"
              value={compYear}
              onChange={(e) => setCompYear(Number(e.target.value))}
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="bar-group">
            <span className="tg" style={{ fontSize: 12, padding: '5px 10px' }}>
              Mode Posko: {posko.shortName} ({totalDays} hari)
            </span>
          </div>
        )}

        <span className="sp hidden md:inline-block" />

        <div className="bar-group">
          <label>Tampilkan di grafik</label>
          {isNataru && (
            <>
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
            </>
          )}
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

        <div className="hint">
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
            {lastIdx < 0 ? (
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

        <div className="poster-body">
          <div className="frame">
            {periodCards.map(({ title, a, b, color }) => {
              const x = rangeStats(R, a, b);
              const o =
                isNataru && hasR ? pairStats(R, OP, a, b) : null;
              const pp = isNataru && hasR ? pairStats(R, P, a, b) : null;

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
                            b={isNataru ? OP[x.pi] : null}
                            label={compLabel}
                          />
                          <DeltaLine
                            a={x.pk}
                            b={isNataru && hasR ? P[x.pi] : null}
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
                            b={isNataru ? o?.avg : null}
                            label={compLabel}
                          />
                          <DeltaLine
                            a={x.avg}
                            b={isNataru && hasR ? pp?.avg : null}
                            label={predLabel}
                          />
                          <DeltaLine
                            a={x.avg}
                            b={a > 0 ? nv : null}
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
                        b={isNataru ? OP[li] : null}
                        label={compLabel}
                      />
                      <DeltaLine
                        a={Rl}
                        b={isNataru ? P[li] : null}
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
                        b={isNataru ? oaStats?.avg : null}
                        label={compLabel}
                      />
                      <DeltaLine
                        a={allStats.avg}
                        b={isNataru && hasR ? paStats?.avg : null}
                        label={predLabel}
                      />
                      <DeltaLine
                        a={allStats.avg}
                        b={isNataru ? nv : null}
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
                        b={isNataru ? ocStats?.sum : null}
                        label={compLabel}
                      />
                      <DeltaLine
                        a={allStats.sum}
                        b={isNataru && hasR ? paStats?.sum : null}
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
            {isNataru ? (
              <>
                Ket: *) Periode kondisi normal adalah{' '}
                {posko.dayShort(posko.period1.a)} s.d.{' '}
                {posko.dayShort(posko.period1.b)} (rerata harian{' '}
                {posko.period1.title} tahun utama).
              </>
            ) : (
              <>
                Ket: *) Pembanding kondisi normal menggunakan rerata harian{' '}
                {posko.period1.title}. Profil posko dapat diatur di Master Data.
              </>
            )}
          </div>

          <div className="chart">
            <svg
              ref={svgRef}
              viewBox="0 0 1240 462"
              aria-label={`Grafik kombinasi ${posko.shortName}`}
            >
              <defs>
                <linearGradient id="gb" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#1565d8" />
                  <stop offset="100%" stopColor="#0b2a5b" />
                </linearGradient>
              </defs>

              {chartBands.map((band) => (
                <g key={band.label}>
                  <rect
                    x={chartData.L + band.a * chartData.bw}
                    y={chartData.T}
                    width={(band.b - band.a + 1) * chartData.bw}
                    height={chartData.H}
                    fill={band.fill}
                  />
                  <text
                    x={chartData.L + band.a * chartData.bw + 10}
                    y={chartData.T + 15}
                    textAnchor="start"
                    fontSize="10.5"
                    fontWeight="700"
                    fill="#3e6296"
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
                    {layers.bar && (
                      <text
                        x={chartData.W - chartData.Rr + 10}
                        y={yPos + 4}
                        textAnchor="start"
                        fontSize="11"
                        fontWeight="600"
                        fill="#5c6f8c"
                      >
                        {Math.round((chartData.kt / 5) * i)}
                      </text>
                    )}
                  </g>
                );
              })}

              <line
                x1={chartData.L}
                x2={chartData.L}
                y1={chartData.T}
                y2={chartData.T + chartData.H}
                stroke="#cfe0f5"
                strokeWidth="1.2"
              />
              {layers.bar && (
                <line
                  x1={chartData.W - chartData.Rr}
                  x2={chartData.W - chartData.Rr}
                  y1={chartData.T}
                  y2={chartData.T + chartData.H}
                  stroke="#cfe0f5"
                  strokeWidth="1.2"
                />
              )}

              <text
                transform={`translate(16 ${chartData.T + chartData.H / 2}) rotate(-90)`}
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
                    chartData.T + chartData.H / 2
                  }) rotate(90)`}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="700"
                  fill="#0b2a5b"
                >
                  Jumlah KA (perka)
                </text>
              )}

              {layers.bar &&
                M.k.map((k, d) => {
                  if (k <= 0) return null;
                  const rg = M.rg[d] ?? k;
                  const tb = M.tb[d] ?? 0;
                  const baseBottom = chartData.T + chartData.H;
                  const yRgTop = chartData.yk(rg);
                  const yTotTop = chartData.yk(rg + tb);
                  const hRg = Math.max(0, baseBottom - yRgTop);
                  const hTb = Math.max(0, yRgTop - yTotTop);
                  const barX = chartData.X(d) - chartData.bw * 0.34;
                  const barW = chartData.bw * 0.68;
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
                            opacity="0.9"
                          />
                          {hRg >= 15 && (
                            <text
                              x={chartData.X(d)}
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
                          />
                          <text
                            x={chartData.X(d)}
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
                          x={chartData.X(d)}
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
                <path
                  d={chartData.capPath}
                  fill="none"
                  stroke="#10223f"
                  strokeWidth="1.9"
                  strokeDasharray="7 5"
                />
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

              {isNataru && layers.pred && chartData.predPath && (
                <path
                  d={chartData.predPath}
                  fill="none"
                  stroke="#ff7a1a"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              )}

              {isNataru && layers.comp && chartData.compPath && (
                <path
                  d={chartData.compPath}
                  fill="none"
                  stroke="#4fb3f6"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
              )}

              {chartData.mainPath && (
                <path
                  d={chartData.mainPath}
                  fill="none"
                  stroke="#0b2a5b"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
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

              {M.p.map((v, d) => {
                if (v == null) return null;
                const cy = chartData.y(v);
                const prevV = d > 0 ? M.p[d - 1] : null;
                const prevY = prevV != null ? chartData.y(prevV) : null;
                const tooHigh = cy < chartData.T + 26;
                const nearPrev =
                  prevY != null && Math.abs(cy - prevY) < 13 && d % 2 === 1;
                const dy = tooHigh ? 14 : nearPrev ? -15 : -8;
                const isPeak = d === chartData.pm;
                return (
                  <g key={`pt-${d}`}>
                    <circle
                      cx={chartData.X(d)}
                      cy={cy}
                      r={isPeak ? 4.4 : 3.1}
                      fill="#0b2a5b"
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    />
                    <text
                      x={chartData.X(d)}
                      y={cy + dy}
                      textAnchor="middle"
                      fontSize={isPeak ? '10' : '8.4'}
                      fontWeight={isPeak ? '800' : '700'}
                      fill="#0b2a5b"
                      stroke="#ffffff"
                      strokeWidth="3.5"
                      paintOrder="stroke"
                    >
                      {N(v)}
                    </text>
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
                const startX = lx;
                lx += chartData.itemWidths[idx];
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
              {Object.entries(panelData.byClass).map(([cls, count]) => (
                <div className="kv sub" key={cls}>
                  <span>· {cls}</span>
                  <b>{count}</b>
                </div>
              ))}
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
          </div>
        </div>

        <div className="src">
          <b>Sumber:</b> Data {posko.shortName} (volume penumpang, perjalanan KA,
          dan gangguan).{' '}
          {isNataru
            ? 'Prediksi = rerata 2 tahun sebelumnya × faktor pertumbuhan. '
            : ''}
          Kapasitas = jumlah perjalanan × {settings.seatsPerTrain} kursi.
        </div>
      </div>
    </section>
  );
};
