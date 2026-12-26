import type { $Pool, QueryExecutor } from "./connectors/common";
import { type AnyCteWithColumns, Cte, type CteWithColumns } from "./cte";
import { is } from "./entity";
import type { FilterExpression } from "./filters/index";
import type { Config } from "./index";
import { AggregateQuery } from "./query-builders/aggregates";
import { CountQuery } from "./query-builders/count";
import { DeleteQuery } from "./query-builders/delete";
import { DistinctQuery } from "./query-builders/distinct";
import { ExistsQuery } from "./query-builders/exists";
import { FirstQuery } from "./query-builders/first";
import { InsertBuilder } from "./query-builders/insert";
import { RawQuery } from "./query-builders/raw";
import { RelationQueryBuilder } from "./query-builders/rq";
import { SelectBuilder } from "./query-builders/select";
import { UpdateBuilder } from "./query-builders/update";
import { WithStatement } from "./query-builders/with";
import {
  type AnyColumn,
  type AnyRelations,
  type IsTableWC,
  Relations,
  type StdRelations,
  type StdTableFullName,
  type StdTableWithColumns,
  Table,
  type TableWCorNever,
  type TableWithColumns,
} from "./table";
import type { RawRow, SqlArgType, Valueof } from "./types";
import {
  type ValuesColumns,
  type ValuesRows,
  ValuesSource,
  type ValuesWithColumns,
} from "./values";
import {
  type AnySubquery,
  bindVirtualTableColumns,
  type InferQueryColumns,
} from "./virtual-table";

// biome-ignore lint/suspicious/noExplicitAny: <>
export type AnyDBorTX = Base<any, any, any, false>;

export type { StdTableFullName } from "./table";

class Base<
  TTName extends string,
  TTables extends Record<
    TTName,
    TableWithColumns<string, string, Record<string, AnyColumn>>
  >,
  TAllRelations extends Record<StdTableFullName, AnyRelations>,
  TPrepare extends boolean,
> {
  #allRelations: TAllRelations;
  #executor: QueryExecutor | null;

  _: {
    getExecutor: () => QueryExecutor;
    tables: TTables;
    allRelations: TAllRelations;
    config: Config;
    pre: TPrepare;
  };

  constructor(
    tables: TTables,
    allRelations: TAllRelations,
    executor: QueryExecutor | null,
    config: Config,
    prepare: TPrepare,
  ) {
    this.#allRelations = allRelations;
    this.#executor = executor;

    this._ = {
      getExecutor: this.#getExecutor.bind(this),
      tables,
      allRelations,
      config,
      pre: prepare,
    };
  }

  #getExecutor(): QueryExecutor {
    if (this._.pre === true) {
      return null as unknown as QueryExecutor;
    } else if (this.#executor === null) {
      throw new Error("Cannot execute query: no database connection available");
    }
    return this.#executor;
  }

  /**
   * Start building an INSERT query for the specified table.
   * @param table The table to insert into
   * @returns An InsertBuilder instance to chain `.values()` and execute the insert
   */
  insertInto<TTable extends TTables[keyof TTables]>(table: TTable) {
    return new InsertBuilder(table, this.#getExecutor(), this._.pre);
  }

  /**
   * Start building a SELECT query from the specified table.
   * @param table The table to select from
   * @returns A SelectBuilder instance to chain `.select()`, `.where()`, `.orderBy()`, etc.
   */
  from<
    UTSchema extends string,
    UTName extends string,
    UTColumns extends Record<string, AnyColumn>,
  >(table: TableWithColumns<UTSchema, UTName, UTColumns>) {
    return new SelectBuilder(
      table,
      null,
      undefined,
      this.#getExecutor(),
      this._.pre,
    );
  }

  /**
   * Start building an UPDATE query for the specified table.
   * @param table The table to update
   * @returns An UpdateBuilder instance to chain `.set()` and `.where()` clauses
   */
  update<TTable extends TTables[keyof TTables]>(table: TTable) {
    return new UpdateBuilder(table, this.#getExecutor(), this._.pre);
  }

  /**
   * Start building a DELETE query for the specified table.
   * @param table The table to delete from
   * @returns A DeleteQuery instance to chain `.where()` and execute the deletion
   */
  deleteFrom<TTable extends TTables[keyof TTables]>(table: TTable) {
    return new DeleteQuery(
      table,
      undefined,
      undefined,
      this.#getExecutor(),
      this._.pre,
    );
  }

  /**
   * Count the number of rows in a table, optionally filtered by a where clause.
   * @param table The table to count rows from
   * @param where Optional where clause to filter rows
   * @returns Promise<number> - the count of matching rows
   */
  $count<TTable extends TTables[keyof TTables]>(
    table: TTable,
  ): CountQuery<TTable, TPrepare>;
  $count<
    TTable extends TTables[keyof TTables],
    TWhere extends FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  >(table: TTable, where: TWhere): CountQuery<TTable, TPrepare>;
  $count<TTable extends TTables[keyof TTables]>(
    table: TTable,
    where?: FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  ) {
    return new CountQuery(table, where, this.#getExecutor(), this._.pre);
  }

  /**
   * Check if any rows exist in a table, optionally filtered by a where clause.
   * @param table The table to check
   * @param where Optional where clause to filter rows
   * @returns Promise<boolean> - true if at least one row exists
   */
  $exists<TTable extends TTables[keyof TTables]>(
    table: TTable,
  ): ExistsQuery<TTable, TPrepare>;
  $exists<
    TTable extends TTables[keyof TTables],
    TWhere extends FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  >(table: TTable, where: TWhere): ExistsQuery<TTable, TPrepare>;
  $exists<TTable extends TTables[keyof TTables]>(
    table: TTable,
    where?: FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  ) {
    return new ExistsQuery(table, where, this.#getExecutor(), this._.pre);
  }

  /**
   * Get the first row from a table, optionally filtered by a where clause.
   * @param table The table to query
   * @param where Optional where clause to filter rows
   * @returns Promise<T | null> - the first row or null if no rows match
   */
  $first<TTable extends TTables[keyof TTables]>(
    table: TTable,
  ): FirstQuery<TTable, TPrepare>;
  $first<
    TTable extends TTables[keyof TTables],
    TWhere extends FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  >(table: TTable, where: TWhere): FirstQuery<TTable, TPrepare>;
  $first<TTable extends TTables[keyof TTables]>(
    table: TTable,
    where?: FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  ) {
    return new FirstQuery(table, where, this.#getExecutor(), this._.pre);
  }

  /**
   * Calculate the sum of a numeric column.
   * @param table The table to query
   * @param column The numeric column to sum
   * @param where Optional where clause to filter rows
   * @returns Promise<number | null> - the sum or null if no rows match
   */
  $sum<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
  >(
    table: TTable,
    column: TColumn,
  ): AggregateQuery<TTable, TColumn, number | null, TPrepare>;
  $sum<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
    TWhere extends FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  >(
    table: TTable,
    column: TColumn,
    where: TWhere,
  ): AggregateQuery<TTable, TColumn, number | null, TPrepare>;
  $sum<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
  >(
    table: TTable,
    column: TColumn,
    where?: FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  ) {
    return new AggregateQuery(
      table,
      column,
      "SUM",
      where,
      this.#getExecutor(),
      this._.pre,
    );
  }

  /**
   * Calculate the average of a numeric column.
   * @param table The table to query
   * @param column The numeric column to average
   * @param where Optional where clause to filter rows
   * @returns Promise<number | null> - the average or null if no rows match
   */
  $avg<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
  >(
    table: TTable,
    column: TColumn,
  ): AggregateQuery<TTable, TColumn, number | null, TPrepare>;
  $avg<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
    TWhere extends FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  >(
    table: TTable,
    column: TColumn,
    where: TWhere,
  ): AggregateQuery<TTable, TColumn, number | null, TPrepare>;
  $avg<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
  >(
    table: TTable,
    column: TColumn,
    where?: FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  ) {
    return new AggregateQuery(
      table,
      column,
      "AVG",
      where,
      this.#getExecutor(),
      this._.pre,
    );
  }

  /**
   * Find the minimum value of a column.
   * @param table The table to query
   * @param column The column to find the minimum of
   * @param where Optional where clause to filter rows
   * @returns Promise<number | null> - the minimum value or null if no rows match
   */
  $min<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
  >(
    table: TTable,
    column: TColumn,
  ): AggregateQuery<TTable, TColumn, number | null, TPrepare>;
  $min<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
    TWhere extends FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  >(
    table: TTable,
    column: TColumn,
    where: TWhere,
  ): AggregateQuery<TTable, TColumn, number | null, TPrepare>;
  $min<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
  >(
    table: TTable,
    column: TColumn,
    where?: FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  ) {
    return new AggregateQuery(
      table,
      column,
      "MIN",
      where,
      this.#getExecutor(),
      this._.pre,
    );
  }

  /**
   * Find the maximum value of a column.
   * @param table The table to query
   * @param column The column to find the maximum of
   * @param where Optional where clause to filter rows
   * @returns Promise<number | null> - the maximum value or null if no rows match
   */
  $max<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
  >(
    table: TTable,
    column: TColumn,
  ): AggregateQuery<TTable, TColumn, number | null, TPrepare>;
  $max<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
    TWhere extends FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  >(
    table: TTable,
    column: TColumn,
    where: TWhere,
  ): AggregateQuery<TTable, TColumn, number | null, TPrepare>;
  $max<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
  >(
    table: TTable,
    column: TColumn,
    where?: FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  ) {
    return new AggregateQuery(
      table,
      column,
      "MAX",
      where,
      this.#getExecutor(),
      this._.pre,
    );
  }

  /**
   * Get distinct values of a column.
   * @param table The table to query
   * @param column The column to get distinct values from
   * @param where Optional where clause to filter rows
   * @returns Promise<T[]> - array of distinct values
   */
  $distinct<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
  >(
    table: TTable,
    column: TColumn,
  ): DistinctQuery<TTable, TColumn, TColumn["ValTypeSelect"][], TPrepare>;
  $distinct<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
    TWhere extends FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  >(
    table: TTable,
    column: TColumn,
    where: TWhere,
  ): DistinctQuery<TTable, TColumn, TColumn["ValTypeSelect"][], TPrepare>;
  $distinct<
    TTable extends TTables[keyof TTables],
    TColumn extends Valueof<TTable["_"]["columns"]>,
  >(
    table: TTable,
    column: TColumn,
    where?: FilterExpression<Valueof<TTable["_"]["columns"]>, TPrepare>,
  ) {
    return new DistinctQuery(
      table,
      column,
      where,
      this.#getExecutor(),
      this._.pre,
    );
  }

  /**
   * Start building a relational query for the specified table.
   *
   * Returns a builder with two methods:
   * - `.findMany(options)` — fetch all matching rows
   * - `.findFirst(options)` — fetch the first matching row (or `null`)
   *
   * Column selection works in two exclusive modes:
   * - **Include mode** — `columns: { id: true, name: true }` returns only these columns.
   * - **Exclude mode** — `columns: { password: false }` returns all columns except these.
   *
   * Alias-based selection is available via `select: { userId: Users.id }`,
   * mirroring `.select()` projections (columns or scalar `SqlFn`s keyed by
   * output alias). `select` and `columns` are mutually exclusive at each level.
   *
   * Use the `with` option to include related rows from other tables.
   * You can nest `with` to load deeply related data.
   *
   * @param table The table to query — must have relations registered via `relations()`.
   * @returns A `RelationQueryBuilder` with `.findMany()` and `.findFirst()` methods.
   */
  query<
    UTSchema extends string,
    UTName extends string,
    TColumns extends Record<string, AnyColumn>,
  >(
    table: TableWithColumns<UTSchema, UTName, TColumns> & {
      $isVirtual?: never;
    },
  ) {
    return new RelationQueryBuilder(
      table,
      this.#allRelations[table._.fullName],
      this.#allRelations,
      this.#getExecutor(),
      this._.pre,
    );
  }

  /**
   * Execute a raw SQL query with optional parameter binding and custom result handler.
   * @param query The raw SQL query string with $1, $2, etc. placeholders for parameters
   * @param args Array of parameter values to bind to the query placeholders
   * @param rowsHandler Optional function to transform the raw result rows
   * @returns A RawQuery instance that resolves to the query result (or transformed result if handler provided)
   */
  raw<TReturn = unknown>(
    query: string,
    args: SqlArgType[] = [],
    rowsHandler?: (rows: RawRow[]) => TReturn,
  ) {
    return new RawQuery(query, args, rowsHandler, this.#getExecutor());
  }

  /**
   * Create a CTE definition by name.
   * @param name The CTE name to be used in the WITH clause
   * @returns An object with `.as()` to bind a subquery
   *
   * @example
   * const activeCte = db.with("activeUsers").as(db.from(Users).select(...));
   */
  with<TCteName extends string>(
    name: TCteName,
  ): {
    as: <TQuery extends AnySubquery>(
      query: TQuery,
    ) => CteWithColumns<TCteName, InferQueryColumns<TCteName, TQuery>>;
  };
  /**
   * Attach one or more CTEs to a statement.
   * @param ctes One or more CTE instances created via `db.with("name").as(...)`
   * @returns A `WithStatement` to build the SELECT/INSERT/UPDATE/DELETE against
   *
   * @example
   * const rows = await db.with(activeCte).from(activeCte).select("*");
   */
  with<TCtes extends [AnyCteWithColumns, ...AnyCteWithColumns[]]>(
    ...ctes: TCtes
  ): WithStatement<TCtes, TAllRelations, TPrepare>;
  with<TCteName extends string, TCtes extends AnyCteWithColumns[]>(
    nameOrFirstCte: TCteName | AnyCteWithColumns,
    ...restCtes: TCtes
  ) {
    if (typeof nameOrFirstCte === "string") {
      return {
        as: <TQuery extends AnySubquery>(query: TQuery) => {
          const columns = query.getResolvedColumns();
          const cte = new Cte(nameOrFirstCte, columns, query);
          return bindVirtualTableColumns(cte) as unknown as CteWithColumns<
            TCteName,
            InferQueryColumns<TCteName, TQuery>
          >;
        },
      };
    }
    return new WithStatement(
      [nameOrFirstCte, ...restCtes],
      this.#allRelations,
      this.#getExecutor(),
      this._.pre,
    );
  }

  /**
   * Create a typed values alias for an inline `(VALUES ...)` list, usable as an
   * `UPDATE ... FROM` source.
   * @param name The alias name used in SQL
   * @param columns Column declarations for the alias — existing columns (any table) or fresh column definitions
   * @returns An object with `.as()` to bind the row payloads
   *
   * @example
   * const V = db.values("v", { id: Products.id, stock: Products.stock })
   *   .as([{ id: 1n, stock: 10 }, { id: 2n, stock: 20 }]);
   */
  values<
    const TName extends string,
    TColumns extends Record<string, AnyColumn>,
  >(
    name: TName,
    columns: TColumns,
  ): {
    as: (
      rows: ValuesRows<TColumns>,
    ) => ValuesWithColumns<TName, ValuesColumns<TName, TColumns>>;
  } {
    return {
      as: (rows) =>
        new ValuesSource(name, columns, rows) as unknown as ValuesWithColumns<
          TName,
          ValuesColumns<TName, TColumns>
        >,
    };
  }
}

class DB<
  TTName extends string,
  TTables extends Record<
    TTName,
    TableWithColumns<string, string, Record<string, AnyColumn>>
  >,
  TAllRelations extends Record<StdTableFullName, AnyRelations>,
> extends Base<TTName, TTables, TAllRelations, false> {
  #pool: $Pool;

  constructor(
    tables: TTables,
    allRelations: TAllRelations,
    pool: $Pool,
    config: Config,
  ) {
    super(tables, allRelations, pool, config, false);
    this.#pool = pool;
  }

  prepare() {
    return new Preparer(this._.tables, this._.allRelations, this._.config);
  }

  /**
   * Execute multiple queries within a single database transaction on one pooled connection.
   * @param callback Function that receives a transaction context to use instead of `db`.
   * @returns Promise that resolves to the callback's return value
   */
  async transaction<T>(
    callback: (
      ...args: [Transaction<TTName, TTables, TAllRelations>]
    ) => Promise<T>,
  ): Promise<T> {
    const client = await this.#pool.acquireClient();

    try {
      await client.execStrArgs("BEGIN;");
      const tx = new Transaction(
        this._.tables,
        this._.allRelations,
        client,
        this._.config,
        false,
      );
      const result = await callback(tx);
      await client.execStrArgs("COMMIT;");

      return result;
    } catch (error) {
      try {
        await client.execStrArgs("ROLLBACK;");
      } catch (rollbackError) {
        client.logger?.error("Transaction ROLLBACK failed", {
          error: rollbackError,
        });
      }
      throw error;
    } finally {
      try {
        await client.close();
      } catch (closeError) {
        client.logger?.error("Failed to release transaction connection", {
          error: closeError,
        });
      }
    }
  }

  async close(): Promise<true> {
    await this._.getExecutor()?.close();
    return true;
  }
}

class Transaction<
  TTNames extends string,
  TTables extends Record<
    TTNames,
    TableWithColumns<string, string, Record<string, AnyColumn>>
  >,
  TAllRelations extends Record<StdTableFullName, AnyRelations>,
> extends Base<TTNames, TTables, TAllRelations, false> {}

class Preparer<
  TTNames extends string,
  TTables extends Record<
    TTNames,
    TableWithColumns<string, string, Record<string, AnyColumn>>
  >,
  TAllRelations extends Record<StdTableFullName, AnyRelations>,
> extends Base<TTNames, TTables, TAllRelations, true> {
  constructor(tables: TTables, allRelations: TAllRelations, config: Config) {
    super(tables, allRelations, null, config, true);
  }
}

export function database<TEntities extends Record<string, unknown>>(
  entities: TEntities,
  config: Config,
) {
  const tables: Record<string, StdTableWithColumns> = {};
  const allRelations: Record<string, StdRelations> = {};
  for (const [name, entity] of Object.entries(entities)) {
    if (is(entity, Table)) {
      tables[name] = entity as StdTableWithColumns;
      continue;
    }
    if (typeof entity !== "function" || entity.length !== 0) continue;
    let relations: unknown;
    try {
      relations = entity();
    } catch {
      continue;
    }
    if (is(relations, Relations)) {
      allRelations[relations.table._.fullName] = relations as StdRelations;
    }
  }
  return new DB(
    tables,
    allRelations,
    config.connector.getPool(),
    config,
  ) as unknown as DB<
    string,
    {
      [Export in keyof TEntities as IsTableWC<TEntities[Export]> extends true
        ? Export
        : never]: TableWCorNever<TEntities[Export]>;
    },
    {
      [Export in keyof TEntities as TEntities[Export] extends (
        ...args: unknown[]
      ) => infer TRelations
        ? TRelations extends Relations<
            infer TSchema,
            infer TName,
            infer _x,
            infer _y
          >
          ? `"${TSchema}"."${TName}"`
          : never
        : never]: TEntities[Export] extends (
        ...args: unknown[]
      ) => infer TRelations
        ? TRelations extends Relations<
            infer TTSchema,
            infer TTName,
            infer TTColumns,
            infer TTRelations
          >
          ? Relations<TTSchema, TTName, TTColumns, TTRelations>
          : never
        : never;
    }
  >;
}
