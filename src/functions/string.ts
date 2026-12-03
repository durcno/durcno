import { parsePostgresArrayValue } from "../array";
import type { Dimension } from "../columns/common";
import { is } from "../entity";
import { type AnyArg, Arg, type IsArg } from "../query-builders/prepare";
import type { Query, QueryContext } from "../query-builders/query";
import { escLiteral, Sql } from "../sql";
import type { AnyColumn, AnyScalarColumn } from "../table";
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
  type NormalizedOperand,
  type NormalizedTypedOperand,
  normalizeScalar,
  normalizeScalarFn,
  normalizeScalars,
  normalizeTypedScalar,
  type PgTypedOperand,
  type ScalarArg,
  type ScalarQueryLike,
  type TypedScalarArg,
} from "./subquery";

export type TextExpr =
  | PgTypedOperand<"text">
  | ScalarQueryLike
  | string
  | Arg<string>
  | Sql<string>
  | null;

/** Direct text operands for optional arguments; excludes scalar subqueries. */
type OptionalTextExpr = Exclude<TextExpr, ScalarQueryLike>;

/** A text-category column with array dimensions. */
export type TextArrayColumn = AnyColumn & {
  $: { PgType: "text" };
  config: { dimension: Dimension<readonly (number | null)[]> };
};

/** A text array column, expression, literal, placeholder, or raw SQL. */
export type TextArrayExpr =
  | TextArrayColumn
  | (AnySqlFn & { $: { PgType: "text[]" } })
  | readonly (string | null)[]
  | Arg<readonly string[]>
  | Arg<readonly (string | null)[]>
  | Sql<readonly (string | null)[]>
  | null;

/** Element type of `string_to_array` after a `null_string` is supplied. */
type TextArrayElement<TNullString> = [TNullString] extends [null | undefined]
  ? string
  : string | null;

/** Whether a text operand embeds, or is, a prepared placeholder. */
type TextHasArg<T> = Or<IsArg<T>, HasArg<T>>;

/** Columns referenced by a text operand; `never` for literals and placeholders. */
type TextOperandColumns<T> = Extract<ExprColumns<T>, AnyColumn>;

export type ConcatOperand =
  | AnyScalarColumn
  | AnySqlFn
  | ScalarQueryLike
  | Sql
  | AnyArg
  | string
  | number
  | bigint
  | boolean
  | null;

/** A text operand after scalar-query normalization. */
type NormalizedText<T> = NormalizedTypedOperand<T, "text">;

/** A text operand after optional normalization. */
type NormalizedOptionalText<T> = T extends undefined
  ? undefined
  : NormalizedText<T>;

/** A concat operand after scalar-query normalization. */
type NormalizedConcatOperand<T> = NormalizedOperand<T, AnySqlFn>;

/** A tuple of concat operands after scalar-query normalization. */
type NormalizedConcatOperands<TExprs extends readonly ConcatOperand[]> = {
  [K in keyof TExprs]: NormalizedConcatOperand<TExprs[K]>;
};

export type HasArgInTuple<TTuple extends readonly unknown[]> =
  TTuple extends readonly [infer Head, ...infer Tail]
    ? Or<Or<IsArg<Head>, HasArg<Head>>, HasArgInTuple<Tail>>
    : false;

/** Normalizes a text operand and narrows it to the text expression branch. */
function normalizeText<T extends TextExpr>(
  expr: TypedScalarArg<T, "text">,
): NormalizedText<T> {
  return normalizeTypedScalar(expr);
}

/** Normalizes an optional text operand, preserving `undefined`. */
function normalizeOptionalText<T extends TextExpr>(
  expr: T | undefined,
): NormalizedText<T> | undefined {
  return expr === undefined
    ? undefined
    : (normalizeScalar(expr) as NormalizedText<T>);
}

/** Normalizes a concat operand. */
function normalizeConcatOperand<T extends ConcatOperand>(
  operand: ScalarArg<T>,
): NormalizedConcatOperand<T> {
  return normalizeScalarFn(operand);
}

/** Normalizes a concat operand tuple. */
function normalizeConcatOperands<TExprs extends readonly ConcatOperand[]>(
  exprs: TExprs,
): NormalizedConcatOperands<TExprs> {
  return normalizeScalars(exprs) as unknown as NormalizedConcatOperands<TExprs>;
}

function appendTextExpr(query: Query, expr: ConcatOperand, ctx?: QueryContext) {
  if (expr === null) {
    query.sql += "NULL";
  } else if (typeof expr === "string") {
    query.sql += `'${expr.replace(/'/g, "''")}'`;
  } else if (typeof expr === "number" || typeof expr === "bigint") {
    query.sql += expr.toString();
  } else if (typeof expr === "boolean") {
    query.sql += expr ? "TRUE" : "FALSE";
  } else if (is(expr, Arg)) {
    query.addArg(expr);
  } else if (expr instanceof Sql) {
    expr.toQuery(query, ctx);
  } else {
    (expr as AnyScalarColumn | AnySqlFn).toQuery(query, ctx);
  }
}

/** Appends an integer literal, a prepared placeholder, or `NULL`. */
function appendIntegerExpr(
  query: Query,
  value: number | Arg<number> | null,
): void {
  if (value === null) {
    query.sql += "NULL";
  } else if (is(value, Arg)) {
    query.addArg(value);
  } else {
    query.sql += value.toString();
  }
}

/** Renders a text array as a PostgreSQL array literal. */
export function textArrayToSQL(
  value: readonly (string | null)[] | null,
): string {
  if (value === null) return "NULL";
  if (value.length === 0) return "ARRAY[]::text[]";
  let sql = "ARRAY[";
  for (let i = 0; i < value.length; i++) {
    if (i !== 0) sql += ", ";
    const item = value[i];
    sql += item === null ? "NULL" : `'${escLiteral(item)}'`;
  }
  return `${sql}]`;
}

/** Appends a text array operand, casting a bare `NULL` to `text[]`. */
function appendTextArrayExpr(
  query: Query,
  expr: TextArrayExpr,
  ctx?: QueryContext,
): void {
  if (expr === null) {
    query.sql += "NULL::text[]";
  } else if (is(expr, Arg)) {
    query.addArg(expr, expr.cast ?? "text[]");
  } else if (Array.isArray(expr)) {
    query.sql += textArrayToSQL(expr);
  } else if (expr instanceof Sql) {
    expr.toQuery(query, ctx);
  } else {
    (expr as TextArrayColumn | AnySqlFn).toQuery(query, ctx);
  }
}

// ============================================================================
// length
// ============================================================================

/** SQL scalar expression `length(expr)`. */
export class LengthFn<
  TExpr extends TextExpr,
  TTsType = StrictFnReturn<[TExpr], number>,
> extends SqlFn<
  ExprColumns<TExpr>,
  "scalar",
  "numeric",
  TTsType,
  Or<IsArg<TExpr>, HasArg<TExpr>>,
  HasAggregateOf<TExpr>
> {
  constructor(private readonly expr: TExpr) {
    super(SqlFn._hasAggregate(expr), SqlFn._hasWindow(expr));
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
    query.sql += "length(";
    appendTextExpr(query, this.expr, ctx);
    query.sql += ")";
  }
}

/** Creates a `length(expr)` expression returning the character count. */
export function length<TExpr extends TextExpr>(
  expr: TypedScalarArg<TExpr, "text">,
): LengthFn<
  NormalizedText<TExpr>,
  StrictFnReturn<[NormalizedText<TExpr>], number>
> {
  return new LengthFn(normalizeText(expr));
}

// ============================================================================
// lower
// ============================================================================

/** SQL scalar expression `lower(expr)`. */
export class LowerFn<
  TExpr extends TextExpr,
  TTsType = StrictFnReturn<[TExpr], string>,
> extends SqlFn<
  ExprColumns<TExpr>,
  "scalar",
  "text",
  TTsType,
  Or<IsArg<TExpr>, HasArg<TExpr>>,
  HasAggregateOf<TExpr>
> {
  constructor(private readonly expr: TExpr) {
    super(SqlFn._hasAggregate(expr), SqlFn._hasWindow(expr));
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._stringToSQL(value as string | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._stringFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "lower(";
    appendTextExpr(query, this.expr, ctx);
    query.sql += ")";
  }
}

/** Creates a `lower(expr)` expression. */
export function lower<TExpr extends TextExpr>(
  expr: TypedScalarArg<TExpr, "text">,
): LowerFn<
  NormalizedText<TExpr>,
  StrictFnReturn<[NormalizedText<TExpr>], string>
> {
  return new LowerFn(normalizeText(expr));
}

// ============================================================================
// upper
// ============================================================================

/** SQL scalar expression `upper(expr)`. */
export class UpperFn<
  TExpr extends TextExpr,
  TTsType = StrictFnReturn<[TExpr], string>,
> extends SqlFn<
  ExprColumns<TExpr>,
  "scalar",
  "text",
  TTsType,
  Or<IsArg<TExpr>, HasArg<TExpr>>,
  HasAggregateOf<TExpr>
> {
  constructor(private readonly expr: TExpr) {
    super(SqlFn._hasAggregate(expr), SqlFn._hasWindow(expr));
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._stringToSQL(value as string | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._stringFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "upper(";
    appendTextExpr(query, this.expr, ctx);
    query.sql += ")";
  }
}

/** Creates an `upper(expr)` expression. */
export function upper<TExpr extends TextExpr>(
  expr: TypedScalarArg<TExpr, "text">,
): UpperFn<
  NormalizedText<TExpr>,
  StrictFnReturn<[NormalizedText<TExpr>], string>
> {
  return new UpperFn(normalizeText(expr));
}

// ============================================================================
// trim
// ============================================================================

/** SQL scalar expression `trim(expr)`. */
export class TrimFn<
  TExpr extends TextExpr,
  TTsType = StrictFnReturn<[TExpr], string>,
> extends SqlFn<
  ExprColumns<TExpr>,
  "scalar",
  "text",
  TTsType,
  Or<IsArg<TExpr>, HasArg<TExpr>>,
  HasAggregateOf<TExpr>
> {
  constructor(private readonly expr: TExpr) {
    super(SqlFn._hasAggregate(expr), SqlFn._hasWindow(expr));
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._stringToSQL(value as string | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._stringFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "trim(";
    appendTextExpr(query, this.expr, ctx);
    query.sql += ")";
  }
}

/** Creates a `trim(expr)` expression removing leading and trailing whitespace. */
export function trim<TExpr extends TextExpr>(
  expr: TypedScalarArg<TExpr, "text">,
): TrimFn<
  NormalizedText<TExpr>,
  StrictFnReturn<[NormalizedText<TExpr>], string>
> {
  return new TrimFn(normalizeText(expr));
}

// ============================================================================
// left
// ============================================================================

/** SQL scalar expression `left(expr, n)`. */
export class LeftFn<
  TExpr extends TextExpr,
  TN extends number | Arg<number> | null = number,
  TTsType = StrictFnReturn<[TExpr, TN], string>,
> extends SqlFn<
  ExprColumns<TExpr>,
  "scalar",
  "text",
  TTsType,
  Or<
    TExpr extends string | Arg<string> ? IsArg<TExpr> : HasArg<TExpr>,
    IsArg<TN>
  >,
  HasAggregateOf<TExpr>
> {
  constructor(
    private readonly expr: TExpr,
    private readonly n: TN,
  ) {
    super(SqlFn._hasAggregate(expr), SqlFn._hasWindow(expr));
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._stringToSQL(value as string | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._stringFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "left(";
    appendTextExpr(query, this.expr, ctx);
    query.sql += ", ";
    if (this.n === null) {
      query.sql += "NULL";
    } else if (is(this.n, Arg)) {
      query.addArg(this.n);
    } else {
      query.sql += (this.n as number).toString();
    }
    query.sql += ")";
  }
}

/** Creates a `left(expr, n)` expression returning the first `n` characters. */
export function left<TExpr extends TextExpr>(
  expr: TypedScalarArg<TExpr, "text">,
  n: number,
): LeftFn<
  NormalizedText<TExpr>,
  number,
  StrictFnReturn<[NormalizedText<TExpr>, number], string>
>;
export function left<TExpr extends TextExpr>(
  expr: TypedScalarArg<TExpr, "text">,
  n: Arg<number>,
): LeftFn<
  NormalizedText<TExpr>,
  Arg<number>,
  StrictFnReturn<[NormalizedText<TExpr>, Arg<number>], string>
>;
export function left<TExpr extends TextExpr>(
  expr: TypedScalarArg<TExpr, "text">,
  n: null,
): LeftFn<NormalizedText<TExpr>, null, null>;
export function left<
  TExpr extends TextExpr,
  TN extends number | Arg<number> | null,
>(
  expr: TypedScalarArg<TExpr, "text">,
  n: TN,
): LeftFn<
  NormalizedText<TExpr>,
  TN,
  StrictFnReturn<[NormalizedText<TExpr>, TN], string>
>;
export function left<TExpr extends TextExpr>(
  expr: TypedScalarArg<TExpr, "text">,
  n: number | Arg<number> | null,
): LeftFn<
  NormalizedText<TExpr>,
  typeof n,
  StrictFnReturn<[NormalizedText<TExpr>, typeof n], string>
> {
  return new LeftFn(normalizeText(expr), n);
}

// ============================================================================
// right
// ============================================================================

/** SQL scalar expression `right(expr, n)`. */
export class RightFn<
  TExpr extends TextExpr,
  TN extends number | Arg<number> | null = number,
  TTsType = StrictFnReturn<[TExpr, TN], string>,
> extends SqlFn<
  ExprColumns<TExpr>,
  "scalar",
  "text",
  TTsType,
  Or<
    TExpr extends string | Arg<string> ? IsArg<TExpr> : HasArg<TExpr>,
    IsArg<TN>
  >,
  HasAggregateOf<TExpr>
> {
  constructor(
    private readonly expr: TExpr,
    private readonly n: TN,
  ) {
    super(SqlFn._hasAggregate(expr), SqlFn._hasWindow(expr));
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._stringToSQL(value as string | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._stringFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "right(";
    appendTextExpr(query, this.expr, ctx);
    query.sql += ", ";
    if (this.n === null) {
      query.sql += "NULL";
    } else if (is(this.n, Arg)) {
      query.addArg(this.n);
    } else {
      query.sql += (this.n as number).toString();
    }
    query.sql += ")";
  }
}

/** Creates a `right(expr, n)` expression returning the last `n` characters. */
export function right<TExpr extends TextExpr>(
  expr: TypedScalarArg<TExpr, "text">,
  n: number,
): RightFn<
  NormalizedText<TExpr>,
  number,
  StrictFnReturn<[NormalizedText<TExpr>, number], string>
>;
export function right<TExpr extends TextExpr>(
  expr: TypedScalarArg<TExpr, "text">,
  n: Arg<number>,
): RightFn<
  NormalizedText<TExpr>,
  Arg<number>,
  StrictFnReturn<[NormalizedText<TExpr>, Arg<number>], string>
>;
export function right<TExpr extends TextExpr>(
  expr: TypedScalarArg<TExpr, "text">,
  n: null,
): RightFn<NormalizedText<TExpr>, null, null>;
export function right<
  TExpr extends TextExpr,
  TN extends number | Arg<number> | null,
>(
  expr: TypedScalarArg<TExpr, "text">,
  n: TN,
): RightFn<
  NormalizedText<TExpr>,
  TN,
  StrictFnReturn<[NormalizedText<TExpr>, TN], string>
>;
export function right<TExpr extends TextExpr>(
  expr: TypedScalarArg<TExpr, "text">,
  n: number | Arg<number> | null,
): RightFn<
  NormalizedText<TExpr>,
  typeof n,
  StrictFnReturn<[NormalizedText<TExpr>, typeof n], string>
> {
  return new RightFn(normalizeText(expr), n);
}

// ============================================================================
// position
// ============================================================================

/** SQL scalar expression `position(search IN expr)`. */
export class PositionFn<
  TExpr extends TextExpr,
  TSearch extends string | Arg<string> | null,
  TTsType = StrictFnReturn<[TExpr, TSearch], number>,
> extends SqlFn<
  ExprColumns<TExpr>,
  "scalar",
  "numeric",
  TTsType,
  Or<
    TExpr extends string | Arg<string> ? IsArg<TExpr> : HasArg<TExpr>,
    IsArg<TSearch>
  >,
  HasAggregateOf<TExpr>
> {
  constructor(
    private readonly expr: TExpr,
    private readonly search: TSearch,
  ) {
    super(SqlFn._hasAggregate(expr), SqlFn._hasWindow(expr));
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
    query.sql += "strpos(";
    appendTextExpr(query, this.expr, ctx);
    query.sql += ", ";
    if (this.search === null) {
      query.sql += "NULL";
    } else if (is(this.search, Arg<string>)) {
      query.addArg(this.search);
    } else {
      query.sql += `'${this.search.replace(/'/g, "''")}'`;
    }
    query.sql += ")";
  }
}

/** Creates a `position(search IN expr)` expression; returns 0 when not found. */
export function position<
  TExpr extends TextExpr,
  TSearch extends string | Arg<string> | null,
>(
  expr: TypedScalarArg<TExpr, "text">,
  search: TSearch,
): PositionFn<
  NormalizedText<TExpr>,
  TSearch,
  StrictFnReturn<[NormalizedText<TExpr>, TSearch], number>
> {
  return new PositionFn(normalizeText(expr), search);
}

// ============================================================================
// substr
// ============================================================================

/** SQL scalar expression `substr(expr, start[, count])`. */
export class SubstrFn<
  TExpr extends TextExpr,
  TStart extends number | Arg<number> | null = number,
  TCount extends number | Arg<number> | null | undefined = undefined,
  TTsType = TCount extends undefined
    ? StrictFnReturn<[TExpr, TStart], string>
    : StrictFnReturn<[TExpr, TStart, TCount], string>,
> extends SqlFn<
  ExprColumns<TExpr>,
  "scalar",
  "text",
  TTsType,
  Or<TextHasArg<TExpr>, Or<IsArg<TStart>, IsArg<TCount>>>,
  HasAggregateOf<TExpr>
> {
  constructor(
    private readonly expr: TExpr,
    private readonly start: TStart,
    private readonly count?: TCount,
  ) {
    super(SqlFn._hasAggregate(expr), SqlFn._hasWindow(expr));
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._stringToSQL(value as string | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._stringFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "substr(";
    appendTextExpr(query, this.expr, ctx);
    query.sql += ", ";
    appendIntegerExpr(query, this.start);
    const count = this.count;
    if (count !== undefined) {
      query.sql += ", ";
      appendIntegerExpr(query, count as number | Arg<number> | null);
    }
    query.sql += ")";
  }
}

/** Creates a `substr(expr, start)` expression extending to the end of the string. */
export function substr<
  TExpr extends TextExpr,
  TStart extends number | Arg<number> | null,
>(
  expr: TypedScalarArg<TExpr, "text">,
  start: TStart,
): SubstrFn<
  NormalizedText<TExpr>,
  TStart,
  undefined,
  StrictFnReturn<[NormalizedText<TExpr>, TStart], string>
>;
/** Creates a `substr(expr, start, count)` expression. */
export function substr<
  TExpr extends TextExpr,
  TStart extends number | Arg<number> | null,
  TCount extends number | Arg<number> | null,
>(
  expr: TypedScalarArg<TExpr, "text">,
  start: TStart,
  count: TCount,
): SubstrFn<
  NormalizedText<TExpr>,
  TStart,
  TCount,
  StrictFnReturn<[NormalizedText<TExpr>, TStart, TCount], string>
>;
export function substr<
  TExpr extends TextExpr,
  TStart extends number | Arg<number> | null,
  TCount extends number | Arg<number> | null | undefined = undefined,
>(
  expr: TypedScalarArg<TExpr, "text">,
  start: TStart,
  count?: TCount,
): SubstrFn<
  NormalizedText<TExpr>,
  TStart,
  TCount,
  TCount extends undefined
    ? StrictFnReturn<[NormalizedText<TExpr>, TStart], string>
    : StrictFnReturn<[NormalizedText<TExpr>, TStart, TCount], string>
> {
  return new SubstrFn(normalizeText(expr), start, count);
}

// ============================================================================
// replace
// ============================================================================

/** SQL scalar expression `replace(expr, from, to)`. */
export class ReplaceFn<
  TExpr extends TextExpr,
  TFrom extends TextExpr,
  TTo extends TextExpr,
  TTsType = StrictFnReturn<[TExpr, TFrom, TTo], string>,
> extends SqlFn<
  ExprColumns<TExpr> | ExprColumns<TFrom> | ExprColumns<TTo>,
  "scalar",
  "text",
  TTsType,
  Or<Or<TextHasArg<TExpr>, TextHasArg<TFrom>>, TextHasArg<TTo>>,
  HasAggregateOf<TExpr | TFrom | TTo>
> {
  constructor(
    private readonly expr: TExpr,
    private readonly from: TFrom,
    private readonly to: TTo,
  ) {
    super(
      SqlFn._hasAggregate(expr) ||
        SqlFn._hasAggregate(from) ||
        SqlFn._hasAggregate(to),
      SqlFn._hasWindow(expr) || SqlFn._hasWindow(from) || SqlFn._hasWindow(to),
    );
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._stringToSQL(value as string | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._stringFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "replace(";
    appendTextExpr(query, this.expr, ctx);
    query.sql += ", ";
    appendTextExpr(query, this.from, ctx);
    query.sql += ", ";
    appendTextExpr(query, this.to, ctx);
    query.sql += ")";
  }
}

/** Creates a `replace(expr, from, to)` expression replacing every occurrence. */
export function replace<
  TExpr extends TextExpr,
  TFrom extends TextExpr,
  TTo extends TextExpr,
>(
  expr: TypedScalarArg<TExpr, "text">,
  from: TypedScalarArg<TFrom, "text">,
  to: TypedScalarArg<TTo, "text">,
): ReplaceFn<
  NormalizedText<TExpr>,
  NormalizedText<TFrom>,
  NormalizedText<TTo>,
  StrictFnReturn<
    [NormalizedText<TExpr>, NormalizedText<TFrom>, NormalizedText<TTo>],
    string
  >
> {
  return new ReplaceFn(
    normalizeText(expr),
    normalizeText(from),
    normalizeText(to),
  );
}

// ============================================================================
// split_part
// ============================================================================

/** SQL scalar expression `split_part(expr, delimiter, n)`. */
export class SplitPartFn<
  TExpr extends TextExpr,
  TDelimiter extends TextExpr,
  TN extends number | Arg<number> | null = number,
  TTsType = StrictFnReturn<[TExpr, TDelimiter, TN], string>,
> extends SqlFn<
  ExprColumns<TExpr> | ExprColumns<TDelimiter>,
  "scalar",
  "text",
  TTsType,
  Or<Or<TextHasArg<TExpr>, TextHasArg<TDelimiter>>, IsArg<TN>>,
  HasAggregateOf<TExpr | TDelimiter>
> {
  constructor(
    private readonly expr: TExpr,
    private readonly delimiter: TDelimiter,
    private readonly n: TN,
  ) {
    super(
      SqlFn._hasAggregate(expr) || SqlFn._hasAggregate(delimiter),
      SqlFn._hasWindow(expr) || SqlFn._hasWindow(delimiter),
    );
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._stringToSQL(value as string | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._stringFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "split_part(";
    appendTextExpr(query, this.expr, ctx);
    query.sql += ", ";
    appendTextExpr(query, this.delimiter, ctx);
    query.sql += ", ";
    appendIntegerExpr(query, this.n);
    query.sql += ")";
  }
}

/** Creates a `split_part(expr, delimiter, n)` expression returning the nth field. */
export function splitPart<
  TExpr extends TextExpr,
  TDelimiter extends TextExpr,
  TN extends number | Arg<number> | null,
>(
  expr: TypedScalarArg<TExpr, "text">,
  delimiter: TypedScalarArg<TDelimiter, "text">,
  n: TN,
): SplitPartFn<
  NormalizedText<TExpr>,
  NormalizedText<TDelimiter>,
  TN,
  StrictFnReturn<
    [NormalizedText<TExpr>, NormalizedText<TDelimiter>, TN],
    string
  >
> {
  return new SplitPartFn(normalizeText(expr), normalizeText(delimiter), n);
}

// ============================================================================
// string_to_array
// ============================================================================

/** SQL scalar expression `string_to_array(expr, delimiter[, nullString])`. */
export class StringToArrayFn<
  TExpr extends TextExpr,
  TDelimiter extends TextExpr,
  TNullString extends OptionalTextExpr | undefined = undefined,
  TElement extends string | null = TextArrayElement<TNullString>,
  TTsType = StrictFnReturn<[TExpr], TElement[]>,
> extends SqlFn<
  | ExprColumns<TExpr>
  | ExprColumns<TDelimiter>
  | TextOperandColumns<TNullString>,
  "scalar",
  "text[]",
  TTsType,
  Or<Or<TextHasArg<TExpr>, TextHasArg<TDelimiter>>, TextHasArg<TNullString>>,
  HasAggregateOf<TExpr | TDelimiter | TNullString>
> {
  constructor(
    private readonly expr: TExpr,
    private readonly delimiter: TDelimiter,
    private readonly nullString?: TNullString,
  ) {
    super(
      SqlFn._hasAggregate(expr) ||
        SqlFn._hasAggregate(delimiter) ||
        SqlFn._hasAggregate(nullString),
      SqlFn._hasWindow(expr) ||
        SqlFn._hasWindow(delimiter) ||
        SqlFn._hasWindow(nullString),
    );
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return textArrayToSQL(value as readonly (string | null)[] | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return parsePostgresArrayValue(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "string_to_array(";
    appendTextExpr(query, this.expr, ctx);
    query.sql += ", ";
    appendTextExpr(query, this.delimiter, ctx);
    if (this.nullString !== undefined) {
      query.sql += ", ";
      appendTextExpr(query, this.nullString as TextExpr, ctx);
    }
    query.sql += ")";
  }
}

/**
 * Creates a `string_to_array(expr, delimiter[, nullString])` expression.
 *
 * A `null` delimiter splits into individual characters; a non-null
 * `nullString` turns matching fields into `null` array elements.
 */
export function stringToArray<
  TExpr extends TextExpr,
  TDelimiter extends TextExpr,
  TNullString extends OptionalTextExpr | undefined = undefined,
>(
  expr: TypedScalarArg<TExpr, "text">,
  delimiter: TypedScalarArg<TDelimiter, "text">,
  nullString?: TNullString,
): StringToArrayFn<
  NormalizedText<TExpr>,
  NormalizedText<TDelimiter>,
  NormalizedOptionalText<TNullString>,
  TextArrayElement<NormalizedOptionalText<TNullString>>,
  StrictFnReturn<
    [NormalizedText<TExpr>],
    TextArrayElement<NormalizedOptionalText<TNullString>>[]
  >
> {
  return new StringToArrayFn(
    normalizeText(expr),
    normalizeText(delimiter),
    normalizeOptionalText(nullString) as
      | NormalizedOptionalText<TNullString>
      | undefined,
  );
}

// ============================================================================
// array_to_string
// ============================================================================

/** SQL scalar expression `array_to_string(array, delimiter[, nullString])`. */
export class ArrayToStringFn<
  TArray extends TextArrayExpr,
  TDelimiter extends TextExpr,
  TNullString extends OptionalTextExpr | undefined = undefined,
  TTsType = StrictFnReturn<[TArray, TDelimiter], string>,
> extends SqlFn<
  | ExprColumns<TArray>
  | ExprColumns<TDelimiter>
  | TextOperandColumns<TNullString>,
  "scalar",
  "text",
  TTsType,
  Or<Or<TextHasArg<TArray>, TextHasArg<TDelimiter>>, TextHasArg<TNullString>>,
  HasAggregateOf<TArray | TDelimiter | TNullString>
> {
  constructor(
    private readonly array: TArray,
    private readonly delimiter: TDelimiter,
    private readonly nullString?: TNullString,
  ) {
    super(
      SqlFn._hasAggregate(array) ||
        SqlFn._hasAggregate(delimiter) ||
        SqlFn._hasAggregate(nullString),
      SqlFn._hasWindow(array) ||
        SqlFn._hasWindow(delimiter) ||
        SqlFn._hasWindow(nullString),
    );
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._stringToSQL(value as string | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._stringFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "array_to_string(";
    appendTextArrayExpr(query, this.array, ctx);
    query.sql += ", ";
    appendTextExpr(query, this.delimiter, ctx);
    if (this.nullString !== undefined) {
      query.sql += ", ";
      appendTextExpr(query, this.nullString as TextExpr, ctx);
    }
    query.sql += ")";
  }
}

/**
 * Creates an `array_to_string(array, delimiter[, nullString])` expression.
 *
 * A `null` delimiter returns `null`; `null` array entries are omitted unless
 * a non-null `nullString` replaces them.
 */
export function arrayToString<
  TArray extends TextArrayExpr,
  TDelimiter extends TextExpr,
  TNullString extends OptionalTextExpr | undefined = undefined,
>(
  array: TArray,
  delimiter: TypedScalarArg<TDelimiter, "text">,
  nullString?: TNullString,
): ArrayToStringFn<
  TArray,
  NormalizedText<TDelimiter>,
  NormalizedOptionalText<TNullString>,
  StrictFnReturn<[TArray, NormalizedText<TDelimiter>], string>
> {
  return new ArrayToStringFn(
    array,
    normalizeText(delimiter),
    normalizeOptionalText(nullString) as
      | NormalizedOptionalText<TNullString>
      | undefined,
  );
}

// ============================================================================
// regexp_split_to_array
// ============================================================================

/** Result type of `regexp_split_to_array` with optional flags. */
type RegexpSplitReturn<TExpr, TPattern, TFlags> = TFlags extends undefined
  ? StrictFnReturn<[TExpr, TPattern], string[]>
  : StrictFnReturn<[TExpr, TPattern, TFlags], string[]>;

/** SQL scalar expression `regexp_split_to_array(expr, pattern[, flags])`. */
export class RegexpSplitToArrayFn<
  TExpr extends TextExpr,
  TPattern extends TextExpr,
  TFlags extends OptionalTextExpr | undefined = undefined,
  TTsType = RegexpSplitReturn<TExpr, TPattern, TFlags>,
> extends SqlFn<
  ExprColumns<TExpr> | ExprColumns<TPattern> | TextOperandColumns<TFlags>,
  "scalar",
  "text[]",
  TTsType,
  Or<Or<TextHasArg<TExpr>, TextHasArg<TPattern>>, TextHasArg<TFlags>>,
  HasAggregateOf<TExpr | TPattern | TFlags>
> {
  constructor(
    private readonly expr: TExpr,
    private readonly pattern: TPattern,
    private readonly flags?: TFlags,
  ) {
    super(
      SqlFn._hasAggregate(expr) ||
        SqlFn._hasAggregate(pattern) ||
        SqlFn._hasAggregate(flags),
      SqlFn._hasWindow(expr) ||
        SqlFn._hasWindow(pattern) ||
        SqlFn._hasWindow(flags),
    );
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return textArrayToSQL(value as readonly (string | null)[] | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return parsePostgresArrayValue(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "regexp_split_to_array(";
    appendTextExpr(query, this.expr, ctx);
    query.sql += ", ";
    appendTextExpr(query, this.pattern, ctx);
    if (this.flags !== undefined) {
      query.sql += ", ";
      appendTextExpr(query, this.flags as TextExpr, ctx);
    }
    query.sql += ")";
  }
}

/** Creates a `regexp_split_to_array(expr, pattern[, flags])` expression. */
export function regexpSplitToArray<
  TExpr extends TextExpr,
  TPattern extends TextExpr,
  TFlags extends OptionalTextExpr | undefined = undefined,
>(
  expr: TypedScalarArg<TExpr, "text">,
  pattern: TypedScalarArg<TPattern, "text">,
  flags?: TFlags,
): RegexpSplitToArrayFn<
  NormalizedText<TExpr>,
  NormalizedText<TPattern>,
  NormalizedOptionalText<TFlags>,
  RegexpSplitReturn<
    NormalizedText<TExpr>,
    NormalizedText<TPattern>,
    NormalizedOptionalText<TFlags>
  >
> {
  return new RegexpSplitToArrayFn(
    normalizeText(expr),
    normalizeText(pattern),
    normalizeOptionalText(flags) as NormalizedOptionalText<TFlags> | undefined,
  );
}

// ============================================================================
// concat
// ============================================================================

/** SQL scalar expression `concat(...)`. */
export class ConcatFn<
  TExprs extends readonly ConcatOperand[],
  THasArg extends boolean = HasArgInTuple<TExprs>,
> extends SqlFn<
  ExprColumns<TExprs[number]>,
  "scalar",
  "text",
  string,
  THasArg,
  HasAggregateOf<TExprs[number]>
> {
  constructor(private readonly exprs: TExprs) {
    super(SqlFn._hasAggregate(exprs), SqlFn._hasWindow(exprs));
  }

  toDriverValue(value: string | null): unknown {
    return value;
  }
  toSQLValue(value: string | null): string {
    return SqlFn._stringToSQL(value);
  }
  fromDriverValue(value: unknown): string | null {
    return SqlFn._stringFromDriver(value);
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "concat(";
    const exprs = this.exprs;
    for (let i = 0; i < exprs.length; i++) {
      if (i !== 0) query.sql += ", ";
      appendTextExpr(query, exprs[i], ctx);
    }
    query.sql += ")";
  }
}

/** Creates a `concat(...)` expression; `NULL` arguments are ignored. */
export function concat<
  TExprs extends readonly [ConcatOperand, ...ConcatOperand[]],
>(
  ...exprs: TExprs & { [K in keyof TExprs]: ScalarArg<TExprs[K]> }
): ConcatFn<
  NormalizedConcatOperands<TExprs>,
  HasArgInTuple<NormalizedConcatOperands<TExprs>>
> {
  return new ConcatFn<
    NormalizedConcatOperands<TExprs>,
    HasArgInTuple<NormalizedConcatOperands<TExprs>>
  >(normalizeConcatOperands<TExprs>(exprs));
}

// ============================================================================
// concat_ws
// ============================================================================

/** SQL scalar expression `concat_ws(separator, ...)`. */
export class ConcatWsFn<
  TSep extends ConcatOperand,
  TExprs extends readonly ConcatOperand[],
  TTsType = StrictFnReturn<[TSep], string>,
  THasArg extends boolean = Or<
    Or<IsArg<TSep>, HasArg<TSep>>,
    HasArgInTuple<TExprs>
  >,
> extends SqlFn<
  ExprColumns<TSep> | ExprColumns<TExprs[number]>,
  "scalar",
  "text",
  TTsType,
  THasArg,
  HasAggregateOf<TSep | TExprs[number]>
> {
  constructor(
    private readonly sep: TSep,
    private readonly exprs: TExprs,
  ) {
    super(
      SqlFn._hasAggregate(sep) || SqlFn._hasAggregate(exprs),
      SqlFn._hasWindow(sep) || SqlFn._hasWindow(exprs),
    );
  }

  toDriverValue(value: TTsType | null): unknown {
    return value;
  }
  toSQLValue(value: TTsType | null): string {
    return SqlFn._stringToSQL(value as string | null);
  }
  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._stringFromDriver(value) as TTsType | null;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "concat_ws(";
    appendTextExpr(query, this.sep, ctx);
    const exprs = this.exprs;
    if (exprs.length > 0) {
      query.sql += ", ";
      for (let i = 0; i < exprs.length; i++) {
        if (i !== 0) query.sql += ", ";
        appendTextExpr(query, exprs[i], ctx);
      }
    }
    query.sql += ")";
  }
}

/** Creates a `concat_ws(separator, ...)` expression; returns `NULL` when the separator is `NULL`. */
export function concatWs<
  TSep extends ConcatOperand,
  TExprs extends readonly [ConcatOperand, ...ConcatOperand[]],
>(
  sep: ScalarArg<TSep>,
  ...exprs: TExprs & { [K in keyof TExprs]: ScalarArg<TExprs[K]> }
): ConcatWsFn<
  NormalizedConcatOperand<TSep>,
  NormalizedConcatOperands<TExprs>,
  StrictFnReturn<[NormalizedConcatOperand<TSep>], string>,
  Or<
    Or<IsArg<TSep>, HasArg<NormalizedConcatOperand<TSep>>>,
    HasArgInTuple<NormalizedConcatOperands<TExprs>>
  >
> {
  return new ConcatWsFn<
    NormalizedConcatOperand<TSep>,
    NormalizedConcatOperands<TExprs>,
    StrictFnReturn<[NormalizedConcatOperand<TSep>], string>,
    Or<
      Or<IsArg<TSep>, HasArg<NormalizedConcatOperand<TSep>>>,
      HasArgInTuple<NormalizedConcatOperands<TExprs>>
    >
  >(normalizeConcatOperand(sep), normalizeConcatOperands<TExprs>(exprs));
}
