import {
  appendFilterExpression,
  type FilterExpression,
} from "../filters/index";
import type { AnyTableWithColumns } from "../table";
import type { RawRow, Valueof } from "../types";
import { type BuilderContext, Query } from "./query";
import { QueryPromise } from "./query-promise";

export class ExistsQuery<
  TTableWC extends AnyTableWithColumns,
  TPrepare extends boolean = false,
> extends QueryPromise<boolean> {
  readonly #$table: TTableWC;
  readonly #$where:
    | FilterExpression<Valueof<TTableWC["_"]["columns"]>, TPrepare>
    | undefined;
  readonly #$context: BuilderContext<TPrepare>;

  constructor(
    table: TTableWC,
    where:
      | FilterExpression<Valueof<TTableWC["_"]["columns"]>, TPrepare>
      | undefined,
    context: BuilderContext<TPrepare>,
  ) {
    super();
    this.#$table = table;
    this.#$where = where;
    this.#$context = context;
  }

  toQuery() {
    const query = new Query(
      "SELECT EXISTS(SELECT 1 FROM ",
      this.handleRows.bind(this),
    );
    query.sql += this.#$table._.fullName;
    if (this.#$where !== undefined) {
      query.sql += " WHERE ";
      appendFilterExpression(this.#$where, query);
    }
    query.sql += ")";
    return query;
  }

  async execute(): Promise<boolean> {
    const query = this.toQuery();
    const res = await this.#$context.executor.execQuery(query);
    const rows = this.#$context.executor.getRows(res);
    return this.handleRows(rows);
  }

  handleRows(rows: RawRow[]): boolean {
    return rows[0].exists === true;
  }
}
