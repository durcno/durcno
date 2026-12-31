---
name: durcno
description: Durcno usage guide for its PostgreSQL query builder and migration manager. Read first when defining schemas, tables, columns, enums, relations, indexes or constraints; writing SELECT, INSERT, UPDATE, DELETE, UNION, relational, join, aggregate, window, CTE, transaction, locking, prepared or raw SQL queries; validating with Zod; inferring types; or generating and applying migrations with the CLI. Points to bundled docs for details.
---

# Durcno

[website](https://durcno.dev) · [GitHub](https://github.com/durcno/durcno) · [npm](https://www.npmjs.com/package/durcno)

Type-safe PostgreSQL query builder and migration manager for TypeScript. This file is a decision map, not the full API: read the section for the task, then open the matching file in `docs/` (a symlink to `website/docs/`; use `website/docs/` directly if symlinks are not followed). Directory names are case-sensitive.

The query-shape table is the quick decision map. The rest follows the project flow: setup → schema → read → write → compose → validate → migrate. **Default to one statement.** Every extra `await` is a round-trip; data collected into a JavaScript array only to be sent back belongs in a join or CTE.

## 1. Choose the query shape

| Need                                                            | Use                                                         | Why                                                        |
| --------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------- |
| Rows plus related rows, filters, sorting, pagination            | `db.query(T).findMany/findFirst({ where, with, ... })`      | One statement, nested relations, no N+1                    |
| Explicit columns, aggregates, `GROUP BY`, joins, CTEs           | `db.from(T).select(() => ({ ... }))`                        | Precise projection, full SQL control                       |
| One inline value per row (count, exists, latest row)            | scalar subquery in `select`, `values`, or `set`             | No extra round-trip; stays inside the statement            |
| Several dependent steps that would otherwise be separate awaits | `db.with()` CTEs                                            | One round-trip; DML and reads in the same statement        |
| Combine or de-duplicate rows from several SELECTs               | `.union(other)` / `.unionAll(other)`                        | One statement; duplicates removed or kept                  |
| One-off count, exists, first, distinct, or aggregate            | `$count`, `$exists`, `$first`, `$distinct`, `$sum`, …       | One call, no builder                                       |
| The same query repeatedly with different values                 | `prepare()`, `Arg.number()`, `Arg.bigint()`, `Column.arg()` | SQL is compiled once and reused                            |
| Many rows each needing different update values                  | `db.values()` with `update().from()`                        | One `UPDATE ... FROM` instead of a loop                    |
| Atomic writes or row locks                                      | `db.transaction(async (tx) => ...)`                         | Only when atomicity or `FOR UPDATE`-style locks are needed |
| SQL the builder cannot express                                  | `sql` fragments, `db.raw()`                                 | Last resort; prefer SQL features over app-side workarounds |

## 2. Setup

```typescript
// durcno.config.ts
import { defineConfig } from "durcno";
import { pg } from "durcno/connectors/pg";

export default defineConfig({
  schema: "db/schema.ts",
  out: "migrations",
  connector: pg({ dbCredentials: { url: process.env.DATABASE_URL! } }),
});
```

Connector subpaths: `durcno/connectors/{pg,postgres,bun,pglite}`. Each accepts `dbCredentials` (a `url` or `host`/`port`/`user`/`password`/`database`), `pool`, `ssl`, and `logger`. Client requirements: `pg` ^8, `postgres` ^4, `@electric-sql/pglite` ^0.6 or ^0.5, and Bun 1.4+ for the built-in `bun` connector. Use `pglite` for embedded databases and tests.

```typescript
// db/index.ts
import { database } from "durcno";
import config from "../durcno.config.ts";
import * as schema from "./schema.ts";

export const db = database(schema, config);

// await db.close(); // release the pool on shutdown
```

The schema module must export the tables and relations passed to `database()`. It must also re-export `Migrations` from `durcno` to enable migration tracking.

## 3. Schema

```typescript
// db/schema.ts
import {
  bigint,
  enumtype,
  fk,
  index,
  many,
  notNull,
  now,
  pk,
  relations,
  table,
  timestamptz,
  unique,
  varchar,
} from "durcno";

export { Migrations } from "durcno";

export const UserRole = enumtype("public", "userRole", ["admin", "user"]);

export const Users = table(
  "public",
  "users",
  {
    id: pk(),
    email: varchar({ length: 255, notNull, unique }),
    name: varchar({ length: 255, notNull }),
    role: UserRole.enumed({ notNull }),
    createdAt: timestamptz({ notNull }).default(now()),
  },
  {
    indexes: (t) => [index([t.role])],
  },
);

export const Posts = table(
  "public",
  "posts",
  {
    id: pk(),
    userId: bigint({ notNull })
      .references(() => Users.id)
      .onDeleteCascade(),
    title: varchar({ length: 255, notNull }),
    createdAt: timestamptz({ notNull }).default(now()),
  },
  {
    indexes: (t) => [index([t.userId, t.createdAt])],
  },
);

export const UsersRelations = relations(Users, () => ({
  posts: many(Posts, Posts.userId),
}));

export const PostsRelations = relations(Posts, () => ({
  author: fk(Posts.userId, Users),
}));
```

- **Casing:** define table and column names, enum names, and sequence names in camelCase. Durcno converts identifiers to snake_case in SQL and migrations, but enum values are stored exactly as written; query results keep the camelCase keys from the schema.
- **Ids:** `pk()` expands to a `bigint` identity column. Compare ids with `1n`, not `1`.
- **Relations:** `many(Related, Related.fkColumn)` declares one-to-many. `fk(Current.fkColumn, Related)` declares many-to-one when the foreign key is on the current table. `one(Related, Related.fkColumn)` declares one-to-one when the foreign key is on the related table. Relations use lazy callbacks, so forward references are fine; define both sides and export every `relations()` object.

### Column API

| Group          | Constructors                                                                                                                                                                                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Strings        | `varchar`, `char`, `text`                                                                                                                                                                                                                                                                        |
| Numbers        | `smallint`, `integer`, `bigint`, `numeric`, `real`, `doublePrecision`                                                                                                                                                                                                                            |
| Auto-increment | `smallserial`, `serial`, `bigserial`; `pk()`                                                                                                                                                                                                                                                     |
| Temporal       | `date`, `time`, `timetz`, `timestamp`, `timestamptz`                                                                                                                                                                                                                                             |
| Other scalars  | `boolean`, `uuid`, `json`, `jsonb`, `bytea`, `xml`, `inet`, `cidr`, `macaddr`, `macaddr8`                                                                                                                                                                                                        |
| Text search    | `tsvector`, `tsquery`                                                                                                                                                                                                                                                                            |
| Arrays         | any column with `dimension: array()` or `dimension: tuple(n)`; chain `.array()` for more dimensions                                                                                                                                                                                              |
| Extensions     | `pgvector.vector({ dimensions })`, `pgvector.halfvec`, `pgvector.sparsevec`, `pgvector.bit`; `geography.point`, `geography.linestring`, `geography.polygon`, `geography.multipoint`, `geography.multilinestring`, `geography.multipolygon` (from `durcno/ext/pgvector` and `durcno/ext/postgis`) |
| Custom columns | extend `Column` with SQL type, Zod type, and driver conversion methods; see `docs/Schema/custom-columns.md`                                                                                                                                                                                      |

Use `now()` and the clock family (`transactionTimestamp()`, `statementTimestamp()`, `clockTimestamp()`, `currentDate()`, `currentTime()`, `localTime()`, ...) as typed SQL defaults; use `uuidv7()` or `uuidv4()` for UUID defaults. `uuid` validates v7 by default.

Use `dateTrunc`, `extract`/`datePart`, `atTimeZone`/`timezone`, and `age` for temporal transformations. `age` returns interval text until an interval value type is added.

### Column modifiers

| Modifier                                                                 | Effect                                                                                                      |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `notNull`, `unique`, `primaryKey`                                        | Constructor flags for nullable state, uniqueness, and single-column primary keys                            |
| `dimension`, `mode`                                                      | Constructor options; `mode` selects the JavaScript value representation                                     |
| `.default(valueOrSql)`                                                   | SQL `DEFAULT`; defaulted columns become optional on insert                                                  |
| `.references(() => Table.column)`                                        | Foreign key with a lazy reference. Chain `.onDeleteCascade()`, `.onDeleteSetNull()`, or `.onDelete(action)` |
| `.check((column) => gt(column, 0))`                                      | Column-level `CHECK`; the name is generated automatically                                                   |
| `.generatedAlways().as(identity)` / `.generatedByDefault().as(identity)` | PostgreSQL identity column; `generatedAlways` cannot be inserted or updated manually                        |
| `.as(expression)`                                                        | Generated column; pass `identity` or a raw SQL / `sql` expression                                           |
| `.$insertFn(fn)` / `.$updateFn(fn)`                                      | `$insertFn` generates a value when insert omits it (optional on insert); `$updateFn` runs on every update   |
| `.$type<T>()` / `.$mode(defineMode({ ... }))`                            | Narrow the TypeScript type / replace runtime serialization                                                  |
| `.arg()`                                                                 | Named placeholder for prepared statements                                                                   |

### Table extras, indexes, and sequences

The fourth argument to `table()` supports these callbacks:

| Callback               | Purpose and API                                                                                                                                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `indexes`              | `index([t.col])`, `uniqueIndex([t.col])`, expression keys, `.opclass(...)`, `.using("btree" \| "hash" \| "gist" \| "spgist" \| "gin" \| "brin" \| "hnsw" \| "ivfflat")`, `.where(predicate)` for partial indexes |
| `uniqueConstraints`    | Composite unique constraint: `(t, unique) => unique("name", [t.a, t.b])`                                                                                                                                         |
| `checkConstraints`     | Table-level checks: `(t, check) => check("name", gt(t.price, 0))`                                                                                                                                                |
| `primaryKeyConstraint` | Composite primary key: `(t, primaryKey) => primaryKey("name", [t.a, t.b])`                                                                                                                                       |
| `foreignKeys`          | Self-referencing keys: `(t, foreignKey) => foreignKey(t.parentId).references(t.id).onDeleteSetNull()`                                                                                                            |

Use the single-column `unique` and `primaryKey` flags for one column; the constraint callbacks are for composites. Expression indexes need an explicit name and an immutable expression. `sequence(...).nextval()` can be used in a column `.default()`.

## 4. Read

The examples below assume `db` and the schema above; imports are omitted where obvious.

### SELECT

Builder methods: `.select`, `.union`, `.unionAll`, `.where`, `.orderBy`, `.groupBy`, `.having`, `.limit`, `.offset`, `.distinctOn`, `.innerJoin`, `.leftJoin`, `.crossJoin`, and `.forUpdate` with related lock methods. Projections can include columns, aliases, SQL functions, literals, `sql<T>` fragments, and scalar subqueries.

```typescript
const users = await db
  .from(Users)
  .select(() => ({ id: Users.id, label: lower(Users.name) }))
  .where(() => eq(Users.role, "admin"))
  .orderBy(() => asc(Users.name))
  .limit(20);
```

`select("*")` with joins includes every table but drops field names shared by two or more tables; project those explicitly. When mixing aggregates with non-aggregate columns, Durcno adds `GROUP BY` automatically; an explicit `.groupBy()` replaces it. An aggregate in `.where()` is rejected, because `WHERE` runs before grouping; use `.having()`.

### Set operations

`.union()` removes duplicate rows and `.unionAll()` keeps them. Both operate on select queries that return the same output columns in the same order; the first query names the result columns and owns row decoding.

```typescript
const admins = db
  .from(Users)
  .select(() => ({ id: Users.id, name: Users.name }))
  .where(() => eq(Users.role, "admin"));

const members = db
  .from(Users)
  .select(() => ({ id: Users.id, name: Users.name }))
  .where(() => eq(Users.role, "user"));

const rows = await admins
  .union(members)
  .orderBy(({ name }) => asc(name))
  .limit(50);
```

Clauses added before `.union()` stay on that SELECT; clauses added after apply to the combined result. Order the combined result by output aliases only. A union is itself a select query, so it works as a CTE, scalar subquery, or `isIn` / `exists` source. Prepared operands must share the prepared flag. See `docs/CRUD/union.md`.

### Filters

| Need                  | Operators                                                                                    |
| --------------------- | -------------------------------------------------------------------------------------------- |
| Comparison            | `eq`, `ne`, `gt`, `gte`, `lt`, `lte`                                                         |
| Null checks           | `isNull`, `isNotNull`                                                                        |
| Sets and subqueries   | `isIn`, `notIn`, `exists`, `notExists`                                                       |
| Text                  | `like`, `ilike`, `startsWith`, `endsWith`, `contains`; chain `.escape(ch)` on `like`/`ilike` |
| Full-text and trigram | `tsMatch`; `similar`, `wordSimilar`, `strictWordSimilar` (from `durcno/ext/pgtrgm`)          |
| Arrays                | `arrayContains`, `arrayContainedBy`, `arrayOverlaps`, `arrayHas`, `arrayAll`                 |
| Logic                 | `and`, `or`; nest them freely                                                                |
| Raw SQL               | `sql` tagged-template fragments                                                              |

`and()` and `or()` accept `null` for SQL `NULL`, but not `undefined`. Use `true` as the neutral value for `and()` and `false` for `or()`. Omit an optional `where` entirely instead of passing `undefined`.

### Joins

```typescript
const rows = await db
  .from(Users)
  .leftJoin(Posts)
  .on(() => eq(Posts.userId, Users.id))
  .select(({ posts }) => ({ name: Users.name, title: posts.title }));
// title: string | null
```

Base and inner-joined tables are referenced directly. Only left-joined tables are destructured from the `select` callback, and their columns are nullable. `crossJoin()` has no `.on()`.

### Relational queries

```typescript
const users = await db.query(Users).findMany({
  columns: { id: true, name: true },
  where: eq(Users.role, "admin"),
  orderBy: asc(Users.name),
  with: { posts: { columns: { id: true, title: true } } },
});
```

`findFirst` returns one row or `null`. `where`, `orderBy`, `limit`, and `offset` are direct values, not callbacks. `columns` (include/exclude flags) and `select` (aliased projections) are mutually exclusive at each level. Nested `where`, `orderBy`, `limit`, and `offset` work only on `many` relations, not on `fk` or `one`. Relations must be exported from the schema module.

### Query shortcuts

Use `db.$count(table, where?)`, `db.$exists(...)`, `db.$first(...)`, `db.$distinct(table, column, where?)`, `db.$sum(...)`, `db.$avg(...)`, `db.$min(...)`, and `db.$max(...)` for one-call counts, existence checks, first row or `null`, distinct values, and aggregates. All take an optional direct `where` filter.

### Aggregates and grouping

```typescript
const byRole = await db
  .from(Users)
  .select(() => ({ role: Users.role, total: count("*") }))
  .groupBy(() => [Users.role])
  .having(() => gte(count("*"), 2))
  .orderBy((_, { total }) => desc(total));
```

Aggregate functions include `count`, `countDistinct`, `sum`, `avg`, `min`, `max`, `jsonAgg`, and `jsonbAgg`. `count("*")` counts rows; `count(column)` counts non-null values.

Other function families include string (`lower`, `upper`, `trim`, `length`, `concat`, `concatWs`), math (`abs`, `ceil`, `floor`, `round`, `trunc`, `power`, `mod`), arithmetic (`add`, `sub`, `mul`, `div`), conditional (`coalesce`, `caseWhen`, `nullif`, `greatest`, `least`), and subquery (`exists`, `isIn`) helpers.

### Window functions

Window expressions use `.over({ partitionBy, orderBy, frame })` and never trigger automatic `GROUP BY`. Aggregates accept `.over()`; pure window functions are `rowNumber`, `rank`, `denseRank`, `percentRank`, `cumeDist`, `ntile`, `lag`, `lead`, `firstValue`, `lastValue`, and `nthValue`. Frames use `rows`, `range`, or `groups` with `unboundedPreceding`, `preceding(n)`, `currentRow`, `following(n)`, and `unboundedFollowing`. Window expressions are rejected in `WHERE`, `ON`, and `GROUP BY`.

### JSON aggregation

```typescript
const rows = await db
  .from(Users)
  .leftJoin(Posts)
  .on(() => eq(Posts.userId, Users.id))
  .select(() => ({
    id: Users.id,
    posts: coalesce(
      jsonAgg(jsonBuildObject({ id: Posts.id, title: Posts.title })).filter(
        isNotNull(Posts.id),
      ),
      [],
    ),
  }));
// posts: { id: bigint; title: string }[]
```

`jsonAgg` returns `NULL` when no rows match. Wrap it in `coalesce(..., [])` for a non-null array and filter null left-join rows before aggregating. `jsonBuildObject` keeps the result typed; `jsonbAgg`, `jsonBuildArray`, and `jsonbBuildArray` are also available.

### Scalar subqueries

A single-column `db.from(...).select(...)` — or a union that resolves to one column — is a scalar expression anywhere a value is accepted: `select`, insert `values`, update `set`, comparisons, and SQL functions.

```typescript
const users = await db.from(Users).select(() => ({
  id: Users.id,
  postCount: db
    .from(Posts)
    .select(() => ({ total: count("*") }))
    .where(() => eq(Posts.userId, Users.id)),
}));
// postCount: number | null
```

Select exactly one column. Non-aggregate row subqueries need `.limit(1)`; for example, a latest-row subquery adds `.orderBy(() => desc(Posts.id)).limit(1)`. The value is nullable because no row yields `NULL`; use SQL `coalesce(...)`, not JavaScript `??`, when the projection must never be null.

### Full-text search and trigrams

Declare `tsvector` and `tsquery` columns. Build vectors with `toTsvector`; parse queries with `toTsquery`, `plaintoTsquery`, `phrasetoTsquery`, or `websearchToTsquery`; filter with `tsMatch`; rank with `tsRank` or `tsRankCd`; highlight with `tsHeadline`. Use `websearchToTsquery` for untrusted input and a GIN index for the vector column. For trigram matching, use `similar`, `wordSimilar`, and `strictWordSimilar` from `durcno/ext/pgtrgm` with the `pg_trgm` extension.

## 5. Write

```typescript
const [created] = await db
  .insertInto(Users)
  .values({ email: "jane@example.com", name: "Jane", role: "user" })
  .returning({ id: true, email: true });

await db
  .insertInto(Users)
  .values({ email: "jane@example.com", name: "Jane Doe", role: "user" })
  .onConflict(Users.email)
  .doUpdateSet(({ excluded }) => ({ name: excluded.name }));

await db.update(Users).set({ name: "Jane Doe" }).where(eq(Users.id, 1n));

const deleted = await db
  .deleteFrom(Users)
  .where(eq(Users.id, 1n))
  .returning({ id: true });
```

- Insert columns with defaults, insert functions, or nullable state are optional. Insert returns `null` when `.returning()` is omitted.
- `.onConflict()` without arguments handles any conflict; pass one or more columns to target a constraint. `.doNothing()` skips the row; `.doUpdateSet(({ excluded }) => ...)` updates it.
- `.returning()` accepts `"*"`, boolean include/exclude flags, and aliased expressions such as `{ userId: Users.id, lowered: lower(Users.name) }`. Aliased keys cannot be mixed with flags.
- `update().set()` excludes primary keys. Properties set to `undefined` are omitted from the SQL. Aggregates are rejected directly in `set()`; wrap them in a scalar subquery when needed.
- `.deleteFrom()` without `.where()` deletes every row. Query-delete examples include a filter for a reason.

### Bulk per-row updates

```typescript
const V = db.values("v", { id: Users.id, name: Users.name }).as([
  { id: 1n, name: "Jane" },
  { id: 2n, name: "John" },
]);

await db.update(Users).from(V).set({ name: V.name }).where(eq(Users.id, V.id));
```

`.from()` must come before `.set()`. It accepts tables, CTEs, and typed values aliases. Each values cell is checked and encoded with its source column type. `.returning()` returns rows of the updated table only.

## 6. Compose one statement

### CTEs

```typescript
const activeUsers = db.with("activeUsers").as(
  db
    .from(Users)
    .select(() => ({ id: Users.id }))
    .where(() => eq(Users.role, "user")),
);

await db.with(activeUsers).from(activeUsers).select("*");

const inserted = db
  .with("inserted")
  .as(
    db
      .insertInto(Users)
      .values({ email: "jane@example.com", name: "Jane", role: "user" })
      .returning({ id: true }),
  );

await db.with(inserted).from(inserted).select("*");
```

Attach CTEs with `db.with(cte)` before `.from()`, `.query()`, `.insertInto()`, `.update()`, or `.deleteFrom()`. Use a CTE as a `FROM` source, never as a write target. The returning aliases become the CTE column names. Chain CTEs by nesting `db.with(cte)` inside a later `.as()`, then attach all of them to the outer statement. `db.with(cte).query(Users)` keeps the relational API while filtering through a CTE.

### Transactions

```typescript
const result = await db.transaction(async (tx) => {
  const [user] = await tx
    .insertInto(Users)
    .values({ email: "jane@example.com", name: "Jane", role: "user" })
    .returning({ id: true });
  await tx.insertInto(Posts).values({ userId: user.id, title: "Hello" });
  return user;
});
```

Use `tx` for every statement inside the callback; `db` would run outside the transaction. Throwing rolls back, and the callback's return value is the transaction result.

### Row locking

```typescript
const [user] = await db.transaction(async (tx) =>
  tx.from(Users).select("*").forUpdate({ skipLocked: true }).limit(1),
);
```

Strengths: `.forUpdate()`, `.forNoKeyUpdate()`, `.forShare()`, `.forKeyShare()`. Options: `of` (lock only named `FROM`/`JOIN` tables), `noWait`, and `skipLocked`; `noWait` and `skipLocked` are mutually exclusive. Locks only matter inside a transaction. Locking is rejected after `GROUP BY`, `HAVING`, `DISTINCT`, or set operations, and cannot target CTEs, subqueries, or the nullable side of an outer join.

### Prepared statements

```typescript
import { prepare } from "durcno";

const findByEmail = prepare({ email: Users.email.arg() }, (args) =>
  db
    .prepare()
    .from(Users)
    .select("*")
    .where(() => eq(Users.email, args.email)),
);

const rows = await findByEmail.run(db, { email: "jane@example.com" });
```

Use `Arg.number()` or `Arg.bigint()` for prepared `limit`/`offset` values. Prepared arguments are type-checked at compile time but not validated at runtime.

### Raw SQL

```typescript
import { sql } from "durcno";

const rows = await db.raw<{ id: bigint; email: string }[]>(
  'select id, email from "users" where email = $1',
  ["jane@example.com"],
);

const lowered = sql<string>`lower(${Users.email})`;
```

`sql` safely interpolates columns, primitives, and other fragments; use `sql.raw<T>()` for a trusted SQL string and `sql.null` for a typed `NULL`. `sql` fragments work in `select`, `where`, `set`, defaults, and constraints. `db.raw()` takes `$1`-style arguments and an optional row handler. Prefer the builder unless the SQL shape is genuinely unsupported.

Every builder is a `QueryPromise<T>`: it is a thenable `Promise` and also exposes `.toQuery()` → `{ sql, arguments }` for debugging.

## 7. Validate and infer types

```typescript
import { createInsertSchema, createUpdateSchema } from "durcno/validators/zod";

const insertUser = createInsertSchema(Users, {
  email: (s) => s.email("Invalid email"),
});
const updateUser = createUpdateSchema(Users);

const parsed = insertUser.safeParse(input);
if (parsed.success) {
  await db.insertInto(Users).values(parsed.data);
}
```

`createInsertSchema` omits generated-always columns, makes defaulted and insert-function columns optional, and makes nullable columns `.nullable().optional()`. `createUpdateSchema` drops primary keys and makes every remaining field optional and nullable when the column is nullable. The refine callback receives the column's base Zod type.

Use `InferSelect` / `InferSelectModel` for full rows, `InferInsert` / `InferInsertModel` for insert payloads, `InferUpdate` / `InferUpdateModel` for updates, `InferSelectValue`, `InferInsertValue`, and `InferUpdateValue` for one column, `InferSelectRow<TSelects>` for a projection, and `InsertValues` / `UpdateValues` for builder payloads. A query builder's result is `Awaited<typeof query>`.

## 8. Migrations and CLI

```sh
durcno status                # which migrations are applied (--all adds squashed and purged ones)
durcno generate              # diff the schema and write a new migration
durcno generate --check      # fail if migrations do not match the schema; no database needed
durcno migrate               # apply pending migrations
durcno push                  # generate and apply in one development step
durcno down <migration>      # roll back one migration
durcno squash <start> <end>  # squash a range into one
durcno purge [squash]        # delete folders already replaced by a squash
durcno skills                # install this skill for the installed version; rerun after upgrading
```

Run `generate` after every schema change, review the generated `up.ts` and `down.ts`, then run `migrate`. Each migration is a folder containing those two files. Use `push` for development, and `down`/`squash` to manage history.

When `generate` sees a dropped plus added table or column, it cannot tell a rename from a drop and create. In a non-interactive run (CI, scripts, agents) it exits with code `1` and prints the matching flags. Pass repeatable `--rename-table old=new` / `--rename-column table.old=new` flags, or `--yes` to accept drop and create.

A rename also renames the column-level `unique` and foreign key constraints (`users_email_key` becomes `users_mail_key`). Update code that uses those names, such as `ON CONFLICT ON CONSTRAINT`.

### Squashing

`squash` only writes files: it adds one new migration and keeps the original folders. On the next `migrate`, a fresh database runs the squash, a database that already applied the range records it without running its SQL, and a partially applied one finishes the remaining originals first.

- Before the first squash in an existing project, run `generate`, then `migrate` on every database. This adds a column the tracking table needs.
- Run `purge` only after every database has applied or adopted the squash. Preview it with `--dry-run`.
- `status` reports each migration as `applied`, `pending`, `adoptable` (`migrate` will only record it), `partial`, or `blocked` (restore the purged folders it names).

See `docs/Migrations/squash.md` for what a squash does not preserve.

### Running SQL

Use `durcno exec` with the configured connector and credentials. Prefer it over `psql`.

```sh
durcno exec -c 'select * from "public"."users" limit 5' --json
durcno exec -f db/seed.sql
cat db/seed.sql | durcno exec --json
durcno exec -c '\dt' --json
```

Statements run sequentially and stop at the first error. `--json` prints one JSON array for the run, with 64-bit integers serialized as strings; `-q` suppresses timings and row counts. `durcno repl` is the interactive option for humans.

## 9. Rules that prevent bugs

- **`where` arity:** SELECT uses `.where(() => condition)`; `update`, `deleteFrom`, `db.query()` options, and `$` shortcuts take the filter directly.
- **Ids are `bigint`:** use `1n`, not `1`.
- **Joins:** base and inner-joined tables are referenced directly; only left-joined tables come from the `select` callback and have nullable columns.
- **`db.query()`:** `columns`/`select` are exclusive; nested filters are only for `many`; `where`/`orderBy`/`limit`/`offset` are values.
- **CTEs:** attach with `db.with(cte)` before use; use CTEs as sources, never as write targets.
- **Writes:** primary keys cannot be updated; `undefined` fields are omitted; aggregates in `set()` need a scalar subquery.
- **Aggregates:** automatic `GROUP BY` covers non-aggregate projections; aggregates are rejected in `WHERE`, so use `HAVING`.
- **Unions:** operands must select identical columns in the same order; the first query names the output and controls decoding; after a union, order only by output aliases.
- **Locking:** only inside a transaction, and not with grouped, distinct, or set-operation queries.
- **SQL defaults:** `.select()` callbacks build SQL expressions, so `??` and `||` see an object. Use `coalesce(...)` for SQL defaults.
- **Transactions:** use `tx` for every statement in the callback; `db` runs outside the transaction.

## 10. Docs map

`docs/` mirrors `website/docs/`; directory names are case-sensitive. If tooling does not follow the symlink, read the same paths under `website/docs/`.

### Setup and schema

- Install, config, connectors, first query: `docs/getting-started.md`, `docs/configuration.md`, `docs/connectors.md`.
- Schema, columns, value modes, custom columns, sequences: `docs/Schema/overview.md`, `docs/Schema/columns.md`, `docs/Schema/custom-columns.md`, `docs/Schema/sequences.md`.
- Enums, relations, indexes, constraints, casing: `docs/Schema/enums.md`, `docs/Schema/relations.md`, `docs/Schema/indexes.md`, `docs/Schema/constraints.md`, `docs/Conventions/casing.md`.

### Queries

- SELECT, grouping, HAVING, pagination, DISTINCT ON, scalar subqueries, set operations: `docs/CRUD/overview.md`, `docs/CRUD/select.md`, `docs/CRUD/union.md`.
- Joins, JSON aggregation, relational queries: `docs/CRUD/joins.md`, `docs/CRUD/relational-query.md`.
- Query shortcuts, INSERT, UPDATE, DELETE, upserts, returning: `docs/CRUD/query-shortcuts.md`, `docs/CRUD/insert.md`, `docs/CRUD/update.md`, `docs/CRUD/delete.md`.
- CTEs, transactions, row locking, prepared statements, raw SQL: `docs/CRUD/with.md`, `docs/CRUD/transaction.md`, `docs/CRUD/locking.md`, `docs/CRUD/prepare.md`, `docs/CRUD/raw-sql.md`.
- Filters, SQL functions, aggregates, windows, full-text, trigrams: `docs/Expressions/filters.md`, `docs/Expressions/functions.md`.

### Tooling, migrations, and extensions

- Zod validation, type inference, query logging: `docs/Validation/zod.md`, `docs/Advanced/types.md`, `docs/Advanced/logger.md`.
- CLI, migrations, concurrent indexing: `docs/cli.md`, `docs/Migrations/overview.md`, `docs/Migrations/generate.md`, `docs/Migrations/migrate.md`, `docs/Migrations/down.md`, `docs/Migrations/squash.md`, `docs/Migrations/purge.md`, `docs/Migrations/status.md`, `docs/Migrations/push.md`, `docs/Guides/concurrent-indexing.md`.
- Extensions and guides: `docs/Extensions/index.md`, `docs/Extensions/pgvector.md`, `docs/Extensions/postgis.md`, `docs/Extensions/pg_trgm.md`, `docs/Guides/uuidv7-over-v4.md`, `docs/Guides/enum-vs-check.md`.

## 11. Extras

- **Extensions:** pgvector, PostGIS, and pg_trgm need their PostgreSQL extensions enabled. Durcno provides typed columns and helpers such as `cosineDistance`, `l2Distance`, `innerProduct`, `stDistance`, and `similarity`, imported from `durcno/ext/pgvector`, `durcno/ext/postgis`, and `durcno/ext/pgtrgm` respectively. PostGIS columns also require the `geobyte` package; see the extension docs above.
- **Logging:** pass `logger: createLogger()` from `durcno/logger` to a connector. It writes JSON through the `pino` package; use `createLogger({ pretty: true })` for readable output. Any object with `info(message, meta?)` and `error(message, meta?)` works as a `QueryLogger`.
- **Requirements:** PostgreSQL 15+ and Node.js 26.13+. Let the type system reject invalid SQL rather than casting around it.
