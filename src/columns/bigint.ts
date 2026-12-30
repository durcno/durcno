import type * as zod from "zod";
import { Column, type ColumnConfig, type ModeConfig } from "./common";

export type BigintMode = "bigint" | "number" | "string";

const BIGINT_STRING_REGEX = /^-?\d+$/;

function assertSafeInteger(value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(
      `Value ${value} is outside the safe integer range; use bigint or string mode.`,
    );
  }
}

function assertBigintString(value: string): void {
  if (!BIGINT_STRING_REGEX.test(value)) {
    throw new TypeError(`Invalid bigint string value: ${value}`);
  }
}

function bigintToDriver(
  value: bigint | number | string,
  mode: BigintMode,
): string {
  switch (mode) {
    case "number": {
      const number = value as number;
      assertSafeInteger(number);
      return number.toString();
    }
    case "string": {
      if (typeof value !== "string") {
        throw new TypeError(`Invalid bigint string value: ${value}`);
      }
      assertBigintString(value);
      return value;
    }
    default:
      return (value as bigint).toString();
  }
}

function bigintFromDriver(
  value: bigint | number | string,
  mode: BigintMode,
): bigint | number | string {
  const big = BigInt(value);
  switch (mode) {
    case "number": {
      const number = Number(big);
      assertSafeInteger(number);
      return number;
    }
    case "string":
      return big.toString();
    default:
      return big;
  }
}

function bigintZodType(z: typeof zod, mode: BigintMode): zod.ZodType {
  switch (mode) {
    case "number":
      return z.number().int().safe();
    case "string":
      return z.string().regex(BIGINT_STRING_REGEX);
    default:
      return z.coerce.bigint();
  }
}

export type BigintConfig = ColumnConfig & ModeConfig<BigintMode>;

export type BigintModeValue<TConfig extends BigintConfig> = TConfig extends {
  mode: "number";
}
  ? number
  : TConfig extends { mode: "string" }
    ? string
    : bigint;

export type BigintModeZod<TConfig extends BigintConfig> = TConfig extends {
  mode: "number";
}
  ? zod.ZodNumber
  : TConfig extends { mode: "string" }
    ? zod.ZodString
    : ReturnType<typeof zod.coerce.bigint>;

/** Shared implementation for `bigint` and `bigserial` mode handling. */
export abstract class BaseBigintColumn<
  TConfig extends BigintConfig,
> extends Column<TConfig, BigintModeValue<TConfig>, "numeric"> {
  readonly #mode: BigintMode;

  constructor(config: TConfig) {
    super(config);
    this.#mode = config.mode ?? "bigint";
  }

  get sqlCastScalar() {
    return null;
  }

  zodTypeScalar(z: typeof zod): BigintModeZod<TConfig> {
    return bigintZodType(z, this.#mode) as BigintModeZod<TConfig>;
  }

  toDriverScalar(value: BigintModeValue<TConfig>) {
    return bigintToDriver(value, this.#mode);
  }

  toSQLScalar(value: BigintModeValue<TConfig>): string {
    return bigintToDriver(value, this.#mode);
  }

  fromDriverScalar(
    value: bigint | string | number,
  ): BigintModeValue<TConfig> | null {
    return bigintFromDriver(value, this.#mode) as BigintModeValue<TConfig>;
  }
}

/** PostgreSQL `bigint` column. Maps to `bigint`, or `number`/`string` by mode. */
export class BigintColumn<
  TConfig extends BigintConfig,
> extends BaseBigintColumn<TConfig> {
  get sqlTypeScalar() {
    return "bigint";
  }
}

/**
 * Creates a `bigint` column. Maps to `bigint` by default; `mode` selects
 * `number` or `string`.
 *
 * @example
 * ```ts
 * bigint({ mode: "number", notNull })
 * ```
 */
export function bigint<TConfig extends BigintConfig>(
  config: TConfig,
): BigintColumn<TConfig> {
  return new BigintColumn(config);
}
