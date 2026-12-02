import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type XmlValType = string;

type XmlConfig = ColumnConfig;

/** PostgreSQL `xml` column. */
export class XmlColumn<TConfig extends XmlConfig> extends Column<
  TConfig,
  XmlValType,
  "xml"
> {
  static readonly id = "Column.Xml";

  get sqlTypeScalar() {
    return "xml";
  }

  get sqlCastScalar() {
    return "xml";
  }

  get zodTypeScaler() {
    return z.string();
  }

  toDriverScalar(value: XmlValType) {
    return value;
  }

  toSQLScalar(value: XmlValType): string {
    return `'${value.replace(/'/g, "''")}'`;
  }

  fromDriverScalar(value: string): XmlValType | null {
    return value;
  }
}

/** Creates an `xml` column. PostgreSQL XML value with server-side well-formedness checks, maps to `string`. */
export function xml<TConfig extends XmlConfig>(
  config: TConfig,
): XmlColumn<TConfig> {
  return new XmlColumn(config);
}
