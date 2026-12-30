import type * as zod from "zod";
import { Column, type ColumnConfig } from "./common";

type BooleanValType = boolean;

type BooleanConfig = ColumnConfig;

/** PostgreSQL `boolean` column. */
export class BooleanColumn<TConfig extends BooleanConfig> extends Column<
  TConfig,
  BooleanValType,
  "boolean"
> {
  get sqlTypeScalar() {
    return "boolean";
  }

  get sqlCastScalar() {
    return "boolean";
  }
  zodTypeScalar(z: typeof zod) {
    return z.boolean();
  }

  toDriverScalar(value: BooleanValType) {
    return `${value ? "'t'" : "'f'"}`;
  }

  toSQLScalar(value: boolean): string {
    return `${value ? "'t'" : "'f'"}`;
  }

  fromDriverScalar(value: boolean): BooleanValType | null {
    return value;
  }
}

/** Creates a `boolean` column. PostgreSQL true/false type, maps to `boolean`. */
export function boolean<TConfig extends BooleanConfig>(
  config: TConfig,
): BooleanColumn<TConfig> {
  return new BooleanColumn(config);
}
