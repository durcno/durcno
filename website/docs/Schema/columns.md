---
sidebar_position: 1
---

# Columns

Columns are the building blocks of your database schema. Durcno provides a comprehensive set of type-safe column types that map directly to PostgreSQL column types with full TypeScript inference.

## Column Options and Chainable Modifiers

Durcno allows two ways to configure columns:

- **Constructor options** (passed to the column factory): affect SQL column definitions and constraints. Common constructor options include:
  - **`notNull`**: Makes the column NOT NULL (required)
  - **`unique`**: Adds a UNIQUE constraint
  - **`primaryKey`**: Marks the column as a primary key
  - **`dimension`**: Specifies array dimensions
  - **`mode`**: Selects the JS value representation (see [Value Modes](#value-modes))
- **Chainable modifiers** (methods you call on the column instance): Common chainable modifiers include:
  - **`.default(value)`**: Sets a SQL `DEFAULT` clause
  - **`.references(ref)`**: Creates a foreign key reference
  - **`.check(expr)`**: Adds a column-level CHECK constraint
  - **`.generatedAlways()` / `.generatedByDefault()`**: Marks the column as a PostgreSQL identity column
  - **`.as(expr)`**: Sets the expression following `GENERATED ... AS`
  - **`.$insertFn(fn)`**: Runs a JS function on INSERT when no value is provided
  - **`.$updateFn(fn)`**: Runs a JS function on UPDATE when no value is provided
  - **`.$type<T>()`**: Overrides the inferred TypeScript type (compile-time only)
  - **`.$mode(mode)`**: Replaces the runtime value representation

:::info
Columns are nullable by default unless `notNull` is specified.
:::

## Column Types

### String Columns

#### `varchar`

- SQL type: `varchar(n)`
- JS type: `string`
- Column-specific options: length (default: 255)
- Notes: length range 1–10,485,760; use for bounded variable-length strings.

#### `text`

- SQL type: `text`
- JS type: `string`
- Notes: unlimited length. Use for large text content.

#### `char`

- SQL type: `char(n)`
- JS type: `string`
- Column-specific options: length (default: 1)
- Notes: fixed-length; values are padded with spaces. Use for codes (ISO country codes, currency codes).

:::tip
Use `char` for fixed-length codes like ISO country codes (2 chars) or currency codes (3 chars). For variable-length strings, prefer `varchar`.
:::

### Full-Text Search Columns

#### `tsvector`

- SQL type: `tsvector`
- JS type: `string`
- Notes: stores preprocessed lexemes and positions. Populate it with `toTsvector()` and index it with GIN.

```typescript
import { index, notNull, pk, table, text, tsvector, varchar } from "durcno";

export const Articles = table(
  "public",
  "articles",
  {
    id: pk(),
    title: varchar({ length: 255, notNull }),
    body: text({ notNull }),
    search: tsvector({ notNull }),
  },
  {
    indexes: (t) => [index([t.search]).using("gin")],
  },
);
```

The TypeScript value is PostgreSQL's textual `tsvector` representation (for example `'fat':2 'rat':3`). See [Full-Text Search Functions](../Expressions/functions#full-text-search-functions) for building and searching vectors.

#### `tsquery`

- SQL type: `tsquery`
- JS type: `string`
- Notes: stores a parsed full-text search query. Populate it with `toTsquery()` or the `plainto`/`phraseto`/`websearch` variants, then pass it to `tsMatch()`.

```typescript
import { notNull, pk, table, tsquery } from "durcno";

export const SavedSearches = table("public", "savedSearches", {
  id: pk(),
  query: tsquery({ notNull }),
});
```

The TypeScript value is PostgreSQL's textual `tsquery` representation (for example `'fat' & 'rat'`). PostgreSQL normalizes parsed input, so read back the canonical form rather than the string you inserted.

### Numeric Columns

#### `integer`

- SQL type: `integer` (32-bit)
- JS type: `number`
- Notes: range: -2,147,483,648 to 2,147,483,647.

#### `bigint`

- SQL type: `bigint` (64-bit)
- JS type: `bigint` (default), `number`, or `string` (see [Value Modes](#value-modes))
- Notes: preferred for primary keys / large numbers. `number` mode rejects unsafe integers.

#### `smallint`

- SQL type: `smallint` (16-bit)
- JS type: `number`
- Notes: range: -32,768 to 32,767. Use when values fit in a small range.

#### `numeric`

- SQL type: `numeric` / `numeric(precision)` / `numeric(precision, scale)`
- JS type: `string` (default), `number`, or `bigint` (see [Value Modes](#value-modes))
- Column-specific options: precision (1–1000), scale (number of digits after decimal), mode
- Notes: Exact decimals. Strings avoid precision loss; `number` mode can lose it.

```typescript
import { notNull, numeric, pk, table } from "durcno";

export const Products = table("public", "products", {
  id: pk(),
  // Arbitrary precision (no limit)
  price: numeric({ notNull }),
  // Precision only (max 10 total digits)
  quantity: numeric({ precision: 10, notNull }),
  // Precision and scale (10 total digits, 2 after decimal point)
  amount: numeric({ precision: 10, scale: 2, notNull }),
  // With default value
  discount: numeric({ notNull }).default("0"),
});

// Values are strings to preserve precision
db.insertInto(Products).values({
  price: "123.456789012345678901234567890",
  quantity: "1234567890",
  amount: "12345678.90",
  // discount uses default "0"
});
```

:::tip
Use `numeric` when you need exact decimal precision, such as for monetary values or scientific calculations. The string representation ensures no precision is lost due to JavaScript's floating-point limitations.
:::

#### `real`

- SQL type: `real` (single precision floating-point)
- JS type: `number`
- Notes: 4-byte variable-precision floating-point number. Range: 1E-37 to 1E+37 with a precision of at least 6 decimal digits. Inexact type, meaning some values cannot be converted exactly to the internal format and are stored as approximations.

#### `double precision`

- SQL type: `double precision`
- JS type: `number`
- Notes: 8-byte variable-precision floating-point number. Range: 1E-307 to 1E+308 with a precision of at least 15 decimal digits. Inexact type like `real`, but with higher precision.

### Serial Columns (Auto-increment)

Serial columns are PostgreSQL's legacy auto-incrementing integer types.

- SQL type: `serial` / `smallserial` / `bigserial` (wraps integer/smallint/bigint with a sequence)
- JS type: `number` (`serial`/`smallserial`) or `bigint` (`bigserial`; `number`/`string` with `mode`) — treated as NOT NULL for SELECT, optional on INSERT
- Supported Options: primaryKey, unique; `mode` on `bigserial`.

> Note: Do not set `.default()`, `.$insertFn()`, or `.$updateFn()` on serial columns — sequences managed by PostgreSQL provide the auto-generated values.

#### `serial`

```typescript
import { notNull, primaryKey, serial, table, varchar } from "durcno";

export const Logs = table("public", "logs", {
  id: serial({ primaryKey }),
  message: varchar({ length: 500, notNull }),
});

// Insert without providing id - it's auto-generated
db.insertInto(Logs).values({
  message: "Log entry",
  // id is optional - auto-generated by PostgreSQL
});
```

#### `smallserial`

```typescript
import { notNull, primaryKey, smallserial, table, varchar } from "durcno";

export const Categories = table("public", "categories", {
  id: smallserial({ primaryKey }),
  name: varchar({ length: 100, notNull }),
});
```

:::tip
Use `smallserial` for tables with a known small number of rows (under 32,767). It uses less storage than `serial` (2 bytes vs 4 bytes).
:::

#### `bigserial`

```typescript
import { bigserial, notNull, primaryKey, table, timestamp } from "durcno";

export const Events = table("public", "events", {
  id: bigserial({ primaryKey }),
  occurredAt: timestamp({ notNull }),
});
```

### UUID Column

- SQL type: `uuid`
- JS type: `string`
- Notes: Commonly used for immutable identifiers. UUID values can be generated either by the database (server-side DEFAULT clauses) or in your application before insertion.

```typescript
import { notNull, primaryKey, table, uuid, varchar } from "durcno";

export const Users = table("public", "users", {
  id: uuid({ primaryKey, notNull }),
  apiKey: uuid({ unique }),
  name: varchar({ length: 255, notNull }),
});
```

#### `version` option

You can specify a `version` to enforce UUID version validation in the generated Zod schema. Supported versions: `"v1"` through `"v8"`. **Defaults to `"v7"`** when not specified.

```typescript
import { notNull, pk, table, uuid } from "durcno";

export const Tokens = table("public", "tokens", {
  id: pk(),
  // Zod schema will only accept v4 UUIDs
  tokenId: uuid({ notNull, version: "v4" }),
  // Zod schema will only accept v7 UUIDs (same as default)
  sortableId: uuid({ notNull, version: "v7" }),
  // Defaults to v7 validation
  modernId: uuid({ notNull }),
});
```

:::note
The `version` option only affects Zod schema validation (via `createInsertSchema` / `createUpdateSchema`). PostgreSQL's `uuid` type stores any valid UUID regardless of version.
:::

- Insert behavior: UUID columns with a server `.default()` or `.$insertFn()` are optional on insert; otherwise provide a value or mark `notNull` accordingly.
- Best practices: Prefer server-side generation for primary keys (so the DB controls uniqueness/creation), or use `.$insertFn()` for application-generated UUIDs (e.g., `crypto.randomUUID()`).

:::info

**Extension note** — To use PostgreSQL server-side generators, enable the appropriate extension:

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto; -- for gen_random_uuid()
-- or
CREATE EXTENSION IF NOT EXISTS "uuid-ossp"; -- for uuid_generate_v4()
```

:::

### Boolean Column

#### `boolean`

- SQL type: `boolean`
- JS type: `boolean`
- Notes: Use for true/false flags.

### Date & Time Columns

#### `timestamptz`

- SQL type: `timestamp with time zone` (PostgreSQL's `timestamptz`)
- JS type: `Date` (default) or ISO 8601 UTC `string`
- Column-specific options: precision (0–6), mode
- Notes: Recommended for UTC handling. String mode returns UTC ISO.

```typescript
import { notNull, now, table, timestamptz } from "durcno";

export const Posts = table("public", "posts", {
  createdAt: timestamptz({ notNull }).default(now()),
  updatedAt: timestamptz({ notNull })
    .default(now())
    .$updateFn(() => new Date()),
  publishedAt: timestamptz({}),
});
```

#### `timestamp`

- SQL type: `timestamp [with time zone]` / `timestamp [without time zone]`
- JS type: `Date` (default) or wall-clock `string`
- Column-specific options: withTimezone (default false), precision (0–6), mode
- Notes: `withTimezone: false` by default, meaning it uses `timestamp without time zone`. Set `withTimezone: true` if you want the legacy behavior, but preferring `timestamptz` is recommended. Use server-side DEFAULT clauses in migrations when you want database-generated timestamps.

```typescript
import { notNull, table, timestamp } from "durcno";

export const PostsLocal = table("public", "postsLocal", {
  localCreatedAt: timestamp({ notNull }),
  localPublishedAt: timestamp({}),
});
```

#### `timetz`

- SQL type: `time with time zone` (PostgreSQL's `timetz`)
- JS type: `string`
- Column-specific options: precision (0–6)
- Notes: Stores time-of-day with timezone offset (e.g., `12:30:45+02:00`).

```typescript
import { notNull, table, timetz } from "durcno";

export const SchedulesTz = table("public", "schedulesTz", {
  startsAt: timetz({ notNull }),
  endsAt: timetz({ precision: 3 }),
});
```

#### `time`

- SQL type: `time [with time zone]` / `time [without time zone]`
- JS type: `string`
- Column-specific options: withTimezone (default false), precision (0–6)
- Notes: Stores time-of-day without date. `withTimezone: false` by default. Using `timetz` is recommended if you need timezone offsets.

```typescript
import { notNull, table, time } from "durcno";

export const Schedules = table("public", "schedules", {
  startsAt: time({ notNull }),
  endsAt: time({ precision: 3 }),
});
```

#### `date`

- SQL type: `date`
- JS type: `Date` (default) or `YYYY-MM-DD` `string`
- Notes: Use for calendar dates without time information.

### Enum Column

#### `enumtype` & `.enumed()`

- SQL type: `CREATE TYPE ... AS ENUM` / `enum`
- JS type: `string` (one of allowed values)
- Notes: Use when allowed values are stable. For frequently-changing allowed values consider check constraints.

```typescript
import { enumtype, notNull, pk, table } from "durcno";

export const UserRole = enumtype("public", "userRole", [
  "admin",
  "moderator",
  "user",
]);
export const Status = enumtype("public", "status", [
  "active",
  "inactive",
  "suspended",
]);

export const Users = table("public", "users", {
  id: pk(),
  role: UserRole.enumed({ notNull }),
  status: Status.enumed({ notNull }),
});
```

### Binary Columns

#### `bytea`

- SQL type: `bytea`
- JS type: `Buffer`
- Notes: Use for binary blobs, encrypted tokens, or file content. For large files prefer external storage.

### JSON & JSONB Columns

#### `json` / `jsonb`

- SQL type: `json` or `jsonb`
- JS type: `unknown` (default), `T` with `$type`, or raw `string`
- Column-specific options: mode
- Notes: `jsonb` is generally recommended over `json` for its indexing capabilities and efficiency.

Use the `.$type<T>()` chainable modifier to specify the TypeScript type of the JSON data.

```typescript
import { jsonb, pk, table } from "durcno";

export const Users = table("public", "users", {
  id: pk(),
  rawData: jsonb({}),
  preferences: jsonb({}).$type<{
    theme: "dark" | "light";
    notifications: boolean;
  }>(),
});
```

### XML Column

#### `xml`

- SQL type: `xml`
- JS type: `string`
- Notes: stores well-formed XML documents or content fragments. PostgreSQL validates well-formedness on insert; Durcno does not parse XML client-side.

```typescript
import { notNull, pk, table, xml } from "durcno";

export const Documents = table("public", "documents", {
  id: pk(),
  content: xml({ notNull }),
});

await db.insertInto(Documents).values({
  content: "<article><title>Hello</title></article>",
});
```

PostgreSQL defines no comparison operators for `xml`: `eq()` fails at runtime, and `ORDER BY` or a direct index is not allowed. Compare or index by casting to text, and keep a separate key column when you need to look rows up.

```typescript
const found = await db
  .from(Documents)
  .select("*")
  .where(() => sql`${Documents.content}::text = ${"<article/>"}`);
```

XPath and `xmltable` are not wrapped yet; use `sql` expressions for them.

### Value Modes

Set `mode` to change a column's JS representation. It affects inference, runtime, and Zod, never DDL.

| Column                | `mode` values                      | Default    | JS value                       |
| :-------------------- | :--------------------------------- | :--------- | :----------------------------- |
| `timestamp`           | `"date"`, `"string"`               | `"date"`   | `Date` / `string`              |
| `timestamptz`         | `"date"`, `"string"`               | `"date"`   | `Date` / `string`              |
| `date`                | `"date"`, `"string"`               | `"date"`   | `Date` / `string`              |
| `bigint`, `bigserial` | `"bigint"`, `"number"`, `"string"` | `"bigint"` | `bigint` / `number` / `string` |
| `numeric`             | `"string"`, `"number"`, `"bigint"` | `"string"` | `string` / `number` / `bigint` |
| `json`, `jsonb`       | `"json"`, `"string"`               | `"json"`   | parsed value / `string`        |

Examples: `timestamptz({ mode: "string" })`, `bigint({ mode: "number" })`, `numeric({ mode: "number" })`, `jsonb({ mode: "string" })`.

- String modes return UTC ISO for `timestamptz`/`withTimezone: true`, wall-clock text for `timestamp`, `YYYY-MM-DD` for `date`, and raw text for `json`/`jsonb`.
- `bigint` number mode rejects unsafe integers; `numeric` number mode can lose precision.
- Modes compose with `dimension`; Zod schemas follow the mode.

### Network Address Columns

PostgreSQL provides specialized column types for storing network addresses, making it easy to work with IP addresses, network ranges, and MAC addresses with built-in validation.

#### `inet`

- SQL type: `inet`
- JS type: `string`
- Notes: Stores IPv4 or IPv6 host addresses with optional subnet mask. Use for individual host addresses.

```typescript
import { inet, notNull, pk, table, unique } from "durcno";

export const Servers = table("public", "servers", {
  id: pk(),
  // Required IP address
  ipAddress: inet({ notNull }),
  // Optional secondary IP
  secondaryIp: inet({}),
  // Unique management IP
  managementIp: inet({ unique }),
});

// Insert with IPv4
await db.insertInto(Servers).values({
  ipAddress: "192.168.1.100",
});

// Insert with IPv6
await db.insertInto(Servers).values({
  ipAddress: "2001:db8::1",
});

// Insert with CIDR notation
await db.insertInto(Servers).values({
  ipAddress: "192.168.1.100/24",
});
```

#### `cidr`

- SQL type: `cidr`
- JS type: `string`
- Notes: Stores IPv4 or IPv6 network addresses. CIDR requires network prefix notation (e.g., `192.168.0.0/24`). Use for defining network ranges and subnets.

```typescript
import { cidr, notNull, pk, table } from "durcno";

export const Networks = table("public", "networks", {
  id: pk(),
  // Required network range
  networkRange: cidr({ notNull }),
  // Optional allowed network
  allowedNetwork: cidr({}),
});

// Insert network ranges
await db.insertInto(Networks).values({
  networkRange: "10.0.0.0/8", // Class A private network
});

await db.insertInto(Networks).values({
  networkRange: "192.168.0.0/16", // Class C private network block
});

await db.insertInto(Networks).values({
  networkRange: "2001:db8::/32", // IPv6 network
});
```

:::tip

**INET vs CIDR** — Use `inet` for individual host addresses (with optional netmask for routing info). Use `cidr` for network addresses where the host bits must be zero (e.g., `192.168.1.0/24` not `192.168.1.5/24`).

:::

#### `macaddr`

- SQL type: `macaddr`
- JS type: `string`
- Notes: Stores MAC (Media Access Control) addresses. Supports common formats: colon-separated (`00:11:22:33:44:55`), hyphen-separated (`00-11-22-33-44-55`), or plain hex.

```typescript
import { macaddr, notNull, pk, table, unique, varchar } from "durcno";

export const NetworkDevices = table("public", "networkDevices", {
  id: pk(),
  name: varchar({ length: 100, notNull }),
  // Required MAC address
  macAddress: macaddr({ notNull, unique }),
  // Optional backup MAC
  backupMac: macaddr({}),
});

// Insert with colon-separated format
await db.insertInto(NetworkDevices).values({
  name: "Router 1",
  macAddress: "00:11:22:33:44:55",
});

// Insert with hyphen-separated format
await db.insertInto(NetworkDevices).values({
  name: "Switch 1",
  macAddress: "aa-bb-cc-dd-ee-ff",
});
```

#### `macaddr8`

- SQL type: `macaddr8`
- JS type: `string`
- Notes: stores EUI-64 MAC addresses. Accepts six- and eight-byte input; six-byte addresses are stored with `ff:fe` inserted in the middle, and output is always the canonical eight-byte colon form.

```typescript
import { macaddr8, notNull, pk, table, unique } from "durcno";

export const Interfaces = table("public", "interfaces", {
  id: pk(),
  address: macaddr8({ notNull, unique }),
});

await db.insertInto(Interfaces).values({
  address: "08:00:2b:01:02:03:04:05",
});
```

:::info

**Network Address Validation** — All network address types perform format validation. Invalid addresses will cause runtime errors when inserting. The validation happens both in TypeScript (via Zod schemas) and in PostgreSQL.

:::

### PostGIS Columns

Durcno provides type-safe column types for [PostGIS](https://postgis.net/) geography data, including `point`, `multipoint`, `linestring`, `multilinestring`, `polygon`, and `multipolygon`. Values are represented as GeoJSON coordinate arrays with full TypeScript inference.

See the [PostGIS extension page](../Extensions/postgis) for setup instructions, all available types, and usage examples.

### Array Columns

Durcno supports PostgreSQL arrays for any column type using the `dimension` option. Use the `array()` and `tuple(size)` helper functions, and chain them together for multi-dimensional arrays.

- `array()` — Variable-length dimension (e.g., `[]`)
- `tuple(size)` — Fixed-length dimension (e.g., `[3]`)

#### Usage

```typescript
import { array, integer, pk, table, tuple, varchar } from "durcno";

export const SensorReadings = table("public", "sensorReadings", {
  id: pk(),

  // 1D Array: integer[]
  temperatures: integer({ dimension: array() }),

  // 1D Array with fixed length strings: varchar(10)[]
  codes: varchar({ length: 10, dimension: array() }),

  // 2D Array (Matrix): integer[][]
  grid: integer({ dimension: array().array() }),

  // Fixed-length Array (Tuple): integer[3]
  // TypeScript defines this as [number, number, number]
  coordinates: integer({ dimension: tuple(3) }),

  // Mix fixed and variable (Array of Tuples): integer[2][]
  // The dimensions are defined from innermost to outermost
  polygonRings: integer({ dimension: tuple(2).array() }),
});
```

#### Type Inference

Durcno automatically infers the correct TypeScript type based on the dimensions:

- `array()` → `T[]`
- `array().array()` → `T[][]`
- `tuple(3)` → `[T, T, T]` (Fixed-length Tuple)

```typescript
const readings = await db.from(SensorReadings).select("*");

// readings[0].temperatures is number[] | null
// readings[0].coordinates is [number, number, number] | null
```

#### SQL Mapping

Durcno appends the array dimensions to the base SQL type:

- `array()` maps to `type[]`
- `tuple(3)` maps to `type[3]`
- `tuple(3).array()` maps to `type[3][]`

## Column Modifiers

### Constructor Options

These are passed directly to the column factory function and affect SQL column definitions.

#### `notNull`

Makes a column required (NOT NULL constraint).

```typescript
import { notNull, table, varchar } from "durcno";

export const Users = table("public", "users", {
  email: varchar({ length: 255, notNull }), // Required
  bio: varchar({ length: 500 }), // Optional (nullable)
});
```

#### `unique`

Adds a UNIQUE constraint to ensure values are unique across rows.

```typescript
import { notNull, table, unique, varchar } from "durcno";

export const Users = table("public", "users", {
  username: varchar({ length: 50, unique, notNull }),
  email: varchar({ length: 255, unique, notNull }),
});
```

#### `primaryKey`

Marks the column as a single-column primary key.

```typescript
import { notNull, primaryKey, serial, table, varchar } from "durcno";

export const Users = table("public", "users", {
  id: serial({ primaryKey }),
  name: varchar({ length: 255, notNull }),
});
```

### Chainable Modifiers

Methods called on a column instance after construction. These can be chained together.

#### `.default(value)`

Sets a SQL `DEFAULT` clause for the column. Accepts a literal value or an `Sql` expression. Columns with a default become optional on insert.

```typescript
import { boolean, integer, notNull, now, table, timestamp } from "durcno";

export const Posts = table("public", "posts", {
  viewCount: integer().default(0),
  isPublished: boolean().default(false),
  createdAt: timestamp({ notNull }).default(now()),
});
```

#### `.references(ref)`

Creates a foreign key reference to another table's column. Accepts a lazy column getter `() => Table.column`.

Both sides must share a PostgreSQL type category; PostgreSQL validates the exact FK.

No `ON DELETE` action is generated unless you chain one, so PostgreSQL's default (`NO ACTION`) applies.

```typescript
import { bigint, notNull, pk, table } from "durcno";

export const Users = table("public", "users", { id: pk() });

export const Posts = table("public", "posts", {
  id: pk(),
  // No ON DELETE clause — PostgreSQL defaults to NO ACTION
  authorId: bigint({ notNull }).references(() => Users.id),
  // Cascade deletes to posts
  ownerId: bigint({ notNull }).references(() => Users.id).onDeleteCascade(),
  // Set the column to NULL when the referenced row is deleted
  reviewerId: bigint({}).references(() => Users.id).onDeleteSetNull(),
});
```

Chain one of these methods to add an `ON DELETE` action:

| Method                  | Generated SQL           |
| ----------------------- | ----------------------- |
| `.onDelete(action)`     | `ON DELETE <action>`    |
| `.onDeleteCascade()`    | `ON DELETE CASCADE`     |
| `.onDeleteSetNull()`    | `ON DELETE SET NULL`    |
| `.onDeleteSetDefault()` | `ON DELETE SET DEFAULT` |
| `.onDeleteRestrict()`   | `ON DELETE RESTRICT`    |
| `.onDeleteNoAction()`   | `ON DELETE NO ACTION`   |

`action` accepts any `OnDeleteAction`: `"CASCADE"`, `"SET NULL"`, `"SET DEFAULT"`, `"RESTRICT"`, or `"NO ACTION"`.

:::tip

**Self-Referencing Foreign Keys** — For foreign keys that point back to **the same table** (e.g., a `parentId` column that references `id` on the same table), use the `foreignKeys` callback in the table's fourth argument instead. See [Foreign Keys](./constraints.md#foreign-keys) in the Constraints page.

:::

#### `.generatedAlways()`

Marks the column as `GENERATED ALWAYS`. When used with `.as(identity)`, this creates a PostgreSQL identity column that the database always populates — you cannot insert or update the value manually. The column becomes non-insertable (`never` on insert).

```typescript
import { bigint, identity, primaryKey } from "durcno";

// GENERATED ALWAYS AS IDENTITY — database controls the value entirely
id: bigint({ primaryKey }).generatedAlways().as(identity),
```

#### `.generatedByDefault()`

Marks the column as `GENERATED BY DEFAULT`. When used with `.as(identity)`, this creates a PostgreSQL identity column that the database populates unless you supply a value explicitly. The column becomes optional on insert.

```typescript
import { integer, identity } from "durcno";

// GENERATED BY DEFAULT AS IDENTITY — you may still supply a value
counter: integer({}).generatedByDefault().as(identity),
```

#### `.as(expr)`

Sets the expression or keyword that follows `GENERATED (ALWAYS|BY DEFAULT) AS`. Pass the exported `identity` constant for PostgreSQL identity columns, or a raw SQL `string` / `Sql` expression for generated computed columns.

```typescript
import { integer, identity, sql } from "durcno";

// Identity column
id = integer({ primaryKey }).generatedAlways().as(identity),

// Computed column (expression)
fullName = text({}).generatedAlways().as(sql`first_name || ' ' || last_name`),
```

:::tip
Use `.generatedAlways().as(identity)` for surrogate primary keys that are entirely managed by PostgreSQL. Prefer `pk()` as a shorthand — it expands to `bigint({ primaryKey }).generatedAlways().as(identity)`.
:::

#### `.$insertFn(fn)`

Sets a JavaScript function called during `INSERT` when no explicit value is provided. The column becomes optional on insert. Runs in JS at runtime (not a SQL default).

```typescript
createdAt = timestamp({ notNull }).$insertFn(() => new Date()),
```

#### `.$updateFn(fn)`

Sets a JavaScript function called on every `UPDATE` operation, even if the column isn't in `.set()`. Runs in JS at runtime.

```typescript
updatedAt: timestamp({ notNull }).$updateFn(() => new Date()),
```

:::tip
Use `.$insertFn()` for values set once at creation (e.g. `createdAt`). Use `.$updateFn()` for values refreshed on every modification (e.g. `updatedAt`). Unlike `.default()`, these hooks run in JavaScript and support logic that can't be expressed as SQL defaults.
:::

#### `.$type<T>()`

Overrides the TypeScript type inferred for the column's value. This is a **compile-time only** operation — it does not affect runtime behavior or SQL. Useful for `json`/`jsonb` columns where you want to narrow the type from `unknown`.

After `.$mode()`, `T` must extend the mode value type; use it only to narrow or brand.

```typescript
import { jsonb, pk, table } from "durcno";

export const Users = table("public", "users", {
  id: pk(),
  preferences: jsonb({}).$type<{
    theme: "dark" | "light";
    notifications: boolean;
  }>(),
});
```

#### `.$mode(mode)`

Replaces a column's runtime value representation with a custom `ColumnMode`.

```typescript
import { defineMode, varchar } from "durcno";
import * as z from "zod";

const upper = defineMode<string>({
  zodType: z.string(),
  toDriver: (value) => value.toUpperCase(),
  toSQL: (value) => `'${value.toUpperCase().replace(/'/g, "''")}'`,
  fromDriver: (value) => String(value).toUpperCase(),
});

const code = varchar({ length: 20 }).$mode(upper);
```

Durcno handles `null`, `Sql`, arrays, and the column cast. `zodType` drives validation; `toDriver`/`fromDriver` convert values; `toSQL` returns a literal without the cast.

Apply before `.default()`, `.$insertFn()`, `.$updateFn()`, and `.$type()`. After `$mode`, `$type` may only narrow or brand.

## Primary Keys

### `pk()`

Creates an auto-incrementing bigint primary key column.

```typescript
import { pk, table, varchar } from "durcno";

export const Users = table("public", "users", {
  id: pk(), // Auto-incrementing primary key
  username: varchar({ length: 50 }),
});
```

`pk` accepts the same `{ mode: "number" }` and `{ mode: "string" }` options.

### Custom Primary Keys

You can also create custom primary keys using column modifiers:

```typescript
import { integer, notNull, primaryKey, table, varchar } from "durcno";

export const Users = table("public", "users", {
  id: integer({ primaryKey, notNull }),
  // or
  email: varchar({ length: 255, primaryKey, notNull }),
});
```

## Type Inference

Durcno provides full TypeScript type inference for all column types:

```typescript
import {
  boolean,
  integer,
  notNull,
  now,
  pk,
  table,
  timestamp,
  varchar,
} from "durcno";

export const Users = table("public", "users", {
  id: pk(), // bigint
  username: varchar({ length: 50, notNull }), // string
  email: varchar({ length: 255 }), // string | null
  age: integer({}), // number | null
  isActive: boolean({ notNull }), // boolean
  createdAt: timestamp({ notNull }).default(now()), // Date
});

// TypeScript infers the correct types:
const users = await db.from(Users).select("*");
// users  -> {
//   id: bigint;
//   username: string;
//   email: string | null;
//   age: number | null;
//   isActive: boolean;
//   createdAt: Date;
// }[]
```

## Best Practices

### Naming Conventions

- Use camelCase for column names in TypeScript
- Use descriptive names that indicate the column's purpose

```typescript
export const Users = table("public", "users", {
  id: pk(),
  firstName: varchar({ length: 100 }), // Becomes first_name in SQL
  lastName: varchar({ length: 100 }), // Becomes last_name in SQL
  emailAddress: varchar({ length: 255 }), // Becomes email_address in SQL
});
```

### Always Use `notNull` for Required Fields

Be explicit about which fields are required:

```typescript
export const Users = table("public", "users", {
  id: pk(),
  username: varchar({ length: 50, notNull }), // Required
  email: varchar({ length: 255, notNull }), // Required
  bio: varchar({ length: 500 }), // Optional
});
```

### Set Sensible Defaults

Provide default values where appropriate:

```typescript
export const Posts = table("public", "posts", {
  id: pk(),
  viewCount: integer().default(0),
  isPublished: boolean().default(false),
  createdAt: timestamp({ notNull }).default(now()),
});
```

## Next Steps

- Learn about [Indexes](./indexes.md) to optimize query performance
- Explore [Relations](./relations.md) to define table relationships
- Read the [Migrations](../Migrations/overview.md) guide to manage schema changes
- Create your own [Custom Columns](./custom-columns) by extending the `Column` class
