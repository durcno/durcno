import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type RealValType = number;

type RealConfig = ColumnConfig;

/** PostgreSQL `real` column. */
export class RealColumn<TConfig extends RealConfig> extends Column<
  TConfig,
  RealValType,
  "float"
> {
  static readonly id = "Column.Real";

  get sqlTypeScalar() {
    return "real";
  }

  get sqlCastScalar() {
    return null;
  }

  get zodTypeScaler() {
    return z.coerce.number();
  }

  toDriverScalar(value: RealValType) {
    return value;
  }

  toSQLScalar(value: number): string {
    return value.toString();
  }

  fromDriverScalar(value: number | string): RealValType | null {
    return typeof value === "string" ? parseFloat(value) : value;
  }
}

/** Creates a `real` column. PostgreSQL 4-byte floating-point number, maps to `number`. */
export function real<TConfig extends RealConfig>(
  config: TConfig,
): RealColumn<TConfig> {
  return new RealColumn(config);
}
