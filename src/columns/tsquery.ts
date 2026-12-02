import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type TsqueryValType = string;

type TsqueryConfig = ColumnConfig;

/** PostgreSQL `tsquery` column. */
export class TsqueryColumn<TConfig extends TsqueryConfig> extends Column<
  TConfig,
  TsqueryValType,
  "tsquery"
> {
  static readonly id = "Column.Tsquery";

  get sqlTypeScalar() {
    return "tsquery";
  }

  get sqlCastScalar() {
    return "tsquery";
  }

  get zodTypeScaler() {
    return z.string();
  }

  toDriverScalar(value: TsqueryValType) {
    return value;
  }

  toSQLScalar(value: TsqueryValType): string {
    return `'${value.replace(/'/g, "''")}'`;
  }

  fromDriverScalar(value: string): TsqueryValType | null {
    return value;
  }
}

/** Creates a `tsquery` column. PostgreSQL full-text search query, maps to `string`. */
export function tsquery<TConfig extends TsqueryConfig>(
  config: TConfig,
): TsqueryColumn<TConfig> {
  return new TsqueryColumn(config);
}
