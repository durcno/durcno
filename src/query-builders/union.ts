import type { QueryExecutor } from "../connectors/common";
import { is } from "../entity";
import type { RawRow, SelfOrArray } from "../types";
import type { AnySelectableSource } from "../virtual-table";
import type {
  QueryClause,
  RequireUnapplied,
  SelectAliasesView,
} from "./helpers";
import type { Order } from "./orderby-clause";
import { type AnyArg, Arg } from "./prepare";
import { type AnyQuery, Query } from "./query";
import { QueryPromise } from "./query-promise";

/** Row type produced by a select query's result. */
export type UnionRowOf<TReturn> = TReturn extends readonly (infer TRow extends
  Record<string, unknown>)[]
  ? TRow
  : never;

/**
 * Invariant row marker. The `row` half makes a specific row assignable to the
 * selected row, and `accepts` makes the reverse direction required as well, so
 * operands must select exactly the same columns.
 */
export type UnionRowMarker<TRow extends Record<string, unknown>> = {
  readonly row: TRow;
  readonly accepts: (row: TRow) => void;
};

/** A select query accepted as a `UNION` / `UNION ALL` operand. */
export type UnionOperand<
  TPrepare extends boolean = boolean,
  TRow extends Record<string, unknown> = Record<string, unknown>,
> = {
  readonly $isSelectQuery: true;
  readonly $prepare: TPrepare;
  readonly $selectRow: UnionRowMarker<TRow>;
  toQuery(parentQuery?: AnyQuery): AnyQuery;
  getResolvedColumns(): Record<string, AnySelectableSource>;
  handleRows(rows: RawRow[]): TRow[];
};

/** An operand widened for storage inside a union. */
export type AnyUnionOperand = {
  readonly $isSelectQuery: true;
  readonly $prepare: boolean;
  readonly $selectRow: {
    readonly row: unknown;
    readonly accepts: (row: never) => void;
  };
  toQuery(parentQuery?: AnyQuery): AnyQuery;
  getResolvedColumns(): Record<string, AnySelectableSource>;
  handleRows(rows: RawRow[]): Record<string, unknown>[];
};

/** One rendered operand and whether the operator before it is `UNION ALL`. */
export type UnionEntry = {
  readonly query: AnyUnionOperand;
  readonly all: boolean;
};

/** Order expression over the output aliases of a union. */
export type UnionOrderExpression<TRow extends Record<string, unknown>> = Order<
  Extract<keyof TRow, string>,
  "ASC" | "DESC"
>;

/**
 * Rejects an operand whose output columns differ from the first query.
 *
 * PostgreSQL matches set-operation operands by position, so names and order
 * must agree even though the first query alone names the result columns.
 */
function assertUnionCompatible(
  base: Record<string, AnySelectableSource>,
  next: Record<string, AnySelectableSource>,
): void {
  const baseKeys = Object.keys(base);
  const nextKeys = Object.keys(next);
  let compatible = baseKeys.length === nextKeys.length;
  if (compatible) {
    for (let i = 0; i < baseKeys.length; i++) {
      if (baseKeys[i] !== nextKeys[i]) {
        compatible = false;
        break;
      }
    }
  }
  if (!compatible) {
    throw new Error(
      "UNION operands must select the same columns in the same order. " +
        `First query: [${baseKeys.join(", ")}]. This query: [${nextKeys.join(", ")}].`,
    );
  }
}

/**
 * Combined result of `UNION` / `UNION ALL` queries.
 *
 * Only clauses that apply to a set operation remain available: more operands,
 * `ORDER BY` over output aliases, and `LIMIT` / `OFFSET` over the combined
 * result. Filters and other per-SELECT clauses belong to an operand and are
 * added before `.union()`.
 */
export class UnionQuery<
  TPrepare extends boolean,
  TRow extends Record<string, unknown>,
  TColumns extends Record<string, AnySelectableSource> = Record<
    string,
    AnySelectableSource
  >,
  TApplied extends QueryClause = never,
> extends QueryPromise<TRow[]> {
  /** Marks a union query for scalar-expression normalization. */
  readonly $isSelectQuery = true;

  /** Phantom prepare flag used by scalar-expression operand checks. */
  declare readonly $prepare: TPrepare;

  /** Phantom row marker used to compare set-operation operands. */
  declare readonly $selectRow: UnionRowMarker<TRow>;

  /** Phantom scalar value, including the NULL a scalar subquery may return. */
  declare readonly $scalarValue: TRow[keyof TRow] | null;

  readonly #$branches: readonly [UnionEntry, UnionEntry, ...UnionEntry[]];
  readonly #$columns: TColumns;
  readonly #$orderBy:
    | UnionOrderExpression<TRow>
    | UnionOrderExpression<TRow>[]
    | undefined;
  readonly #$limit: number | bigint | AnyArg | undefined;
  readonly #$offset: number | bigint | AnyArg | undefined;
  readonly #$executor: QueryExecutor;
  readonly #$prepare: TPrepare;
  #cachedAliases: Record<string, string> | null = null;

  /** @internal Build combined queries with `.union()` / `.unionAll()`. */
  constructor(
    branches: readonly [UnionEntry, UnionEntry, ...UnionEntry[]],
    columns: TColumns,
    orderBy:
      | UnionOrderExpression<TRow>
      | UnionOrderExpression<TRow>[]
      | undefined,
    limit: number | bigint | AnyArg | undefined,
    offset: number | bigint | AnyArg | undefined,
    executor: QueryExecutor,
    prepare: TPrepare,
  ) {
    super();
    this.#$branches = branches;
    this.#$columns = columns;
    this.#$orderBy = orderBy;
    this.#$limit = limit;
    this.#$offset = offset;
    this.#$executor = executor;
    this.#$prepare = prepare;
    for (let i = 1; i < branches.length; i++) {
      assertUnionCompatible(columns, branches[i].query.getResolvedColumns());
    }
  }

  /** Returns the alias view passed to `.orderBy()` callbacks. */
  #getAliases(): SelectAliasesView<TRow> {
    let aliases = this.#cachedAliases;
    if (aliases === null) {
      aliases = {};
      for (const key of Object.keys(this.#$columns)) {
        aliases[key] = key;
      }
      this.#cachedAliases = aliases;
    }
    return aliases as unknown as SelectAliasesView<TRow>;
  }

  /** Appends an operand and the operator that precedes it. */
  #append(query: AnyUnionOperand, all: boolean): this {
    return new UnionQuery<TPrepare, TRow, TColumns>(
      [...this.#$branches, { query, all }],
      this.#$columns,
      this.#$orderBy,
      this.#$limit,
      this.#$offset,
      this.#$executor,
      this.#$prepare,
    ) as this;
  }

  /** Combines with another select query, removing duplicate rows. */
  union(query: UnionOperand<TPrepare, TRow>): this {
    return this.#append(query, false);
  }

  /** Combines with another select query, keeping duplicate rows. */
  unionAll(query: UnionOperand<TPrepare, TRow>): this {
    return this.#append(query, true);
  }

  /**
   * Orders the combined result by its output aliases.
   *
   * @example
   * ```ts
   * active.union(archived).orderBy(({ username }) => asc(username))
   * ```
   */
  orderBy<TOrders extends SelfOrArray<UnionOrderExpression<TRow>>>(
    callback: (aliases: SelectAliasesView<TRow>) => TOrders,
  ): Omit<this, "orderBy"> {
    const orderBy = callback(this.#getAliases());
    return new UnionQuery<TPrepare, TRow, TColumns>(
      this.#$branches,
      this.#$columns,
      orderBy as UnionOrderExpression<TRow> | UnionOrderExpression<TRow>[],
      this.#$limit,
      this.#$offset,
      this.#$executor,
      this.#$prepare,
    ) as unknown as Omit<this, "orderBy">;
  }

  /** Limits the number of rows returned by the combined result. */
  limit(
    this: RequireUnapplied<TApplied, "limit">,
    limit: TPrepare extends true
      ? number | bigint | Arg<number> | Arg<bigint>
      : number | bigint,
  ): UnionQuery<TPrepare, TRow, TColumns, TApplied | "limit">;
  limit(
    limit: number | bigint | AnyArg,
  ): UnionQuery<TPrepare, TRow, TColumns, TApplied | "limit"> {
    return new UnionQuery(
      this.#$branches,
      this.#$columns,
      this.#$orderBy,
      limit,
      this.#$offset,
      this.#$executor,
      this.#$prepare,
    );
  }

  /** Skips rows before returning the combined result. */
  offset(
    this: RequireUnapplied<TApplied, "offset">,
    offset: TPrepare extends true
      ? number | bigint | Arg<number> | Arg<bigint>
      : number | bigint,
  ): UnionQuery<TPrepare, TRow, TColumns, TApplied | "offset">;
  offset(
    offset: number | bigint | AnyArg,
  ): UnionQuery<TPrepare, TRow, TColumns, TApplied | "offset"> {
    return new UnionQuery(
      this.#$branches,
      this.#$columns,
      this.#$orderBy,
      this.#$limit,
      offset,
      this.#$executor,
      this.#$prepare,
    );
  }

  toQuery(parentQuery?: AnyQuery): Query<TRow[]> {
    const query = parentQuery
      ? (parentQuery as unknown as Query<TRow[]>)
      : new Query<TRow[]>("", this.handleRows.bind(this));

    const branches = this.#$branches;
    for (let i = 0; i < branches.length; i++) {
      if (i !== 0) {
        query.sql += branches[i].all ? " UNION ALL " : " UNION ";
      }
      // Parenthesised so an operand's ORDER BY / LIMIT binds to that SELECT
      // instead of leaking into the combined result.
      query.sql += "(";
      branches[i].query.toQuery(query);
      query.sql += ")";
    }

    const orderBy = this.#$orderBy;
    if (orderBy !== undefined) {
      const orders = Array.isArray(orderBy) ? orderBy : [orderBy];
      query.sql += " ORDER BY ";
      for (let i = 0; i < orders.length; i++) {
        if (i !== 0) query.sql += ", ";
        orders[i].toQuery(query);
      }
    }
    if (this.#$limit !== undefined) {
      query.sql += " LIMIT ";
      if (is(this.#$limit, Arg)) {
        query.addArg(this.#$limit);
      } else {
        query.sql += this.#$limit.toString();
      }
    }
    if (this.#$offset !== undefined) {
      query.sql += " OFFSET ";
      if (is(this.#$offset, Arg)) {
        query.addArg(this.#$offset);
      } else {
        query.sql += this.#$offset.toString();
      }
    }
    return query;
  }

  async execute(): Promise<TRow[]> {
    const query = this.toQuery();
    query.sql += ";";
    const res = await this.#$executor.execQuery(query);
    const rows = this.#$executor.getRows(res);
    return this.handleRows(rows);
  }

  /** Returns the resolved output columns, taken from the first operand. */
  getResolvedColumns(): TColumns {
    return this.#$columns;
  }

  /** Converts rows with the first operand's output plan. */
  handleRows(rows: RawRow[]): TRow[] {
    return this.#$branches[0].query.handleRows(rows) as TRow[];
  }
}
