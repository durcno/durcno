import {
  appendFilterExpression,
  type FilterExpression,
} from "../filters/index";
import type { AnyTableWithColumns, StdTableColumn } from "../table";
import type { RawRow, Valueof } from "../types";
import { type BuilderContext, Query } from "./query";
import { QueryPromise } from "./query-promise";

type AggregateFunction = "SUM" | "AVG" | "MIN" | "MAX";

export class AggregateQuery<
  TTableWC extends AnyTableWithColumns,
  TColumn extends StdTableColumn,
  TReturn extends number | null,
  TPrepare extends boolean = false,
> extends QueryPromise<TReturn> {
  readonly #$table: TTableWC;
  readonly #$column: TColumn;
  readonly #$fn: AggregateFunction;
  readonly #$where:
    | FilterExpression<Valueof<TTableWC["_"]["columns"]>, TPrepare>
    | undefined;
  readonly #$context: BuilderContext<TPrepare>;

  constructor(
    table: TTableWC,
    column: TColumn,
    fn: AggregateFunction,
    where:
      | FilterExpression<Valueof<TTableWC["_"]["columns"]>, TPrepare>
      | undefined,
    context: BuilderContext<TPrepare>,
  ) {
    super();
    this.#$table = table;
    this.#$column = column;
    this.#$fn = fn;
    this.#$where = where;
    this.#$context = context;
  }

  toQuery() {
    const columnName = this.#$column.fullName;
    const query = new Query(
      `SELECT ${this.#$fn}(${columnName}) as result FROM `,
      this.handleRows.bind(this),
    );
    query.sql += this.#$table._.fullName;
    if (this.#$where !== undefined) {
      query.sql += " WHERE ";
      appendFilterExpression(this.#$where, query);
    }
    return query;
  }

  async execute(): Promise<TReturn> {
    const query = this.toQuery();
    const res = await this.#$context.executor.execQuery(query);
    const rows = this.#$context.executor.getRows(res);
    return this.handleRows(rows);
  }

  handleRows(rows: RawRow[]): TReturn {
    const result = rows[0].result;
    if (result === null) {
      return null as TReturn;
    }
    return Number(result) as TReturn;
  }
}
