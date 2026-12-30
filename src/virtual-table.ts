import type * as zod from "zod";
import { Column, type ColumnScalarValue } from "./columns/common";
import { isCol } from "./entity";
import { SqlFn } from "./functions";
import type { AnyQuery } from "./query-builders/query";
import type { AnyQueryPromise } from "./query-builders/query-promise";
import type { SelectableItem } from "./query-builders/select";
import { type Sql, toSqlValue } from "./sql";
import {
  type AnyColumn,
  type StdTable,
  Table,
  type TableAnyColumn,
  type TableColumn,
  type UnwrapTableColumn,
} from "./table";
import type { Key } from "./types";

export type AnySelectableSource = SelectableItem<AnyColumn, boolean>;

export type AnySubquery = AnyQueryPromise & {
  toQuery(parentQuery?: AnyQuery): AnyQuery;
  getResolvedColumns(): Record<string, AnySelectableSource>;
};

export type VirtualizedColumn<
  TVirtualName extends string,
  TKey extends Key,
  TColumn extends AnyColumn,
> = TableColumn<
  "",
  TVirtualName,
  TKey,
  VirtualColumn<UnwrapTableColumn<TColumn>>
>;

type VirtualizedValue<
  TVirtualName extends string,
  TKey extends Key,
  TTsType,
  TPgType extends string,
  TNotNull extends boolean = false,
> = TableColumn<
  "",
  TVirtualName,
  TKey,
  VirtualColumn<
    Column<
      TNotNull extends true ? { notNull: true } : Record<never, never>,
      TTsType,
      TPgType
    >
  >
>;

type MapSourcesToColumns<
  TVirtualName extends string,
  TSources extends Record<string, AnySelectableSource>,
> = {
  [K in keyof TSources]: TSources[K] extends TableAnyColumn<infer TCol>
    ? VirtualizedColumn<TVirtualName, K extends Key ? K : never, TCol>
    : TSources[K] extends {
          $: { TsType: infer TTsType; PgType: infer TPgType extends string };
        }
      ? VirtualizedValue<
          TVirtualName,
          K extends Key ? K : never,
          TTsType,
          TPgType,
          null extends TTsType ? false : true
        >
      : TSources[K] extends Sql<infer TTsType>
        ? VirtualizedValue<
            TVirtualName,
            K extends Key ? K : never,
            TTsType,
            "unknown",
            null extends TTsType ? false : true
          >
        : TSources[K] extends null
          ? VirtualizedValue<
              TVirtualName,
              K extends Key ? K : never,
              null,
              "unknown",
              false
            >
          : TSources[K] extends string
            ? VirtualizedValue<
                TVirtualName,
                K extends Key ? K : never,
                string,
                "text",
                true
              >
            : TSources[K] extends number
              ? VirtualizedValue<
                  TVirtualName,
                  K extends Key ? K : never,
                  number,
                  "numeric",
                  true
                >
              : TSources[K] extends bigint
                ? VirtualizedValue<
                    TVirtualName,
                    K extends Key ? K : never,
                    bigint,
                    "numeric",
                    true
                  >
                : TSources[K] extends boolean
                  ? VirtualizedValue<
                      TVirtualName,
                      K extends Key ? K : never,
                      boolean,
                      "boolean",
                      true
                    >
                  : VirtualizedValue<
                      TVirtualName,
                      K extends Key ? K : never,
                      unknown,
                      "unknown"
                    >;
};

export type InferQueryColumns<
  TVirtualName extends string,
  TQuery,
> = TQuery extends {
  getResolvedColumns(): infer TColumns extends Record<
    string,
    AnySelectableSource
  >;
}
  ? MapSourcesToColumns<TVirtualName, TColumns>
  : never;

/**
 * Resolves the driver-value converter of a virtual column's source once, so
 * `_fromDriverScalar` does not re-dispatch on the source kind for every value.
 */
function buildSourceFromDriver(
  source: AnySelectableSource,
): (value: unknown) => unknown {
  if (isCol(source)) return (value) => source._fromDriverScalar(value);
  if (source instanceof SqlFn) return (value) => source.fromDriverValue(value);
  if (typeof source === "number") return (value) => Number(value);
  if (typeof source === "bigint")
    return (value) => BigInt(value as string | number);
  if (typeof source === "boolean")
    return (value) => value === true || value === "t" || value === "true";
  return (value) => value;
}

export class VirtualColumn<TColumn extends AnyColumn> extends Column<
  TColumn["config"],
  ColumnScalarValue<TColumn>,
  TColumn["$"]["PgType"]
> {
  readonly #source: AnySelectableSource;
  readonly #fromDriver: (value: unknown) => unknown;

  constructor(source: AnySelectableSource, config?: TColumn["config"]) {
    super(
      config ?? ((isCol(source) ? source.config : {}) as TColumn["config"]),
    );
    this.#source = source;
    this.#fromDriver = buildSourceFromDriver(source);
  }

  override get nameSql(): string {
    return this.name ?? "";
  }

  get sqlTypeScalar() {
    if (isCol(this.#source)) {
      return this.#source.sqlTypeScalar;
    }
    if (this.#source instanceof SqlFn) {
      return this.#source.$.PgType;
    }
    if (typeof this.#source === "number") return "numeric";
    if (typeof this.#source === "string") return "text";
    if (typeof this.#source === "boolean") return "boolean";
    if (typeof this.#source === "bigint") return "bigint";
    return "unknown";
  }

  get sqlCastScalar() {
    if (isCol(this.#source)) {
      return this.#source.sqlCastScalar;
    }
    return null;
  }

  zodTypeScalar(z: typeof zod): zod.ZodType<ColumnScalarValue<TColumn>> {
    if (isCol(this.#source)) {
      return this.#source._zodTypeScalar(z) as zod.ZodType<
        ColumnScalarValue<TColumn>
      >;
    }
    return z.any();
  }

  toDriverScalar(value: ColumnScalarValue<TColumn>) {
    if (isCol(this.#source)) {
      return this.#source._toDriverScalar(value);
    }
    if (this.#source instanceof SqlFn) {
      return this.#source.toDriverValue(value) as string | number | null;
    }
    return value as unknown as string | number | null;
  }

  toSQLScalar(value: ColumnScalarValue<TColumn>): string {
    if (isCol(this.#source)) {
      return this.#source._toSQLScalar(value);
    }
    if (this.#source instanceof SqlFn) {
      return this.#source.toSQLValue(value);
    }
    return toSqlValue(value);
  }

  fromDriverScalar(value: unknown): ColumnScalarValue<TColumn> | null {
    return this.#fromDriver(value) as ColumnScalarValue<TColumn> | null;
  }

  /** @internal */
  clone(): VirtualColumn<TColumn> {
    const cloned = new VirtualColumn<TColumn>(this.#source, this.config);
    if (this.name) cloned._.setName(this.name);
    if (this.table) cloned._.setTable(this.table as unknown as StdTable);
    this._copyCustomModeTo(cloned);
    return cloned;
  }

  /**
   * Creates a nullable clone — strips `notNull` and `primaryKey` from the config
   * while preserving the underlying selectable source.
   * @internal
   */
  cloneAsNullable(): Column<
    Omit<TColumn["config"], "notNull" | "primaryKey">,
    ColumnScalarValue<TColumn>,
    TColumn["$"]["PgType"]
  > {
    const {
      notNull: _nn,
      primaryKey: _pk,
      ...rest
    } = this.config as Record<string, unknown>;
    const cloned = new VirtualColumn<TColumn>(
      this.#source,
      rest as TColumn["config"],
    );
    if (this.name) cloned._.setName(this.name);
    if (this.table) cloned._.setTable(this.table as unknown as StdTable);
    this._copyCustomModeTo(cloned);
    return cloned as unknown as Column<
      Omit<TColumn["config"], "notNull" | "primaryKey">,
      ColumnScalarValue<TColumn>,
      TColumn["$"]["PgType"]
    >;
  }
}

function createVirtualColumns(
  sources: Record<string, AnySelectableSource>,
): Record<string, AnyColumn> {
  return Object.fromEntries(
    Object.entries(sources).map(([name, source]) => [
      name,
      new VirtualColumn(source),
    ]),
  ) as Record<string, AnyColumn>;
}

export class VirtualTable<
  TName extends string,
  TColumns extends Record<string, AnyColumn>,
> extends Table<"", TName, TColumns> {
  declare readonly $isVirtual: true;

  readonly query: AnySubquery;

  constructor(
    name: TName,
    columns: Record<string, AnySelectableSource>,
    query: AnySubquery,
  ) {
    super("", name, createVirtualColumns(columns) as TColumns, {});
    this.query = query;
  }
}

// biome-ignore lint/suspicious/noExplicitAny: <>
export type AnyVirtualTable = VirtualTable<any, any>;

export function bindVirtualTableColumns<TVTable extends AnyVirtualTable>(
  vt: TVTable,
) {
  for (const colName in vt._.columns) {
    Object.defineProperty(vt, colName, {
      get() {
        return vt._.columns[colName];
      },
    });
  }
  return vt as TVTable & TVTable["_"]["columns"];
}
