import { asc, caseWhen, eq, lag, max, prepare, sql } from "durcno";
import { createInsertSchema } from "durcno/validators/zod";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  cleanTestData,
  destroyTestContext,
  getDb,
  initTestContext,
  schema,
} from "./setup";

describe("Column value modes", () => {
  beforeAll(async () => {
    await initTestContext();
  }, 120000);

  beforeEach(async () => {
    await cleanTestData([
      schema.ModeTests,
      schema.CustomModeTests,
      schema.ModePkTests,
    ]);
  });

  afterAll(async () => {
    await destroyTestContext();
  });

  // ==========================================================================
  // ZOD
  // ==========================================================================

  it("builds Zod schemas from each mode", () => {
    const zodSchema = createInsertSchema(schema.ModeTests);

    expect(() => zodSchema.parse({ tsTzString: new Date() })).toThrow();
    expect(() => zodSchema.parse({ dateString: "06/15/2024" })).toThrow();
    expect(() =>
      zodSchema.parse({ tsString: "2024-06-15T10:30:45.123+02:00" }),
    ).toThrow();
    expect(() =>
      zodSchema.parse({ tsTzString: "2024-06-15T10:30:45.123" }),
    ).toThrow();
    expect(() => zodSchema.parse({ bigintNumber: "42" })).toThrow();
    expect(() => zodSchema.parse({ bigintNumber: 1.5 })).toThrow();
    expect(() => zodSchema.parse({ bigintString: 42 })).toThrow();
    expect(() => zodSchema.parse({ bigintString: "42.5" })).toThrow();
    expect(() => zodSchema.parse({ numericNumber: "1.5" })).toThrow();
    expect(() => zodSchema.parse({ numericBigint: 1 })).toThrow();
    expect(() => zodSchema.parse({ jsonbString: "{bad}" })).toThrow();

    expect(
      zodSchema.parse({ tsTzString: "2024-06-15T10:30:45.123Z" }),
    ).toMatchObject({ tsTzString: "2024-06-15T10:30:45.123Z" });
    expect(
      zodSchema.parse({ tsString: "2024-06-15T10:30:45.123" }),
    ).toMatchObject({ tsString: "2024-06-15T10:30:45.123" });
    expect(
      zodSchema.parse({ tsWithTimezoneString: "2024-06-15T10:30:45.123Z" }),
    ).toMatchObject({ tsWithTimezoneString: "2024-06-15T10:30:45.123Z" });
    expect(zodSchema.parse({ dateString: "2024-06-15" })).toMatchObject({
      dateString: "2024-06-15",
    });
    expect(zodSchema.parse({ dateString: null, tsString: null })).toMatchObject(
      {
        dateString: null,
        tsString: null,
      },
    );
    expect(
      zodSchema.parse({ bigintString: "9223372036854775807" }),
    ).toMatchObject({ bigintString: "9223372036854775807" });
    expect(zodSchema.parse({ numericBigint: 42n })).toMatchObject({
      numericBigint: 42n,
    });
  });

  // ==========================================================================
  // BUILT-IN MODES
  // ==========================================================================

  it("round-trips every built-in mode", async () => {
    const db = getDb();
    const values = {
      tsString: "2024-06-15T10:30:45.123",
      tsTzString: "2024-06-15T10:30:45.123Z",
      tsWithTimezoneString: "2024-06-16T08:15:30.456Z",
      dateString: "2024-06-15",
      bigintNumber: 9007199254740991,
      bigintString: "9223372036854775807",
      numericNumber: 12345.6789,
      numericBigint: 42n,
      jsonString: '{"a": 1}',
      jsonbString: '{"b": 2}',
      tsStringArray: ["2024-01-01T00:00:00.000Z", "2024-01-02T00:00:00.000Z"],
    };

    const [inserted] = await db
      .insertInto(schema.ModeTests)
      .values(values)
      .returning({ id: true });

    const [row] = await db
      .from(schema.ModeTests)
      .select("*")
      .where(() => eq(schema.ModeTests.id, inserted.id));

    expect(row.bigintNumber).toBe(9007199254740991);
    expect(row.bigintString).toBe("9223372036854775807");
    expect(row.numericNumber).toBe(12345.6789);
    expect(row.numericBigint).toBe(42n);
    expect(row.dateString).toBe("2024-06-15");
    expect(row.tsTzString).toBe("2024-06-15T10:30:45.123Z");
    expect(row.tsWithTimezoneString).toBe("2024-06-16T08:15:30.456Z");
    expect(row.tsString).toBe("2024-06-15T10:30:45.123");
    expect(row.jsonString).toBe('{"a":1}');
    expect(row.jsonbString).toBe('{"b":2}');
    expect(row.tsStringArray).toEqual([
      "2024-01-01T00:00:00.000Z",
      "2024-01-02T00:00:00.000Z",
    ]);
    expect(row.bigintNumberWithDefault).toBe(42);
    expect(row.jsonbStringWithDefault).toBe('{"ok":true}');

    await db
      .update(schema.ModeTests)
      .set({ bigintNumber: 7, dateString: "2025-01-01" })
      .where(eq(schema.ModeTests.id, inserted.id));

    const [updated] = await db
      .from(schema.ModeTests)
      .select("*")
      .where(() => eq(schema.ModeTests.id, inserted.id));
    expect(updated.bigintNumber).toBe(7);
    expect(updated.dateString).toBe("2025-01-01");
  });

  it("keeps null date and timestamp values outside the mode", async () => {
    const db = getDb();
    const [inserted] = await db
      .insertInto(schema.ModeTests)
      .values({})
      .returning("*");

    expect(inserted.dateString).toBeNull();
    expect(inserted.tsString).toBeNull();
    expect(inserted.tsTzString).toBeNull();

    const [row] = await db
      .from(schema.ModeTests)
      .select("*")
      .where(() => eq(schema.ModeTests.id, inserted.id));

    expect(row.dateString).toBeNull();
    expect(row.tsString).toBeNull();
    expect(row.tsTzString).toBeNull();
  });

  it("uses modes in filters and prepared arguments", async () => {
    const db = getDb();
    const [inserted] = await db
      .insertInto(schema.ModeTests)
      .values({
        bigintNumber: 9007199254740991,
        bigintString: "9223372036854775807",
        numericNumber: 12345.6789,
        dateString: "2024-06-15",
      })
      .returning({ id: true });

    const [byBigint] = await db
      .from(schema.ModeTests)
      .select(() => ({ id: schema.ModeTests.id }))
      .where(() => eq(schema.ModeTests.bigintString, "9223372036854775807"));
    expect(byBigint.id).toBe(inserted.id);

    const [byDate] = await db
      .from(schema.ModeTests)
      .select(() => ({ id: schema.ModeTests.id }))
      .where(() => eq(schema.ModeTests.dateString, "2024-06-15"));
    expect(byDate.id).toBe(inserted.id);

    const [byNumber] = await db
      .from(schema.ModeTests)
      .select(() => ({ id: schema.ModeTests.id }))
      .where(() => eq(schema.ModeTests.numericNumber, 12345.6789));
    expect(byNumber.id).toBe(inserted.id);

    const prepared = prepare(
      { amount: schema.ModeTests.bigintNumber.arg() },
      (args) =>
        db
          .prepare()
          .from(schema.ModeTests)
          .select(() => ({ id: schema.ModeTests.id }))
          .where(() => eq(schema.ModeTests.bigintNumber, args.amount)),
    );
    const rows = await prepared.run(db, { amount: 9007199254740991 });
    expect(rows).toEqual([{ id: inserted.id }]);
  });

  it("rejects unsafe bigint numbers", async () => {
    const db = getDb();

    await expect(
      db
        .insertInto(schema.ModeTests)
        .values({ bigintNumber: 9007199254740992 })
        .execute(),
    ).rejects.toThrow(RangeError);

    const [inserted] = await db
      .insertInto(schema.ModeTests)
      .values({ bigintNumber: sql`9007199254740993` })
      .returning({ id: true });

    await expect(
      db
        .from(schema.ModeTests)
        .select("*")
        .where(() => eq(schema.ModeTests.id, inserted.id))
        .execute(),
    ).rejects.toThrow(RangeError);
  });

  it("decodes array modes through CASE and window expressions", async () => {
    const db = getDb();
    const first = ["2024-01-01T00:00:00.000Z"];
    const second = ["2024-01-02T00:00:00.000Z"];
    const fallback = ["2024-01-03T00:00:00.000Z"];

    await db
      .insertInto(schema.ModeTests)
      .values([{ tsStringArray: first }, { tsStringArray: second }])
      .execute();

    const rows = await db
      .from(schema.ModeTests)
      .select(() => ({
        id: schema.ModeTests.id,
        previous: lag(schema.ModeTests.tsStringArray).over({
          orderBy: [asc(schema.ModeTests.id)],
        }),
        previousWithDefault: lag(
          schema.ModeTests.tsStringArray,
          1,
          fallback,
        ).over({
          orderBy: [asc(schema.ModeTests.id)],
        }),
        picked: caseWhen(
          eq(schema.ModeTests.id, 1n),
          schema.ModeTests.tsStringArray,
        ).else(schema.ModeTests.tsStringArray),
      }))
      .orderBy(() => asc(schema.ModeTests.id));

    expect(rows.map((row) => row.previous)).toEqual([null, first]);
    expect(rows.map((row) => row.previousWithDefault)).toEqual([
      fallback,
      first,
    ]);
    expect(rows.map((row) => row.picked)).toEqual([first, second]);
  });

  // ==========================================================================
  // CUSTOM MODES
  // ==========================================================================

  it("applies custom modes on insert, select, defaults, filters and args", async () => {
    const db = getDb();

    const [inserted] = await db
      .insertInto(schema.CustomModeTests)
      .values({ label: "mixed", labels: ["a", "b"] })
      .returning("*");

    expect(inserted.label).toBe("MIXED");
    expect(inserted.labels).toEqual(["A", "B"]);

    const [row] = await db
      .from(schema.CustomModeTests)
      .select("*")
      .where(() => eq(schema.CustomModeTests.id, inserted.id));
    expect(row.label).toBe("MIXED");
    expect(row.labels).toEqual(["A", "B"]);

    const [defaultRow] = await db
      .insertInto(schema.CustomModeTests)
      .values({})
      .returning("*");
    expect(defaultRow.label).toBe("HELLO");

    const [filtered] = await db
      .from(schema.CustomModeTests)
      .select(() => ({ id: schema.CustomModeTests.id }))
      .where(() => eq(schema.CustomModeTests.label, "hello"));
    expect(filtered.id).toBe(defaultRow.id);

    const prepared = prepare(
      { label: schema.CustomModeTests.label.arg() },
      (args) =>
        db
          .prepare()
          .from(schema.CustomModeTests)
          .select(() => ({ id: schema.CustomModeTests.id }))
          .where(() => eq(schema.CustomModeTests.label, args.label)),
    );
    const preparedRows = await prepared.run(db, { label: "mixed" });
    expect(preparedRows).toEqual([{ id: inserted.id }]);

    // Raw SQL skips the mode on write, so only reading converts this value
    const [raw] = await db
      .insertInto(schema.CustomModeTests)
      .values({ label: sql`'raw'` })
      .returning("*");
    expect(raw.label).toBe("RAW");

    const [projected] = await db
      .from(schema.CustomModeTests)
      .select(() => ({ label: schema.CustomModeTests.label }))
      .where(() => eq(schema.CustomModeTests.id, raw.id));
    expect(projected.label).toBe("RAW");
  });

  it("passes null array elements through custom modes", async () => {
    const db = getDb();
    const labels = schema.CustomModeTests.labels;

    expect(labels.toSQL([null, "a"] as unknown as string[])).toBe(
      "ARRAY[NULL, 'A']",
    );
    expect(labels.toDriver([null, "a"] as unknown as string[])).toEqual([
      null,
      "A",
    ]);
    expect(labels.fromDriver([null, "a"])).toEqual([null, "A"]);

    const [inserted] = await db
      .insertInto(schema.CustomModeTests)
      .values({
        labels: sql`ARRAY[NULL, 'a']::varchar(100)[]`,
      })
      .returning("*");

    expect(inserted.labels).toEqual([null, "A"]);

    const [row] = await db
      .from(schema.CustomModeTests)
      .select("*")
      .where(() => eq(schema.CustomModeTests.id, inserted.id));
    expect(row.labels).toEqual([null, "A"]);
  });

  it("supports number-mode primary keys", async () => {
    const db = getDb();

    const [inserted] = await db
      .insertInto(schema.ModePkTests)
      .values({ label: "x" })
      .returning("*");

    expect(typeof inserted.id).toBe("number");

    const [row] = await db
      .from(schema.ModePkTests)
      .select("*")
      .where(() => eq(schema.ModePkTests.id, inserted.id));

    expect(row.id).toBe(inserted.id);
  });

  it("applies custom modes through aggregate expressions", async () => {
    const db = getDb();

    await db
      .insertInto(schema.CustomModeTests)
      .values({ label: sql`'lower'` })
      .execute();

    const [row] = await db
      .from(schema.CustomModeTests)
      .select(() => ({ value: max(schema.CustomModeTests.label) }));

    expect(row.value).toBe("LOWER");
  });
});
