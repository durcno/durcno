import type * as zod from "zod";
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

function jsonZodType(z: typeof zod, mode: JsonMode): zod.ZodType {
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
  ? zod.ZodString
  : zod.ZodUnknown;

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

  zodTypeScalar(z: typeof zod): JsonModeZod<TConfig> {
    return jsonZodType(z, this.#mode) as JsonModeZod<TConfig>;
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
 * PostgreSQL `json` column. Stores JSON as text, preserving formatting; use
 * `jsonb` for indexing and faster queries.
 */
export class JsonColumn<
  TConfig extends JsonConfig,
> extends BaseJsonColumn<TConfig> {
  get sqlTypeScalar() {
    return "json";
  }
}

/**
 * Creates a `json` column. Maps to `unknown` by default; narrow it with
 * `$type<T>()` or use `mode: "string"` for raw JSON text.
 *
 * @example
 * ```ts
 * json({}).$type<{ theme: "light" | "dark" }>()
 * ```
 */
export function json<TConfig extends JsonConfig>(
  config: TConfig,
): JsonColumn<TConfig> {
  return new JsonColumn(config);
}
