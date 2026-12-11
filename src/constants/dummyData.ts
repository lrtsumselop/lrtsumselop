import { DailyRecord, Incident, Station, TripData } from '../types';
import { dateKey, INITIAL_HISTORY, seasonDate } from './initialData';

export const DUMMY_DEC_PRE_POSKO = 126020;

// Faktor variasi harian terhadap data 2025 (rata-rata sekitar +3,8% dengan fluktuasi realistis naik/turun)
const DAILY_GROWTH_FACTORS = [
  1.042, 0.968, 1.055, 1.031, 1.048, 1.064, 1.039, // Pra Nataru (11-17 Des)
  1.052, 1.046, 1.034, 1.062, 0.985, 1.044, 1.068, // Nataru awal (18-24 Des)
  1.054, 1.041, 1.028, 1.035, 1.072, 1.061, 1.078, // Natal - Akhir Des (25-31 Des)
  1.047, 1.062, 1.033, 0.974,                       // 1-4 Jan
  1.049, 1.032, 1.026, 1.041, 1.058, 1.024, 1.036  // Pasca Nataru (5-11 Jan)
];

// Bobot sebaran penumpang untuk 13 stasiun agar proporsi realistis & dinamis
const STATION_WEIGHTS = [
  0.145, 0.118, 0.096, 0.088, 0.082, 0.076, 0.071,
  0.066, 0.061, 0.056, 0.052, 0.047, 0.042
];

// Tambahan perjalanan KA pada hari-hari sibuk sehingga batang bertumpuk tampil jelas di grafik
const DUMMY_TB_SERIES = [
  0, 4, 4, 0, 0, 0, 0,
  0, 4, 4, 6, 8, 6, 6,
  8, 6, 6, 6, 8, 8, 16,
  14, 10, 8, 4, 4, 0, 0,
  0, 0, 0, 0
];

function distributePassengers(total: number, stations: Station[], dayIdx: number): Record<string, number> {
  const result: Record<string, number> = {};
  if (!stations.length) return result;

  const weights = stations.map((_, idx) => {
    const base = STATION_WEIGHTS[idx] ?? Math.max(0.025, 0.04 - idx * 0.002);
    // Sedikit variasi antar hari agar tiap stasiun tidak kaku
    const wave = 1 + (((dayIdx + idx) % 5) - 2) * 0.015;
    return base * wave;
  });

  const weightSum = weights.reduce((a, b) => a + b, 0);
  let assigned = 0;
  stations.forEach((st, idx) => {
    if (idx === stations.length - 1) {
      result[st.id] = Math.max(0, total - assigned);
    } else {
      const val = Math.round((total * weights[idx]) / weightSum);
      result[st.id] = val;
      assigned += val;
    }
  });
  return result;
}

export function buildDummySeasonPayload(
  seasonYear: number,
  stations: Station[]
): {
  decPrePosko: number;
  dailyRecords: { dateKey: string; passengers: Record<string, number>; trip: TripData }[];
  incidents: (Omit<Incident, 'updatedBy'>)[];
} {
  const basePax = INITIAL_HISTORY['2025'].p || [];
  const baseTrip = INITIAL_HISTORY['renop2026'].k || [];
  const dailyRecords: { dateKey: string; passengers: Record<string, number>; trip: TripData }[] = [];

  for (let d = 0; d < 32; d++) {
    const dt = seasonDate(seasonYear, d);
    const dk = dateKey(dt);
    const ref2025 = basePax[d] ?? 13000;
    const factor = DAILY_GROWTH_FACTORS[d] ?? 1.03;
    const totalPax = Math.round(ref2025 * factor);

    const totalK = baseTrip[d] ?? 96;
    const tb = Math.min(DUMMY_TB_SERIES[d] ?? 0, Math.max(0, totalK - 80));
    const rg = Math.max(0, totalK - tb);
    const sa = totalK >= 102 ? 17 : totalK >= 96 ? 16 : 15;
    const btRatio = d % 4 === 0 ? 0.96 : d % 3 === 0 ? 0.97 : 0.985;
    const dtRatio = d % 5 === 0 ? 0.95 : d % 2 === 0 ? 0.965 : 0.98;
    const bt = Math.min(totalK, Math.round(totalK * btRatio));
    const dtCount = Math.min(totalK, Math.round(totalK * dtRatio));

    dailyRecords.push({
      dateKey: dk,
      passengers: distributePassengers(totalPax, stations, d),
      trip: {
        sa,
        rg,
        tb,
        bt,
        dt: dtCount,
        total: rg + tb
      }
    });
  }

  const st1 = stations[0]?.name || 'Stasiun 1';
  const st3 = stations[2]?.name || 'Stasiun 3';
  const st5 = stations[4]?.name || 'Stasiun 5';
  const st7 = stations[6]?.name || 'Stasiun 7';
  const st9 = stations[8]?.name || 'Stasiun 9';

  const incidents: Omit<Incident, 'updatedBy'>[] = [
    {
      id: `dummy_inc_${seasonYear}_1`,
      date: dateKey(seasonDate(seasonYear, 8)), // 19 Des
      classification: 'Persinyalan',
      time: '07:42',
      location: st3,
      trainNo: 'KA 112',
      description: 'Gangguan indikator wesel di emplasemen utara menyebabkan keterlambatan 6 menit.',
      followUp: 'Petugas Sintel melakukan reset panel lokal, perjalanan kembali normal pukul 07:55.'
    },
    {
      id: `dummy_inc_${seasonYear}_2`,
      date: dateKey(seasonDate(seasonYear, 13)), // 24 Des
      classification: 'Sarana',
      time: '14:18',
      location: st1,
      trainNo: 'KA 128',
      description: 'Pemeriksaan sistem pendingin kabin kereta 3 sebelum keberangkatan.',
      followUp: 'Teknisi mengganti sekering kompresor dan KA diberangkatkan tepat setelah pengecekan.'
    },
    {
      id: `dummy_inc_${seasonYear}_3`,
      date: dateKey(seasonDate(seasonYear, 20)), // 31 Des (H1)
      classification: 'Cuaca/Bencana',
      time: '19:10',
      location: st7,
      trainNo: 'KA 144',
      description: 'Hujan deras disertai angin kencang, pembatasan kecepatan sementara lintas 40 km/jam.',
      followUp: 'Pemantauan semboyan lintas oleh regu jalan rel sampai kondisi cuaca membaik.'
    },
    {
      id: `dummy_inc_${seasonYear}_4`,
      date: dateKey(seasonDate(seasonYear, 21)), // 1 Jan (H2)
      classification: 'Operasional',
      time: '10:05',
      location: st5,
      trainNo: 'KA 156',
      description: 'Kepadatan antrean boarding penumpang puncak Tahun Baru di gerbang keberangkatan.',
      followUp: 'Penambahan 2 petugas posko dan pembukaan jalur boarding tambahan.'
    },
    {
      id: `dummy_inc_${seasonYear}_5`,
      date: dateKey(seasonDate(seasonYear, 25)), // 5 Jan (Pasca Nataru)
      classification: 'Prasarana',
      time: '16:25',
      location: st9,
      trainNo: 'KA 119',
      description: 'Pengecekan rutin sambungan rel pasca lonjakan volume perjalanan akhir pekan.',
      followUp: 'Kondisi dinyatakan aman oleh regu perawatan prasarana dalam 12 menit.'
    }
  ];

  return {
    decPrePosko: DUMMY_DEC_PRE_POSKO,
    dailyRecords,
    incidents
  };
}

export function getSeasonIncidentIds(incidents: Incident[], seasonYear: number): string[] {
  const startKey = `${seasonYear}-12-11`;
  const endKey = `${seasonYear + 1}-01-11`;
  return incidents
    .filter((x) => x.date >= startKey && x.date <= endKey)
    .map((x) => x.id);
}

export function getSeasonDailyKeys(
  dailyMap: Record<string, DailyRecord>,
  seasonYear: number
): string[] {
  const startKey = `${seasonYear}-12-11`;
  const endKey = `${seasonYear + 1}-01-11`;
  return Object.keys(dailyMap).filter((k) => k >= startKey && k <= endKey);
}
