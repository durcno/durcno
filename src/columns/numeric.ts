import type * as zod from "zod";
import { Column, type ColumnConfig, type ModeConfig } from "./common";

export type NumericMode = "string" | "number" | "bigint";

const NUMERIC_LITERAL_REGEX = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function isNumericLiteral(value: string): boolean {
  return NUMERIC_LITERAL_REGEX.test(value);
}

function numericToDriver(
  value: string | number | bigint,
  mode: NumericMode,
): string {
  let text: string;
  switch (mode) {
    case "number": {
      const number = value as number;
      if (!Number.isFinite(number)) {
        throw new RangeError(`Invalid numeric value: ${number}`);
      }
      text = String(number);
      break;
    }
    case "bigint":
      text = (value as bigint).toString();
      break;
    default:
      if (typeof value !== "string") {
        throw new TypeError(`Invalid numeric value: ${value}`);
      }
      text = value;
  }

  if (!isNumericLiteral(text)) {
    throw new Error(`Invalid numeric value: ${text}`);
  }
  return text;
}

function numericFromDriver(
  value: string,
  mode: NumericMode,
): string | number | bigint {
  if (mode === "number") {
    const number = Number(value);
    if (!Number.isFinite(number)) {
      throw new RangeError(`Invalid numeric value: ${value}`);
    }
    return number;
  }
  if (mode === "bigint") return BigInt(value);
  return value;
}

function numericZodType(z: typeof zod, mode: NumericMode): zod.ZodType {
  switch (mode) {
    case "number":
      return z.number();
    case "bigint":
      return z.bigint();
    default:
      return z.string().refine(isNumericLiteral, {
        message: "Invalid numeric value",
      });
  }
}

type NumericConfig = ColumnConfig & {
  /**
   * The total number of significant digits (1-1000).
   * If omitted, values of any precision can be stored.
   */
  precision?: number;
  /**
   * The number of digits after the decimal point.
   * If omitted, defaults to 0 when precision is specified.
   */
  scale?: number;
} & ModeConfig<NumericMode>;

type NumericValType<TConfig extends NumericConfig> = TConfig extends {
  mode: "number";
}
  ? number
  : TConfig extends { mode: "bigint" }
    ? bigint
    : string;

type NumericZodType<TConfig extends NumericConfig> = TConfig extends {
  mode: "number";
}
  ? zod.ZodNumber
  : TConfig extends { mode: "bigint" }
    ? zod.ZodBigInt
    : zod.ZodString;

/** PostgreSQL `numeric` column. Maps to `string`, or `number`/`bigint` by mode. */
export class NumericColumn<TConfig extends NumericConfig> extends Column<
  TConfig,
  NumericValType<TConfig>,
  "numeric"
> {
  readonly #precision?: number;
  readonly #scale?: number;
  readonly #mode: NumericMode;

  constructor(config: TConfig) {
    super(config);
    this.#precision = config.precision;
    this.#scale = config.scale;
    this.#mode = config.mode ?? "string";
  }

  get sqlTypeScalar() {
    if (this.#precision !== undefined) {
      if (this.#scale !== undefined) {
        return `numeric(${this.#precision},${this.#scale})`;
      }
      return `numeric(${this.#precision})`;
    }
    return "numeric";
  }

  get sqlCastScalar() {
    return this.sqlTypeScalar;
  }

  zodTypeScalar(z: typeof zod): NumericZodType<TConfig> {
    return numericZodType(z, this.#mode) as NumericZodType<TConfig>;
  }

  toDriverScalar(value: NumericValType<TConfig>) {
    return numericToDriver(value, this.#mode);
  }

  toSQLScalar(value: NumericValType<TConfig>): string {
    return numericToDriver(value, this.#mode);
  }

  fromDriverScalar(
    value: string | number | bigint,
  ): NumericValType<TConfig> | null {
    return numericFromDriver(
      typeof value === "string" ? value : String(value),
      this.#mode,
    ) as NumericValType<TConfig>;
  }
}

/**
 * Creates a `numeric` column. Arbitrary-precision number, mapped to `string`
 * by default to avoid floating-point loss.
 *
 * @example
 * ```ts
 * numeric({ precision: 10, scale: 2, mode: "number", notNull })
 * ```
 */
export function numeric<TConfig extends NumericConfig>(
  config: TConfig,
): NumericColumn<TConfig> {
  return new NumericColumn(config);
}
