import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sqlEqual } from "../../src/cli/sql-compare";
import { lexSql } from "../../src/migration/sql-lexer";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/** Some columns share their name with a type, a function, or a keyword. */
const COLUMNS = {
  a: "int",
  b: "int",
  c: "int",
  A: "int",
  name: "text",
  kind: "varchar(9)",
  date: "date",
  lower: "text",
  text: "text",
  user: "text",
  year: "int",
  js: "jsonb",
  arr: "int[]",
  'odd "name': "int",
};

/** Boolean expressions over `COLUMNS`, covering the syntax used in schemas. */
const EXPRESSIONS = [
  `a > 0`,
  `"a" > 0 AND ("b" > 1 OR c > 2)`,
  `(a > 0 OR b > 0) AND c > 0`,
  `a - (b - c) > 0`,
  `(a * b) + c > 0`,
  `a * (b + c) > -1`,
  `a - -1 > 0`,
  `NOT (a > 1 AND b > 1)`,
  `"A" <> a`,
  `a != 1`,
  `a = ANY (ARRAY[1, 2])`,
  `a IN (1, 2)`,
  `a IN ((1), (2))`,
  `(a, b) = (1, 2)`,
  `ROW(a, b) IS NOT NULL`,
  `a BETWEEN 1 AND (b + 1)`,
  `name <> 'x'`,
  `name <> 'X -- y'`,
  `name <> 'it''s'`,
  `name <> E'a\\nb'`,
  `name <> 'a\\nb'`,
  `name <> $$q$$`,
  `name ~ '^[a-z]+$'`,
  `name LIKE 'a%' ESCAPE '!'`,
  `"user" = 'a'`,
  `user = 'a'`,
  `lower(name) = "lower"`,
  `lower(lower) = lower(text)`,
  `name::text = text::varchar(3)`,
  `CAST(text AS text) = text`,
  `kind::"char" = 'a'`,
  `kind::char = 'a'`,
  `date > date '2020-01-01'`,
  `date > '2020-01-01'::date`,
  `extract(year FROM date) > year`,
  `date(date) = date`,
  `extract(YEAR FROM date) > 0 AND current_date > date`,
  `"text"::text <> user::text`,
  `position('a' IN name) > 0 AND left(name, 1) = 'a'`,
  `date IS DISTINCT FROM CURRENT_DATE`,
  `(date AT TIME ZONE 'UTC') IS NOT NULL`,
  `a::numeric(5, 2) > .5 AND a < 1e3`,
  `name COLLATE "C" > 'a'`,
  `coalesce(a, b, 0) > 0`,
  `js ->> 'a' = 'b'`,
  `js -> 'a' IS NULL`,
  `(js ->> 'date') = lower`,
  `js @> '{"a": 1}'::jsonb`,
  `arr[1] > arr[(a + 1)]`,
  `(arr)[1] = 1`,
  `array_length(arr, 1) = 1`,
  `CASE WHEN a > 0 THEN b ELSE (c) END > 0`,
  `t.a > 0 AND "t"."date" IS NOT NULL`,
  `"odd ""name" > 0`,
  `length(name || text) > 1 /* note */`,
];

/** Stored form of a check, or `null` when PostgreSQL rejects it. */
async function storedForm(db: PGlite, sql: string): Promise<string | null> {
  try {
    await db.query(`ALTER TABLE t ADD CONSTRAINT probe CHECK (${sql}\n)`);
  } catch {
    return null;
  }
  const { rows } = await db.query<{ def: string }>(
    `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'probe'`,
  );
  await db.query(`ALTER TABLE t DROP CONSTRAINT probe`);
  return rows[0].def;
}

/** Small edits of an expression, most of which change its meaning. */
function variants(sql: string): string[] {
  const tokens = lexSql(sql).map((token) => token.text);
  const join = (parts: string[]) => parts.join("");
  const edited = tokens.flatMap((text, i) => {
    const replace = (value: string) =>
      join([...tokens.slice(0, i), value, ...tokens.slice(i + 1)]);
    return [
      replace(""),
      replace(` ${text} `),
      replace(`(${text})`),
      replace(text.toUpperCase()),
      replace(text.toLowerCase()),
      replace(`"${text}"`),
      replace(text.replaceAll('"', "")),
      replace(text.replaceAll("(", "((").replaceAll(")", "))")),
    ];
  });

  // Remove each matching pair of parentheses.
  const open: number[] = [];
  tokens.forEach((text, i) => {
    if (text === "(") open.push(i);
    const start = text === ")" ? open.pop() : undefined;
    if (start !== undefined) {
      edited.push(
        join(tokens.map((t, j) => (j === start || j === i ? " " : t))),
      );
    }
  });
  return [`(${sql})`, `((${sql}))`, ...edited];
}

describe("against PostgreSQL", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    const columns = Object.entries(COLUMNS).map(
      ([name, type]) => `"${name.replaceAll('"', '""')}" ${type}`,
    );
    await db.exec(`CREATE TABLE t (${columns.join(", ")})`);
  });

  afterAll(async () => {
    await db.close();
  });

  it("accepts every expression", async () => {
    for (const sql of EXPRESSIONS) {
      expect(await storedForm(db, sql), sql).not.toBeNull();
    }
  });

  it("never treats expressions that are stored differently as equal", async () => {
    const wrong: string[] = [];
    let equal = 0;
    for (const sql of EXPRESSIONS) {
      const candidates = new Set([...variants(sql), ...EXPRESSIONS]);
      candidates.delete(sql);
      const stored = await storedForm(db, sql);
      for (const candidate of candidates) {
        if (!sqlEqual(sql, candidate)) continue;
        equal++;
        // Invalid SQL is stored as nothing, so it cannot hide a change.
        const candidateStored = await storedForm(db, candidate);
        if (candidateStored !== null && candidateStored !== stored) {
          wrong.push(`${sql}  |  ${candidate}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    // Guards against a comparison that passes by matching nothing.
    expect(equal).toBeGreaterThan(EXPRESSIONS.length * 5);
  });

  it("keeps quotes on every keyword that needs them", async () => {
    const { rows } = await db.query<{ word: string }>(
      `SELECT word FROM pg_get_keywords() WHERE catcode <> 'U'`,
    );
    expect(rows.length).toBeGreaterThan(100);
    const unquoted = rows.filter(({ word }) => sqlEqual(word, `"${word}"`));
    expect(unquoted).toEqual([]);
  });
});

describe("sqlEqual", () => {
  it.each([
    [`"id">0`, `"id"  >\n0`],
    [`"id" > 0`, "(((id > 0)))"],
    [`"a" AND ("b" > 1)`, "a and ((b > 1))"],
    ["a = -1", "a=-1"],
    ["a - -1", "a- -1"],
    ["a != 1", "a <> 1"],
    ["a > 1 -- note", "a /* x /* y */ */ > 1"],
    ["NOW()", `"now"()`],
    ["lower( x )", "lower(x)"],
    ["lower((x))", "lower(x)"],
    ["((a * 2)) STORED", "(a*2) stored"],
    ["a IN ((1), (2))", "a in ((1), (2))"],
    ["lower(name)  DESC", "LOWER(name) desc"],
  ])("treats %s and %s as equal", (a, b) => {
    expect(sqlEqual(a, b)).toBe(true);
    expect(sqlEqual(b, a)).toBe(true);
  });

  it.each([
    // Literals and quoted names are exact
    ["a <> 'x'", "a <> 'X'"],
    ["a <> 'x y'", "a <> 'x  y'"],
    ["a <> 'x'", "a <> x"],
    ["a <> 'x'", `a <> "x"`],
    ["a <> '--x'", "a <> '--y'"],
    ["a = E'\\\\n'", "a = '\\\\n'"],
    ["a = $$b$$", "a = $$B$$"],
    [`"userId" > 0`, "userId > 0"],
    [`"a b"`, "a b"],
    [`"a""b"`, `"a" "b"`],
    // Quoting a keyword changes its meaning
    [`"user" = 'a'`, "user = 'a'"],
    [`a::"char"`, "a::char"],
    [`"current_date"`, "current_date"],
    [`"null"`, "null"],
    // Operators and numbers
    ["a > 0", "a > 100"],
    ["a > 1", "a >= 1"],
    ["a ->> 'b'", "a -> 'b'"],
    ["a @- b", "a @ -b"],
    ["12", "1 2"],
    ["1.0", "1"],
    // Grouping
    ["(a or b) and c", "a or (b and c)"],
    ["(a or b) and c", "a or b and c"],
    ["(a) + (b)", "a) + (b"],
    ["a - (b - c)", "a - b - c"],
    ["f((1, 2))", "f(1, 2)"],
    ["f(())", "f()"],
    // Malformed SQL falls back to exact comparison
    ["a = 'b", "a  = 'b"],
    ["(a", "( a"],
    // Equivalent, but deliberately reported as a change
    ["a IN (1)", "a = ANY (ARRAY[1])"],
    ["(a * b) + c > 0", "a * b + c > 0"],
    ["CAST(a AS text)", "a::text"],
    ["a IS NOT NULL", "a NOTNULL"],
    ["name = $$q$$", "name = 'q'"],
    ["a > 0 and b > 0", "(a > 0) AND (b > 0)"],
    ["f((t.*))", "f(t.*)"],
    ["x IN ((SELECT a FROM t))", "x IN (SELECT a FROM t)"],
    ["x = ANY ((VALUES (1)))", "x = ANY (VALUES (1))"],
    ["a BETWEEN 1 AND 5", "a >= 1 AND a <= 5"],
  ])("treats %s and %s as different", (a, b) => {
    expect(sqlEqual(a, b)).toBe(false);
    expect(sqlEqual(b, a)).toBe(false);
  });

  it("compares missing expressions", () => {
    expect(sqlEqual(undefined, undefined)).toBe(true);
    expect(sqlEqual(undefined, "1")).toBe(false);
    expect(sqlEqual("", undefined)).toBe(false);
  });
});
