import * as z from "zod";
import { toSqlValue } from "../sql";
import { Column, type ColumnConfig, type ModeConfig } from "./common";

export type JsonMode = "json" | "string";

function isJsonText(value: string): boolean {
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}

function jsonZodType(mode: JsonMode): z.ZodType {
  if (mode === "string") {
    return z.string().refine(isJsonText, {
      message: "Invalid JSON text",
    });
  }
  return z.unknown();
}

function jsonTextToDriver(value: unknown): string {
  if (typeof value !== "string") {
    throw new TypeError("JSON string mode expects a string value");
  }
  return value;
}

function jsonTextFromDriver(value: unknown): string {
  if (typeof value === "string") return value;
  return JSON.stringify(value) ?? "null";
}

export type JsonConfig = ColumnConfig & ModeConfig<JsonMode>;

type JsonModeValue<TConfig extends JsonConfig> = TConfig extends {
  mode: "string";
}
  ? string
  : unknown;

type JsonModeZod<TConfig extends JsonConfig> = TConfig extends {
  mode: "string";
}
  ? z.ZodString
  : z.ZodUnknown;

/** Shared implementation for JSON family mode handling. */
export abstract class BaseJsonColumn<TConfig extends JsonConfig> extends Column<
  TConfig,
  JsonModeValue<TConfig>,
  "json"
> {
  readonly #mode: JsonMode;

  constructor(config: TConfig) {
    super(config);
    this.#mode = config.mode ?? "json";
  }

  get sqlCastScalar() {
    return this.sqlTypeScalar;
  }

  get zodTypeScaler(): JsonModeZod<TConfig> {
    return jsonZodType(this.#mode) as JsonModeZod<TConfig>;
  }

  toDriverScalar(value: JsonModeValue<TConfig>): string | null {
    return this.#mode === "string"
      ? jsonTextToDriver(value)
      : JSON.stringify(value);
  }

  toSQLScalar(value: JsonModeValue<TConfig>): string {
    if (this.#mode === "string") {
      return `${toSqlValue(jsonTextToDriver(value))}::${this.sqlCastScalar}`;
    }
    return `${toSqlValue(JSON.stringify(value))}::${this.sqlCastScalar}`;
  }

  fromDriverScalar(value: unknown): JsonModeValue<TConfig> | null {
    if (this.#mode === "string") {
      return jsonTextFromDriver(value) as JsonModeValue<TConfig>;
    }
    // PostgreSQL drivers typically parse JSON automatically
    // but some return it as a string
    if (typeof value === "string") {
      try {
        return JSON.parse(value) as JsonModeValue<TConfig>;
      } catch {
        // If parsing fails, return as-is (shouldn't happen with valid JSON)
        return value as JsonModeValue<TConfig>;
      }
    }
    return value as JsonModeValue<TConfig>;
  }
}

/**
 * PostgreSQL JSON column type.
 * Stores JSON data in text format, preserving exact input formatting.
 *
 * Key differences from JSONB:
 * - Preserves whitespace and key ordering
 * - No indexing support for JSON path queries
 * - Slightly faster to insert (no parsing overhead)
 * - Slower to query (must be reparsed on each access)
 *
 * Use `$type<T>()` to specify a TypeScript type for the column value, or
 * `mode: "string"` to work with raw JSON text.
 *
 * @example
 * ```ts
 * const table = table('users', {
 *   metadata: json({}),
 *   raw: json({ mode: "string" }),
 * });
 *
 * interface UserSettings {
 *   theme: 'light' | 'dark';
 *   notifications: boolean;
 * }
 * const typed = table('users', {
 *   settings: json({}).$type<UserSettings>(),
 * });
 * ```
 */
export class JsonColumn<
  TConfig extends JsonConfig,
> extends BaseJsonColumn<TConfig> {
  static readonly id = "Column.Json";

  get sqlTypeScalar() {
    return "json";
  }
}

/**
 * Creates a `json` column. Stores JSON as text, preserving formatting.
 *
 * Maps to `unknown` by default (use `$type<T>()` to narrow). Use
 * `mode: "string"` to work with raw JSON text.
 */
export function json<TConfig extends JsonConfig>(
  config: TConfig,
): JsonColumn<TConfig> {
  return new JsonColumn(config);
}
