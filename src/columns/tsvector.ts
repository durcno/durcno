import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type TsvectorValType = string;

type TsvectorConfig = ColumnConfig;

/** PostgreSQL `tsvector` column. */
export class TsvectorColumn<TConfig extends TsvectorConfig> extends Column<
  TConfig,
  TsvectorValType,
  "tsvector"
> {
  static readonly id = "Column.Tsvector";

  get sqlTypeScalar() {
    return "tsvector";
  }

  get sqlCastScalar() {
    return "tsvector";
  }

  get zodTypeScaler() {
    return z.string();
  }

  toDriverScalar(value: TsvectorValType) {
    return value;
  }

  toSQLScalar(value: TsvectorValType): string {
    return `'${value.replace(/'/g, "''")}'`;
  }

  fromDriverScalar(value: string): TsvectorValType | null {
    return value;
  }
}

/** Creates a `tsvector` column. PostgreSQL full-text search vector, maps to `string`. */
export function tsvector<TConfig extends TsvectorConfig>(
  config: TConfig,
): TsvectorColumn<TConfig> {
  return new TsvectorColumn(config);
}
