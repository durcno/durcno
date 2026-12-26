import type { QueryExecutor } from "../connectors/common";
import type { AnyCteWithColumns } from "../cte";
import { is, isCol } from "../entity";
import {
  type AnyFilterExpression,
  appendFilterExpression,
  type FilterExpression,
} from "../filters/index";
import { type NonAggregateSqlFn, SqlFn, setOwn } from "../functions/index";
import {
  isSelectQuery,
  type ScalarQueryOf,
  ScalarSubqueryFn,
} from "../functions/subquery";
import { Sql } from "../sql";
import {
  type AnyColumn,
  type AnyTableWithColumns,
  type StdTableWithColumns,
  Table,
  type TableAnyColumn,
  type TableColumn,
} from "../table";
import type { Prettify, RawRow, SelfOrArray, Valueof } from "../types";
import {
  applyAliasedReturningRows,
  buildReturningClause,
  buildWithClause,
  generatedValueSQL,
  mapStarRows,
  type ReturningAliases,
  type ReturningColumns,
  type ReturningFlags,
  type ReturningResult,
  type ReturningRowsCache,
  resolveReturningColumns,
  validateReturning,
} from "./helpers";
import { Arg } from "./prepare";
import { type AnyQuery, Query } from "./query";
import { QueryPromise } from "./query-promise";

/** Internal state for a DO NOTHING or DO UPDATE SET conflict clause. */
type ConflictClause =
  | { action: "nothing"; columns: AnyColumn[] }
  | {
      action: "update";
      columns: AnyColumn[];
      setValues: Record<string, unknown>;
      where?: AnyFilterExpression;
    };

/** Converts a table column into an `EXCLUDED` pseudo-table column reference. */
export type ToExcludeColumn<T extends TableAnyColumn> =
  T extends TableColumn<string, string, infer CName, infer Column>
    ? TableColumn<"", "EXCLUDED", CName, Column>
    : never;

/** Columns in scope for conflict clauses, combining table columns and `EXCLUDED` columns. */
export type ConflictScopeColumns<TTableWC extends AnyTableWithColumns> =
  | TTableWC["_"]["columns"][keyof TTableWC["_"]["columns"]]
  | ToExcludeColumn<TTableWC["_"]["columns"][keyof TTableWC["_"]["columns"]]>;

/**
 * Allowed expression for an individual column in an `ON CONFLICT DO UPDATE SET` payload.
 * Accepts literals, prepared args, compatible columns, scalar SQL functions, or raw SQL.
 */
export type ConflictUpdateableItem<
  TTableWC extends AnyTableWithColumns,
  ColName extends keyof TTableWC["_"]["columns"],
  TPrepare extends boolean = false,
> =
  | Exclude<TTableWC["_"]["columns"][ColName]["ValTypeUpdate"], undefined>
  | (TPrepare extends true
      ? Arg<TTableWC["_"]["columns"][ColName]["ValType"]>
      : never)
  | {
      [K in keyof TTableWC["_"]["columns"]]: TTableWC["_"]["columns"][K]["ValTypeSelect"] extends Exclude<
        TTableWC["_"]["columns"][ColName]["ValTypeUpdate"],
        undefined
      >
        ?
            | TTableWC["_"]["columns"][K]
            | ToExcludeColumn<TTableWC["_"]["columns"][K]>
        : never;
    }[keyof TTableWC["_"]["columns"]]
  | NonAggregateSqlFn<
      ConflictScopeColumns<TTableWC>,
      Exclude<TTableWC["_"]["columns"][ColName]["ValTypeUpdate"], undefined>,
      TPrepare extends true ? boolean : false
    >
  | ScalarQueryOf<
      Exclude<TTableWC["_"]["columns"][ColName]["ValTypeUpdate"], undefined>,
      TPrepare
    >
  | Sql;

/**
 * Column values payload for `ConflictBuilder.doUpdateSet()`.
 * Excludes primary key and generated-always columns.
 */
export type ConflictUpdateValues<
  TTableWC extends AnyTableWithColumns,
  TPrepare extends boolean = false,
> = {
  [ColName in keyof TTableWC["_"]["columns"] as TTableWC["_"]["columns"][ColName]["ValTypeUpdate"] extends never
    ? never
    : ColName]?: ConflictUpdateableItem<TTableWC, ColName, TPrepare>;
};

/**
 * The `INSERT`'s column list, resolved once per table.
 */
const insertColumnsCache = new WeakMap<
  StdTableWithColumns,
  { fields: string[]; list: string }
>();

function insertColumnsOf(table: StdTableWithColumns): {
  fields: string[];
  list: string;
} {
  let cached = insertColumnsCache.get(table);
  if (cached === undefined) {
    const columns = table._.columns;
    const fields = Object.keys(columns);
    const names: string[] = [];
    for (const field of fields) {
      names.push(`"${columns[field].nameSql}"`);
    }
    cached = { fields, list: names.join(", ") };
    insertColumnsCache.set(table, cached);
  }
  return cached;
}

/** Builder returned by `InsertQuery#onConflict()`. */
export class ConflictBuilder<
  TTableWC extends AnyTableWithColumns,
  TPrepare extends boolean,
  TReturning extends
    | { [ColName in keyof TTableWC["_"]["columns"]]?: true }
    | { [ColName in keyof TTableWC["_"]["columns"]]?: false }
    | ReturningAliases<TTableWC["_"]["columns"], TPrepare>
    | "*"
    | undefined,
  THasColumns extends boolean,
> {
  readonly #table: TTableWC;
  readonly #factory: (
    conflict: ConflictClause,
  ) => InsertQuery<TTableWC, TPrepare, TReturning>;
  readonly #columns: AnyColumn[];

  constructor(
    table: TTableWC,
    factory: (
      conflict: ConflictClause,
    ) => InsertQuery<TTableWC, TPrepare, TReturning>,
    columns: AnyColumn[],
  ) {
    this.#table = table;
    this.#factory = factory;
    this.#columns = columns;
  }

  /** Adds `ON CONFLICT DO NOTHING` clause. */
  doNothing(): InsertQuery<TTableWC, TPrepare, TReturning> {
    return this.#factory({ action: "nothing", columns: this.#columns });
  }

  /**
   * Adds `ON CONFLICT DO UPDATE SET` clause to handle conflicts by updating existing rows.
   *
   * @param set Callback returning column-value update pairs, with access to `excluded` columns.
   * @param where Optional filter condition applied to the conflict update target.
   */
  doUpdateSet(
    set: (ctx: {
      excluded: {
        [ColName in keyof TTableWC["_"]["columns"]]: ToExcludeColumn<
          TTableWC["_"]["columns"][ColName]
        >;
      };
    }) => ConflictUpdateValues<TTableWC, TPrepare>,
    where?: (ctx: {
      excluded: {
        [ColName in keyof TTableWC["_"]["columns"]]: ToExcludeColumn<
          TTableWC["_"]["columns"][ColName]
        >;
      };
    }) => FilterExpression<ConflictScopeColumns<TTableWC>, TPrepare>,
  ): THasColumns extends true
    ? InsertQuery<TTableWC, TPrepare, TReturning>
    : never {
    const excluded = this.#buildExcludedTable();
    const setValues = normalizeInsertRow(
      set({ excluded }) as Record<string, unknown>,
    );
    return this.#factory({
      action: "update",
      columns: this.#columns,
      setValues: setValues as Record<string, unknown>,
      where: where ? where({ excluded }) : undefined,
    }) as THasColumns extends true
      ? InsertQuery<TTableWC, TPrepare, TReturning>
      : never;
  }

  /** Builds a `Table` instance for the PostgreSQL `EXCLUDED` pseudo-table. */
  #buildExcludedTable() {
    const clonedColumns: Record<string, AnyColumn> = {};
    for (const [colName, col] of Object.entries(this.#table._.columns)) {
      clonedColumns[colName] = col.clone();
    }
    const excludedTable = new Table("", "EXCLUDED", clonedColumns, {});
    return excludedTable._.columns as unknown as {
      [Col in keyof TTableWC["_"]["columns"]]: ToExcludeColumn<
        TTableWC["_"]["columns"][Col]
      >;
    };
  }
}

/**
 * Allowed expression for an individual column in an `INSERT .values()` payload.
 * Accepts literals, prepared args, column-free scalar SQL functions, or raw SQL.
 */
export type InsertableItem<
  TColumn extends AnyColumn,
  TPrepare extends boolean = false,
> =
  | Exclude<TColumn["ValTypeInsert"], undefined>
  | (TPrepare extends true ? Arg<TColumn["ValType"]> : never)
  | NonAggregateSqlFn<
      never,
      Exclude<TColumn["ValTypeInsert"], undefined>,
      TPrepare extends true ? boolean : false
    >
  | ScalarQueryOf<Exclude<TColumn["ValTypeInsert"], undefined>, TPrepare>
  | Sql;

/**
 * Column values payload for `InsertBuilder.values()`.
 * Excludes generated-always columns; columns with defaults or nullable columns are optional.
 */
export type InsertValues<
  TTableWC extends AnyTableWithColumns,
  TPrepare extends boolean = false,
> = {
  [ColName in keyof TTableWC["_"]["columns"] as TTableWC["_"]["columns"][ColName]["ValTypeInsert"] extends never
    ? never
    : undefined extends TTableWC["_"]["columns"][ColName]["ValTypeInsert"]
      ? never
      : ColName]: InsertableItem<TTableWC["_"]["columns"][ColName], TPrepare>;
} & {
  [ColName in keyof TTableWC["_"]["columns"] as TTableWC["_"]["columns"][ColName]["ValTypeInsert"] extends never
    ? never
    : undefined extends TTableWC["_"]["columns"][ColName]["ValTypeInsert"]
      ? ColName
      : never]?: InsertableItem<TTableWC["_"]["columns"][ColName], TPrepare>;
};

/**
 * Intermediate builder for constructing an `INSERT` statement.
 * Provides `.values()` to specify rows to be inserted.
 */
/** Wraps scalar select queries in an insert row. */
function normalizeInsertRow<T extends Record<string, unknown>>(row: T): T {
  const out = { ...row } as Record<string, unknown>;
  for (const key of Object.keys(out)) {
    const value = out[key];
    if (isSelectQuery(value)) setOwn(out, key, new ScalarSubqueryFn(value));
  }
  return out as T;
}

/** Wraps scalar select queries in one row or an array of rows. */
function normalizeInsertRows<T>(values: T): T {
  if (Array.isArray(values)) {
    return values.map((row) =>
      normalizeInsertRow(row as Record<string, unknown>),
    ) as T;
  }
  return normalizeInsertRow(values as Record<string, unknown>) as T;
}

export class InsertBuilder<
  TTableWC extends AnyTableWithColumns,
  TPrepare extends boolean,
> {
  readonly #table: TTableWC;
  readonly #executor: QueryExecutor;
  readonly #prepare: TPrepare;
  readonly #$ctes: readonly AnyCteWithColumns[] | null;
  constructor(
    table: TTableWC,
    executor: QueryExecutor,
    prepare: TPrepare,
    ctes: readonly AnyCteWithColumns[] | null = null,
  ) {
    this.#table = table;
    this.#executor = executor;
    this.#prepare = prepare;
    this.#$ctes = ctes;
  }

  /**
   * Specifies the row or rows of column values to insert into the table.
   *
   * @param values A single row object or an array of row objects matching table columns.
   * @returns An `InsertQuery` instance to execute or chain further clauses (`returning`, `onConflict`).
   */
  values(values: SelfOrArray<Prettify<InsertValues<TTableWC, TPrepare>>>) {
    return new InsertQuery(
      this.#table,
      normalizeInsertRows(values),
      undefined,
      this.#executor,
      this.#prepare,
      this.#$ctes,
    );
  }
}

/**
 * Executable query representation of an `INSERT` statement.
 * Supports chaining `.returning()` and `.onConflict()` clauses.
 */
export class InsertQuery<
  TTableWC extends AnyTableWithColumns,
  TPrepare extends boolean,
  TReturning extends
    | "*"
    | Partial<Record<keyof TTableWC["_"]["columns"], true>>
    | Partial<Record<keyof TTableWC["_"]["columns"], false>>
    | ReturningAliases<TTableWC["_"]["columns"], TPrepare>
    | undefined,
  TReturn = ReturningResult<TTableWC["_"]["columns"], TReturning>,
> extends QueryPromise<TReturn> {
  readonly #table: TTableWC;
  readonly #values: Record<string, unknown> | Record<string, unknown>[];
  readonly #$returning: TReturning;
  readonly #executor: QueryExecutor;
  readonly #prepare: TPrepare;
  readonly #$ctes: readonly AnyCteWithColumns[] | null;
  readonly #$conflict: ConflictClause | undefined;
  readonly #returningRows: ReturningRowsCache = { plan: null };

  constructor(
    table: TTableWC,
    values: Record<string, unknown> | Record<string, unknown>[],
    returnings: TReturning,
    executor: QueryExecutor,
    prepare: TPrepare,
    ctes: readonly AnyCteWithColumns[] | null = null,
    conflict?: ConflictClause,
  ) {
    super();
    this.#table = table;
    this.#values = values;
    this.#$returning = returnings;
    this.#executor = executor;
    this.#prepare = prepare;
    this.#$ctes = ctes;
    this.#$conflict = conflict;
  }

  /** Return all columns using `RETURNING *`. */
  returning(all: "*"): InsertQuery<TTableWC, TPrepare, "*">;
  /** Return a subset of columns. */
  returning<
    TReturnings extends
      | Partial<Record<keyof TTableWC["_"]["columns"], true>>
      | Partial<Record<keyof TTableWC["_"]["columns"], false>>,
  >(
    returnings: TReturnings & ReturningFlags<TReturnings>,
  ): InsertQuery<TTableWC, TPrepare, TReturnings>;
  /** Return aliased columns or expressions. */
  returning<
    TReturnings extends ReturningAliases<TTableWC["_"]["columns"], TPrepare>,
  >(returnings: TReturnings): InsertQuery<TTableWC, TPrepare, TReturnings>;
  returning<
    TReturnings extends
      | "*"
      | Partial<Record<keyof TTableWC["_"]["columns"], true>>
      | Partial<Record<keyof TTableWC["_"]["columns"], false>>
      | ReturningAliases<TTableWC["_"]["columns"], TPrepare>,
  >(returnings: TReturnings) {
    validateReturning(
      this.#table,
      returnings as "*" | Record<string, unknown> | undefined,
    );
    return new InsertQuery(
      this.#table,
      this.#values,
      returnings,
      this.#executor,
      this.#prepare,
      this.#$ctes,
      this.#$conflict,
    );
  }

  /** Begins an `ON CONFLICT` clause with no target columns. */
  onConflict(): ConflictBuilder<TTableWC, TPrepare, TReturning, false>;
  /** Begins an `ON CONFLICT` clause with target columns. */
  onConflict(
    ...columns: [
      Valueof<TTableWC["_"]["columns"]>,
      ...Valueof<TTableWC["_"]["columns"]>[],
    ]
  ): ConflictBuilder<TTableWC, TPrepare, TReturning, true>;
  onConflict(
    ...columns: Valueof<TTableWC["_"]["columns"]>[]
  ): ConflictBuilder<TTableWC, TPrepare, TReturning, boolean> {
    const table = this.#table;
    // biome-ignore lint/suspicious/noExplicitAny: factory return is narrowed by the caller cast
    const factory = (clause: ConflictClause): any =>
      new InsertQuery(
        table,
        this.#values,
        this.#$returning,
        this.#executor,
        this.#prepare,
        this.#$ctes,
        clause,
      );
    return new ConflictBuilder(table, factory, columns) as ConflictBuilder<
      TTableWC,
      TPrepare,
      TReturning,
      boolean
    >;
  }

  toQuery(parentQuery?: AnyQuery): Query<TReturn> {
    const isRoot = parentQuery === undefined;
    const query: Query<TReturn> = parentQuery
      ? (parentQuery as unknown as Query<TReturn>)
      : new Query<TReturn>("", this.handleRows.bind(this));
    if (isRoot && this.#$ctes?.length) {
      buildWithClause(this.#$ctes, query);
    }
    query.sql += "INSERT INTO ";
    query.sql += this.#table._.fullName;
    const valuesArray = Array.isArray(this.#values)
      ? this.#values
      : [this.#values];
    const prepare = this.#prepare;

    const tableColumns = this.#table._.columns;
    const { fields, list } = insertColumnsOf(
      this.#table as unknown as StdTableWithColumns,
    );
    query.sql += " ( ";
    query.sql += list;
    query.sql += " ) VALUES";

    valuesArray.forEach((row, i) => {
      if (i !== 0) query.sql += ",\n";
      query.sql += " (";
      fields.forEach((fieldName, j) => {
        const value = row[fieldName];
        const column = tableColumns[fieldName];
        if (j !== 0) query.sql += ", ";
        if (value === undefined) {
          if (column.hasInsertFn) {
            query.sql += generatedValueSQL(
              query,
              column,
              () => column.getInsertFnVal,
              prepare,
            );
          } else {
            query.sql += "DEFAULT";
          }
        } else if (value instanceof SqlFn) {
          value.toQuery(query);
        } else if (value instanceof Sql) {
          value.toQuery(query);
        } else if (is(value, Arg)) {
          query.addArg(value, value.cast ?? column.sqlCast ?? null);
        } else {
          query.sql += column.toSQL(value, { cast: true });
        }
      });
      query.sql += ")";
    });

    if (this.#$conflict) {
      const { action, columns } = this.#$conflict;

      query.sql += " ON CONFLICT";

      if (columns.length > 0) {
        query.sql += " (";
        for (let i = 0; i < columns.length; i++) {
          if (i !== 0) query.sql += ", ";
          query.sql += `"${columns[i].nameSql}"`;
        }
        query.sql += ")";
      }

      if (action === "nothing") {
        query.sql += " DO NOTHING";
      } else {
        query.sql += " DO UPDATE SET ";
        const setValues = this.#$conflict.setValues;
        let firstSet = true;
        for (const fieldName in setValues) {
          const value = setValues[fieldName];
          if (value === undefined) continue;
          const col = tableColumns[fieldName];
          if (!firstSet) query.sql += ", ";
          firstSet = false;
          query.sql += `"${col.nameSql}" = `;
          if (isCol(value)) {
            value.toQuery(query);
          } else if (value instanceof SqlFn) {
            value.toQuery(query);
          } else if (value instanceof Sql) {
            value.toQuery(query);
          } else if (is(value, Arg)) {
            query.addArg(value, value.cast ?? col.sqlCast ?? null);
          } else {
            query.sql += col.toSQL(value, { cast: true });
          }
        }
        if (this.#$conflict.where !== undefined) {
          query.sql += " WHERE ";
          appendFilterExpression(this.#$conflict.where, query);
        }
      }
    }

    buildReturningClause(
      this.#table._.columns,
      this.#$returning as "*" | Record<string, unknown> | undefined,
      query,
    );

    return query;
  }

  async execute(): Promise<TReturn> {
    const query = this.toQuery();
    query.sql += ";";
    const res = await this.#executor.execQuery(query);
    const rows = this.#executor.getRows(res);
    return this.handleRows(rows);
  }

  /** Returns the table's columns (used when this INSERT has a RETURNING clause). */
  getResolvedColumns(): ReturningColumns<TTableWC["_"]["columns"], TReturning> {
    return resolveReturningColumns(this.#table._.columns, this.#$returning);
  }

  handleRows(rows: RawRow[]) {
    const aliasedRows = applyAliasedReturningRows(
      rows,
      this.#$returning,
      this.#returningRows,
    );
    if (aliasedRows !== null) return aliasedRows as TReturn;
    return mapStarRows(
      rows,
      this.#table as unknown as StdTableWithColumns,
    ) as TReturn;
  }
}
