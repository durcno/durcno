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
 * Creates a `timestamptz` column. Maps to `Date` by default, or an ISO 8601
 * string with `mode: "string"`.
 *
 * @example
 * ```ts
 * timestamptz({ precision: 3, notNull })
 * ```
 */
export function timestamptz<TConfig extends TimestamptzConfig>(
  config: TConfig,
): TimestamptzColumn<TConfig> {
  return new TimestamptzColumn(config);
}
