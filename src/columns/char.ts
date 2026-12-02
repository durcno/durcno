import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type CharValType = string;

type CharConfig = ColumnConfig & {
  /** Fixed character length (default: 1) */
  length?: number;
};

export class CharColumn<TConfig extends CharConfig> extends Column<
  TConfig,
  CharValType,
  "text"
> {
  static readonly id = "Column.Char";
  readonly #length: number;

  constructor(config: TConfig) {
    super(config);
    this.#length = config.length ?? 1;
  }

  get sqlTypeScalar() {
    return `char(${this.#length})`;
  }

  get sqlCastScalar() {
    return null;
  }

  get zodTypeScaler() {
    return z.string().length(this.#length);
  }

  toDriverScalar(value: CharValType) {
    return value;
  }

  toSQLScalar(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
  }

  fromDriverScalar(value: string): CharValType | null {
    // PostgreSQL pads char values with spaces, trim them
    return value.trimEnd();
  }
}

/**
 * Creates a `char` column. Fixed-length, blank-padded string. Maps to `string`.
 *
 * @example
 * ```ts
 * char({ length: 2, notNull }) // char(2) NOT NULL
 * ```
 *
 * @param config.length - Fixed character length (default: 1)
 */
export function char<TConfig extends CharConfig>(
  config: TConfig,
): CharColumn<TConfig> {
  return new CharColumn(config);
}
