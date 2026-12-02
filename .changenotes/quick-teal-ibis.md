---
bump: minor
---

# feat(columns): add per-column value modes

Adds a `mode` option to `timestamp`, `timestamptz`, `date`, `bigint`, `bigserial`, `numeric`, `json`, and `jsonb`. A mode changes the inferred TypeScript type, runtime encoding/decoding, and generated Zod schema without changing the SQL type or generated DDL.

```ts
const Events = table("public", "events", {
  createdAt: timestamp({ mode: "string", notNull }),
  amount: numeric({ precision: 14, scale: 2, mode: "number" }),
  externalId: bigint({ mode: "string" }),
  payload: jsonb({ mode: "string" }),
});
```

`timestamp` without time zone strings preserve local wall-clock text. `timestamptz` and `timestamp({ withTimezone: true })` use ISO 8601 UTC. `date` default mode encodes a `Date` by its UTC calendar date; use `mode: "string"` for timezone-independent `YYYY-MM-DD` values. `bigint` number mode rejects unsafe integers, and `numeric` number mode can lose precision.

Null handling stays in the column layer: whole-column nulls and null array elements bypass the mode and remain `null`/`NULL`. Custom column scalar hooks (`toDriverScalar`, `toSQLScalar`, `fromDriverScalar`) also receive only non-null scalar values; `Column` handles `Sql`, dimensions, and casts.

Any column can replace its runtime representation with a custom codec through `.$mode(...)` and `defineMode(...)`:

```ts
const trimmed = defineMode<string>({
  zodType: z.string().trim(),
  toDriver: (value) => value,
  toSQL: (value) => `'${value.replace(/'/g, "''")}'`,
  fromDriver: (value) => String(value),
});

const email = varchar({ length: 255 }).$mode(trimmed);
```

Modes flow through `pk({ mode })`, arrays, defaults, filters, prepared arguments, joins, aggregates, `CASE`, and window expressions.
