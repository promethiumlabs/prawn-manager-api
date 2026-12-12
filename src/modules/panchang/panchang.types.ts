export type TargetTithiKey = "ASHTAMI" | "NAVAMI" | "AMAVASAI" | "POURNAMI";

export interface PanchangPlace {
  name: string;
  latitude: number;
  longitude: number;
  timeZone: string;
}

export interface PanchangTithiInfo {
  number: number;
  name: string;
  tamil: string;
  paksha: string;
  start: string;
  end: string;
}

export interface PanchangResponseDTO {
  date: string;
  available: boolean;
  place: PanchangPlace;
  sunrise: string | null;
  tithi: PanchangTithiInfo | null;
  targetKey: TargetTithiKey | null;
  badgeLabel: string | null;
  englishLabel: string | null;
  showBadge: boolean;
  cached: boolean;
  source: "dharun-panchang-api";
  reason?: string;
}
