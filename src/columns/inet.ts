import * as z from "zod";
import { Column, type ColumnConfig } from "./common";

type InetValType = string;

type InetConfig = ColumnConfig;

/** PostgreSQL `inet` column for IPv4/IPv6 hosts. */
export class InetColumn<TConfig extends InetConfig> extends Column<
  TConfig,
  InetValType,
  "text"
> {
  static readonly id = "Column.Inet";

  get sqlTypeScalar() {
    return "inet";
  }

  get sqlCastScalar() {
    return "inet";
  }

  get zodTypeScaler() {
    return z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()]);
  }

  toDriverScalar(value: InetValType) {
    return value;
  }

  toSQLScalar(value: InetValType): string {
    return `'${value.replace(/'/g, "''")}'`;
  }

  fromDriverScalar(value: string): InetValType | null {
    return value;
  }
}

/** Creates an `inet` column. PostgreSQL IPv4/IPv6 host address type, maps to `string`. */
export function inet<TConfig extends InetConfig>(
  config: TConfig,
): InetColumn<TConfig> {
  return new InetColumn(config);
}
