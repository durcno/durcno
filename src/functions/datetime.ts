import type { Arg, IsArg } from "../query-builders/prepare";
import type { Query, QueryContext } from "../query-builders/query";
import type { Sql } from "../sql";
import type { AnyColumn } from "../table";
import type { Or } from "../types";
import {
  appendOperand,
  type ExprColumns,
  type HasAggregateOf,
  type HasArg,
  SqlFn,
  type StrictFnReturn,
} from "./index";
import type { TextExpr } from "./string";
import {
  type NormalizedTypedOperand,
  normalizeScalar,
  normalizeTypedScalar,
  type PgTypedOperand,
  type ScalarQueryLike,
  type TypedScalarArg,
} from "./subquery";

/** Date/time expressions accepted by the temporal arithmetic functions. */
export type TemporalExpr =
  | PgTypedOperand<"datetime">
  | ScalarQueryLike
  | Date
  | Arg<Date>
  | Sql<Date>
  | null;

/** Time zone operands accepted by `atTimeZone` and `timezone`. */
export type TimeZoneExpr = TextExpr;

/** A temporal operand after scalar-query normalization. */
type NormalizedTemporal<T> = NormalizedTypedOperand<T, "datetime">;

/** A time zone operand after scalar-query normalization. */
type NormalizedZone<T> = NormalizedTypedOperand<T, "text">;

function appendTemporal(
  query: Query,
  expr: TemporalExpr,
  ctx?: QueryContext,
): void {
  appendOperand(query, expr, ctx, {
    argCastFallback: "timestamptz",
    dateCastFallback: "timestamptz",
  });
}

function appendZone(
  query: Query,
  zone: TimeZoneExpr,
  ctx?: QueryContext,
): void {
  appendOperand(query, zone, ctx, { argCastFallback: "text" });
}

function dateFromDriver(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value : new Date(value as string | number);
}

function dateToSQL(value: Date | null): string {
  return value === null ? "NULL" : `'${value.toISOString()}'`;
}

function dateOnlyFromDriver(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return new Date(
      Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()),
    );
  }
  const text = value as string;
  return new Date(text.length === 10 ? `${text}T00:00:00Z` : text);
}

function dateOnlyToSQL(value: Date | null): string {
  return value === null ? "NULL" : `'${value.toISOString().slice(0, 10)}'`;
}

/**
 * Shared base for zero-argument expressions that read the database clock.
 *
 * `now()` and the SQL-standard `CURRENT_*` keywords are expressions, not
 * calls, so subclasses provide the complete SQL fragment.
 */
abstract class ClockSqlFn<TValue, TPgType extends string> extends SqlFn<
  never,
  "scalar",
  TPgType,
  TValue,
  false,
  false
> {
  protected abstract readonly sqlExpression: string;

  /** Clock expressions read no table columns. */
  get referencedColumns(): AnyColumn[] {
    return [];
  }

  toQuery(query: Query): void {
    query.sql += this.sqlExpression;
  }
}

/** Shared conversion for clock expressions that return an instant. */
abstract class ClockDateSqlFn<
  TPgType extends string = "datetime",
> extends ClockSqlFn<Date, TPgType> {
  toDriverValue(value: Date | null): unknown {
    return value;
  }

  toSQLValue(value: Date | null): string {
    return dateToSQL(value);
  }

  fromDriverValue(value: unknown): Date | null {
    return dateFromDriver(value);
  }
}

/** Shared conversion for clock expressions that return time text. */
abstract class ClockStringSqlFn<
  TPgType extends string = "time",
> extends ClockSqlFn<string, TPgType> {
  toDriverValue(value: string | null): unknown {
    return value;
  }

  toSQLValue(value: string | null): string {
    return SqlFn._stringToSQL(value);
  }

  fromDriverValue(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    return value as string;
  }
}

/** Shared conversion for parameterized expressions that return an instant. */
abstract class TemporalDateSqlFn<
  TColumn extends AnyColumn,
  TTsType extends Date | null,
  THasArg extends boolean,
  THasAggregate extends boolean = false,
> extends SqlFn<
  TColumn,
  "scalar",
  "datetime",
  TTsType,
  THasArg,
  THasAggregate
> {
  toDriverValue(value: TTsType | null): unknown {
    return value;
  }

  toSQLValue(value: TTsType | null): string {
    return dateToSQL(value as Date | null);
  }

  fromDriverValue(value: unknown): TTsType | null {
    return dateFromDriver(value) as TTsType | null;
  }
}

/** Shared conversion for parameterized expressions that return a number. */
abstract class TemporalNumberSqlFn<
  TColumn extends AnyColumn,
  TTsType extends number | null,
  THasArg extends boolean,
  THasAggregate extends boolean = false,
> extends SqlFn<TColumn, "scalar", "numeric", TTsType, THasArg, THasAggregate> {
  toDriverValue(value: TTsType | null): unknown {
    return value;
  }

  toSQLValue(value: TTsType | null): string {
    return SqlFn._numericToSQL(value as number | null);
  }

  fromDriverValue(value: unknown): TTsType | null {
    return SqlFn._numericFromDriver(value) as TTsType | null;
  }
}

/** Shared conversion for parameterized expressions that return text. */
abstract class TemporalStringSqlFn<
  TColumn extends AnyColumn,
  TTsType extends string | null,
  THasArg extends boolean,
  THasAggregate extends boolean = false,
> extends SqlFn<TColumn, "scalar", "string", TTsType, THasArg, THasAggregate> {
  toDriverValue(value: TTsType | null): unknown {
    return value;
  }

  toSQLValue(value: TTsType | null): string {
    return SqlFn._stringToSQL(value as string | null);
  }

  fromDriverValue(value: unknown): TTsType | null {
    if (value === null || value === undefined) return null;
    return String(value) as TTsType;
  }
}

// ============================================================================
// now
// ============================================================================

/** SQL scalar expression `now()` — the transaction start time. */
export class NowFn extends ClockDateSqlFn {
  protected readonly sqlExpression = "now()";
}

/** Creates a `now()` expression, the transaction start time. */
export function now(): NowFn {
  return new NowFn();
}

// ============================================================================
// transaction_timestamp
// ============================================================================

/** SQL scalar expression `transaction_timestamp()` — the transaction start time. */
export class TransactionTimestampFn extends ClockDateSqlFn {
  protected readonly sqlExpression = "transaction_timestamp()";
}

/** Creates a `transaction_timestamp()` expression, the same instant as `now()`. */
export function transactionTimestamp(): TransactionTimestampFn {
  return new TransactionTimestampFn();
}

// ============================================================================
// statement_timestamp
// ============================================================================

/** SQL scalar expression `statement_timestamp()` — the statement start time. */
export class StatementTimestampFn extends ClockDateSqlFn {
  protected readonly sqlExpression = "statement_timestamp()";
}

/** Creates a `statement_timestamp()` expression, the start of the current statement. */
export function statementTimestamp(): StatementTimestampFn {
  return new StatementTimestampFn();
}

// ============================================================================
// clock_timestamp
// ============================================================================

/** SQL scalar expression `clock_timestamp()` — the actual current time. */
export class ClockTimestampFn extends ClockDateSqlFn {
  protected readonly sqlExpression = "clock_timestamp()";
}

/** Creates a `clock_timestamp()` expression, the actual time when it is called. */
export function clockTimestamp(): ClockTimestampFn {
  return new ClockTimestampFn();
}

// ============================================================================
// current_timestamp
// ============================================================================

/** SQL scalar expression `current_timestamp` — the transaction start time. */
export class CurrentTimestampFn extends ClockDateSqlFn {
  protected readonly sqlExpression = "current_timestamp";
}

/** Creates a `current_timestamp` expression, the SQL-standard form of `now()`. */
export function currentTimestamp(): CurrentTimestampFn {
  return new CurrentTimestampFn();
}

// ============================================================================
// current_date
// ============================================================================

/** SQL scalar expression `current_date` — the current date. */
export class CurrentDateFn extends ClockDateSqlFn {
  protected readonly sqlExpression = "current_date";

  override toSQLValue(value: Date | null): string {
    return dateOnlyToSQL(value);
  }

  override fromDriverValue(value: unknown): Date | null {
    return dateOnlyFromDriver(value);
  }
}

/** Creates a `current_date` expression, the current date. */
export function currentDate(): CurrentDateFn {
  return new CurrentDateFn();
}

// ============================================================================
// current_time
// ============================================================================

/** SQL scalar expression `current_time` — the current time with time zone. */
export class CurrentTimeFn extends ClockStringSqlFn {
  protected readonly sqlExpression = "current_time";
}

/** Creates a `current_time` expression, the current time with time zone. */
export function currentTime(): CurrentTimeFn {
  return new CurrentTimeFn();
}

// ============================================================================
// localtime
// ============================================================================

/** SQL scalar expression `localtime` — the current time without time zone. */
export class LocalTimeFn extends ClockStringSqlFn {
  protected readonly sqlExpression = "localtime";
}

/** Creates a `localtime` expression, the current time without time zone. */
export function localTime(): LocalTimeFn {
  return new LocalTimeFn();
}

// ============================================================================
// localtimestamp
// ============================================================================

/** SQL scalar expression `localtimestamp` — the current timestamp without time zone. */
export class LocalTimestampFn extends ClockDateSqlFn {
  protected readonly sqlExpression = "localtimestamp";
}

/** Creates a `localtimestamp` expression, the current timestamp without time zone. */
export function localTimestamp(): LocalTimestampFn {
  return new LocalTimestampFn();
}

// ============================================================================
// timeofday
// ============================================================================

/** SQL scalar expression `timeofday()` — the current time as text. */
export class TimeOfDayFn extends ClockStringSqlFn<"string"> {
  protected readonly sqlExpression = "timeofday()";
}

/** Creates a `timeofday()` expression, the current time as text. */
export function timeOfDay(): TimeOfDayFn {
  return new TimeOfDayFn();
}

// ============================================================================
// date_trunc
// ============================================================================

/** Fields accepted by `dateTrunc`. */
export type DateTruncField =
  | "microseconds"
  | "milliseconds"
  | "second"
  | "minute"
  | "hour"
  | "day"
  | "week"
  | "month"
  | "quarter"
  | "year"
  | "decade"
  | "century"
  | "millennium";

/** SQL scalar expression `date_trunc(field, expr)`. */
export class DateTruncFn<
  TExpr extends TemporalExpr,
  TField extends DateTruncField,
  TTsType extends Date | null = StrictFnReturn<[TExpr], Date>,
> extends TemporalDateSqlFn<
  ExprColumns<TExpr>,
  TTsType,
  Or<IsArg<TExpr>, HasArg<TExpr>>,
  HasAggregateOf<TExpr>
> {
  constructor(
    private readonly field: TField,
    private readonly expr: TExpr,
  ) {
    super(SqlFn._hasAggregate(expr), SqlFn._hasWindow(expr));
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "date_trunc('";
    query.sql += this.field;
    query.sql += "', ";
    appendTemporal(query, this.expr, ctx);
    query.sql += ")";
  }
}

/** Creates a `date_trunc(field, expr)` expression. */
export function dateTrunc<
  TExpr extends TemporalExpr,
  TField extends DateTruncField,
>(
  field: TField,
  expr: TypedScalarArg<TExpr, "datetime">,
): DateTruncFn<NormalizedTemporal<TExpr>, TField> {
  return new DateTruncFn(field, normalizeTypedScalar(expr));
}

// ============================================================================
// extract
// ============================================================================

/** Fields accepted by `extract` and `datePart`. */
export type ExtractField =
  | "century"
  | "day"
  | "decade"
  | "dow"
  | "doy"
  | "epoch"
  | "hour"
  | "isodow"
  | "isoyear"
  | "julian"
  | "microseconds"
  | "millennium"
  | "milliseconds"
  | "minute"
  | "month"
  | "quarter"
  | "second"
  | "timezone"
  | "timezone_hour"
  | "timezone_minute"
  | "week"
  | "year";

/** SQL scalar expression `extract(field from expr)`. */
export class ExtractFn<
  TExpr extends TemporalExpr,
  TField extends ExtractField,
  TTsType extends number | null = StrictFnReturn<[TExpr], number>,
> extends TemporalNumberSqlFn<
  ExprColumns<TExpr>,
  TTsType,
  Or<IsArg<TExpr>, HasArg<TExpr>>,
  HasAggregateOf<TExpr>
> {
  constructor(
    private readonly field: TField,
    private readonly expr: TExpr,
  ) {
    super(SqlFn._hasAggregate(expr), SqlFn._hasWindow(expr));
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "extract(";
    query.sql += this.field;
    query.sql += " from ";
    appendTemporal(query, this.expr, ctx);
    query.sql += ")";
  }
}

/** Creates an `extract(field from expr)` expression. */
export function extract<
  TExpr extends TemporalExpr,
  TField extends ExtractField,
>(
  field: TField,
  expr: TypedScalarArg<TExpr, "datetime">,
): ExtractFn<NormalizedTemporal<TExpr>, TField> {
  return new ExtractFn(field, normalizeTypedScalar(expr));
}

// ============================================================================
// date_part
// ============================================================================

/** SQL scalar expression `date_part(field, expr)`. */
export class DatePartFn<
  TExpr extends TemporalExpr,
  TField extends ExtractField,
  TTsType extends number | null = StrictFnReturn<[TExpr], number>,
> extends TemporalNumberSqlFn<
  ExprColumns<TExpr>,
  TTsType,
  Or<IsArg<TExpr>, HasArg<TExpr>>,
  HasAggregateOf<TExpr>
> {
  constructor(
    private readonly field: TField,
    private readonly expr: TExpr,
  ) {
    super(SqlFn._hasAggregate(expr), SqlFn._hasWindow(expr));
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "date_part('";
    query.sql += this.field;
    query.sql += "', ";
    appendTemporal(query, this.expr, ctx);
    query.sql += ")";
  }
}

/** Creates a `date_part(field, expr)` expression. */
export function datePart<
  TExpr extends TemporalExpr,
  TField extends ExtractField,
>(
  field: TField,
  expr: TypedScalarArg<TExpr, "datetime">,
): DatePartFn<NormalizedTemporal<TExpr>, TField> {
  return new DatePartFn(field, normalizeTypedScalar(expr));
}

// ============================================================================
// at time zone
// ============================================================================

/** SQL scalar expression `expr AT TIME ZONE zone`. */
export class AtTimeZoneFn<
  TExpr extends TemporalExpr,
  TZone extends TimeZoneExpr,
  TTsType extends Date | null = StrictFnReturn<[TExpr, TZone], Date>,
> extends TemporalDateSqlFn<
  ExprColumns<TExpr> | ExprColumns<TZone>,
  TTsType,
  Or<Or<IsArg<TExpr>, HasArg<TExpr>>, Or<IsArg<TZone>, HasArg<TZone>>>,
  HasAggregateOf<TExpr | TZone>
> {
  constructor(
    private readonly expr: TExpr,
    private readonly zone: TZone,
  ) {
    super(
      SqlFn._hasAggregate(expr) || SqlFn._hasAggregate(zone),
      SqlFn._hasWindow(expr) || SqlFn._hasWindow(zone),
    );
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    appendTemporal(query, this.expr, ctx);
    query.sql += " AT TIME ZONE ";
    appendZone(query, this.zone, ctx);
  }
}

/** Creates an `expr AT TIME ZONE zone` expression. */
export function atTimeZone<
  TExpr extends TemporalExpr,
  TZone extends TimeZoneExpr,
>(
  expr: TypedScalarArg<TExpr, "datetime">,
  zone: TypedScalarArg<TZone, "text">,
): AtTimeZoneFn<NormalizedTemporal<TExpr>, NormalizedZone<TZone>> {
  return new AtTimeZoneFn(
    normalizeTypedScalar(expr),
    normalizeTypedScalar(zone),
  );
}

// ============================================================================
// timezone
// ============================================================================

/** SQL scalar expression `timezone(zone, expr)`. */
export class TimezoneFn<
  TExpr extends TemporalExpr,
  TZone extends TimeZoneExpr,
  TTsType extends Date | null = StrictFnReturn<[TExpr, TZone], Date>,
> extends TemporalDateSqlFn<
  ExprColumns<TExpr> | ExprColumns<TZone>,
  TTsType,
  Or<Or<IsArg<TExpr>, HasArg<TExpr>>, Or<IsArg<TZone>, HasArg<TZone>>>,
  HasAggregateOf<TExpr | TZone>
> {
  constructor(
    private readonly zone: TZone,
    private readonly expr: TExpr,
  ) {
    super(
      SqlFn._hasAggregate(expr) || SqlFn._hasAggregate(zone),
      SqlFn._hasWindow(expr) || SqlFn._hasWindow(zone),
    );
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "timezone(";
    appendZone(query, this.zone, ctx);
    query.sql += ", ";
    appendTemporal(query, this.expr, ctx);
    query.sql += ")";
  }
}

/** Creates a `timezone(zone, expr)` expression. */
export function timezone<
  TExpr extends TemporalExpr,
  TZone extends TimeZoneExpr,
>(
  zone: TypedScalarArg<TZone, "text">,
  expr: TypedScalarArg<TExpr, "datetime">,
): TimezoneFn<NormalizedTemporal<TExpr>, NormalizedZone<TZone>> {
  return new TimezoneFn(normalizeTypedScalar(zone), normalizeTypedScalar(expr));
}

// ============================================================================
// age
// ============================================================================

/**
 * SQL scalar expression `age(expr[, other])`. The interval is returned as
 * PostgreSQL text until an interval value type exists.
 */
export class AgeFn<
  TExpr extends TemporalExpr,
  TOther extends TemporalExpr | undefined = undefined,
  TTsType extends string | null = StrictFnReturn<[TExpr, TOther], string>,
> extends TemporalStringSqlFn<
  ExprColumns<TExpr> | ExprColumns<TOther>,
  TTsType,
  Or<Or<IsArg<TExpr>, HasArg<TExpr>>, Or<IsArg<TOther>, HasArg<TOther>>>,
  HasAggregateOf<TExpr | TOther>
> {
  constructor(
    private readonly expr: TExpr,
    private readonly other?: TOther,
  ) {
    super(
      SqlFn._hasAggregate(expr) || SqlFn._hasAggregate(other),
      SqlFn._hasWindow(expr) || SqlFn._hasWindow(other),
    );
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    query.sql += "age(";
    appendTemporal(query, this.expr, ctx);
    if (this.other !== undefined) {
      query.sql += ", ";
      appendTemporal(query, this.other, ctx);
    }
    query.sql += ")::text";
  }
}

/** Creates an `age(expr[, other])` expression returning the interval as text. */
export function age<
  TExpr extends TemporalExpr,
  TOther extends TemporalExpr | undefined = undefined,
>(
  expr: TypedScalarArg<TExpr, "datetime">,
  other?: TypedScalarArg<TOther, "datetime">,
): AgeFn<NormalizedTemporal<TExpr>, NormalizedTemporal<TOther>> {
  const normalizedOther =
    other === undefined
      ? undefined
      : (normalizeScalar(other as TemporalExpr) as NormalizedTemporal<TOther>);
  return new AgeFn<NormalizedTemporal<TExpr>, NormalizedTemporal<TOther>>(
    normalizeTypedScalar(expr),
    normalizedOther,
  );
}
