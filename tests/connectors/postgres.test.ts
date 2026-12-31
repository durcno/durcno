import {
  array,
  asc,
  bigint,
  boolean,
  bytea,
  type ConnectorClient,
  database,
  date,
  defineConfig,
  eq,
  integer,
  pk,
  prepare,
  table,
  time,
  timestamp,
  timestamptz,
  varchar,
} from "durcno";
import { postgres } from "durcno/connectors/postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabaseInfo } from "../shared-db";

const Events = table("public", "connector_events", {
  id: pk(),
  flag: boolean({}),
  label: varchar({ length: 50 }),
  tsLocal: timestamp({}),
  tsString: timestamp({ mode: "string" }),
  tstz: timestamptz({}),
  dateLocal: date({}),
  dateString: date({ mode: "string" }),
  tm: time({}),
  big: bigint({}),
  by: bytea({}),
  arrInt: integer({ dimension: array() }),
  tsArr: timestamp({ dimension: array() }),
});

const schema = { Events };

function localParts(value: Date) {
  return [
    value.getFullYear(),
    value.getMonth(),
    value.getDate(),
    value.getHours(),
    value.getMinutes(),
    value.getSeconds(),
    value.getMilliseconds(),
  ];
}

describe("postgres connector (postgres.js v4)", () => {
  let containerInfo: TestDatabaseInfo;
  let db: ReturnType<typeof database<typeof schema>>;
  let client: ConnectorClient;

  beforeAll(async () => {
    containerInfo = await createTestDatabase(__filename);

    db = database(
      schema,
      defineConfig({
        schema: "./schema.ts",
        connector: postgres({
          pool: { max: 2 },
          dbCredentials: {
            host: "localhost",
            port: containerInfo.port,
            user: "testuser",
            password: "testpassword",
            database: containerInfo.dbName,
          },
        }),
      }),
    );
    client = db._.config.connector.getClient();
    await client.connect();
    await client.query(`
      create table connector_events (
        id bigint generated always as identity primary key,
        flag boolean,
        label varchar(50) unique,
        ts_local timestamp,
        ts_string timestamp,
        tstz timestamptz,
        date_local date,
        date_string date,
        tm time,
        big bigint,
        by bytea,
        arr_int integer[],
        ts_arr timestamp[]
      )
    `);
  }, 120000);

  beforeEach(async () => {
    await client.query("delete from connector_events");
  });

  afterAll(async () => {
    if (client) await client.close();
    if (db) await db.close();
    await containerInfo?.drop();
  });

  it("round-trips values across column types", async () => {
    const tstz = new Date("2026-01-15T10:30:00.000Z");
    const [row] = await db
      .insertInto(Events)
      .values({
        flag: true,
        label: "round-trip",
        tsLocal: new Date("2026-01-15T10:30:00.000Z"),
        tsString: "2026-01-15T10:30:00.000",
        tstz,
        dateLocal: new Date("2026-01-15T00:00:00.000Z"),
        dateString: "2026-01-15",
        tm: "10:30:00",
        big: 9007199254740993n,
        by: Buffer.from([0xde, 0xad, 0xbe, 0xef]),
        arrInt: [1, 2, 3],
        tsArr: [new Date("2026-01-15T10:30:00.000Z")],
      })
      .returning("*");

    expect(row.flag).toBe(true);
    expect(row.label).toBe("round-trip");
    expect(row.tstz?.getTime()).toBe(tstz.getTime());
    // Zoneless timestamp/date values keep their local wall-clock components.
    expect(localParts(row.tsLocal as Date)).toEqual([
      2026, 0, 15, 10, 30, 0, 0,
    ]);
    expect(row.tsString).toBe("2026-01-15T10:30:00.000");
    expect([
      (row.dateLocal as Date).getUTCFullYear(),
      (row.dateLocal as Date).getUTCMonth(),
      (row.dateLocal as Date).getUTCDate(),
    ]).toEqual([2026, 0, 15]);
    expect(row.dateString).toBe("2026-01-15");
    expect(row.tm).toBe("10:30:00");
    expect(row.big).toBe(9007199254740993n);
    expect(
      (row.by as Buffer).equals(Buffer.from([0xde, 0xad, 0xbe, 0xef])),
    ).toBe(true);
    expect(row.arrInt).toEqual([1, 2, 3]);
    expect(localParts((row.tsArr as Date[])[0] as Date)).toEqual([
      2026, 0, 15, 10, 30, 0, 0,
    ]);
  });

  it("reads raw zoneless literals as local wall clock, including infinity", async () => {
    await client.query(
      `insert into connector_events (label, ts_local, ts_string, date_local, date_string)
       values ('raw', '2026-01-15 10:30:00.123456', '2026-01-15 10:30:00.123456', '2026-01-15', '2026-01-15')`,
    );
    await client.query(
      `insert into connector_events (label, ts_string, date_string)
       values ('inf', 'infinity', '-infinity')`,
    );

    const rows = await db
      .from(Events)
      .select(() => ({
        label: Events.label,
        tsLocal: Events.tsLocal,
        tsString: Events.tsString,
        dateLocal: Events.dateLocal,
        dateString: Events.dateString,
      }))
      .orderBy(() => asc(Events.id));

    expect(rows[0].tsString).toBe("2026-01-15T10:30:00.123");
    expect(localParts(rows[0].tsLocal as Date)).toEqual([
      2026, 0, 15, 10, 30, 0, 123,
    ]);
    expect([
      (rows[0].dateLocal as Date).getUTCFullYear(),
      (rows[0].dateLocal as Date).getUTCMonth(),
      (rows[0].dateLocal as Date).getUTCDate(),
    ]).toEqual([2026, 0, 15]);
    expect(rows[0].dateString).toBe("2026-01-15");
    expect(rows[1].tsString).toBe("infinity");
    expect(rows[1].dateString).toBe("-infinity");
  });

  it("binds boolean and bigint raw parameters in column context", async () => {
    await db.insertInto(Events).values([
      { label: "a", flag: true, big: 42n },
      { label: "b", flag: false, big: 7n },
    ]);

    const byFlag = await db.raw<{ label: string }[]>(
      "SELECT label FROM connector_events WHERE flag = $1",
      [true],
    );
    expect(byFlag).toEqual([{ label: "a" }]);

    const byBig = await db.raw<{ label: string }[]>(
      "SELECT label FROM connector_events WHERE big = $1",
      [42n],
    );
    expect(byBig).toEqual([{ label: "a" }]);
  });

  it("runs prepared statements repeatedly", async () => {
    const [first, second] = await db
      .insertInto(Events)
      .values([{ label: "first" }, { label: "second" }])
      .returning({ id: true });

    const selectPre = prepare({ id: Events.id.arg() }, (args) =>
      db
        .prepare()
        .from(Events)
        .select(() => ({ label: Events.label }))
        .where(() => eq(Events.id, args.id)),
    );

    expect(await selectPre.run(db, { id: first.id })).toEqual([
      { label: "first" },
    ]);
    expect(await selectPre.run(db, { id: second.id })).toEqual([
      { label: "second" },
    ]);
  });

  it("rolls back when a query fails inside a transaction and stays usable", async () => {
    await db.insertInto(Events).values({ label: "taken" });

    await expect(
      db.transaction(async (tx) => {
        await tx.insertInto(Events).values({ label: "pending" });
        await tx.insertInto(Events).values({ label: "taken" });
      }),
    ).rejects.toThrow(/duplicate key|unique/i);

    const labels = await db
      .from(Events)
      .select(() => ({ label: Events.label }));
    expect(labels).toEqual([{ label: "taken" }]);

    await db.transaction(async (tx) => {
      await tx.insertInto(Events).values({ label: "committed" });
    });
    expect(await db.from(Events).select("*")).toHaveLength(2);
  });
});
