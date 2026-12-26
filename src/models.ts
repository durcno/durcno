import { type BigintColumn, type BigintMode, bigint } from "./columns/bigint";
import {
  type GeneratedAlways,
  type GeneratedIdentity,
  identity,
  notNull,
  primaryKey,
  unique,
} from "./columns/common";
import { timestamptz } from "./columns/timestamptz";
import { varchar } from "./columns/varchar";
import { now } from "./functions/datetime";
import { table } from "./table";

type PkColumn<TMode extends BigintMode | undefined> = TMode extends "number"
  ? GeneratedIdentity<
      GeneratedAlways<BigintColumn<{ primaryKey: true; mode: "number" }>>
    >
  : TMode extends "string"
    ? GeneratedIdentity<
        GeneratedAlways<BigintColumn<{ primaryKey: true; mode: "string" }>>
      >
    : TMode extends "bigint"
      ? GeneratedIdentity<
          GeneratedAlways<BigintColumn<{ primaryKey: true; mode: "bigint" }>>
        >
      : GeneratedIdentity<GeneratedAlways<BigintColumn<{ primaryKey: true }>>>;

/**
 * Returns a BigintColumn identity primary key.
 *
 * Pass `{ mode: "number" }`, `{ mode: "string" }`, or `{ mode: "bigint" }`
 * to select another JavaScript representation.
 *
 * @returns BigintColumn
 */
export function pk(): PkColumn<undefined>;
export function pk(config: { mode?: undefined }): PkColumn<undefined>;
export function pk<TMode extends BigintMode | undefined>(config: {
  mode: TMode;
}): PkColumn<TMode>;
export function pk(config?: {
  mode?: BigintMode;
}): PkColumn<BigintMode | undefined> {
  const mode = config?.mode;

  if (mode === "number") {
    return bigint({ primaryKey, mode }).generatedAlways().as(identity);
  }
  if (mode === "string") {
    return bigint({ primaryKey, mode }).generatedAlways().as(identity);
  }
  if (mode === "bigint") {
    return bigint({ primaryKey, mode }).generatedAlways().as(identity);
  }
  return bigint({ primaryKey }).generatedAlways().as(identity);
}

export const Migrations = table("durcno", "migrations", {
  id: pk(),
  name: varchar({ length: 100, unique, notNull }),
  createdAt: timestamptz({ notNull }).default(now()),
  squashedInto: varchar({ length: 100 }),
});
