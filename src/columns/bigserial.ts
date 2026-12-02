import { BaseBigintColumn, type BigintConfig } from "./bigint";
import type { GeneratedByDefault } from "./common";

type BigserialConfig = Pick<BigintConfig, "primaryKey" | "unique" | "mode">;

type BigserialInternalConfig<TConfig extends BigserialConfig> = TConfig & {
  // Force notNull: true to make ValTypeSelect = bigint (not nullable)
  notNull: true;
};

/** PostgreSQL `bigserial` column. Auto-incrementing 64-bit integer, implicitly `NOT NULL`. */
export class BigserialColumn<
  TConfig extends BigserialConfig,
> extends BaseBigintColumn<BigserialInternalConfig<TConfig>> {
  static readonly id = "Column.Bigserial";

  constructor(config: TConfig) {
    // Pass config with internal type forcing
    super(config as BigserialInternalConfig<TConfig>);
  }

  get sqlTypeScalar() {
    return "bigserial";
  }
}

/** Creates a `bigserial` column. Auto-incrementing 64-bit integer, implicitly `NOT NULL`. */
export function bigserial<TConfig extends BigserialConfig>(config: TConfig) {
  return new BigserialColumn(config) as GeneratedByDefault<
    BigserialColumn<TConfig>
  >;
}
