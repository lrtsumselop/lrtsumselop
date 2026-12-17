export type UserRole = 'adm' | 'pet' | 'pim';

export type ActiveView = 'dash' | 'rkp' | 'inp' | 'cfg' | 'mst';

export type PoskoMode = 'nataru' | 'lebaran' | 'custom';

export type PoskoConfigType = 'nataru' | 'lebaran' | 'regular';

export interface PoskoConfig {
  id: string;
  type: PoskoConfigType;
  year: number;
  title: string;
  startDate: string;
  endDate: string;
  durationDays: number;
  anchorDate?: string;
  phase1Label: string;
  phase1Days: number;
  phase2Label: string;
  phase2Days: number;
  phase3Label: string;
  phase3Days: number;
  schemaVersion: 1;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface PlannedDay {
  date: string;
  regular: number;
  additional: number;
  capacity: number;
  predictedPassengers?: number;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserInvite {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
}

export interface Station {
  id: string;
  name: string;
  order: number;
}

export interface Classification {
  id: string;
  name: string;
  order: number;
}

export interface MainSettings {
  growthPct: number;
  seatsPerTrain: number;
  decPrePosko?: number;
  dummySeeded?: boolean;
  poskoMode?: PoskoMode;
  activePoskoId?: string;
  poskoTitle?: string;
  customStartDate?: string;
  periodStartDates?: Record<string, string>;
  periodRangeStartDates?: Record<string, string>;
  customDays?: number;
  period1Label?: string;
  period2Label?: string;
  period3Label?: string;
  period1Days?: number;
  period2Days?: number;
  normalDays?: number;
  dayOfWeekAlign?: boolean;
}

export interface TripData {
  sa: number; // Sarana operasi (trainset)
  rg: number; // Perjalanan reguler
  tb: number; // Perjalanan tambahan
  bt: number; // KA berangkat tepat
  dt: number; // KA datang tepat
  total: number; // rg + tb
}

export interface DailyRecord {
  dateKey: string; // YYYY-MM-DD
  passengers: Record<string, number>; // stationId -> count
  trip: TripData;
  updatedBy: string;
}

export interface Incident {
  id: string;
  date: string; // YYYY-MM-DD
  classification: string;
  time: string;
  location: string;
  trainNo: string;
  description: string;
  followUp: string;
  delayMinutes?: number;
  updatedBy?: string;
}

export interface HistorySeason {
  p?: (number | null)[];
  k: number[];
  pred?: (number | null)[];
  seatsPerTrain?: number;
  rg?: number[];
  tb?: number[];
  capacity?: number[];
  predRef2024?: number[];
  predRef2025?: number[];
  predFactors?: number[];
}

export type HistoryMap = Record<string, HistorySeason>;

export interface OperatingPlan {
  k: number[];
  rg?: number[];
  tb?: number[];
  capacity?: number[];
  pred?: (number | null)[];
  updatedBy?: string;
  updatedAt?: unknown;
  days?: PlannedDay[];
}

export type PlanMap = Record<string, OperatingPlan>;
export type PoskoConfigMap = Record<string, PoskoConfig>;
