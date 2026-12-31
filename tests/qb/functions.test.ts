import {
  abs,
  add,
  age,
  arrayToString,
  atTimeZone,
  type ConnectorClient,
  caseWhen,
  ceil,
  clockTimestamp,
  coalesce,
  concat,
  concatWs,
  currentDate,
  currentTime,
  currentTimestamp,
  database,
  datePart,
  dateTrunc,
  defineConfig,
  div,
  eq,
  extract,
  floor,
  greatest,
  least,
  left,
  length,
  localTime,
  localTimestamp,
  lower,
  mod,
  mul,
  now,
  nullif,
  numNonNulls,
  numNulls,
  position,
  power,
  regexpSplitToArray,
  replace,
  right,
  round,
  splitPart,
  sql,
  statementTimestamp,
  stringToArray,
  sub,
  substr,
  timeOfDay,
  timezone,
  transactionTimestamp,
  trim,
  trunc,
  upper,
} from "durcno";
import { pg } from "durcno/connectors/pg";
import { showTrgm } from "durcno/ext/pgtrgm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "./schema";
import {
  cleanTables,
  createTestDatabase,
  createTestUser,
  type TestDatabaseInfo,
} from "./setup";

describe("String and Numeric Functions", () => {
  let containerInfo: TestDatabaseInfo;
  let db: ReturnType<typeof database<typeof schema>>;
  let client: ConnectorClient;

  beforeAll(async () => {
    containerInfo = await createTestDatabase(__filename);

    db = database(
      schema,
      defineConfig({
        schema: "./schema.ts",
        connector: pg({
          pool: { max: 1 },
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
  }, 120000);

  beforeEach(async () => {
    await cleanTables(client);
  });

  afterAll(async () => {
    if (client) await client.close();
    if (db) await db.close();
    await containerInfo?.drop();
  });

  it("String functions evaluate correctly", async () => {
    // Insert a test user
    const [user] = await db
      .insertInto(schema.Users)
      .values([
        createTestUser({
          username: "  TEST User  ",
          email: "tEsT@exAmple.com",
        }),
      ])
      .returning({ id: true });

    const result = await db
      .from(schema.Users)
      .select(() => ({
        len: length(schema.Users.email),
        low: lower(schema.Users.email),
        up: upper(schema.Users.email),
        trimmed: trim(schema.Users.username),
        l: left(schema.Users.email, 4),
        r: right(schema.Users.email, 4),
        pos: position(schema.Users.email, "@"),
      }))
      .where(() => eq(schema.Users.id, user.id));

    expect(result[0].len).toBe(16);
    expect(result[0].low).toBe("test@example.com");
    expect(result[0].up).toBe("TEST@EXAMPLE.COM");
    expect(result[0].trimmed).toBe("TEST User");
    expect(result[0].l).toBe("tEsT");
    expect(result[0].r).toBe(".com");
    expect(result[0].pos).toBe(5); // 1-indexed in Postgres
  });

  it("array-returning functions parse PostgreSQL array strings", () => {
    expect(
      stringToArray(schema.Users.email, ",").fromDriverValue("{a,b}"),
    ).toEqual(["a", "b"]);
    expect(
      regexpSplitToArray(schema.Users.email, ",").fromDriverValue("{a,b}"),
    ).toEqual(["a", "b"]);
    expect(showTrgm(schema.Users.email).fromDriverValue('{"a","b"}')).toEqual([
      "a",
      "b",
    ]);
    expect(showTrgm(schema.Users.email).toSQLValue([])).toBe("ARRAY[]::text[]");
    expect(showTrgm(schema.Users.email).toSQLValue(["a", "b"])).toBe(
      "ARRAY['a', 'b']",
    );
  });

  it("Split and extract string functions evaluate correctly", async () => {
    const [user] = await db
      .insertInto(schema.Users)
      .values([
        createTestUser({
          username: "split_user",
          email: "first.last@example.com",
        }),
      ])
      .returning({ id: true });

    const [result] = await db
      .from(schema.Users)
      .select(() => ({
        first: splitPart(schema.Users.email, "@", 1),
        domain: splitPart(schema.Users.email, "@", 2),
        lastDomain: splitPart(schema.Users.email, "@", -1),
        afterDot: splitPart(schema.Users.email, ".", 2),
        charParts: stringToArray(schema.Users.username, null),
        emailParts: stringToArray(schema.Users.email, "@"),
        withNullStrings: stringToArray("a,,b", ",", ""),
        withColumnNullString: stringToArray(
          "a,split_user,b",
          ",",
          schema.Users.username,
        ),
        roundTrip: arrayToString(
          stringToArray(schema.Users.email, "@"),
          " at ",
        ),
        fromNulls: arrayToString(stringToArray("a,,b", ",", ""), "-"),
        replacedNulls: arrayToString(
          stringToArray("a,,b", ",", ""),
          "-",
          "(none)",
        ),
        joinedWithColumnNullString: arrayToString(
          ["a", null, "b"],
          "-",
          schema.Users.username,
        ),
        literalNulls: arrayToString(["a", null, "b"], "-"),
        literalNullString: arrayToString(["a", null, "b"], "-", null),
        regexParts: regexpSplitToArray(schema.Users.email, "[@.]"),
        usernameTail: substr(schema.Users.username, 7),
        usernamePrefix: substr(schema.Users.username, 1, 5),
        replaced: replace(schema.Users.username, "_", " "),
        nullSplit: splitPart(null, "@", 1),
        nullJoined: arrayToString(null, ","),
      }))
      .where(() => eq(schema.Users.id, user.id));

    expect(result.first).toBe("first.last");
    expect(result.domain).toBe("example.com");
    expect(result.lastDomain).toBe("example.com");
    expect(result.afterDot).toBe("last@example");
    expect(result.charParts).toEqual("split_user".split(""));
    expect(result.emailParts).toEqual(["first.last", "example.com"]);
    expect(result.withNullStrings).toEqual(["a", null, "b"]);
    expect(result.withColumnNullString).toEqual(["a", null, "b"]);
    expect(result.roundTrip).toBe("first.last at example.com");
    expect(result.fromNulls).toBe("a-b");
    expect(result.replacedNulls).toBe("a-(none)-b");
    expect(result.joinedWithColumnNullString).toBe("a-split_user-b");
    expect(result.literalNulls).toBe("a-b");
    expect(result.literalNullString).toBe("a-b");
    expect(result.regexParts).toEqual(["first", "last", "example", "com"]);
    expect(result.usernameTail).toBe("user");
    expect(result.usernamePrefix).toBe("split");
    expect(result.replaced).toBe("split user");
    expect(result.nullSplit).toBeNull();
    expect(result.nullJoined).toBeNull();
  });

  it("array_to_string evaluates a text array column", async () => {
    const [doc] = await db
      .insertInto(schema.Documents)
      .values({ title: "split-doc", tags: ["alpha", "beta"] })
      .returning({ id: true });

    const [row] = await db
      .from(schema.Documents)
      .select(() => ({
        joined: arrayToString(schema.Documents.tags, "-"),
        labelled: arrayToString(schema.Documents.tags, "-", "(none)"),
      }))
      .where(() => eq(schema.Documents.id, doc.id));

    expect(row.joined).toBe("alpha-beta");
    expect(row.labelled).toBe("alpha-beta");
  });

  it("Numeric functions evaluate correctly", async () => {
    const age = 25;
    // Insert a test user to test numeric functions on its age
    const [user] = await db
      .insertInto(schema.Users)
      .values([
        createTestUser({
          username: "Num",
          age,
        }),
      ])
      .returning({ id: true });

    const result = await db
      .from(schema.Users)
      .select(() => ({
        a: abs(schema.Users.age),
        m: mod(schema.Users.age, 2),
        r: round(schema.Users.age),
        c: ceil(schema.Users.age),
        f: floor(schema.Users.age),
        t: trunc(schema.Users.age),
        p: power(schema.Users.age, 2),
      }))
      .where(() => eq(schema.Users.id, user.id));

    expect(Number(result[0].a)).toBe(age);
    expect(Number(result[0].m)).toBe(age % 2);
    expect(Number(result[0].r)).toBe(age);
    expect(Number(result[0].c)).toBe(age);
    expect(Number(result[0].f)).toBe(age);
    expect(Number(result[0].t)).toBe(age);
    expect(Number(result[0].p)).toBe(age ** 2);
  });

  it("Date and time functions evaluate correctly", async () => {
    await db
      .insertInto(schema.Users)
      .values([createTestUser({ username: "ClockUser" })]);

    const before = Date.now();
    const [row] = await db
      .from(schema.Users)
      .select(() => ({
        now: now(),
        transactionAt: transactionTimestamp(),
        currentAt: currentTimestamp(),
        statementAt: statementTimestamp(),
        clockAt: clockTimestamp(),
        currentDay: currentDate(),
        currentClock: currentTime(),
        localClock: localTime(),
        localAt: localTimestamp(),
        dayText: timeOfDay(),
      }))
      .limit(1);
    const after = Date.now();

    expect(row.now).toBeInstanceOf(Date);
    expect(row.now.getTime()).toBeGreaterThanOrEqual(before);
    expect(row.now.getTime()).toBeLessThanOrEqual(after);
    expect(row.transactionAt).toEqual(row.now);
    expect(row.currentAt).toEqual(row.now);
    expect(row.statementAt).toBeInstanceOf(Date);
    expect(row.clockAt).toBeInstanceOf(Date);
    expect(row.currentDay).toBeInstanceOf(Date);
    expect(row.currentClock).toMatch(/^\d{2}:\d{2}:\d{2}/);
    expect(row.localClock).toMatch(/^\d{2}:\d{2}:\d{2}/);
    expect(row.localAt).toBeInstanceOf(Date);
    expect(row.dayText).toMatch(/\d{4}/);
  });

  it("Date arithmetic functions evaluate correctly", async () => {
    const createdAt = new Date("2024-06-15T12:00:00.000Z");
    const finishedAt = new Date("2025-06-15T12:00:00.000Z");
    const [user] = await db
      .insertInto(schema.Users)
      .values({
        ...createTestUser({
          username: "TemporalUser",
          updatedAt: finishedAt,
        }),
        createdAt,
      })
      .returning({ id: true });

    const [row] = await db
      .from(schema.Users)
      .select(() => ({
        truncatedYear: dateTrunc("year", schema.Users.createdAt),
        truncatedMonth: dateTrunc(
          "month",
          sql<Date>`'2024-06-15T12:00:00'::timestamp`,
        ),
        extractedYear: extract("year", schema.Users.createdAt),
        extractedMonth: datePart("month", schema.Users.createdAt),
        newYork: atTimeZone(schema.Users.createdAt, "America/New_York"),
        newYorkFn: timezone("America/New_York", schema.Users.createdAt),
        elapsed: age(schema.Users.updatedAt, schema.Users.createdAt),
        elapsedNow: age(schema.Users.createdAt),
      }))
      .where(() => eq(schema.Users.id, user.id));

    expect(row.truncatedYear).toBeInstanceOf(Date);
    expect(row.truncatedMonth.getFullYear()).toBe(2024);
    expect(row.truncatedMonth.getMonth()).toBe(5);
    expect(row.truncatedMonth.getDate()).toBe(1);
    expect(row.extractedYear).toBe(2024);
    expect(row.extractedMonth).toBe(6);
    expect(row.newYork).toBeInstanceOf(Date);
    expect(row.newYork.getFullYear()).toBe(2024);
    expect(row.newYork.getMonth()).toBe(5);
    expect(row.newYork.getDate()).toBe(15);
    expect(row.newYork.getHours()).toBe(8);
    expect(row.newYork.getMinutes()).toBe(0);
    expect(row.newYorkFn).toEqual(row.newYork);
    expect(row.elapsed).toMatch(/1 year/);
    expect(typeof row.elapsedNow).toBe("string");
    expect(row.elapsedNow.length).toBeGreaterThan(0);
  });

  it("Arithmetic functions (add, sub, mul, div) evaluate correctly", async () => {
    const baseValue = 10;
    const [user] = await db
      .insertInto(schema.Users)
      .values([
        createTestUser({
          username: "ArithmeticTest",
          age: baseValue,
        }),
      ])
      .returning({ id: true });

    const result = await db
      .from(schema.Users)
      .select(() => ({
        added: add(schema.Users.age, 5),
        subtracted: sub(schema.Users.age, 3),
        multiplied: mul(schema.Users.age, 2),
        divided: div(schema.Users.age, 2),
        nested: add(mul(schema.Users.age, 2), sub(5, 1)), // (age * 2) + (5 - 1)
      }))
      .where(() => eq(schema.Users.id, user.id));

    expect(Number(result[0].added)).toBe(baseValue + 5); // 15
    expect(Number(result[0].subtracted)).toBe(baseValue - 3); // 7
    expect(Number(result[0].multiplied)).toBe(baseValue * 2); // 20
    expect(Number(result[0].divided)).toBe(baseValue / 2); // 5
    expect(Number(result[0].nested)).toBe(baseValue * 2 + (5 - 1)); // 24
  });

  it("Null-sensitive functions and null projections evaluate correctly", async () => {
    // Insert a test user with null email and age
    const [user] = await db
      .insertInto(schema.Users)
      .values([
        createTestUser({
          username: "NullSensUser",
          email: null,
          age: null,
        }),
      ])
      .returning({ id: true });

    const result = await db
      .from(schema.Users)
      .select(() => ({
        directNull: null,
        sqlNull: sql.null,
        rawStr: "hello",
        rawNum: 42,
        lowNull: lower(null),
        upNull: upper(null),
        trimNull: trim(null),
        lenNull: length(null),
        absNull: abs(null),
        addNull: add(5, null),
        lowEmail: lower(schema.Users.email),
        absAge: abs(schema.Users.age),
      }))
      .where(() => eq(schema.Users.id, user.id));

    expect(result[0].directNull).toBeNull();
    expect(result[0].sqlNull).toBeNull();
    expect(result[0].rawStr).toBe("hello");
    expect(result[0].rawNum).toBe(42);
    expect(result[0].lowNull).toBeNull();
    expect(result[0].upNull).toBeNull();
    expect(result[0].trimNull).toBeNull();
    expect(result[0].lenNull).toBeNull();
    expect(result[0].absNull).toBeNull();
    expect(result[0].addNull).toBeNull();
    expect(result[0].lowEmail).toBeNull();
    expect(result[0].absAge).toBeNull();
  });

  it("coalesce, nullif, concat, concatWs, and primitive projections evaluate correctly", async () => {
    const [user] = await db
      .insertInto(schema.Users)
      .values([
        createTestUser({
          username: "CondUser",
          email: null,
          age: 25,
        }),
      ])
      .returning({ id: true });

    const result = await db
      .from(schema.Users)
      .select(() => ({
        coalEmail: coalesce(schema.Users.email, "default@test.com"),
        coalNull: coalesce(schema.Users.email, null),
        coalId: coalesce(schema.Users.id, 0n),
        nullIfMatch: nullif(schema.Users.age, 25),
        nullIfDiff: nullif(schema.Users.age, 30),
        concatenated: concat(schema.Users.username, "!", 42),
        concatColumn: concat(schema.Users.username, "#", schema.Users.id),
        greatestAge: greatest(schema.Users.age, 30),
        leastAge: least(schema.Users.age, 20),
        separated: concatWs(" - ", schema.Users.username, "active"),
        nullSep: concatWs(null, schema.Users.username),
        directBigInt: 100n,
        directBoolTrue: true,
        directBoolFalse: false,
        addBigInt: add(schema.Users.id, 10n),
      }))
      .where(() => eq(schema.Users.id, user.id));

    expect(result[0].coalEmail).toBe("default@test.com");
    expect(result[0].coalNull).toBeNull();
    expect(result[0].coalId).toBe(user.id);
    expect(typeof result[0].coalId).toBe("bigint");
    expect(result[0].nullIfMatch).toBeNull();
    expect(result[0].nullIfDiff).toBe(25);
    expect(result[0].concatenated).toBe("CondUser!42");
    expect(result[0].concatColumn).toBe(`CondUser#${user.id}`);
    expect(result[0].greatestAge).toBe(30);
    expect(result[0].leastAge).toBe(20);
    expect(result[0].separated).toBe("CondUser - active");
    expect(result[0].nullSep).toBeNull();
    expect(result[0].directBigInt).toBe(100n);
    expect(result[0].directBoolTrue).toBe(true);
    expect(result[0].directBoolFalse).toBe(false);
  });

  it("numNonNulls and numNulls count null and non-null operands", async () => {
    const [user] = await db
      .insertInto(schema.Users)
      .values([
        createTestUser({
          username: "NullCountUser",
          email: null,
          age: 25,
        }),
      ])
      .returning({ id: true });

    const result = await db
      .from(schema.Users)
      .select(() => ({
        nonNulls: numNonNulls(
          schema.Users.username,
          schema.Users.email,
          schema.Users.age,
          null,
          42,
          sql<number>`1`,
        ),
        nulls: numNulls(
          schema.Users.username,
          schema.Users.email,
          schema.Users.age,
          null,
          42,
          sql<number>`1`,
        ),
        allNull: numNonNulls(null, null),
        noNull: numNulls("a", 1, true),
      }))
      .where(() => eq(schema.Users.id, user.id));

    expect(result[0].nonNulls).toBe(4);
    expect(result[0].nulls).toBe(2);
    expect(typeof result[0].nonNulls).toBe("number");
    expect(result[0].allNull).toBe(0);
    expect(result[0].noNull).toBe(0);
  });

  it("should render an expression nested inside another expression at every nesting kind", async () => {
    const [user] = await db
      .insertInto(schema.Users)
      .values(
        createTestUser({
          username: "NestedUser",
          email: "Nested@Example.com",
        }),
      )
      .returning({ id: true });

    // Every column re-enters a render from inside another one: a function's
    // operand list, a CASE branch, and a raw template's interpolated values.
    const result = await db
      .from(schema.Users)
      .select(() => ({
        inVariadic: concat(
          lower(schema.Users.username),
          upper(schema.Users.email),
        ),
        inCaseThen: caseWhen(
          eq(schema.Users.type, "admin"),
          lower(schema.Users.username),
        ).else(upper(schema.Users.username)),
        inRawTemplate: sql`${lower(schema.Users.username)} || ${upper(schema.Users.email)}`,
        rawInRawTemplate: sql`${lower(schema.Users.username)} || ${sql`${upper(schema.Users.email)}`}`,
      }))
      .where(() => eq(schema.Users.id, user.id));

    expect(result[0].inVariadic).toBe("nesteduserNESTED@EXAMPLE.COM");
    expect(result[0].inCaseThen).toBe("NESTEDUSER");
    expect(result[0].inRawTemplate).toBe("nesteduserNESTED@EXAMPLE.COM");
    expect(result[0].rawInRawTemplate).toBe("nesteduserNESTED@EXAMPLE.COM");
  });
});
