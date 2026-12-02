import * as z from "zod";
import { toSqlValue } from "../sql";
import { Column, type ColumnConfig, type ModeConfig } from "./common";

export type TimestampMode = "date" | "string";

const pad2 = (value: number) => value.toString().padStart(2, "0");

function toIsoTimestamp(value: Date | string): string {
  return typeof value === "string" ? value : value.toISOString();
}

function toWallClockString(value: Date | string): string {
  if (typeof value === "string") return value;
  const year = value.getFullYear().toString().padStart(4, "0");
  const month = pad2(value.getMonth() + 1);
  const day = pad2(value.getDate());
  const hours = pad2(value.getHours());
  const minutes = pad2(value.getMinutes());
  const seconds = pad2(value.getSeconds());
  const millis = value.getMilliseconds().toString().padStart(3, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}.${millis}`;
}

export type TimestampBaseConfig = ColumnConfig & {
  /**
   * Fractional seconds precision (0-6).
   * When specified, uses `timestamp(precision)` syntax.
   */
  precision?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
} & ModeConfig<TimestampMode>;

export type TimestampConfig = TimestampBaseConfig & {
  /**
   * Include timezone information in the timestamp.
   * When true, uses `timestamp with time zone`.
   * When false, uses `timestamp`.
   * @default false
   */
  withTimezone?: boolean;
};

type TimestampModeValue<TConfig extends TimestampBaseConfig> = TConfig extends {
  mode: "string";
}
  ? string
  : Date;

type TimestampModeZod<TConfig extends TimestampBaseConfig> = TConfig extends {
  mode: "string";
}
  ? z.ZodISODateTime
  : z.ZodDate;

/** Shared implementation for timestamp family mode handling. */
export abstract class BaseTimestampColumn<
  TConfig extends TimestampBaseConfig,
> extends Column<TConfig, TimestampModeValue<TConfig>, "datetime"> {
  readonly #mode: TimestampMode;
  readonly #precision: number | undefined;

  constructor(config: TConfig) {
    super(config);
    this.#mode = config.mode ?? "date";
    this.#precision = config.precision;
  }

  protected get precision() {
    return this.#precision;
  }

  protected abstract get isZoned(): boolean;

  get sqlCastScalar() {
    return this.sqlTypeScalar;
  }

  get zodTypeScaler(): TimestampModeZod<TConfig> {
    if (this.#mode !== "string") {
      return z.date() as TimestampModeZod<TConfig>;
    }
    return (
      this.isZoned
        ? z.iso.datetime({ offset: true })
        : z.iso.datetime({ local: true })
    ) as TimestampModeZod<TConfig>;
  }

  toDriverScalar(value: TimestampModeValue<TConfig>) {
    if (this.#mode === "string") {
      return typeof value === "string" ? value : value.toISOString();
    }
    return typeof value === "string"
      ? new Date(value).toISOString()
      : value.toISOString();
  }

  toSQLScalar(value: TimestampModeValue<TConfig>): string {
    if (this.#mode === "string") {
      return typeof value === "string"
        ? toSqlValue(value)
        : toSqlValue(value.toISOString());
    }
    return toSqlValue(
      typeof value === "string"
        ? new Date(value).toISOString()
        : value.toISOString(),
    );
  }

  fromDriverScalar(value: Date | string): TimestampModeValue<TConfig> | null {
    if (this.#mode === "string") {
      return (
        this.isZoned ? toIsoTimestamp(value) : toWallClockString(value)
      ) as TimestampModeValue<TConfig>;
    }
    // A JSON document carries the timestamp as its ISO text.
    if (typeof value === "string") {
      return new Date(value) as TimestampModeValue<TConfig>;
    }
    return value as TimestampModeValue<TConfig>;
  }
}

export class TimestampColumn<
  TConfig extends TimestampConfig,
> extends BaseTimestampColumn<TConfig> {
  static readonly id = "Column.Timestamp";
  readonly #withTimezone: boolean;

  constructor(config: TConfig) {
    super(config);
    this.#withTimezone = config.withTimezone ?? false;
  }

  protected get isZoned() {
    return this.#withTimezone;
  }

  get sqlTypeScalar() {
    const precision = this.precision !== undefined ? `(${this.precision})` : "";
    const tz = this.#withTimezone ? " with time zone" : "";
    return `timestamp${precision}${tz}`;
  }
}

/**
 * Creates a `timestamp` column. Date and time.
 *
 * Maps to `Date` by default; use `mode: "string"` to work with wall-clock
 * strings instead.
 *
 * @example
 * ```ts
 * timestamp({ precision: 3, notNull }) // timestamp(3) NOT NULL
 * timestamp({ withTimezone: true, notNull }) // timestamp with time zone NOT NULL
 * timestamp({ mode: "string", notNull }) // maps to string
 * ```
 *
 * @param config.withTimezone - Include timezone info (default: `false`)
 * @param config.precision - Fractional seconds precision (0–6)
 */
export function timestamp<TConfig extends TimestampConfig>(
  config: TConfig,
): TimestampColumn<TConfig> {
  return new TimestampColumn(config);
}
