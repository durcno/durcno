import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type TextValType = string;

type TextConfig = ColumnConfig;

/** PostgreSQL `text` column. */
export class TextColumn<TConfig extends TextConfig> extends Column<
  TConfig,
  TextValType,
  "text"
> {
  static readonly id = "Column.Text";

  get sqlTypeScalar() {
    return "text";
  }

  get sqlCastScalar() {
    return null;
  }

  get zodTypeScaler() {
    return z.string();
  }

  toDriverScalar(value: TextValType) {
    return value;
  }

  toSQLScalar(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
  }

  fromDriverScalar(value: string): TextValType | null {
    return value;
  }
}

/** Creates a `text` column. PostgreSQL variable-length string with no length limit, maps to `string`. */
export function text<TConfig extends TextConfig>(
  config: TConfig,
): TextColumn<TConfig> {
  return new TextColumn(config);
}
