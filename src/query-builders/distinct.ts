import {
  appendFilterExpression,
  type FilterExpression,
} from "../filters/index";
import type { AnyTableWithColumns, StdTableColumn } from "../table";
import type { RawRow, Valueof } from "../types";
import { type BuilderContext, Query } from "./query";
import { QueryPromise } from "./query-promise";

export class DistinctQuery<
  TTableWC extends AnyTableWithColumns,
  TColumn extends StdTableColumn,
  TReturn = TColumn["ValTypeSelect"][],
  TPrepare extends boolean = false,
> extends QueryPromise<TReturn> {
  readonly #$table: TTableWC;
  readonly #$column: TColumn;
  readonly #$where:
    | FilterExpression<Valueof<TTableWC["_"]["columns"]>, TPrepare>
    | undefined;
  readonly #$context: BuilderContext<TPrepare>;

  constructor(
    table: TTableWC,
    column: TColumn,
    where:
      | FilterExpression<Valueof<TTableWC["_"]["columns"]>, TPrepare>
      | undefined,
    context: BuilderContext<TPrepare>,
  ) {
    super();
    this.#$table = table;
    this.#$column = column;
    this.#$where = where;
    this.#$context = context;
  }

  toQuery() {
    const columnName = this.#$column.fullName;
    const query = new Query(
      `SELECT DISTINCT ${columnName} as value FROM `,
      this.handleRows.bind(this),
    );
    query.sql += this.#$table._.fullName;
    if (this.#$where !== undefined) {
      query.sql += " WHERE ";
      appendFilterExpression(this.#$where, query);
    }
    query.sql += ` ORDER BY ${columnName}`;
    return query;
  }

  async execute(): Promise<TReturn> {
    const query = this.toQuery();
    const res = await this.#$context.executor.execQuery(query);
    const rows = this.#$context.executor.getRows(res);
    return this.handleRows(rows);
  }

  handleRows(rows: RawRow[]): TReturn {
    return rows.map((row) => {
      return this.#$column.fromDriver(row.value);
    }) as TReturn;
  }
}
