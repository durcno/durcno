import type { Connector } from "./connectors/common";

export { bigint } from "./columns/bigint";
export { bigserial } from "./columns/bigserial";
export { boolean } from "./columns/boolean";
export { bytea } from "./columns/bytea";
export { char } from "./columns/char";
export { cidr } from "./columns/cidr";
export {
  array,
  Column,
  type ColumnConfig,
  type ColumnMode,
  Dimension,
  defineMode,
  identity,
  notNull,
  type OnDeleteAction,
  primaryKey,
  tuple,
  unique,
} from "./columns/common";
export { date } from "./columns/date";
export { doublePrecision } from "./columns/double-precision";
export { enumed } from "./columns/enum";
export { inet } from "./columns/inet";
export { integer } from "./columns/integer";
export { json } from "./columns/json";
export { jsonb } from "./columns/jsonb";
export { macaddr } from "./columns/macaddr";
export { macaddr8 } from "./columns/macaddr8";
export { numeric } from "./columns/numeric";
export { pgvector } from "./columns/pgvector/index";
export { geography } from "./columns/postgis/geography/index";
export { real } from "./columns/real";
export { serial } from "./columns/serial";
export { smallint } from "./columns/smallint";
export { smallserial } from "./columns/smallserial";
export { text } from "./columns/text";
export { time } from "./columns/time";
export { timestamp } from "./columns/timestamp";
export { timestamptz } from "./columns/timestamptz";
export { timetz } from "./columns/timetz";
export { tsquery } from "./columns/tsquery";
export { tsvector } from "./columns/tsvector";
export { type UuidVersion, uuid } from "./columns/uuid";
export { varchar } from "./columns/varchar";
export { xml } from "./columns/xml";
export {
  $Client,
  $Pool,
  Connector,
  type ConnectorOptions,
} from "./connectors/common";
export {
  PrimaryKeyConstraint,
  primaryKeyConstraint,
} from "./constraints/primary-key";
export { UniqueConstraint, uniqueConstraint } from "./constraints/unique";
export { database } from "./db";
export { enumtype } from "./enumtype";
export {
  arrayAll,
  arrayContainedBy,
  arrayContains,
  arrayHas,
  arrayOverlaps,
} from "./filters/array";
export {
  and,
  eq,
  Filter,
  gt,
  gte,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
} from "./filters/index";
export {
  similar,
  strictWordSimilar,
  wordSimilar,
} from "./filters/pgtrgm";
export {
  stContains,
  stDWithin,
  stIntersects,
  stWithin,
} from "./filters/postgis";
export { contains, endsWith, ilike, like, startsWith } from "./filters/string";
export { tsMatch } from "./filters/textsearch";
export {
  type InferValueType,
  SqlFn,
  type StrictFnReturn,
  uuidv4,
  uuidv7,
} from "./functions";
export {
  AggregateSqlFn,
  avg,
  count,
  countDistinct,
  max,
  min,
  sum,
} from "./functions/aggregate";
export { add, div, mul, sub } from "./functions/arithmetic";
export {
  caseWhen,
  type InferCaseValue,
} from "./functions/case";
export { numNonNulls, numNulls } from "./functions/comparison";
export {
  coalesce,
  greatest,
  least,
  nullif,
} from "./functions/conditional";
export {
  age,
  atTimeZone,
  clockTimestamp,
  currentDate,
  currentTime,
  currentTimestamp,
  type DateTruncField,
  datePart,
  dateTrunc,
  type ExtractField,
  extract,
  localTime,
  localTimestamp,
  now,
  statementTimestamp,
  type TemporalExpr,
  type TimeZoneExpr,
  timeOfDay,
  timezone,
  transactionTimestamp,
} from "./functions/datetime";
export {
  jsonAgg,
  jsonBuildArray,
  jsonBuildObject,
  jsonbAgg,
  jsonbBuildArray,
  jsonbBuildObject,
  jsonbStripNulls,
  jsonStripNulls,
  toJson,
  toJsonb,
} from "./functions/json";
export {
  abs,
  ceil,
  floor,
  mod,
  power,
  round,
  trunc,
} from "./functions/mathematical";
export {
  showTrgm,
  similarity,
  strictWordSimilarity,
  wordSimilarity,
} from "./functions/pgtrgm";
export {
  cosineDistance,
  hammingDistance,
  innerProduct,
  jaccardDistance,
  l1Distance,
  l2Distance,
} from "./functions/pgvector";
export { stDistance } from "./functions/postgis";
export {
  arrayToString,
  concat,
  concatWs,
  left,
  length,
  lower,
  position,
  regexpSplitToArray,
  replace,
  right,
  splitPart,
  stringToArray,
  substr,
  trim,
  upper,
} from "./functions/string";
export {
  exists,
  isIn,
  notExists,
  notIn,
} from "./functions/subquery";
export {
  numnode,
  phrasetoTsquery,
  plaintoTsquery,
  querytree,
  setweight,
  strip,
  type TsConfig,
  type TsHeadlineOptions,
  type TsQueryExpr,
  type TsVectorExpr,
  type TsWeight,
  toTsquery,
  toTsvector,
  tsHeadline,
  tsRank,
  tsRankCd,
  websearchToTsquery,
} from "./functions/textsearch";
export {
  cumeDist,
  currentRow,
  denseRank,
  type FrameClause,
  type FrameEndpoint,
  firstValue,
  following,
  groups,
  lag,
  lastValue,
  lead,
  nthValue,
  ntile,
  percentRank,
  preceding,
  range,
  rank,
  rowNumber,
  rows,
  unboundedFollowing,
  unboundedPreceding,
  type WindowedSqlFn,
  type WindowPartitionItem,
} from "./functions/window";
export {
  type IndexColumn,
  type IndexExpressionFn,
  type IndexType,
  index,
  uniqueIndex,
} from "./indexes";
export { Migrations, pk } from "./models";
export type {
  ReturningAliases,
  ReturningResult,
  ReturningRow,
  ReturningSelectItem,
} from "./query-builders/helpers";
export type {
  ConflictScopeColumns,
  ConflictUpdateableItem,
  ConflictUpdateValues,
  InsertableItem,
  InsertValues,
} from "./query-builders/insert";
export {
  asc,
  desc,
} from "./query-builders/orderby-clause";
export { Arg, prepare } from "./query-builders/prepare";
export type { QueryContext } from "./query-builders/query";
export { Query } from "./query-builders/query";
export type {
  InferSelectRow,
  InferSelectValue,
  LockOptions,
  SelectableItem,
} from "./query-builders/select";
export {
  type UnionOperand,
  type UnionOrderExpression,
  UnionQuery,
  type UnionRowOf,
} from "./query-builders/union";
export type {
  UpdateableItem,
  UpdateFromSource,
  UpdateSetValues,
  UpdateValues,
} from "./query-builders/update";
export { sequence } from "./sequence";

import { is } from "./entity";

export type { AnyCteWithColumns, CteWithColumns } from "./cte";
export { Cte } from "./cte";
export type {
  DurcnoLogger,
  LogMetadata,
  QueryLogData,
  QueryLogger,
} from "./logger";
export { Sql, sql } from "./sql";
export {
  type AnyColumn,
  fk,
  type InferInsert,
  type InferInsertModel,
  type InferInsertValue,
  type InferSelect,
  type InferSelectModel,
  type InferUpdate,
  type InferUpdateModel,
  type InferUpdateValue,
  many,
  one,
  relations,
  type StdTableColumn,
  type Table,
  type TableColumn,
  type TableWithColumns,
  table,
} from "./table";
export type {
  ValuesColumns,
  ValuesRows,
  ValuesWithColumns,
} from "./values";
export { ValuesSource } from "./values";
export type {
  AnySelectableSource,
  AnySubquery,
  InferQueryColumns,
} from "./virtual-table";

import { Enum } from "./enumtype";
import { Sequence } from "./sequence";
import { Table } from "./table";

export const $ = {
  isTable: (value: unknown) => is(value, Table),

  isEnum: (value: unknown) => is(value, Enum),

  isSequence: (value: unknown) => is(value, Sequence),
};

/**
 * Define a Durcno configuration.
 *
 * This is the recommended way to create your `durcno.config.ts` file.
 * Pass a configuration object that includes a connector instance for your
 * database driver as well as the schema and migrations output path.
 *
 * @param config - The configuration object including the connector instance,
 *   schema file path, and optional migrations output directory.
 * @returns The same configuration object, with the connector stamped with a
 *   back-reference to the config.
 *
 * @example
 * ```typescript
 * import { defineConfig } from "durcno";
 * import { pg } from "durcno/connectors/pg";
 *
 * export default defineConfig({
 *   schema: "db/schema.ts",
 *   out: "migrations",
 *   connector: pg({
 *     dbCredentials: { url: process.env.DATABASE_URL! },
 *   }),
 * });
 * ```
 */
export function defineConfig<T extends Connector>(
  config: Config<T>,
): Config<T> {
  return config;
}

export type Config<T extends Connector = Connector> = {
  /**
   * The relative path to the database schema file.
   */
  schema: string;
  /**
   * The relative path to the output directory for generated migrations.
   * @default "migrations"
   */
  out?: string;
  /**
   * The connector instance to use for database operations.
   * Pass the result of `pg()`, `postgres()`, `bun()`, or `pglite()`,
   * each configured with connection credentials and pool/logger options.
   */
  connector: T;
};

export type { Key, PgKeyword, Prettify, RawRow } from "./types";
