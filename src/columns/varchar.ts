import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type VarcharValType = string;

type VarcharConfig = ColumnConfig & {
  /** Maximum character length (default: 255) */
  length?: number;
};

/** PostgreSQL `varchar(n)` column. */
export class VarcharColumn<TConfig extends VarcharConfig> extends Column<
  TConfig,
  VarcharValType,
  "text"
> {
  static readonly id = "Column.Varchar";
  readonly #length: number;

  constructor(config: TConfig) {
    super(config);
    this.#length = config.length ?? 255;
  }

  get sqlTypeScalar() {
    return `varchar(${this.#length})`;
  }

  get sqlCastScalar() {
    return null;
  }

  get zodTypeScaler() {
    return z.string().max(this.#length);
  }

  toDriverScalar(value: VarcharValType) {
    return value;
  }

  toSQLScalar(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
  }

  fromDriverScalar(value: string): VarcharValType | null {
    return value;
  }
}

/** Creates a `varchar` column. Variable-length string up to `length` characters. */
export function varchar<TConfig extends VarcharConfig>(
  config: TConfig,
): VarcharColumn<TConfig> {
  return new VarcharColumn(config);
}
