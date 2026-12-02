import { BaseJsonColumn, type JsonConfig } from "./json";

/**
 * PostgreSQL JSONB column type.
 * Stores JSON data in a decomposed binary format for efficient processing.
 *
 * Key differences from JSON:
 * - Does not preserve whitespace or key ordering
 * - Supports GIN indexing for fast path queries
 * - Slightly slower to insert (parsing overhead)
 * - Faster to query (no reparsing needed)
 * - Supports containment and existence operators (@>, ?, ?|, ?&)
 *
 * Use `$type<T>()` to specify a TypeScript type for the column value, or
 * `mode: "string"` to work with raw JSON text.
 *
 * @example
 * ```ts
 * // Basic JSONB column
 * const table = table('users', {
 *   metadata: jsonb({}),
 * });
 *
 * // Typed JSONB column
 * interface UserSettings {
 *   theme: 'light' | 'dark';
 *   notifications: boolean;
 * }
 * const table = table('users', {
 *   settings: jsonb({}).$type<UserSettings>(),
 * });
 * ```
 */
export class JsonbColumn<
  TConfig extends JsonConfig,
> extends BaseJsonColumn<TConfig> {
  static readonly id = "Column.Jsonb";

  get sqlTypeScalar() {
    return "jsonb";
  }
}

/**
 * Creates a `jsonb` column. Stores JSON in decomposed binary format for
 * efficient querying.
 *
 * Maps to `unknown` by default (use `$type<T>()` to narrow). Use
 * `mode: "string"` to work with raw JSON text.
 */
export function jsonb<TConfig extends JsonConfig>(
  config: TConfig,
): JsonbColumn<TConfig> {
  return new JsonbColumn(config);
}
