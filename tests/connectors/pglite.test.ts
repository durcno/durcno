import {
  array,
  type ConnectorClient,
  database,
  date,
  defineConfig,
  pk,
  table,
} from "durcno";
import { pglite } from "durcno/connectors/pglite";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const Events = table("public", "connector_events", {
  id: pk(),
  day: date({}),
  dayString: date({ mode: "string" }),
  days: date({ dimension: array() }),
});

const url = "memory://";

describe("pglite connector", () => {
  const connector = pglite({ dbCredentials: { url } });
  const db = database(
    { Events },
    defineConfig({ schema: "./schema.ts", connector }),
  );
  let client: ConnectorClient;

  beforeAll(async () => {
    client = connector.getClient();
    await client.connect();
    await client.query(`
      create table connector_events (
        id bigint generated always as identity primary key,
        day date,
        day_string date,
        days date[]
      )
    `);
  }, 60000);

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    await client?.close();
    await db.close();
  });

  it.each([
    ["America/New_York", 300],
    ["UTC", 0],
    ["Asia/Dhaka", -360],
  ])("reads the same day that was written in %s", async (timeZone, offset) => {
    vi.stubEnv("TZ", timeZone);
    const day = new Date("2026-01-02T00:00:00.000Z");
    expect(day.getTimezoneOffset()).toBe(offset);

    const [row] = await db
      .insertInto(Events)
      .values({ day, dayString: "2026-01-02", days: [day] })
      .returning({ day: true, dayString: true, days: true });
    expect(row).toEqual({ day, dayString: "2026-01-02", days: [day] });
  });

  it("reads infinite dates in string mode", async () => {
    const [row] = await db
      .insertInto(Events)
      .values({ dayString: "-infinity" })
      .returning({ dayString: true });
    expect(row).toEqual({ dayString: "-infinity" });
  });

  it("prefers parsers from the driver options", async () => {
    const custom = pglite(
      { dbCredentials: { url } },
      { parsers: { 1082: (value) => `custom ${value}` } },
    ).getClient();
    await custom.connect();
    const result = await custom.query("select '2026-01-02'::date as day");
    expect(custom.getRows(result)).toEqual([{ day: "custom 2026-01-02" }]);
    await custom.close();
  });
});
