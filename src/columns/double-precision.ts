import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type DoublePrecisionValType = number;

type DoublePrecisionConfig = ColumnConfig;

/** PostgreSQL `double precision` column. */
export class DoublePrecisionColumn<
  TConfig extends DoublePrecisionConfig,
> extends Column<TConfig, DoublePrecisionValType, "float"> {
  static readonly id = "Column.DoublePrecision";

  get sqlTypeScalar() {
    return "double precision";
  }

  get sqlCastScalar() {
    return null;
  }

  get zodTypeScaler() {
    return z.coerce.number();
  }

  toDriverScalar(value: DoublePrecisionValType) {
    return value;
  }

  toSQLScalar(value: number): string {
    return value.toString();
  }

  fromDriverScalar(value: number | string): DoublePrecisionValType | null {
    return typeof value === "string" ? parseFloat(value) : value;
  }
}

/** Creates a `double precision` column. PostgreSQL 8-byte floating-point number, maps to `number`. */
export function doublePrecision<TConfig extends DoublePrecisionConfig>(
  config: TConfig,
): DoublePrecisionColumn<TConfig> {
  return new DoublePrecisionColumn(config);
}
