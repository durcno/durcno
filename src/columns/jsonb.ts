import { BaseJsonColumn, type JsonConfig } from "./json";

/**
 * PostgreSQL `jsonb` column. Stores JSON in binary form for indexing and fast
 * queries; use `json` when exact text formatting must be preserved.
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
 * Creates a `jsonb` column. Maps to `unknown` by default; narrow it with
 * `$type<T>()` or use `mode: "string"` for raw JSON text.
 *
 * @example
 * ```ts
 * jsonb({}).$type<{ theme: "light" | "dark" }>()
 * ```
 */
export function jsonb<TConfig extends JsonConfig>(
  config: TConfig,
): JsonbColumn<TConfig> {
  return new JsonbColumn(config);
}
