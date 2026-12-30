import type { AnyCteWithColumns } from "../cte";
import {
  appendFilterExpression,
  type FilterExpression,
} from "../filters/index";
import type { AnyTableWithColumns, StdTableWithColumns } from "../table";
import type { RawRow, Valueof } from "../types";
import {
  applyAliasedReturningRows,
  buildReturningClause,
  buildWithClause,
  mapStarRows,
  type ReturningAliases,
  type ReturningColumns,
  type ReturningFlags,
  type ReturningResult,
  type ReturningRowsCache,
  resolveReturningColumns,
  validateReturning,
} from "./helpers";
import { type AnyQuery, type BuilderContext, Query } from "./query";
import { QueryPromise } from "./query-promise";

export class DeleteQuery<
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
  readonly #$table: TTableWC;
  readonly #$where:
    | FilterExpression<Valueof<TTableWC["_"]["columns"]>, TPrepare>
    | undefined;
  readonly #$returning: TReturning;
  readonly #$context: BuilderContext<TPrepare>;
  readonly #$ctes: readonly AnyCteWithColumns[] | null;
  readonly #returningRows: ReturningRowsCache = { plan: null };

  constructor(
    table: TTableWC,
    where:
      | FilterExpression<Valueof<TTableWC["_"]["columns"]>, TPrepare>
      | undefined,
    returnings: TReturning,
    context: BuilderContext<TPrepare>,
    ctes: readonly AnyCteWithColumns[] | null = null,
  ) {
    super();
    this.#$table = table;
    this.#$where = where;
    this.#$returning = returnings;
    this.#$context = context;
    this.#$ctes = ctes;
  }

  where<
    TWhere extends FilterExpression<
      Valueof<TTableWC["_"]["columns"]>,
      TPrepare
    >,
  >(where: TWhere) {
    return new DeleteQuery(
      this.#$table,
      where,
      this.#$returning,
      this.#$context,
      this.#$ctes,
    );
  }

  /** Return all columns using `RETURNING *`. */
  returning(all: "*"): DeleteQuery<TTableWC, TPrepare, "*">;
  /** Return a subset of columns. */
  returning<
    TReturnings extends
      | Partial<Record<keyof TTableWC["_"]["columns"], true>>
      | Partial<Record<keyof TTableWC["_"]["columns"], false>>,
  >(
    returnings: TReturnings & ReturningFlags<TReturnings>,
  ): DeleteQuery<TTableWC, TPrepare, TReturnings>;
  /** Return aliased columns or expressions. */
  returning<
    TReturnings extends ReturningAliases<TTableWC["_"]["columns"], TPrepare>,
  >(returnings: TReturnings): DeleteQuery<TTableWC, TPrepare, TReturnings>;
  returning<
    TReturnings extends
      | "*"
      | Partial<Record<keyof TTableWC["_"]["columns"], true>>
      | Partial<Record<keyof TTableWC["_"]["columns"], false>>
      | ReturningAliases<TTableWC["_"]["columns"], TPrepare>,
  >(returnings: TReturnings): DeleteQuery<TTableWC, TPrepare, TReturnings> {
    validateReturning(
      this.#$table,
      returnings as "*" | Record<string, unknown> | undefined,
    );
    return new DeleteQuery(
      this.#$table,
      this.#$where,
      returnings,
      this.#$context,
      this.#$ctes,
    );
  }

  toQuery(parentQuery?: AnyQuery): Query<TReturn> {
    const isRoot = parentQuery === undefined;
    const query: Query<TReturn> = parentQuery
      ? (parentQuery as unknown as Query<TReturn>)
      : new Query<TReturn>("", this.handleRows.bind(this));
    if (isRoot && this.#$ctes?.length) {
      buildWithClause(this.#$ctes, query);
    }
    query.sql += "DELETE FROM ";
    query.sql += this.#$table._.fullName;
    if (this.#$where !== undefined) {
      query.sql += " WHERE ";
      appendFilterExpression(this.#$where, query);
    }
    buildReturningClause(
      this.#$table._.columns,
      this.#$returning as "*" | Record<string, unknown> | undefined,
      query,
    );
    return query;
  }

  async execute(): Promise<TReturn> {
    const query = this.toQuery();
    query.sql += ";";
    const res = await this.#$context.executor.execQuery(query);
    const rows = this.#$context.executor.getRows(res);
    return this.handleRows(rows);
  }

  /** Returns the table's columns (used when this DELETE has a RETURNING clause). */
  getResolvedColumns(): ReturningColumns<TTableWC["_"]["columns"], TReturning> {
    return resolveReturningColumns(this.#$table._.columns, this.#$returning);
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
      this.#$table as unknown as StdTableWithColumns,
    ) as TReturn;
  }
}
