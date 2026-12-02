import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type MacaddrValType = string;

type MacaddrConfig = ColumnConfig;

/** PostgreSQL `macaddr` column. */
export class MacaddrColumn<TConfig extends MacaddrConfig> extends Column<
  TConfig,
  MacaddrValType,
  "text"
> {
  static readonly id = "Column.Macaddr";

  get sqlTypeScalar() {
    return "macaddr";
  }

  get sqlCastScalar() {
    return "macaddr";
  }

  get zodTypeScaler() {
    return z.mac();
  }

  toDriverScalar(value: MacaddrValType) {
    return value;
  }

  toSQLScalar(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
  }

  fromDriverScalar(value: string): MacaddrValType | null {
    return value;
  }
}

/** Creates a `macaddr` column. PostgreSQL MAC address type, maps to `string`. */
export function macaddr<TConfig extends MacaddrConfig>(
  config: TConfig,
): MacaddrColumn<TConfig> {
  return new MacaddrColumn(config);
}
