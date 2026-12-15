import { SqlFn, type StrictFnReturn } from "../../functions/index";
import type { Arg, IsArg } from "../../query-builders/prepare";
import type { Query, QueryContext } from "../../query-builders/query";
import type { Or } from "../../types";
import type { GeographyPointCol } from "./filters";
import { pointToQuery } from "./filters";

// ============================================================================
// ST_Distance (SqlFn — value expression, not a boolean filter)
// ============================================================================

/** `ST_Distance` expression returning meters between a geography column and a point. */
export class StDistanceFn<
  TCol extends GeographyPointCol,
  TPoint extends TCol["ValType"] | Arg<TCol["ValType"]> | null,
  TSrid extends number | Arg<number> = number,
  TTsType = StrictFnReturn<[TCol, TPoint], number>,
> extends SqlFn<
  TCol,
  "scalar",
  "numeric",
  TTsType,
  Or<IsArg<TPoint>, IsArg<TSrid>>,
  false
> {
  constructor(
    private readonly col: TCol,
    private readonly point: TPoint,
  ) {
    super();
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
    query.sql += "ST_Distance(";
    this.col.toQuery(query, ctx);
    query.sql += ", ";
    if (this.point === null) {
      query.sql += "NULL";
    } else {
      pointToQuery(query, this.point, this.col.toSQL.bind(this.col));
    }
    query.sql += ")";
  }
}

/**
 * Creates an `ST_Distance` expression returning meters between a geography
 * column and a point.
 *
 * @example
 * ```ts
 * stDistance(Properties.location, [2.29, 48.85])
 * ```
 */
export function stDistance<TCol extends GeographyPointCol>(
  col: TCol,
  point: TCol["ValType"],
): StDistanceFn<
  TCol,
  TCol["ValType"],
  number,
  StrictFnReturn<[TCol, TCol["ValType"]], number>
>;
export function stDistance<TCol extends GeographyPointCol>(
  col: TCol,
  point: Arg<TCol["ValType"]>,
): StDistanceFn<
  TCol,
  Arg<TCol["ValType"]>,
  number,
  StrictFnReturn<[TCol, Arg<TCol["ValType"]>], number>
>;
export function stDistance<TCol extends GeographyPointCol>(
  col: TCol,
  point: null,
): StDistanceFn<TCol, null, number, null>;
export function stDistance<
  TCol extends GeographyPointCol,
  TPoint extends TCol["ValType"] | Arg<TCol["ValType"]> | null,
  TSrid extends number | Arg<number> = number,
>(
  col: TCol,
  point: TPoint,
): StDistanceFn<TCol, TPoint, TSrid, StrictFnReturn<[TCol, TPoint], number>>;
export function stDistance<TCol extends GeographyPointCol>(
  col: TCol,
  point: TCol["ValType"] | Arg<TCol["ValType"]> | null,
): StDistanceFn<
  TCol,
  typeof point,
  number,
  StrictFnReturn<[TCol, typeof point], number>
> {
  return new StDistanceFn(col, point);
}
