import {
  appendFilterExpression,
  type FilterExpression,
} from "../filters/index";
import type { AnyTableWithColumns, StdTableWithColumns } from "../table";
import type { RawRow, Valueof } from "../types";
import { mapStarRows } from "./helpers";
import { type BuilderContext, Query } from "./query";
import { QueryPromise } from "./query-promise";

export class FirstQuery<
  TTableWC extends AnyTableWithColumns,
  TPrepare extends boolean = false,
  TReturn =
    | {
        [ColName in keyof TTableWC["_"]["columns"]]: TTableWC["_"]["columns"][ColName]["ValTypeSelect"];
      }
    | null,
> extends QueryPromise<TReturn> {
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
    const query = new Query("SELECT * FROM ", this.handleRows.bind(this));
    query.sql += this.#$table._.fullName;
    if (this.#$where !== undefined) {
      query.sql += " WHERE ";
      appendFilterExpression(this.#$where, query);
    }
    query.sql += " LIMIT 1";
    return query;
  }

  async execute(): Promise<TReturn> {
    const query = this.toQuery();
    const res = await this.#$context.executor.execQuery(query);
    const rows = this.#$context.executor.getRows(res);
    return this.handleRows(rows);
  }

  handleRows(rows: RawRow[]): TReturn {
    if (rows.length === 0) return null as TReturn;
    return mapStarRows(
      rows,
      this.#$table as unknown as StdTableWithColumns,
    )[0] as TReturn;
  }
}
