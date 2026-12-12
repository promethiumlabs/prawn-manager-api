import type {
  PanchangPlace,
  PanchangResponseDTO,
  PanchangTithiInfo,
  TargetTithiKey,
} from "./panchang.types.js";

export const CHENNAI_REFERENCE_PLACE: PanchangPlace = {
  name: "Chennai",
  latitude: 13.0827,
  longitude: 80.2707,
  timeZone: "Asia/Kolkata",
};

export const TARGET_TAMIL_TITHI_LABELS: Record<
  TargetTithiKey,
  { tamil: string; english: string }
> = {
  ASHTAMI: { tamil: "அஷ்டமி", english: "Ashtami" },
  NAVAMI: { tamil: "நவமி", english: "Navami" },
  AMAVASAI: { tamil: "அமாவாசை", english: "Amavasai" },
  POURNAMI: { tamil: "பௌர்ணமி", english: "Pournami" },
};

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 5000;
const MAX_CACHE_ENTRIES = 500;

interface CacheEntry {
  expiresAt: number;
  value: PanchangResponseDTO;
}

interface DharunApiResponse {
  data?: {
    date?: string;
    sunrise?: string;
    tithi?: Array<{
      number?: number;
      name?: string;
      tamil?: string;
      paksha?: string;
      start?: string;
      end?: string;
    }>;
  };
}

export function isValidCalendarDate(dateStr: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Selects the tithi interval containing local sunrise: start <= sunrise < end.
 * Compares epoch milliseconds so intervals crossing midnight or DST/timezone offsets are handled accurately.
 */
export function selectSunriseTithi(
  sunriseIso: string,
  intervals: Array<{
    number?: number;
    name?: string;
    tamil?: string;
    paksha?: string;
    start?: string;
    end?: string;
  }>
): PanchangTithiInfo | null {
  const sunriseMs = Date.parse(sunriseIso);
  if (Number.isNaN(sunriseMs)) return null;

  for (const item of intervals) {
    if (
      typeof item.number !== "number" ||
      typeof item.start !== "string" ||
      typeof item.end !== "string"
    ) {
      continue;
    }
    const startMs = Date.parse(item.start);
    const endMs = Date.parse(item.end);
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) continue;

    if (startMs <= sunriseMs && sunriseMs < endMs) {
      return {
        number: item.number,
        name: item.name ?? "",
        tamil: item.tamil ?? "",
        paksha: (item.paksha ?? "").toLowerCase(),
        start: item.start,
        end: item.end,
      };
    }
  }
  return null;
}

/**
 * Maps structured Tithi number and Paksha to the four requested target Tithis:
 * - Ashtami: Tithi 8 (Shukla) or 23 (Krishna)
 * - Navami: Tithi 9 (Shukla) or 24 (Krishna)
 * - Pournami: Tithi 15 in Shukla Paksha
 * - Amavasai: Tithi 30 in Krishna Paksha
 */
export function mapTargetTithi(
  tithiNumber: number,
  paksha: string
): TargetTithiKey | null {
  const normalizedPaksha = paksha.trim().toLowerCase();
  if (tithiNumber === 8 || tithiNumber === 23) return "ASHTAMI";
  if (tithiNumber === 9 || tithiNumber === 24) return "NAVAMI";
  if (tithiNumber === 15 && normalizedPaksha === "shukla") return "POURNAMI";
  if (tithiNumber === 30 && normalizedPaksha === "krishna") return "AMAVASAI";
  return null;
}

export class PanchangService {
  private cache = new Map<string, CacheEntry>();
  private inFlight = new Map<string, Promise<PanchangResponseDTO>>();

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  clearCache(): void {
    this.cache.clear();
    this.inFlight.clear();
  }

  private getCacheKey(date: string): string {
    return `${date}|${CHENNAI_REFERENCE_PLACE.latitude},${CHENNAI_REFERENCE_PLACE.longitude}|${CHENNAI_REFERENCE_PLACE.timeZone}`;
  }

  private makeUnavailable(date: string, reason: string): PanchangResponseDTO {
    return {
      date,
      available: false,
      place: CHENNAI_REFERENCE_PLACE,
      sunrise: null,
      tithi: null,
      targetKey: null,
      badgeLabel: null,
      englishLabel: null,
      showBadge: false,
      cached: false,
      source: "dharun-panchang-api",
      reason,
    };
  }

  async getPanchangForDate(date: string): Promise<PanchangResponseDTO> {
    const cleanDate = date.trim();
    if (!isValidCalendarDate(cleanDate)) {
      return this.makeUnavailable(cleanDate, "invalid_date");
    }

    const key = this.getCacheKey(cleanDate);
    const now = Date.now();
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > now) {
      return { ...cached.value, cached: true };
    }

    const existingPromise = this.inFlight.get(key);
    if (existingPromise) {
      return existingPromise;
    }

    const promise = this.fetchAndResolve(cleanDate, key).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, promise);
    return promise;
  }

  private async fetchAndResolve(
    date: string,
    cacheKey: string
  ): Promise<PanchangResponseDTO> {
    const url =
      `https://api.dharun.dev/v1/panchang/${encodeURIComponent(date)}` +
      `?lat=${CHENNAI_REFERENCE_PLACE.latitude}&lng=${CHENNAI_REFERENCE_PLACE.longitude}&tz=${encodeURIComponent(CHENNAI_REFERENCE_PLACE.timeZone)}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await this.fetchImpl(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });

      if (response.status === 429) {
        return this.makeUnavailable(date, "rate_limited");
      }
      if (!response.ok) {
        return this.makeUnavailable(date, `upstream_http_${response.status}`);
      }

      const payload = (await response.json()) as DharunApiResponse;
      const sunrise = payload?.data?.sunrise;
      const tithis = payload?.data?.tithi;

      if (typeof sunrise !== "string" || !Array.isArray(tithis)) {
        return this.makeUnavailable(date, "invalid_upstream_payload");
      }

      const sunriseTithi = selectSunriseTithi(sunrise, tithis);
      if (!sunriseTithi) {
        return this.makeUnavailable(date, "sunrise_tithi_not_found");
      }

      const targetKey = mapTargetTithi(sunriseTithi.number, sunriseTithi.paksha);
      const labelMeta = targetKey ? TARGET_TAMIL_TITHI_LABELS[targetKey] : null;

      const result: PanchangResponseDTO = {
        date,
        available: true,
        place: CHENNAI_REFERENCE_PLACE,
        sunrise,
        tithi: sunriseTithi,
        targetKey,
        badgeLabel: labelMeta?.tamil ?? null,
        englishLabel: labelMeta?.english ?? null,
        showBadge: targetKey !== null,
        cached: false,
        source: "dharun-panchang-api",
      };

      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        this.cache.clear();
      }
      this.cache.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        value: result,
      });

      return result;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "AbortError") {
        return this.makeUnavailable(date, "upstream_timeout");
      }
      return this.makeUnavailable(date, "upstream_network_error");
    } finally {
      clearTimeout(timeout);
    }
  }
}

export const panchangService = new PanchangService();
