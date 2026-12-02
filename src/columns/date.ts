import * as z from "zod";
import { toSqlValue } from "../sql";
import { Column, type ColumnConfig, type ModeConfig } from "./common";

export type DateMode = "date" | "string";

const pad2 = (value: number) => value.toString().padStart(2, "0");

function toIsoDate(value: Date | string): string {
  if (typeof value === "string") return value;
  const year = value.getFullYear().toString().padStart(4, "0");
  const month = pad2(value.getMonth() + 1);
  const day = pad2(value.getDate());
  return `${year}-${month}-${day}`;
}

type DateConfig = ColumnConfig & ModeConfig<DateMode>;

type DateValType<TConfig extends DateConfig> = TConfig extends {
  mode: "string";
}
  ? string
  : Date;

type DateZodType<TConfig extends DateConfig> = TConfig extends {
  mode: "string";
}
  ? z.ZodISODate
  : z.ZodDate;

export class DateColumn<TConfig extends DateConfig> extends Column<
  TConfig,
  DateValType<TConfig>,
  "datetime"
> {
  static readonly id = "Column.Date";
  readonly #mode: DateMode;

  constructor(config: TConfig) {
    super(config);
    this.#mode = config.mode ?? "date";
  }

  get sqlTypeScalar() {
    return "date";
  }

  get sqlCastScalar() {
    return "date";
  }

  get zodTypeScaler(): DateZodType<TConfig> {
    return (
      this.#mode === "string" ? z.iso.date() : z.date()
    ) as DateZodType<TConfig>;
  }

  toDriverScalar(value: DateValType<TConfig>) {
    return typeof value === "string"
      ? this.#mode === "string"
        ? value
        : new Date(value).toISOString().slice(0, 10)
      : value.toISOString().slice(0, 10);
  }

  toSQLScalar(value: DateValType<TConfig>): string {
    return typeof value === "string"
      ? this.#mode === "string"
        ? toSqlValue(value)
        : toSqlValue(new Date(value).toISOString().slice(0, 10))
      : toSqlValue(value.toISOString().slice(0, 10));
  }

  fromDriverScalar(value: Date | string): DateValType<TConfig> | null {
    if (this.#mode === "string") {
      return toIsoDate(value) as DateValType<TConfig>;
    }
    // PostgreSQL date columns can return either a Date or string (YYYY-MM-DD).
    // When the driver returns a Date, it's set to midnight in local timezone,
    // which can shift the date when converted to UTC. To ensure consistent
    // UTC dates, we extract the local date components and create a UTC Date.
    if (value instanceof Date) {
      return new Date(
        Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()),
      ) as DateValType<TConfig>;
    }
    // If it's a string (YYYY-MM-DD), parse it as UTC
    return new Date(`${value}T00:00:00Z`) as DateValType<TConfig>;
  }
}

/**
 * Creates a `date` column. PostgreSQL calendar date (no time).
 *
 * Maps to `Date` by default; use `mode: "string"` for `YYYY-MM-DD` strings.
 *
 * @example
 * ```ts
 * date({ notNull })              // maps to Date
 * date({ mode: "string" })       // maps to "YYYY-MM-DD"
 * ```
 */
export function date<TConfig extends DateConfig>(
  config: TConfig,
): DateColumn<TConfig> {
  return new DateColumn(config);
}
