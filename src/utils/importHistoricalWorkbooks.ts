import * as XLSX from 'xlsx';
import { HistorySeason } from '../types';

export interface HistoricalImportItem extends Omit<HistorySeason, 'p' | 'k' | 'capacity'> {
  p: (number | null)[];
  k: number[];
  capacity: number[];
  id: string;
  mode: 'nataru' | 'lebaran';
  year: number;
  sourceFile: string;
  passengerValues: number;
  missingPassengers: number;
}

const nataruLabels = [
  ...Array.from({ length: 20 }, (_, i) => `H-${20 - i}`),
  'H1', 'H2',
  ...Array.from({ length: 10 }, (_, i) => `H+${i + 1}`)
];
const lebaranLabels = [
  ...Array.from({ length: 15 }, (_, i) => `H-${15 - i}`),
  'H1', 'H2',
  ...Array.from({ length: 17 }, (_, i) => `H+${i + 1}`)
];

function rowsFor(workbook: XLSX.WorkBook, name: string): unknown[][] {
  const sheet = workbook.Sheets[name];
  return sheet ? XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null }) as unknown[][] : [];
}

function numericYearColumns(header: unknown[]): Map<number, number> {
  const years = new Map<number, number>();
  header.forEach((value, column) => {
    const year = Number(value);
    if (Number.isInteger(year) && year >= 1900 && year <= 2100) years.set(year, column);
  });
  return years;
}

function labelMap(rows: unknown[][]): Map<string, unknown[]> {
  const result = new Map<string, unknown[]>();
  for (const row of rows.slice(2)) {
    const label = String(row?.[1] ?? '').trim().toUpperCase().replace(/\s+/g, '');
    if (label) result.set(label, row);
  }
  return result;
}

function lebAranWindow(rows: unknown[][]): (unknown[] | null)[] {
  const byLabel = labelMap(rows);
  // Match each workbook row to the app's H-15…H+17 axis. Some VOLPEN sheets
  // omit H+2; retain that as a blank day instead of shifting later rows or
  // consuming the workbook's "Jumlah" total as H+17.
  return lebaranLabels.map((label) => byLabel.get(label) ?? null);
}

function finiteOrNull(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function numericOrZero(value: unknown): number {
  return finiteOrNull(value) ?? 0;
}

export async function parseHistoricalWorkbooks(files: File[]): Promise<HistoricalImportItem[]> {
  const imported: HistoricalImportItem[] = [];
  for (const file of files) {
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
    const passengerSheetName = workbook.SheetNames.find((name) => /^volpen\b/i.test(name));
    const trainSheetName = workbook.SheetNames.find((name) => /^perka\b/i.test(name));
    if (!passengerSheetName || !trainSheetName) {
      throw new Error(`${file.name}: sheet VOLPEN atau PERKA tidak ditemukan.`);
    }
    const mode: HistoricalImportItem['mode'] = /lebaran|angleb/i.test(file.name) ? 'lebaran' : 'nataru';
    const labels = mode === 'lebaran' ? lebaranLabels : nataruLabels;
    const passengerRows = rowsFor(workbook, passengerSheetName);
    const trainRows = rowsFor(workbook, trainSheetName);
    const passengerCols = numericYearColumns(passengerRows[0] || []);
    const trainCols = numericYearColumns(trainRows[0] || []);
    const passengerByLabel = labelMap(passengerRows);
    const trainByLabel = labelMap(trainRows);
    if (mode === 'nataru') {
      const missingLabels = labels.filter((label) => !passengerByLabel.has(label) || !trainByLabel.has(label));
      if (missingLabels.length) {
        throw new Error(`${file.name}: label hari tidak lengkap pada VOLPEN/PERKA: ${missingLabels.join(', ')}.`);
      }
    }
    const passengerLebaranWindow = mode === 'lebaran' ? lebAranWindow(passengerRows) : [];
    const trainLebaranWindow = mode === 'lebaran' ? lebAranWindow(trainRows) : [];

    if (mode === 'nataru' && labels.length !== 32) {
      throw new Error(`${file.name}: sumbu Nataru harus berisi 32 hari (H-20 sampai H+10).`);
    }
    if (mode === 'lebaran' && labels.length !== 34) {
      throw new Error(`${file.name}: sumbu Lebaran harus berisi 34 hari (H-15 sampai H+17).`);
    }
    if (mode === 'lebaran' && (
      passengerLebaranWindow.length !== labels.length ||
      trainLebaranWindow.length !== labels.length ||
      !passengerLebaranWindow[15] || !trainLebaranWindow[15]
    )) {
      throw new Error(`${file.name}: titik H1 pada VOLPEN atau PERKA tidak ditemukan.`);
    }

    for (const [year, column] of passengerCols) {
      if (!trainCols.has(year)) continue;
      const trainColumn = trainCols.get(year)!;
      const passengerRowsForYear = mode === 'lebaran'
        ? passengerLebaranWindow
        : labels.map((label) => passengerByLabel.get(label));
      const trainRowsForYear = mode === 'lebaran'
        ? trainLebaranWindow
        : labels.map((label) => trainByLabel.get(label));
      if (passengerRowsForYear.length !== labels.length || trainRowsForYear.length !== labels.length) continue;
      const p = passengerRowsForYear.map((row) => finiteOrNull(row?.[column + 1]));
      const k = trainRowsForYear.map((row) => numericOrZero(row?.[trainColumn + 1]));
      const capacity = trainRowsForYear.map((row, index) =>
        numericOrZero(row?.[trainColumn + 6]) || k[index] * 332
      );
      const passengerValues = p.filter((value) => value != null).length;
      if (passengerValues < 7 || k.some((value) => !Number.isFinite(value))) continue;
      imported.push({
        id: mode === 'lebaran' ? `lebaran_${year}` : String(year),
        mode,
        year,
        sourceFile: file.name,
        p,
        k,
        capacity,
        seatsPerTrain: 332,
        passengerValues,
        missingPassengers: p.length - passengerValues
      });
    }
  }
  if (!imported.length) throw new Error('Tidak ada tahun yang cocok antara sheet VOLPEN dan PERKA.');
  const unique = new Set(imported.map((item) => item.id));
  if (unique.size !== imported.length) throw new Error('Ada tahun yang muncul di lebih dari satu file. Pilih satu sumber untuk setiap tahun.');
  return imported.sort((a, b) => a.mode.localeCompare(b.mode) || a.year - b.year);
}
