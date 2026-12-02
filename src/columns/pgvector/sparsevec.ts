import * as z from "zod";
import { Column, type ColumnConfig } from "../common";

export type SparsevecConfig = ColumnConfig & {
  /** Fixed vector dimension length. */
  dimensions?: number;
};

/** PostgreSQL pgvector `sparsevec` column. Requires the pgvector extension. */
export class SparsevecColumn<TConfig extends SparsevecConfig> extends Column<
  TConfig,
  string,
  "string"
> {
  static readonly id = "Column.Sparsevec";
  readonly #dimensions: number | undefined;

  constructor(config: TConfig) {
    super(config);
    this.#dimensions = config.dimensions;
  }

  get sqlTypeScalar(): string {
    return this.#dimensions ? `sparsevec(${this.#dimensions})` : "sparsevec";
  }

  get sqlCastScalar(): string {
    return this.sqlTypeScalar;
  }

  get zodTypeScaler() {
    return z.string();
  }

  toDriverScalar(value: string) {
    return value;
  }

  toSQLScalar(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
  }

  fromDriverScalar(value: string): string | null {
    return value;
  }
}

/**
 * Creates a `sparsevec` column. Sparse vector, maps to its text representation.
 *
 * @example
 * ```ts
 * sparsevec({ dimensions: 1000, notNull })
 * ```
 */
export function sparsevec<const TConfig extends SparsevecConfig>(
  config: TConfig = {} as TConfig,
) {
  return new SparsevecColumn(config);
}
