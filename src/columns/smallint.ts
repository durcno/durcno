import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type SmallintValType = number;

type SmallintConfig = ColumnConfig;

/** PostgreSQL `smallint` column. */
export class SmallintColumn<TConfig extends SmallintConfig> extends Column<
  TConfig,
  SmallintValType,
  "numeric"
> {
  static readonly id = "Column.Smallint";

  get sqlTypeScalar() {
    return "smallint";
  }

  get sqlCastScalar() {
    return null;
  }

  get zodTypeScaler() {
    return z.coerce.number();
  }

  toDriverScalar(value: SmallintValType) {
    return value;
  }

  toSQLScalar(value: number): string {
    return value.toString();
  }

  fromDriverScalar(value: number | string): SmallintValType | null {
    return typeof value === "string" ? parseInt(value, 10) : value;
  }
}

/** Creates a `smallint` column. PostgreSQL 16-bit signed integer, maps to `number`. */
export function smallint<TConfig extends SmallintConfig>(
  config: TConfig,
): SmallintColumn<TConfig> {
  return new SmallintColumn(config);
}
