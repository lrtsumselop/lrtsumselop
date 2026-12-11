export type UserRole = 'adm' | 'pet' | 'pim';

export type ActiveView = 'dash' | 'rkp' | 'inp' | 'mst';

export type PoskoMode = 'nataru' | 'lebaran' | 'custom';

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
  poskoTitle?: string;
  customStartDate?: string;
  customDays?: number;
  period1Label?: string;
  period2Label?: string;
  period3Label?: string;
  period1Days?: number;
  period2Days?: number;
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
  updatedBy?: string;
}

export interface HistorySeason {
  p?: number[];
  k: number[];
}

export type HistoryMap = Record<string, HistorySeason>;
