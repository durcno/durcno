import * as z from "zod";
import { Column, type ColumnConfig } from "../common";
import { assertFiniteVector } from "./validate";

export type VectorConfig = ColumnConfig & {
  /** Fixed vector dimension length. */
  dimensions?: number;
};

/** PostgreSQL pgvector `vector` column. Requires the pgvector extension. */
export class VectorColumn<TConfig extends VectorConfig> extends Column<
  TConfig,
  number[],
  "numeric"
> {
  static readonly id = "Column.Vector";
  readonly #dimensions: TConfig["dimensions"];

  constructor(config: TConfig) {
    super(config);
    this.#dimensions = config.dimensions;
  }

  get sqlTypeScalar(): string {
    return this.#dimensions ? `vector(${this.#dimensions})` : "vector";
  }

  get sqlCastScalar(): string {
    return this.sqlTypeScalar;
  }

  get zodTypeScaler() {
    if (this.#dimensions === undefined) return z.array(z.number());
    return z.array(z.number()).length(this.#dimensions);
  }

  toDriverScalar(value: number[]) {
    assertFiniteVector(value);
    return `[${value.join(",")}]`;
  }

  toSQLScalar(value: number[]): string {
    assertFiniteVector(value);
    return `'[${value.join(",")}]'`;
  }

  fromDriverScalar(value: unknown): number[] | null {
    if (Array.isArray(value)) return value as number[];
    if (typeof value === "string") {
      try {
        return JSON.parse(value) as number[];
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Creates a `vector` column. Dense vector, maps to `number[]`.
 *
 * @example
 * ```ts
 * vector({ dimensions: 1536, notNull })
 * ```
 */
export function vector<const TConfig extends VectorConfig>(
  config: TConfig = {} as TConfig,
) {
  return new VectorColumn(config);
}
