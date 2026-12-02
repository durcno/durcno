import { BaseTimestampColumn, type TimestampBaseConfig } from "./timestamp";

type TimestamptzConfig = TimestampBaseConfig;

/** PostgreSQL `timestamp with time zone` column. */
export class TimestamptzColumn<
  TConfig extends TimestamptzConfig,
> extends BaseTimestampColumn<TConfig> {
  static readonly id = "Column.Timestamptz";

  protected get isZoned() {
    return true;
  }

  get sqlTypeScalar() {
    const precision = this.precision !== undefined ? `(${this.precision})` : "";
    return `timestamptz${precision}`;
  }
}

/**
 * Creates a `timestamptz` (timestamp with time zone) column.
 *
 * Maps to `Date` by default; use `mode: "string"` to work with ISO 8601
 * strings instead.
 *
 * @example
 * ```ts
 * timestamptz({ precision: 3, notNull }) // timestamptz(3) NOT NULL
 * timestamptz({ mode: "string", notNull }) // maps to string
 * ```
 *
 * @param config.precision - Fractional seconds precision (0–6)
 */
export function timestamptz<TConfig extends TimestamptzConfig>(
  config: TConfig,
): TimestamptzColumn<TConfig> {
  return new TimestamptzColumn(config);
}
