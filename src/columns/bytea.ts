import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type ByteaValType = Buffer;

type ByteaConfig = ColumnConfig;

/** PostgreSQL `bytea` column. Maps to `Buffer`. */
export class ByteaColumn<TConfig extends ByteaConfig> extends Column<
  TConfig,
  ByteaValType,
  "bytea"
> {
  static readonly id = "Column.Bytea";

  get sqlTypeScalar() {
    return "bytea";
  }

  get sqlCastScalar() {
    return "bytea";
  }

  get zodTypeScaler() {
    return z.instanceof(Buffer);
  }

  toDriverScalar(value: ByteaValType): string | null {
    // Convert Buffer to hex string format
    return `\\x${value.toString("hex")}`;
  }

  toSQLScalar(value: ByteaValType): string {
    // Convert Buffer to PostgreSQL hex format: E'\\x...'
    return `'\\x${value.toString("hex")}'`;
  }

  fromDriverScalar(value: Buffer | string): ByteaValType | null {
    if (typeof value === "string") {
      return value.startsWith("\\x")
        ? Buffer.from(value.slice(2), "hex")
        : Buffer.from(value, "binary");
    }
    return value;
  }
}

/** Creates a `bytea` column. PostgreSQL binary data type, maps to `Buffer`. */
export function bytea<TConfig extends ByteaConfig>(
  config: TConfig,
): ByteaColumn<TConfig> {
  return new ByteaColumn(config);
}
