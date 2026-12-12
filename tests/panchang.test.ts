import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  PanchangService,
  selectSunriseTithi,
  mapTargetTithi,
  CHENNAI_REFERENCE_PLACE,
} from "../src/modules/panchang/panchang.service.js";

function makeDharunPayload(
  date: string,
  sunrise: string,
  tithi: Array<{
    number: number;
    name: string;
    tamil: string;
    paksha: string;
    start: string;
    end: string;
  }>
) {
  return {
    data: {
      place: {
        latitude: CHENNAI_REFERENCE_PLACE.latitude,
        longitude: CHENNAI_REFERENCE_PLACE.longitude,
        timeZone: CHENNAI_REFERENCE_PLACE.timeZone,
      },
      date,
      sunrise,
      tithi,
    },
  };
}

describe("PanchangService (Dharun Panchang API + Chennai sunrise)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("maps Ashtami (8 & 23), Navami (9 & 24), Pournami (15 shukla), and Amavasai (30 krishna)", () => {
    expect(mapTargetTithi(8, "shukla")).toBe("ASHTAMI");
    expect(mapTargetTithi(23, "krishna")).toBe("ASHTAMI");
    expect(mapTargetTithi(9, "shukla")).toBe("NAVAMI");
    expect(mapTargetTithi(24, "krishna")).toBe("NAVAMI");
    expect(mapTargetTithi(15, "shukla")).toBe("POURNAMI");
    expect(mapTargetTithi(30, "krishna")).toBe("AMAVASAI");
    expect(mapTargetTithi(14, "shukla")).toBeNull();
    expect(mapTargetTithi(16, "krishna")).toBeNull();
  });

  it("selects the tithi interval containing sunrise (start <= sunrise < end), including midnight-crossing intervals", () => {
    const intervals = [
      {
        number: 15,
        name: "Purnima",
        tamil: "பௌர்ணமி",
        paksha: "shukla",
        start: "2026-12-23T10:47:43+05:30",
        end: "2026-12-24T06:58:25+05:30",
      },
      {
        number: 16,
        name: "Pratipada",
        tamil: "பிரதமை",
        paksha: "krishna",
        start: "2026-12-24T06:58:25+05:30",
        end: "2026-12-25T03:07:41+05:30",
      },
    ];

    const atSunrise = selectSunriseTithi("2026-12-24T06:27:36+05:30", intervals);
    expect(atSunrise?.number).toBe(15);

    // Exact boundary: end === sunrise belongs to the next interval (start <= sunrise < end)
    const atExactBoundary = selectSunriseTithi("2026-12-24T06:58:25+05:30", intervals);
    expect(atExactBoundary?.number).toBe(16);
  });

  it("returns Tamil badges for Ashtami, Navami, Amavasai, Pournami and hides others", async () => {
    const cases = [
      {
        date: "2026-12-01",
        sunrise: "2026-12-01T06:15:21+05:30",
        tithi: {
          number: 23,
          name: "Ashtami",
          tamil: "அஷ்டமி",
          paksha: "krishna",
          start: "2026-12-01T00:12:10+05:30",
          end: "2026-12-01T23:14:25+05:30",
        },
        expectedShow: true,
        expectedLabel: "அஷ்டமி",
      },
      {
        date: "2026-12-02",
        sunrise: "2026-12-02T06:15:54+05:30",
        tithi: {
          number: 24,
          name: "Navami",
          tamil: "நவமி",
          paksha: "krishna",
          start: "2026-12-01T23:14:25+05:30",
          end: "2026-12-02T22:52:35+05:30",
        },
        expectedShow: true,
        expectedLabel: "நவமி",
      },
      {
        date: "2026-12-08",
        sunrise: "2026-12-08T06:19:11+05:30",
        tithi: {
          number: 30,
          name: "Amavasya",
          tamil: "அமாவாசை",
          paksha: "krishna",
          start: "2026-12-08T04:13:10+05:30",
          end: "2026-12-09T06:21:53+05:30",
        },
        expectedShow: true,
        expectedLabel: "அமாவாசை",
      },
      {
        date: "2026-12-24",
        sunrise: "2026-12-24T06:27:36+05:30",
        tithi: {
          number: 15,
          name: "Purnima",
          tamil: "பௌர்ணமி",
          paksha: "shukla",
          start: "2026-12-23T10:47:43+05:30",
          end: "2026-12-24T06:58:25+05:30",
        },
        expectedShow: true,
        expectedLabel: "பௌர்ணமி",
      },
      {
        date: "2026-12-07",
        sunrise: "2026-12-07T06:18:38+05:30",
        tithi: {
          number: 29,
          name: "Chaturdashi",
          tamil: "சதுர்தசி",
          paksha: "krishna",
          start: "2026-12-07T02:00:00+05:30",
          end: "2026-12-08T04:13:10+05:30",
        },
        expectedShow: false,
        expectedLabel: null,
      },
      {
        date: "2025-11-05",
        sunrise: "2025-11-05T06:04:00+05:30",
        tithi: {
          number: 15,
          name: "Purnima",
          tamil: "பௌர்ணமி",
          paksha: "shukla",
          start: "2025-11-04T22:36:00+05:30",
          end: "2025-11-05T18:49:00+05:30",
        },
        expectedShow: true,
        expectedLabel: "பௌர்ணமி",
      },
    ];

    for (const c of cases) {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => makeDharunPayload(c.date, c.sunrise, [c.tithi]),
      } as Response);

      const svc = new PanchangService(mockFetch as unknown as typeof fetch);
      const res = await svc.getPanchangForDate(c.date);

      expect(mockFetch).toHaveBeenCalledWith(
        `https://api.dharun.dev/v1/panchang/${c.date}?lat=13.0827&lng=80.2707&tz=Asia%2FKolkata`,
        expect.objectContaining({ method: "GET" })
      );
      expect(res.available).toBe(true);
      expect(res.showBadge).toBe(c.expectedShow);
      expect(res.badgeLabel).toBe(c.expectedLabel);
    }
  });

  it("caches successful responses and deduplicates concurrent requests", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () =>
        makeDharunPayload("2026-12-08", "2026-12-08T06:19:11+05:30", [
          {
            number: 30,
            name: "Amavasya",
            tamil: "அமாவாசை",
            paksha: "krishna",
            start: "2026-12-08T04:13:10+05:30",
            end: "2026-12-09T06:21:53+05:30",
          },
        ]),
    } as Response);

    const svc = new PanchangService(mockFetch as unknown as typeof fetch);

    // Concurrent calls share one upstream fetch
    const [r1, r2] = await Promise.all([
      svc.getPanchangForDate("2026-12-08"),
      svc.getPanchangForDate("2026-12-08"),
    ]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(r1.badgeLabel).toBe("அமாவாசை");
    expect(r2.badgeLabel).toBe("அமாவாசை");

    // Subsequent call uses cache
    const r3 = await svc.getPanchangForDate("2026-12-08");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(r3.cached).toBe(true);
    expect(r3.badgeLabel).toBe("அமாவாசை");
  });

  it("handles upstream errors, rate limits, timeouts, and invalid payloads gracefully without caching failures", async () => {
    const rateLimitFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
    } as Response);
    const svc = new PanchangService(rateLimitFetch as unknown as typeof fetch);

    const res429 = await svc.getPanchangForDate("2026-12-08");
    expect(res429.available).toBe(false);
    expect(res429.showBadge).toBe(false);
    expect(res429.badgeLabel).toBeNull();
    expect(res429.reason).toBe("rate_limited");

    // Errors are not cached; next call still attempts upstream
    await svc.getPanchangForDate("2026-12-08");
    expect(rateLimitFetch).toHaveBeenCalledTimes(2);

    const timeoutErr = Object.assign(new Error("Aborted"), { name: "AbortError" });
    const timeoutFetch = vi.fn().mockRejectedValue(timeoutErr);
    const svcTimeout = new PanchangService(timeoutFetch as unknown as typeof fetch);
    const resTimeout = await svcTimeout.getPanchangForDate("2026-12-08");
    expect(resTimeout.available).toBe(false);
    expect(resTimeout.reason).toBe("upstream_timeout");

    const invalidJsonFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ unexpected: true }),
    } as Response);
    const svcInvalid = new PanchangService(invalidJsonFetch as unknown as typeof fetch);
    const resInvalid = await svcInvalid.getPanchangForDate("2026-12-08");
    expect(resInvalid.available).toBe(false);
    expect(resInvalid.reason).toBe("invalid_upstream_payload");
  });
});
