---
sidebar_position: 5
---

# Custom Columns

Durcno allows you to create custom column types by extending the base `Column` class. This is useful when you need to support specialized PostgreSQL types or add custom serialization logic for your application.

## Understanding the Column Class

The `Column` class is the abstract base for all column types. It handles common functionality like constraints (`notNull`, `unique`, `primaryKey`), default values, and references.

To create a custom column, you need to:

1. Define your value type
2. Create a configuration type extending `ColumnConfig`
3. Extend the `Column` class and implement the abstract methods
4. Create a factory function for ergonomic usage

## Basic Structure

Here's the minimum structure for a custom column using the current `Column` API (scalar helpers + automatic array/dimension handling).

```typescript
import { Column, type ColumnConfig } from "durcno";
import type * as zod from "zod";

// 1. Define the TypeScript type for your column values
type MyValueType = string;

// 2. Create a config type extending ColumnConfig
export type MyColumnConfig = ColumnConfig & {
  // Add any custom options here
  myOption?: string;
};

// 3. Extend the Column class
// Note: generic order is <TConfig, TColVal>
export class MyColumn<TConfig extends MyColumnConfig> extends Column<
  TConfig,
  MyValueType
> {
  constructor(config: TConfig) {
    super(config);
  }

  // PostgreSQL base type for a scalar value. Column.sqlType will append
  // array suffixes automatically when `config.dimension` is present.
  get sqlTypeScalar(): string {
    return "text";
  }

  // PostgreSQL cast type appended to prepared-statement placeholders (e.g. $1::text).
  // Return null when PostgreSQL can infer the type without an explicit cast
  // (e.g. integer, numeric, varchar). Return a type string when an explicit cast
  // is required (e.g. 'uuid', 'boolean', 'jsonb', 'citext').
  // If the cast type is the same as your SQL type, you can simply return this.sqlTypeScalar.
  get sqlCastScalar(): string | null {
    return null; // 'text' infers fine; change to 'text' if you need an explicit cast
  }

  // Zod schema for a single scalar value. Column.zodType() composes arrays
  // automatically when `config.dimension` is set.
  zodTypeScalar(z: typeof zod) {
    return z.string();
  }

  // Convert a scalar value for the database driver
  toDriverScalar(value: MyValueType): string | number | null {
    return value;
  }

  // Convert a scalar value to a SQL literal (used in migrations/raw SQL)
  toSQLScalar(value: MyValueType): string {
    // escape single quotes by doubling them
    return `'${value.replace(/'/g, "''")}'`;
  }

  // Parse a scalar value returned by the driver
  fromDriverScalar(value: unknown): MyValueType | null {
    return String(value);
  }
}

// 4. Create a factory function
export function myColumn<TConfig extends MyColumnConfig>(
  config: TConfig,
): MyColumn<TConfig> {
  return new MyColumn(config);
}
```

## Abstract Methods

Durcno's `Column` now exposes _scalar_ abstract methods and helpers. The `Column` base implements dimension-aware array handling, so you only need to implement conversions for a single scalar value.

- `get sqlTypeScalar(): string`
  - Return the PostgreSQL type name for a single scalar value (e.g. `varchar(255)`, `jsonb`, `uuid`). The `Column` class will append array suffixes (like `[]` or `[N]`) automatically when `config.dimension` is present.

- `get sqlCastScalar(): string | null`
  - Return the PostgreSQL type to use as a cast suffix on prepared-statement placeholders (e.g. `$1::uuid`), or `null` if PostgreSQL can infer the type without an explicit cast. The derived `sqlCast` property on `Column` applies array suffixes automatically when `config.dimension` is set.
    - **Returns `null`**: plain numeric and string-compatible types — `integer`, `numeric`, `varchar`, `text`, `char`
    - **Returns a type string**: types that require an explicit hint — `boolean`, `uuid`, `bytea`, `json`, `jsonb`, `date`, `timestamp`, `cidr`, `inet`, `macaddr`, enum types, PostGIS geography, etc.
    - When the cast type is the same as your SQL type, you can simply `return this.sqlTypeScalar`.

- `zodTypeScalar(z: typeof zod): zod.ZodType`
  - Return a Zod schema for a single scalar value. Use the given `z` instead of importing `zod`, so that Zod loads only when validation is used. `Column.zodType(z)` will wrap this in tuples/arrays according to `config.dimension`.

- `toDriverScalar(value: TColVal): string | number | null`
  - Convert a single scalar value for the database driver.

- `toSQLScalar(value: TColVal): string`
  - Convert a single scalar value to a SQL literal.

- `fromDriverScalar(value: unknown): TColVal | null`
  - Optional. Parse a single scalar value from the driver result. Return `null` if it cannot be decoded. Leave it out when the driver value needs no conversion, which makes reading rows faster.

Additional helpers available on every `Column` instance:

- `default(value)` and `hasDefault` — set and inspect column defaults. Use `getDefaultSqlStr` to get a SQL literal for the default.
- `$insertFn(fn)` / `$updateFn(fn)` and the corresponding `hasInsertFn` / `hasUpdateFn` / `getInsertFnVal` / `getUpdateFnVal` helpers.
- `$type<T>()` — a compile-time only helper to override the TypeScript value type for the column.
- `$mode(mode)` — replaces the runtime value representation with a custom `ColumnMode` (see [Value Modes](./columns.md#value-modes)).
- `arg()` — returns an `Arg` helper that binds the column's driver conversion and its `sqlCast` type (useful for prepared statements). The generated placeholder is automatically suffixed with `::type` when `sqlCastScalar` is non-null.
- `toSQL(value, { cast })` — returns the value as a SQL literal; `{ cast: true }` adds the cast the write paths (`insert`/`update`) rely on.
- `toSQLExpression(value)` — returns the value as a SQL literal for an expression (e.g. the value side of a comparison or function argument). Array literals are typed by PostgreSQL, so they are cast to the column's array type (`ARRAY['a']::varchar(100)[]`).
- `fullName` — returns the quoted `"schema"."column"` style name when the column is attached to a table.

:::note
The `Column` generic order is `Column<TConfig extends ColumnConfig, TColVal>` (first is config type, second is the value type). For examples see the built-in `varchar` and `json` column implementations.
:::

## Example: Case-Insensitive Text (citext) Column

PostgreSQL provides the `citext` extension for case-insensitive text comparisons. This example shows a small custom column that maps to `citext` and ensures values round-trip as strings while integrating with Zod validation.

```typescript
import { Column, type ColumnConfig } from "durcno";
import type * as zod from "zod";

type CitextVal = string;

export type CitextConfig = ColumnConfig & {};

export class CitextColumn<TConfig extends CitextConfig> extends Column<
  TConfig,
  CitextVal
> {
  get sqlTypeScalar(): string {
    return "citext"; // requires the citext extension in the DB
  }

  // citext requires an explicit cast so Postgres knows the parameter type
  get sqlCastScalar(): string | null {
    return "citext";
  }

  zodTypeScalar(z: typeof zod) {
    return z.string();
  }

  toDriverScalar(value: CitextVal): string | null {
    return value;
  }

  toSQLScalar(value: CitextVal): string {
    return `'${value.replace(/'/g, "''")}::citext`;
  }

  fromDriverScalar(value: unknown): CitextVal | null {
    return String(value);
  }
}

export function citext<TConfig extends CitextConfig>(
  config: TConfig,
): CitextColumn<TConfig> {
  return new CitextColumn(config);
}
```

**Usage:**

```typescript
// Ensure the citext extension exists in your migration or database:
// CREATE EXTENSION IF NOT EXISTS citext;

import { notNull, pk, table, varchar } from "durcno";
import { citext } from "./citext-column";

export const People = table("public", "people", {
  id: pk(),
  email: citext({ notNull }),
  name: varchar({ length: 255 }),
});
```

## Example: Comma-Separated Tags Column

Sometimes you want to store a small list of tags in a single text field and work with it as a string[] in TypeScript. This `CsvTextColumn` stores tags as an escaped, comma-separated string while presenting a `string[]` at the type level.

```typescript
import { Column, type ColumnConfig } from "durcno";
import type * as zod from "zod";

type Tags = string[];

export type CsvTextConfig = ColumnConfig & {};

export class CsvTextColumn<TConfig extends CsvTextConfig> extends Column<
  TConfig,
  Tags
> {
  get sqlTypeScalar(): string {
    return "text";
  }

  // text infers fine from a string parameter; no cast needed
  get sqlCastScalar(): string | null {
    return null;
  }

  zodTypeScalar(z: typeof zod) {
    return z.array(z.string());
  }

  toDriverScalar(value: Tags): string | null {
    // escape any commas inside tags with a backslash
    return value.map((v) => v.replace(/,/g, "\\,")).join(",");
  }

  toSQLScalar(value: Tags): string {
    const escaped = value
      .map((v) => v.replace(/,/g, "\\,").replace(/'/g, "''"))
      .join(",");
    return `'${escaped}'`;
  }

  fromDriverScalar(value: unknown): Tags | null {
    const s = String(value);
    // Split on commas that are not escaped and unescape any escaped commas
    return s
      .split(/(?<!\\),/)
      .map((v) => v.replace(/\\,/g, ",").trim())
      .filter((v) => v.length > 0);
  }
}

export function csvText<TConfig extends CsvTextConfig>(
  config: TConfig,
): CsvTextColumn<TConfig> {
  return new CsvTextColumn(config);
}
```

**Usage:**

```typescript
import { pk, table, varchar } from "durcno";
import { csvText } from "./csv-text-column";

export const Articles = table("public", "articles", {
  id: pk(),
  title: varchar({ length: 255 }),
  tags: csvText({}).default([]),
});
```

:::note
Storing lists in a CSV text column is useful for small, infrequently queried tag lists. For more advanced querying and indexing use a proper array column (`text[]`) or a separate tags table.
:::

## Best Practices

### Validate Input

Validate scalar values in `toDriverScalar` to catch errors early:

```typescript
toDriverScalar(value: MyValueType) {
  if (!isValidMyValue(value)) {
    throw new Error(`Invalid value for MyColumn: ${value}`);
  }

  return value;
}
```

### Keep Types Accurate

Ensure your TypeScript types match what the database returns:

```typescript
fromDriverScalar(value: unknown): MyValueType | null {
  // Parse and return the correct type
  return parsedValue;
}
```
