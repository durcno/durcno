import {
  bigint,
  gt,
  index,
  integer,
  lt,
  Migrations,
  notNull,
  numeric,
  pk,
  sql,
  table,
  text,
  unique,
} from "durcno";

export { Migrations };

// Each table is one scenario with two versions. SCENARIO=<name> selects the
// second version of that table, and leaves the others as they are.
const changed = (name: string) => process.env.SCENARIO === name;

const id = pk();
const generated = (as: string) => integer({}).generatedAlways().as(as).stored();

/** Only the formatting of the expression changes. */
export const Formatted = table("public", "formatted", {
  id,
  base: integer({ notNull }),
  result: generated(changed("formatted") ? "((base*2))" : '"base" * 2'),
});

/**
 * `result` stops using `a`, which is dropped, and starts using `b`, which is
 * added. Every kind of constraint and index depends on it.
 */
export const Expression = table(
  "public",
  "expression",
  changed("expression")
    ? {
        id,
        result: integer({ unique })
          .generatedAlways()
          .as('"b" * 3')
          .stored()
          .check((c) => gt(c, 0)),
        b: integer({ notNull }).default(5),
      }
    : {
        id,
        a: integer({ notNull }).default(5),
        result: integer({ unique })
          .generatedAlways()
          .as('"a" * 2')
          .stored()
          .check((c) => gt(c, 0)),
      },
  {
    checkConstraints: (t, check) => [
      check("result_limit", lt(t.result, 1000)),
      check("result_raw", sql`id > 0 OR RESULT > 0`),
      check("unrelated", sql`"id" > 0`),
    ],
    uniqueConstraints: (t, unique) => [unique("result_id", [t.id, t.result])],
    indexes: (t) => [
      index([t.result]),
      index("result_expression", [sql`(result + 1)`]),
      index("result_partial", [t.id]).where(sql`"result" > 10`),
      index("unrelated_index", [sql`("id" + 1)`]),
    ],
  },
);

export const ExpressionRefs = table("public", "expression_refs", {
  id,
  result: integer({}).references(() => Expression.result),
});

/** `base` is renamed while the expression changes. */
export const Renamed = changed("renamed")
  ? table("public", "renamed", {
      id,
      source: integer({ notNull }),
      result: generated('"source" * 3'),
    })
  : table("public", "renamed", {
      id,
      base: integer({ notNull }),
      result: generated('"base" * 2'),
    });

/** PostgreSQL cannot change the type of a column used by a generated one. */
export const Retyped = table(
  "public",
  "retyped",
  {
    id,
    base: changed("retyped") ? bigint({ notNull }) : integer({ notNull }),
    result: text({}).generatedAlways().as("left(base::text, 1)").stored(),
  },
  { indexes: (t) => [index([t.result])] },
);

/** The type of a generated column changes, but not its expression. */
export const Converted = table("public", "converted", {
  id,
  base: integer({ notNull }),
  third: numeric({ precision: 10, scale: changed("converted") ? 4 : 1 })
    .generatedAlways()
    .as('"base" / 3.0')
    .stored(),
  copy: (changed("converted") ? integer({}) : text({}))
    .generatedAlways()
    .as('"base"')
    .stored(),
});

/** A plain column becomes a generated one. */
export const Attached = table("public", "attached", {
  id,
  base: integer({ notNull }),
  result: changed("attached")
    ? generated('"base" * 2')
    : integer({ notNull }).default(0),
});

/** A generated column becomes a plain one, and its source is dropped. */
export const Detached = changed("detached")
  ? table(
      "public",
      "detached",
      { id, result: integer({}).default(0) },
      { indexes: (t) => [index([t.result])] },
    )
  : table(
      "public",
      "detached",
      {
        id,
        base: integer({ notNull }).default(1),
        result: generated('"base" * 2'),
      },
      { indexes: (t) => [index([t.result])] },
    );

/** Virtual columns hold no values that a plain one could keep. */
export const Virtual = table("public", "virtual", {
  id,
  base: integer({ notNull }),
  stored: changed("virtual")
    ? generated('"base" * 2')
    : integer({}).generatedAlways().as('"base" * 2').virtual(),
  plain: changed("virtual")
    ? integer({})
    : integer({}).generatedAlways().as('"base" * 2').virtual(),
});

/** A generated column is dropped with the column it uses. */
export const Dropped = changed("dropped")
  ? table("public", "dropped", { id })
  : table("public", "dropped", {
      id,
      base: integer({ notNull }).default(1),
      result: generated('"base" * 2'),
    });
