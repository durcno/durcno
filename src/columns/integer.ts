import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type IntegerValType = number;

type IntegerConfig = ColumnConfig;

/** PostgreSQL `integer` column. */
export class IntegerColumn<TConfig extends IntegerConfig> extends Column<
  TConfig,
  IntegerValType,
  "numeric"
> {
  static readonly id = "Column.Integer";

  get sqlTypeScalar() {
    return "integer";
  }

  get sqlCastScalar() {
    return null;
  }

  get zodTypeScaler() {
    return z.coerce.number();
  }

  toDriverScalar(value: IntegerValType) {
    return value;
  }

  toSQLScalar(value: number): string {
    return value.toString();
  }

  fromDriverScalar(value: number | string): IntegerValType | null {
    return typeof value === "string" ? parseInt(value, 10) : value;
  }
}

/** Creates an `integer` column. PostgreSQL 32-bit signed integer, maps to `number`. */
export function integer<TConfig extends IntegerConfig>(
  config: TConfig,
): IntegerColumn<TConfig> {
  return new IntegerColumn(config);
}
