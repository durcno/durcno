import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type Macaddr8ValType = string;

type Macaddr8Config = ColumnConfig;

/** Colon-delimited EUI-48 or EUI-64, covering PostgreSQL's canonical output forms. */
const macaddr8Regex =
  /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$|^(?:[0-9a-f]{2}:){7}[0-9a-f]{2}$/i;

export class Macaddr8Column<TConfig extends Macaddr8Config> extends Column<
  TConfig,
  Macaddr8ValType,
  "text"
> {
  static readonly id = "Column.Macaddr8";

  get sqlTypeScalar() {
    return "macaddr8";
  }

  get sqlCastScalar() {
    return "macaddr8";
  }

  get zodTypeScaler() {
    return z.string().regex(macaddr8Regex, "Invalid MAC address");
  }

  toDriverScalar(value: Macaddr8ValType) {
    return value;
  }

  toSQLScalar(value: Macaddr8ValType): string {
    return `'${value.replace(/'/g, "''")}'`;
  }

  fromDriverScalar(value: string): Macaddr8ValType | null {
    return value;
  }
}

/**
 * Creates a `macaddr8` column. PostgreSQL EUI-64 MAC address, maps to `string`.
 * Accepts 6- and 8-byte input; PostgreSQL stores both in 8-byte form.
 */
export function macaddr8<TConfig extends Macaddr8Config>(
  config: TConfig,
): Macaddr8Column<TConfig> {
  return new Macaddr8Column(config);
}
