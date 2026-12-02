import { is } from "../entity";
import { Arg, type IsArg } from "../query-builders/prepare";
import type { Query, QueryContext } from "../query-builders/query";
import { Sql } from "../sql";
import type { AnyScalarColumn } from "../table";
import type { Or } from "../types";
import {
  type AnySqlFn,
  type ExprColumns,
  type HasAggregateOf,
  type HasArg,
  SqlFn,
  type StrictFnReturn,
} from "./index";
import {
  type NormalizedTypedOperand,
  normalizeTypedScalar,
  type PgTypedOperand,
  type ScalarQueryLike,
  type TypedScalarArg,
} from "./subquery";

/**
 * Union of every valid operand for arithmetic operators:
 * a numeric column or SqlFn, a plain number/bigint literal, an `Arg`, or a typed `Sql`.
 */
export type NumericOperand =
  | PgTypedOperand<"numeric" | "float">
  | ScalarQueryLike
  | number
  | bigint
  | Arg<number>
  | Arg<bigint>
  | Sql<number>
  | Sql<bigint>
  | null;

/** A numeric operand after scalar-query normalization. */
type NormalizedNumeric<T> = NormalizedTypedOperand<T, "numeric" | "float">;

/** Normalizes an operand and narrows it to the numeric expression branch. */
function normalizeNumeric<T extends NumericOperand>(
  operand: TypedScalarArg<T, "numeric" | "float">,
): NormalizedNumeric<T> {
  return normalizeTypedScalar(operand);
}

/**
 * Computes the `THasArg` slot for a two-operand arithmetic expression.
 * Resolves to `true` if either operand embeds an `Arg` or is itself an `Arg`.
 */
export type BinaryOpHasArg<
  TLeft extends NumericOperand,
  TRight extends NumericOperand,
> = Or<Or<HasArg<TLeft>, IsArg<TLeft>>, Or<HasArg<TRight>, IsArg<TRight>>>;

/**
 * Appends a single numeric operand fragment to the query.
 * Handles `null`, `Arg`, literal numbers/bigints, `Sql`, and column/SqlFn operands.
 */
function numericExprToQuery(
  query: Query,
  ctx: QueryContext | undefined,
  operand: NumericOperand,
): void {
  if (operand === null) {
    query.sql += "NULL";
  } else if (is(operand, Arg)) {
    query.addArg(operand);
  } else if (typeof operand === "number" || typeof operand === "bigint") {
    query.sql += operand.toString();
  } else if (operand instanceof Sql) {
    operand.toQuery(query, ctx);
  } else {
    (operand as AnyScalarColumn | AnySqlFn).toQuery(query, ctx);
  }
}

// ============================================================================
// add
// ============================================================================

/** SQL scalar expression `left + right`. */
export class AddFn<
  TLeft extends NumericOperand,
  TRight extends NumericOperand,
  TTsType = StrictFnReturn<[TLeft, TRight], number>,
> extends SqlFn<
  ExprColumns<TLeft> | ExprColumns<TRight>,
  "scalar",
  "numeric",
  TTsType,
  BinaryOpHasArg<TLeft, TRight>,
  HasAggregateOf<TLeft | TRight>
> {
  constructor(
    private readonly left: TLeft,
    private readonly right: TRight,
  ) {
    super(
      SqlFn._hasAggregate(left) || SqlFn._hasAggregate(right),
      SqlFn._hasWindow(left) || SqlFn._hasWindow(right),
    );
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._numericToSQL(value as number | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._numericFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "(";
    numericExprToQuery(query, ctx, this.left);
    query.sql += " + ";
    numericExprToQuery(query, ctx, this.right);
    query.sql += ")";
  }
}

/** Creates a `left + right` expression. */
export function add<
  TLeft extends NumericOperand,
  TRight extends NumericOperand,
>(
  left: TypedScalarArg<TLeft, "numeric" | "float">,
  right: TypedScalarArg<TRight, "numeric" | "float">,
): AddFn<
  NormalizedNumeric<TLeft>,
  NormalizedNumeric<TRight>,
  StrictFnReturn<[NormalizedNumeric<TLeft>, NormalizedNumeric<TRight>], number>
> {
  return new AddFn(normalizeNumeric(left), normalizeNumeric(right));
}

// ============================================================================
// sub
// ============================================================================

/** SQL scalar expression `left - right`. */
export class SubFn<
  TLeft extends NumericOperand,
  TRight extends NumericOperand,
  TTsType = StrictFnReturn<[TLeft, TRight], number>,
> extends SqlFn<
  ExprColumns<TLeft> | ExprColumns<TRight>,
  "scalar",
  "numeric",
  TTsType,
  BinaryOpHasArg<TLeft, TRight>,
  HasAggregateOf<TLeft | TRight>
> {
  constructor(
    private readonly left: TLeft,
    private readonly right: TRight,
  ) {
    super(
      SqlFn._hasAggregate(left) || SqlFn._hasAggregate(right),
      SqlFn._hasWindow(left) || SqlFn._hasWindow(right),
    );
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._numericToSQL(value as number | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._numericFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "(";
    numericExprToQuery(query, ctx, this.left);
    query.sql += " - ";
    numericExprToQuery(query, ctx, this.right);
    query.sql += ")";
  }
}

/** Creates a `left - right` expression. */
export function sub<
  TLeft extends NumericOperand,
  TRight extends NumericOperand,
>(
  left: TypedScalarArg<TLeft, "numeric" | "float">,
  right: TypedScalarArg<TRight, "numeric" | "float">,
): SubFn<
  NormalizedNumeric<TLeft>,
  NormalizedNumeric<TRight>,
  StrictFnReturn<[NormalizedNumeric<TLeft>, NormalizedNumeric<TRight>], number>
> {
  return new SubFn(normalizeNumeric(left), normalizeNumeric(right));
}

// ============================================================================
// mul
// ============================================================================

/** SQL scalar expression `left * right`. */
export class MulFn<
  TLeft extends NumericOperand,
  TRight extends NumericOperand,
  TTsType = StrictFnReturn<[TLeft, TRight], number>,
> extends SqlFn<
  ExprColumns<TLeft> | ExprColumns<TRight>,
  "scalar",
  "numeric",
  TTsType,
  BinaryOpHasArg<TLeft, TRight>,
  HasAggregateOf<TLeft | TRight>
> {
  constructor(
    private readonly left: TLeft,
    private readonly right: TRight,
  ) {
    super(
      SqlFn._hasAggregate(left) || SqlFn._hasAggregate(right),
      SqlFn._hasWindow(left) || SqlFn._hasWindow(right),
    );
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._numericToSQL(value as number | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._numericFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "(";
    numericExprToQuery(query, ctx, this.left);
    query.sql += " * ";
    numericExprToQuery(query, ctx, this.right);
    query.sql += ")";
  }
}

/** Creates a `left * right` expression. */
export function mul<
  TLeft extends NumericOperand,
  TRight extends NumericOperand,
>(
  left: TypedScalarArg<TLeft, "numeric" | "float">,
  right: TypedScalarArg<TRight, "numeric" | "float">,
): MulFn<
  NormalizedNumeric<TLeft>,
  NormalizedNumeric<TRight>,
  StrictFnReturn<[NormalizedNumeric<TLeft>, NormalizedNumeric<TRight>], number>
> {
  return new MulFn(normalizeNumeric(left), normalizeNumeric(right));
}

// ============================================================================
// div
// ============================================================================

/** SQL scalar expression `left / right`. */
export class DivFn<
  TLeft extends NumericOperand,
  TRight extends NumericOperand,
  TTsType = StrictFnReturn<[TLeft, TRight], number>,
> extends SqlFn<
  ExprColumns<TLeft> | ExprColumns<TRight>,
  "scalar",
  "numeric",
  TTsType,
  BinaryOpHasArg<TLeft, TRight>,
  HasAggregateOf<TLeft | TRight>
> {
  constructor(
    private readonly left: TLeft,
    private readonly right: TRight,
  ) {
    super(
      SqlFn._hasAggregate(left) || SqlFn._hasAggregate(right),
      SqlFn._hasWindow(left) || SqlFn._hasWindow(right),
    );
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._numericToSQL(value as number | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._numericFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "(";
    numericExprToQuery(query, ctx, this.left);
    query.sql += " / ";
    numericExprToQuery(query, ctx, this.right);
    query.sql += ")";
  }
}

/** Creates a `left / right` expression. */
export function div<
  TLeft extends NumericOperand,
  TRight extends NumericOperand,
>(
  left: TypedScalarArg<TLeft, "numeric" | "float">,
  right: TypedScalarArg<TRight, "numeric" | "float">,
): DivFn<
  NormalizedNumeric<TLeft>,
  NormalizedNumeric<TRight>,
  StrictFnReturn<[NormalizedNumeric<TLeft>, NormalizedNumeric<TRight>], number>
> {
  return new DivFn(normalizeNumeric(left), normalizeNumeric(right));
}
