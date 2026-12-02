import {
  array,
  bigint,
  bigserial,
  date,
  defineMode,
  jsonb,
  max,
  notNull,
  numeric,
  pk,
  table,
  timestamp,
  timestamptz,
  varchar,
} from "durcno";
import { createInsertSchema } from "durcno/validators/zod";
import * as z from "zod";
import { type Equal, Expect } from "./utils";

const Moded = table("public", "moded", {
  id: bigserial({ primaryKey: true, mode: "number" }),
  ts: timestamp({ mode: "string", notNull }),
  tsDate: timestamptz({ mode: "string" }),
  day: date({ mode: "string" }),
  bigNumber: bigint({ mode: "number", notNull }),
  bigString: bigint({ mode: "string" }),
  numNumber: numeric({ mode: "number" }),
  numBigint: numeric({ mode: "bigint", notNull }),
  rawJson: jsonb({ mode: "string" }),
  tsArray: timestamp({ mode: "string", dimension: array() }),
});

Expect<Equal<(typeof Moded.ts)["ValType"], string>>();
Expect<Equal<(typeof Moded.id)["ValType"], number>>();
Expect<Equal<(typeof Moded.tsDate)["ValType"], string>>();
Expect<Equal<(typeof Moded.day)["ValType"], string>>();
Expect<Equal<(typeof Moded.bigNumber)["ValType"], number>>();
Expect<Equal<(typeof Moded.bigString)["ValType"], string>>();
Expect<Equal<(typeof Moded.numNumber)["ValType"], number>>();
Expect<Equal<(typeof Moded.numBigint)["ValType"], bigint>>();
Expect<Equal<(typeof Moded.rawJson)["ValType"], string>>();
Expect<Equal<(typeof Moded.tsArray)["ValType"], string[]>>();

// Default behavior is unchanged.
const plainTs = timestamp({});
Expect<Equal<(typeof plainTs)["ValType"], Date>>();
const plainBigint = bigint({});
Expect<Equal<(typeof plainBigint)["ValType"], bigint>>();
const plainNumeric = numeric({});
Expect<Equal<(typeof plainNumeric)["ValType"], string>>();
const plainJson = jsonb({});
Expect<Equal<(typeof plainJson)["ValType"], unknown>>();

// Invalid modes
// @ts-expect-error timestamp does not support a number mode
timestamp({ mode: "number" });
// @ts-expect-error bigint does not support a boolean mode
bigint({ mode: "boolean" });
// @ts-expect-error numeric does not support a boolean mode
numeric({ mode: "boolean" });

// Mode values are enforced.
plainTs.default(new Date());
// @ts-expect-error timestamp string mode does not accept a Date
timestamp({ mode: "string" }).default(new Date());
timestamp({ mode: "string" }).default("2024-01-01T00:00:00Z");
// @ts-expect-error bigint number mode does not accept a bigint
bigint({ mode: "number" }).default(1n);
bigint({ mode: "number" }).default(1);

// Zod schemas follow the mode.
const insertSchema = createInsertSchema(Moded);
type InsertShape = z.infer<typeof insertSchema>;
Expect<Equal<InsertShape["ts"], string>>();
Expect<Equal<InsertShape["bigNumber"], number>>();
Expect<Equal<InsertShape["numBigint"], bigint>>();
Expect<Equal<InsertShape["rawJson"], string | null | undefined>>();

// Custom modes
const upperMode = defineMode<string>({
  zodType: z.string(),
  toDriver: (value) => value.toUpperCase(),
  toSQL: (value) => `'${value.toUpperCase()}'`,
  fromDriver: (value) => String(value).toUpperCase(),
});

const upper = varchar({ length: 10 }).$mode(upperMode);
Expect<Equal<(typeof upper)["ValType"], string>>();
upper.default("abc");
// @ts-expect-error custom mode expects a string
upper.default(1);

const maxUpper = max(upper);
Expect<Equal<(typeof maxUpper)["$"]["TsType"], string | null>>();

type UserId = string & { readonly __brand: "UserId" };
const branded = varchar({ length: 10 }).$mode(upperMode).$type<UserId>();
Expect<Equal<(typeof branded)["ValType"], UserId>>();

// $mode must be applied before $type.
varchar({ length: 10 })
  .$type<string>()
  // @ts-expect-error $mode cannot follow $type
  .$mode(upperMode);

// A custom mode can only be applied once.
// @ts-expect-error a custom mode is already applied
upper.$mode(upperMode);

// $type after $mode can narrow or brand, but cannot replace the value type.
// @ts-expect-error number is not assignable to string
upper.$type<number>();

// Foreign keys may mix representations when the underlying column type matches.
const Users = table("public", "users", { id: pk() });
const Posts = table("public", "posts", {
  id: pk(),
  userId: bigint({ mode: "number", notNull }).references(() => Users.id),
});
Expect<Equal<(typeof Posts.userId)["ValType"], number>>();

// Foreign keys are checked by PostgreSQL type category.
// @ts-expect-error varchar is "text"; Users.id is "numeric"
varchar({ length: 10 }).references(() => Users.id);

// Primary key helper supports modes too.
const DefaultPk = table("public", "defaultPk", { id: pk() });
Expect<Equal<(typeof DefaultPk.id)["ValType"], bigint>>();

const EmptyConfigPk = table("public", "emptyConfigPk", { id: pk({}) });
Expect<Equal<(typeof EmptyConfigPk.id)["ValType"], bigint>>();

const NumberPk = table("public", "numberPk", {
  id: pk({ mode: "number" }),
});
Expect<Equal<(typeof NumberPk.id)["ValType"], number>>();

const StringPk = table("public", "stringPk", {
  id: pk({ mode: "string" }),
});
Expect<Equal<(typeof StringPk.id)["ValType"], string>>();

const BigintPk = table("public", "bigintPk", {
  id: pk({ mode: "bigint" }),
});
Expect<Equal<(typeof BigintPk.id)["ValType"], bigint>>();

const UndefinedModePk = table("public", "undefinedModePk", {
  id: pk({ mode: undefined }),
});
Expect<Equal<(typeof UndefinedModePk.id)["ValType"], bigint>>();

declare const maybeNumberMode: "number" | undefined;
const MaybeNumberPk = table("public", "maybeNumberPk", {
  id: pk({ mode: maybeNumberMode }),
});
Expect<Equal<(typeof MaybeNumberPk.id)["ValType"], number | bigint>>();

declare const maybeMode: "bigint" | "number" | "string" | undefined;
const MaybeModePk = table("public", "maybeModePk", {
  id: pk({ mode: maybeMode }),
});
Expect<Equal<(typeof MaybeModePk.id)["ValType"], bigint | number | string>>();

// @ts-expect-error invalid primary key mode
pk({ mode: "boolean" });
