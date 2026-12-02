import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type BooleanValType = boolean;

type BooleanConfig = ColumnConfig;

/** PostgreSQL `boolean` column. */
export class BooleanColumn<TConfig extends BooleanConfig> extends Column<
  TConfig,
  BooleanValType,
  "boolean"
> {
  static readonly id = "Column.Boolean";

  get sqlTypeScalar() {
    return "boolean";
  }

  get sqlCastScalar() {
    return "boolean";
  }
  get zodTypeScaler() {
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
