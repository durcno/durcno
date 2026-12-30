import { PGlite } from "@electric-sql/pglite";

/** Some columns share their name with a type, a function, or a keyword. */
export const COLUMNS = {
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
  status: "status",
  days: "int",
  zone: "text",
};

/** Boolean expressions over `COLUMNS`, covering the syntax used in schemas. */
export const EXPRESSIONS = [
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
  `status = 'on'::status AND status::public.status <> 'off'`,
  `make_interval(days => days) > interval '1' year`,
  `(date AT TIME ZONE zone) > '2020-01-01'::timestamp without time zone`,
  `CASE a WHEN b THEN c ELSE days END = ANY (arr[a:b])`,
  `text LIKE name ESCAPE lower OR text IS NOT DISTINCT FROM name`,
  `a::double precision > days AND a NOT BETWEEN b AND c`,
  `substring(name FROM a FOR b) = trim(BOTH text FROM lower)`,
];

/** Stored form of a check, or `null` when PostgreSQL rejects it. */
export async function storedForm(
  db: PGlite,
  sql: string,
): Promise<string | null> {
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

/** Quotes an identifier. */
export function quote(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

/** Starts a database with a table `t` that has every column in `COLUMNS`. */
export async function createSqlDb(): Promise<PGlite> {
  const db = new PGlite();
  const columns = Object.entries(COLUMNS).map(
    ([name, type]) => `${quote(name)} ${type}`,
  );
  await db.exec(`
    CREATE TYPE status AS ENUM ('on', 'off');
    CREATE TABLE t (${columns.join(", ")});
  `);
  return db;
}
