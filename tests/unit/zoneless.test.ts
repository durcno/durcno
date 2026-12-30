import { afterEach, describe, expect, it, vi } from "vitest";
import { parseZoneless } from "../../src/connectors/common";

/** Creates a local date from its parts, for years that `Date` reads as 19xx too. */
function localDate(year: number, ...rest: [number, number, ...number[]]): Date {
  const date = new Date(2000, ...rest);
  date.setFullYear(year);
  return date;
}

describe("parseZoneless", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["2026-01-02", localDate(2026, 0, 2)],
    ["2024-02-29", localDate(2024, 1, 29)],
    ["0100-12-31", localDate(100, 11, 31)],
    ["0050-03-04", localDate(50, 2, 4)],
    ["10000-01-02", localDate(10_000, 0, 2)],
    ["0044-03-15 BC", localDate(-43, 2, 15)],
    ["2026-01-02 03:04:05", localDate(2026, 0, 2, 3, 4, 5)],
    ["2026-01-02 03:04:05.6", localDate(2026, 0, 2, 3, 4, 5, 600)],
    ["2026-01-02 03:04:05.06", localDate(2026, 0, 2, 3, 4, 5, 60)],
    ["2026-01-02 03:04:05.006", localDate(2026, 0, 2, 3, 4, 5, 6)],
    ["2026-01-02 03:04:05.678999", localDate(2026, 0, 2, 3, 4, 5, 678)],
    ["2026-01-02 03:04:05.6 BC", localDate(-2025, 0, 2, 3, 4, 5, 600)],
    ["infinity", "infinity"],
    ["-infinity", "-infinity"],
  ])("parses %s", (text, expected) => {
    expect(parseZoneless(text)).toEqual(expected);
  });

  it("keeps the time on a day when clocks changed in 2000", () => {
    vi.stubEnv("TZ", "America/New_York");
    expect(parseZoneless("2026-04-02 02:30:00")).toEqual(
      new Date("2026-04-02T02:30:00-04:00"),
    );
  });
});
