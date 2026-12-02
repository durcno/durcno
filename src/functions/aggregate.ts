import { isCol } from "../entity";
import { appendFilterExpression, type Filter } from "../filters";
import type { AnyOrder } from "../query-builders/orderby-clause";
import type { Query, QueryContext } from "../query-builders/query";
import type { Sql } from "../sql";
import type { AnyColumn } from "../table";
import type { Or } from "../types";
import {
  type AnySqlFn,
  type ExprColumns,
  type ExprScalarValue,
  type HasArg,
  type NonAggregateSqlFn,
  SqlFn,
} from "./index";
import { WindowableSqlFn } from "./window";

/** Helper to extract column type from an order item or array/tuple of order items. */
export type OrderColumns<T> = T extends readonly (infer U)[]
  ? OrderColumns<U>
  : T extends { $: { Columns: infer C } }
    ? C extends AnyColumn
      ? C
      : never
    : never;

/** Helper to extract HasArg flag from an order item or array/tuple of order items. */
export type OrderHasArg<T> = T extends readonly (infer U)[]
  ? OrderHasArg<U>
  : T extends { $: { HasArg: true } }
    ? true
    : false;

/** Columns a `.filter()` predicate references; raw `Sql` has unknown scope. */
type FilterConditionColumns<TCondition> = TCondition extends boolean
  ? never
  : TCondition extends Sql
    ? AnyColumn
    : TCondition extends { $: { Columns: infer TColumns extends AnyColumn } }
      ? TColumns
      : never;

/** `true` when a `.filter()` predicate embeds at least one `Arg` placeholder. */
type FilterConditionHasArg<TCondition> = [
  TCondition extends { $: { HasArg: infer THasArg } } ? THasArg : false,
] extends [false]
  ? false
  : true;

/** Extracts union of referenced columns across a tuple of order items. */
export type TupleOrderColumns<TTuple extends readonly unknown[]> =
  TTuple extends readonly [infer Head, ...infer Tail]
    ? OrderColumns<Head> | TupleOrderColumns<Tail>
    : never;

/** Extracts combined HasArg flag across a tuple of order items. */
export type TupleOrderHasArg<TTuple extends readonly unknown[]> =
  TTuple extends readonly [infer Head, ...infer Tail]
    ? Or<OrderHasArg<Head>, TupleOrderHasArg<Tail>>
    : false;

/** Widens an aggregate's `$` scope and `Arg` flag after `.filter()` / `.orderBy()`. */
type ScopedAggregate<
  TSelf extends AnySqlFn,
  TColumns extends AnyColumn,
  THasArg extends boolean,
> = Omit<TSelf, "$"> & {
  readonly $: Omit<TSelf["$"], "Columns" | "HasArg"> & {
    readonly Columns: TColumns;
    readonly HasArg: THasArg;
  };
};

/** Base class for aggregate expressions with `.filter()` and `.orderBy()` support. */
export abstract class AggregateSqlFn<
  TColumn extends AnyColumn,
  TPgType extends string = string,
  TTsType = unknown,
  THasArg extends boolean = false,
> extends WindowableSqlFn<TColumn, "aggregate", TPgType, TTsType, THasArg> {
  /** Unconditional: an aggregate function always aggregates. */
  constructor() {
    super(true, false, "aggregate");
  }

  /**
   * Appends a `FILTER (WHERE condition)` clause to this aggregate function.
   *
   * @example
   * count(orders.id).filter(eq(orders.status, "completed"))
   * jsonAgg(posts.title).filter(isNotNull(posts.id))
   */
  filter<TCondition extends Filter<AnyColumn, boolean> | boolean | null | Sql>(
    condition: TCondition,
  ): ScopedAggregate<
    this,
    TColumn | FilterConditionColumns<TCondition>,
    Or<THasArg, FilterConditionHasArg<TCondition>>
  > {
    const clone = Object.create(Object.getPrototypeOf(this));
    Object.assign(clone, this);
    clone._ = { ...clone._, filter: condition };
    return clone as ScopedAggregate<
      this,
      TColumn | FilterConditionColumns<TCondition>,
      Or<THasArg, FilterConditionHasArg<TCondition>>
    >;
  }

  /**
   * Appends an `ORDER BY` clause inside this aggregate function.
   *
   * @example
   * jsonAgg(comments.content).orderBy(asc(comments.createdAt))
   */
  orderBy<TOrders extends readonly (AnyOrder | readonly AnyOrder[])[]>(
    ...orders: TOrders
  ): ScopedAggregate<
    this,
    TColumn | TupleOrderColumns<TOrders>,
    Or<THasArg, TupleOrderHasArg<TOrders>>
  > {
    const clone = Object.create(Object.getPrototypeOf(this));
    Object.assign(clone, this);
    const flat = (orders as unknown as (AnyOrder | AnyOrder[])[]).flat();
    clone._ = {
      ...clone._,
      orderBy: clone._.orderBy ? [...clone._.orderBy, ...flat] : flat,
    };
    return clone as ScopedAggregate<
      this,
      TColumn | TupleOrderColumns<TOrders>,
      Or<THasArg, TupleOrderHasArg<TOrders>>
    >;
  }

  /** Appends `ORDER BY ...` before the closing parenthesis if present. */
  protected appendOrderBy(query: Query, ctx?: QueryContext): void {
    const orders = this._.orderBy;
    if (orders?.length) {
      query.sql += " ORDER BY ";
      for (let i = 0; i < orders.length; i++) {
        if (i !== 0) query.sql += ", ";
        orders[i].toQuery(query, ctx);
      }
    }
  }

  /** Appends `FILTER (WHERE ...)` after the closing parenthesis if present. */
  protected appendFilter(query: Query, ctx?: QueryContext): void {
    const filter = this._.filter;
    if (filter !== undefined) {
      query.sql += " FILTER (WHERE ";
      appendFilterExpression(filter, query, ctx);
      query.sql += ")";
    }
  }
}

/** Aggregate input: excludes anything containing an aggregate. */
export type AggregateInput = AnyColumn | NonAggregateSqlFn;

// Numeric aggregate input: columns or scalar SqlFns returning numeric values.
// Columns must be scalar (non-array): ValType is narrowed to exclude array types.
type NumericAggregateInput =
  | (AnyColumn & {
      $: { PgType: "numeric" | "float" };
      config: { dimension?: undefined };
    })
  | (NonAggregateSqlFn & { $: { PgType: "numeric" | "float" } });

// ============================================================================
// count
// ============================================================================

/** SQL aggregate expression `count(col)`. */
export class CountFn<TExpr extends AnyColumn> extends AggregateSqlFn<
  TExpr,
  "numeric",
  number,
  false
> {
  constructor(private readonly expr: TExpr) {
    super();
  }

  toDriverValue(value: number | null): unknown {
    return value;
  }
  toSQLValue(value: number | null): string {
    return SqlFn._numericToSQL(value);
  }
  fromDriverValue(value: unknown): number | null {
    return SqlFn._numericFromDriver(value);
  }

  /** Appends `count(expr)` to the query SQL. */
  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "count(";
    this.expr.toQuery(query, ctx);
    this.appendOrderBy(query, ctx);
    query.sql += ")";
    this.appendFilter(query, ctx);
  }
}

/** SQL aggregate expression `count("*")`. */
export class CountStarFn extends AggregateSqlFn<
  never,
  "numeric",
  number,
  false
> {
  toDriverValue(value: number | null): unknown {
    return value;
  }
  toSQLValue(value: number | null): string {
    return SqlFn._numericToSQL(value);
  }
  fromDriverValue(value: unknown): number | null {
    return SqlFn._numericFromDriver(value);
  }

  /** Appends `count(*)` to the query SQL. */
  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "count(*)";
    this.appendFilter(query, ctx);
  }
}

/** SQL aggregate expression `count(DISTINCT col)`. */
export class CountDistinctFn<TExpr extends AnyColumn> extends AggregateSqlFn<
  TExpr,
  "numeric",
  number,
  false
> {
  constructor(private readonly expr: TExpr) {
    super();
  }

  toDriverValue(value: number | null): unknown {
    return value;
  }
  toSQLValue(value: number | null): string {
    return SqlFn._numericToSQL(value);
  }
  fromDriverValue(value: unknown): number | null {
    return SqlFn._numericFromDriver(value);
  }

  /** Appends `count(DISTINCT expr)` to the query SQL. */
  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "count(DISTINCT ";
    this.expr.toQuery(query, ctx);
    this.appendOrderBy(query, ctx);
    query.sql += ")";
    this.appendFilter(query, ctx);
  }
}

/** Creates a `count("*")` aggregate counting all rows. */
export function count(star: "*"): CountStarFn;
/** Creates a `count(col)` aggregate counting non-null values. */
export function count<TExpr extends AnyColumn>(expr: TExpr): CountFn<TExpr>;
export function count<TExpr extends AnyColumn>(
  expr: TExpr | "*",
): CountFn<TExpr> | CountStarFn {
  if (expr === "*") return new CountStarFn();
  return new CountFn(expr);
}

/** Creates a `count(DISTINCT col)` aggregate counting distinct non-null values. */
export function countDistinct<TExpr extends AnyColumn>(
  expr: TExpr,
): CountDistinctFn<TExpr> {
  return new CountDistinctFn(expr);
}

// ============================================================================
// sum
// ============================================================================

/** SQL aggregate expression `sum(expr)`. */
export class SumFn<TExpr extends NumericAggregateInput> extends AggregateSqlFn<
  ExprColumns<TExpr>,
  "numeric",
  TExpr["$"]["TsType"] | null,
  HasArg<TExpr>
> {
  constructor(private readonly expr: TExpr) {
    super();
  }

  toDriverValue(value: TExpr["$"]["TsType"] | null): unknown {
    return value;
  }
  toSQLValue(value: TExpr["$"]["TsType"] | null): string {
    return SqlFn._numericToSQL(value as number | bigint | null);
  }
  fromDriverValue(value: unknown): TExpr["$"]["TsType"] | null {
    if (value === null) return null;
    if (typeof value === "bigint") return value as TExpr["$"]["TsType"];
    return Number(value) as TExpr["$"]["TsType"];
  }

  /** Appends `sum(expr)` to the query SQL. */
  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "sum(";
    this.expr.toQuery(query, ctx);
    this.appendOrderBy(query, ctx);
    query.sql += ")";
    this.appendFilter(query, ctx);
  }
}

/** Creates a `sum(expr)` aggregate returning `null` when no rows match. */
export function sum<TExpr extends NumericAggregateInput>(
  expr: TExpr,
): SumFn<TExpr> {
  return new SumFn(expr);
}

// ============================================================================
// avg
// ============================================================================

/** SQL aggregate expression `avg(expr)`. */
export class AvgFn<TExpr extends NumericAggregateInput> extends AggregateSqlFn<
  ExprColumns<TExpr>,
  "numeric",
  TExpr["$"]["TsType"] | null,
  HasArg<TExpr>
> {
  constructor(private readonly expr: TExpr) {
    super();
  }

  toDriverValue(value: TExpr["$"]["TsType"] | null): unknown {
    return value;
  }
  toSQLValue(value: TExpr["$"]["TsType"] | null): string {
    return SqlFn._stringToSQL(value as string | null);
  }
  /**
   * Preserves the raw PostgreSQL `numeric` string (e.g. `"2.5000000000"`).
   */
  fromDriverValue(value: unknown): TExpr["$"]["TsType"] | null {
    if (value === null) return null;
    return value as TExpr["$"]["TsType"];
  }

  /** Appends `avg(expr)` to the query SQL. */
  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "avg(";
    this.expr.toQuery(query, ctx);
    this.appendOrderBy(query, ctx);
    query.sql += ")";
    this.appendFilter(query, ctx);
  }
}

/** Creates an `avg(expr)` aggregate returning a `string` numeric or `null`. */
export function avg<TExpr extends NumericAggregateInput>(
  expr: TExpr,
): AvgFn<TExpr> {
  return new AvgFn(expr);
}

// ============================================================================
// min
// ============================================================================

/** SQL aggregate expression `min(expr)`. */
export class MinFn<TExpr extends AggregateInput> extends AggregateSqlFn<
  ExprColumns<TExpr>,
  string,
  ExprScalarValue<TExpr> | null,
  HasArg<TExpr>
> {
  constructor(private readonly expr: TExpr) {
    super();
  }

  toDriverValue(value: ExprScalarValue<TExpr> | null): unknown {
    return value;
  }
  toSQLValue(value: ExprScalarValue<TExpr> | null): string {
    if (isCol(this.expr)) return this.expr._toSQLScalar(value);
    return this.expr.toSQLValue(value) as string;
  }
  /**
   * Delegates to the inner expression's own conversion so that the result
   * is deserialized to the same TypeScript type as the wrapped column/function.
   */
  fromDriverValue(value: unknown): ExprScalarValue<TExpr> | null {
    if (value === null) return null;
    if (isCol(this.expr))
      return this.expr._fromDriverScalar(value) as ExprScalarValue<TExpr>;
    return this.expr.fromDriverValue(value) as ExprScalarValue<TExpr>;
  }

  /** Appends `min(expr)` to the query SQL. */
  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "min(";
    this.expr.toQuery(query, ctx);
    this.appendOrderBy(query, ctx);
    query.sql += ")";
    this.appendFilter(query, ctx);
  }
}

/** Creates a `min(expr)` aggregate returning `null` when no rows match. */
export function min<TExpr extends AggregateInput>(expr: TExpr): MinFn<TExpr> {
  return new MinFn(expr);
}

// ============================================================================
// max
// ============================================================================

/** SQL aggregate expression `max(expr)`. */
export class MaxFn<TExpr extends AggregateInput> extends AggregateSqlFn<
  ExprColumns<TExpr>,
  string,
  ExprScalarValue<TExpr> | null,
  HasArg<TExpr>
> {
  constructor(private readonly expr: TExpr) {
    super();
  }

  toDriverValue(value: ExprScalarValue<TExpr> | null): unknown {
    return value;
  }
  toSQLValue(value: ExprScalarValue<TExpr> | null): string {
    if (isCol(this.expr)) return this.expr._toSQLScalar(value);
    return this.expr.toSQLValue(value) as string;
  }
  /**
   * Delegates to the inner expression's own conversion so that the result
   * is deserialized to the same TypeScript type as the wrapped column/function.
   */
  fromDriverValue(value: unknown): ExprScalarValue<TExpr> | null {
    if (value === null) return null;
    if (isCol(this.expr))
      return this.expr._fromDriverScalar(value) as ExprScalarValue<TExpr>;
    return this.expr.fromDriverValue(value) as ExprScalarValue<TExpr>;
  }

  /** Appends `max(expr)` to the query SQL. */
  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "max(";
    this.expr.toQuery(query, ctx);
    this.appendOrderBy(query, ctx);
    query.sql += ")";
    this.appendFilter(query, ctx);
  }
}

/** Creates a `max(expr)` aggregate returning `null` when no rows match. */
export function max<TExpr extends AggregateInput>(expr: TExpr): MaxFn<TExpr> {
  return new MaxFn(expr);
}
