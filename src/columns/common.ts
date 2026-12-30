import type * as zod from "zod";
import { parsePostgresArrayString } from "../array";
import type { CheckExpression } from "../constraints/check";
import type { AnyFilter } from "../filters/index";
import { type NonAggregateSqlFn, SqlFn } from "../functions";
import { Arg } from "../query-builders/prepare";
import type { Query, QueryContext } from "../query-builders/query";
import { Sql } from "../sql";
import { entityType } from "../symbols";
import type { AnyColumn, StdTable, StdTableColumn } from "../table";
import type { PgKeyword } from "../types";
import { camelToSnake } from "../utils";

/** Marks a column as `NOT NULL`. */
export const notNull = true as const;
/** Adds a `UNIQUE` constraint to a column. */
export const unique = true as const;
/** Marks a column as the table's `PRIMARY KEY`. */
export const primaryKey = true as const;
/** SQL `IDENTITY` token for `.as(identity)` on generated columns. */
export const identity = "IDENTITY" as PgKeyword<"IDENTITY">;

/**
 * Represents the dimension configuration for an array column.
 */
export class Dimension<TDims extends readonly (number | null)[]> {
  /** The raw dimension tuple (first = innermost dimension). */
  readonly dims: TDims;

  constructor(dims: TDims) {
    this.dims = dims;
  }

  /**
   * Appends a variable-length (unbounded) outer dimension.
   * SQL equivalent: `type[]`
   */
  array(): Dimension<readonly [...TDims, null]> {
    return new Dimension([...this.dims, null] as unknown as readonly [
      ...TDims,
      null,
    ]);
  }

  /**
   * Appends a fixed-length outer dimension of `size` elements.
   * SQL equivalent: `type[N]`
   */
  tuple<const L extends number>(size: L): Dimension<readonly [...TDims, L]> {
    return new Dimension([...this.dims, size] as unknown as readonly [
      ...TDims,
      L,
    ]);
  }
}

/**
 * Creates a variable-length (unbounded) 1D array dimension.
 * SQL equivalent: `type[]`
 *
 * @example
 * ```ts
 * tags: varchar({ length: 50, dimension: array() })
 * ```
 */
export function array(): Dimension<readonly [null]> {
  return new Dimension([null] as const);
}

/**
 * Creates a fixed-length 1D array dimension of `size` elements.
 * SQL equivalent: `type[N]`
 *
 * @example
 * ```ts
 * coordinates: integer({ dimension: tuple(3) })
 * ```
 */
export function tuple<const L extends number>(
  size: L,
): Dimension<readonly [L]> {
  return new Dimension([size] as const);
}

// Helper type to build a tuple of fixed length
export type Tuple<
  T,
  L extends number,
  Acc extends T[] = [],
> = Acc["length"] extends L ? Acc : Tuple<T, L, [...Acc, T]>;

// Process dimensions from left to right (first = innermost)
type MultiDimValueArray<
  T,
  D extends readonly (number | null)[],
> = D extends readonly [infer First, ...infer Rest]
  ? First extends number
    ? Rest extends readonly (number | null)[]
      ? MultiDimValueArray<Tuple<T, First>, Rest>
      : never
    : First extends null
      ? Rest extends readonly (number | null)[]
        ? MultiDimValueArray<T[], Rest>
        : never
      : never
  : T;

// Helper type to extract array value type from TConfig
type GetValueArray<T, TConfig> = TConfig extends {
  dimension: Dimension<infer Dims>;
}
  ? Dims extends readonly (number | null)[]
    ? MultiDimValueArray<T, Dims>
    : T
  : T;

// Process dimensions from left to right (first = innermost)
type MultiDimZodTypeArray<
  T extends zod.ZodType,
  D extends readonly (number | null)[],
> = D extends readonly [infer First, ...infer Rest]
  ? First extends number
    ? Rest extends readonly (number | null)[]
      ? MultiDimZodTypeArray<zod.ZodTuple<Tuple<T, First>, null>, Rest>
      : never
    : First extends null
      ? Rest extends readonly (number | null)[]
        ? MultiDimZodTypeArray<zod.ZodArray<T>, Rest>
        : never
      : never
  : T;

// Helper type to extract array Zod type from TConfig
type GetZodTypeArray<T extends zod.ZodType, TConfig> = TConfig extends {
  dimension: Dimension<infer Dims>;
}
  ? Dims extends readonly (number | null)[]
    ? MultiDimZodTypeArray<T, Dims>
    : T
  : T;

interface TableLike {
  _: {
    schema: string;
    name: string;
    schemaSql: string;
    nameSql: string;
  };
}

/** Supported `ON DELETE` actions for foreign keys. */
export const OnDeleteActions = [
  "CASCADE",
  "SET NULL",
  "SET DEFAULT",
  "RESTRICT",
  "NO ACTION",
] as const;

export type OnDeleteAction = (typeof OnDeleteActions)[number];

export type ColumnConfig = {
  /**
   * SQL equivalent: `PRIMARY KEY`
   */
  primaryKey?: true;
  /**
   * SQL equivalent: `UNIQUE`
   */
  unique?: true;
  /**
   * SQL equivalent: `NOT NULL`
   */
  notNull?: true;
  /**
   * The dimension of the array column.
   * Use the `array()` or `tuple(size)` helpers to define dimensions.
   */
  dimension?: Dimension<readonly (number | null)[]>;
};

/** The JavaScript representation a column uses for its stored value. */
export type ModeConfig<TMode extends string> = {
  /** JavaScript value representation; defaults to the column's native type. */
  mode?: TMode;
};

/**
 * Type that augments C with a `hasDefault` property set to true.
 * Used as the return type of `default()` method.
 */
type HasDefault<C> = C & { hasDefault: true };

export type GeneratedAlways<C> = C & { isGeneratedAlways: true };
export type GeneratedByDefault<C> = C & {
  isGeneratedByDefault: true;
};
export type GeneratedIdentity<C> = C & { isIdentity: true };

/**
 * Type that augments C with a `hasInsertFn` property set to true.
 * Used as the return type of `$insertFn()` method.
 */
type HasInsertFn<C> = C & { hasInsertFn: true };

/**
 * Type that augments C with a `hasUpdateFn` property set to true.
 * Used as the return type of `$updateFn()` method.
 */
type HasUpdateFn<C> = C & { hasUpdateFn: true };

/**
 * Type that augments C with a `hasReferences` property set to true.
 * Used for columns that have foreign key references.
 */
type HasReferences<C> = C & { hasReferences: true };

/**
 * Type that augments C with the effective column value type set to U.
 */
export type SetColumnValue<C, U> = C & {
  $: {
    HasValTypeOverridde: true;
    ValTypeOverride: U;
  };
};

export type SetValueType<C, U> = SetColumnValue<C, U>;

/** A custom value representation for a column. */
export type ColumnMode<TValue> = {
  /** Zod schema for the JS-facing value. */
  readonly zodType: zod.ZodType<TValue>;
  /** Converts a JS value to a driver parameter. */
  readonly toDriver: (value: TValue) => string | number | null;
  /** Converts a JS value to a SQL literal, without the column cast. */
  readonly toSQL: (value: TValue) => string;
  /** Converts a driver value to a JS value. */
  readonly fromDriver: (value: unknown) => TValue;
};

/** Creates a reusable {@link ColumnMode} with proper value-type inference. */
export function defineMode<TValue>(
  mode: ColumnMode<TValue>,
): ColumnMode<TValue> {
  return mode;
}

/**
 * Type that augments C with a custom mode active and its value type set to U.
 */
export type SetModeType<C, U> = SetColumnValue<C, U> & {
  $: {
    HasMode: true;
    ModeType: U;
  };
};

/** The type a `$type<T>()` call must extend when an override is already active. */
export type TypeOverrideConstraint<C extends AnyColumn> =
  C["$"]["HasValTypeOverridde"] extends true
    ? C["$"]["ValTypeOverride"]
    : unknown;

/** Error parameter type for `.$mode()` applied after `.$type()`. */
export type ModeAfterTypeError = {
  readonly __error: "Apply .$mode() before .$type()";
};

/** Error parameter type for a second `.$mode()` call. */
export type ModeAlreadyAppliedError = {
  readonly __error: "A custom mode is already applied";
};

/** The effective scalar value type of a column, mode and `$type` included. */
export type ColumnScalarValue<C extends AnyColumn> =
  C["$"]["HasValTypeOverridde"] extends true
    ? C["$"]["ValTypeOverride"]
    : C["$"]["TsType"];

/** The Zod schema type produced by `Column.zodType`. */
export type ColumnZodType<C extends AnyColumn> = C["$"]["HasMode"] extends true
  ? zod.ZodType<GetValueArray<C["$"]["ModeType"], C["config"]>>
  : GetZodTypeArray<ReturnType<C["zodTypeScalar"]>, C["config"]>;

/** A column constrained to a PostgreSQL type category. */
export type PgTypedColumn<TPgType extends string> = AnyColumn & {
  $: { PgType: TPgType };
};

type GeneratedStorage = "STORED" | "VIRTUAL";

/** A generated column that still needs `.stored()` or `.virtual()`. */
export class GeneratedExpression<TColumn> {
  readonly #setStorage: (storage: GeneratedStorage) => TColumn;

  constructor(setStorage: (storage: GeneratedStorage) => TColumn) {
    this.#setStorage = setStorage;
  }

  /**
   * Computes the values when a row is written, and stores them.
   * SQL equivalent: `STORED`
   */
  stored(): TColumn {
    return this.#setStorage("STORED");
  }

  /**
   * Computes the values when they are read. Requires PostgreSQL 18 or later.
   * SQL equivalent: `VIRTUAL`
   */
  virtual(): TColumn {
    return this.#setStorage("VIRTUAL");
  }
}

/** Base class for all column builders. */
export abstract class Column<
  TConfig extends ColumnConfig,
  TColVal,
  TPgType extends string = string,
> {
  static readonly [entityType] = "Column";
  readonly config: TConfig;
  // Phantom properties for type inference and compile-time checks
  readonly $!: {
    /** Discriminant id for this entity kind. */
    kind: "column";
    /** The PostgreSQL type category for this column. */
    PgType: TPgType;
    /** The TypeScript type for this column's value. */
    TsType: TColVal;
    /** Schema and table references for this column. */
    schema: string | undefined;
    table: string | undefined;
    // biome-ignore lint/complexity/noBannedTypes: <>
    HasValTypeOverridde: {};
    // biome-ignore lint/complexity/noBannedTypes: <>
    ValTypeOverride: {};
    // biome-ignore lint/complexity/noBannedTypes: <>
    HasMode: {};
    // biome-ignore lint/complexity/noBannedTypes: <>
    ModeType: {};
  };
  readonly ValType!: this["$"]["HasValTypeOverridde"] extends true
    ? GetValueArray<this["$"]["ValTypeOverride"], TConfig>
    : GetValueArray<TColVal, TConfig>;
  readonly ValTypeInsert!: this extends {
    isGeneratedAlways: true;
  }
    ? never
    : this extends { isGeneratedByDefault: true }
      ? this["ValType"] | undefined
      : this extends {
            isNotNull: true;
          }
        ? this extends { hasInsertFn: true } | { hasDefault: true }
          ? this["ValType"] | undefined
          : this["ValType"]
        : this["ValType"] | null | undefined;
  readonly ValTypeUpdate!: this extends {
    isPrimaryKey: true;
  }
    ? never
    : this extends { isGeneratedAlways: true }
      ? never
      : this extends { isNotNull: true } | { isIdentity: true }
        ? this["ValType"] | undefined
        : this["ValType"] | null | undefined;
  readonly ValTypeSelect!: this extends
    | {
        isIdentity: true;
      }
    | {
        isPrimaryKey: true;
      }
    | { isNotNull: true }
    ? this["ValType"]
    : this["ValType"] | null;
  readonly #primaryKey: boolean;
  readonly #unique: boolean;
  readonly #notNull: boolean;
  #generated: "ALWAYS" | "BY DEFAULT" | undefined;
  #generatedAs: string | Sql | undefined;
  #generatedStorage: GeneratedStorage | undefined;
  #default: this["ValType"] | Sql | NonAggregateSqlFn | undefined;
  #insertFn: (() => this["ValType"]) | undefined;
  #updateFn: (() => this["ValType"]) | undefined;
  #references: (() => StdTableColumn) | undefined;
  #onDelete: OnDeleteAction | undefined;
  #check: ((c: StdTableColumn) => AnyFilter | boolean | null | Sql) | undefined;
  #customMode: ColumnMode<unknown> | undefined;

  // Cached from the config
  readonly #dimensions: Readonly<(number | null)[]> | undefined;
  #sqlType: string | undefined; // Lazily built
  #sqlCast: string | undefined; // Lazily built

  // Stores the key/name of the column
  #name: string | undefined;
  // Stores the snake_case name of the column for SQL usage
  #nameSql: string | undefined;
  // Stores the table reference
  #table: undefined;
  // Lazily built `"table"."column"` identifier.
  #fullName: string | undefined;

  constructor(config: TConfig) {
    this.config = config;
    this.#primaryKey = "primaryKey" in config ? !!config.primaryKey : false;
    this.#unique = "unique" in config ? !!config.unique : false;
    this.#notNull = "notNull" in config ? !!config.notNull : false;
    this.#dimensions = config.dimension?.dims;
  }

  _ = {
    // Setter to set the column key/name when the column is added to a table
    setName: (name: string) => {
      this.#name = name;
      this.#nameSql = camelToSnake(name);
      this.#fullName = undefined;
    },
    // Setter to set the table reference when the column is added to a table
    setTable: (table: StdTable) => {
      this.#table = table as unknown as undefined;
      this.#fullName = undefined;
    },
  };

  // Getter to access the column key/name
  get name() {
    return this.#name;
  }

  // Getter to access the snake_case column key/name for SQL usage
  get nameSql() {
    return this.#nameSql;
  }

  // Getter to access the table reference
  get table(): TableLike | undefined {
    return this.#table;
  }

  get isPrimaryKey() {
    return this.#primaryKey as TConfig extends { primaryKey: true }
      ? true
      : false;
  }

  get isUnique() {
    return this.#unique as TConfig extends { unique: true } ? true : false;
  }

  get isNotNull() {
    return this.#notNull as TConfig extends { notNull: true } ? true : false;
  }

  /**
   * Returns the raw dimension tuple from the column config, or `undefined` if not set.
   */
  get dimensions():
    | Readonly<[number | null, ...(number | null)[]]>
    | undefined {
    return this.#dimensions as
      | Readonly<[number | null, ...(number | null)[]]>
      | undefined;
  }

  abstract get sqlTypeScalar(): string;

  /**
   * The full PostgreSQL type, dimensions included. Fixed by the column's config,
   * so it is built once — array dimensions are read on every cast and every
   * `toSQLExpression`.
   */
  get sqlType() {
    const cached = this.#sqlType;
    if (cached !== undefined) return cached;
    const type = this.#dimensions
      ? `${this.sqlTypeScalar}${this.#dimensionsSuffix(this.#dimensions)}`
      : this.sqlTypeScalar;
    this.#sqlType = type;
    return type;
  }

  /** Returns the PostgreSQL cast type for this column's scalar value, or `null` if no cast is needed. */
  abstract get sqlCastScalar(): string | null;

  /** Returns the full PostgreSQL cast type including array dimensions, or `null` if no cast is needed. */
  get sqlCast(): string | null {
    const cached = this.#sqlCast;
    if (cached !== undefined) return cached;
    const base = this.sqlCastScalar;
    if (base === null) return null;
    const cast = this.#dimensions
      ? `${base}${this.#dimensionsSuffix(this.#dimensions)}`
      : base;
    this.#sqlCast = cast;
    return cast;
  }

  /**
   * Appends either `[N]` (fixed size) or `[]` (unspecified) per dimension.
   */
  #dimensionsSuffix(dimensions: Readonly<(number | null)[]>): string {
    let suffix = "";
    for (const dimension of dimensions) {
      suffix += dimension === null ? "[]" : `[${dimension}]`;
    }
    return suffix;
  }

  abstract zodTypeScalar(z: typeof zod): zod.ZodType;

  /** Creates the Zod schema of a column value, including array dimensions. */
  zodType(z: typeof zod): ColumnZodType<this> {
    return this.#wrapZodDimensions(
      z,
      this._zodTypeScalar(z),
    ) as ColumnZodType<this>;
  }

  /** Wraps a scalar Zod schema with the column's array dimensions. */
  #wrapZodDimensions(z: typeof zod, schema: zod.ZodType): zod.ZodType {
    if (!this.#dimensions) return schema;

    // dimensions are processed left-to-right where first = innermost
    for (const dim of this.#dimensions) {
      if (typeof dim === "number") {
        schema = z.tuple(
          Array.from({ length: dim }, () => schema) as [zod.ZodAny],
        );
      } else {
        schema = z.array(schema);
      }
    }

    return schema;
  }

  /**
   * Returns the fully-qualified, double-quoted column identifier separated by a dot.
   * @returns string `"table"."column"`
   */
  get fullName(): string {
    let fullName = this.#fullName;
    if (fullName === undefined) {
      fullName = `"${this.table?._.nameSql}"."${this.nameSql}"`;
      this.#fullName = fullName;
    }
    return fullName;
  }

  toQuery(query: Query, ctx?: QueryContext): void {
    const table = this.table;
    const aliases = ctx?.tableAliases;
    let alias = aliases?.get(`${table?._.schema}.${table?._.name}`);
    if (alias === undefined && table) {
      alias = aliases?.get(`${table._.schemaSql}.${table._.nameSql}`);
    }
    if (alias === undefined) {
      query.sql += this.fullName;
    } else if (alias === null) {
      query.sql += `"${this.nameSql}"`;
    } else {
      query.sql += `"${alias}"."${this.nameSql}"`;
    }
  }

  // Abstract methods for scalar (single-value) conversions - to be implemented by each column type.
  abstract toDriverScalar(value: TColVal): string | number | null;
  abstract toSQLScalar(value: TColVal): string;

  /** Converts a driver value. Override it when the value needs a conversion. */
  fromDriverScalar(value: unknown): TColVal | null {
    return value as TColVal;
  }

  #scalarToDriver(
    value: unknown,
    mode: ColumnMode<unknown> | undefined,
  ): string | number | null {
    if (value === null) return null;
    return mode !== undefined
      ? mode.toDriver(value)
      : this.toDriverScalar(value as TColVal);
  }

  #scalarToSQL(value: unknown, mode: ColumnMode<unknown> | undefined): string {
    if (value === null) return "NULL";
    return mode !== undefined
      ? mode.toSQL(value)
      : this.toSQLScalar(value as TColVal);
  }

  #scalarFromDriver(value: unknown, mode: ColumnMode<unknown> | undefined) {
    if (value === null) return null;
    return mode !== undefined
      ? mode.fromDriver(value)
      : this.fromDriverScalar(value);
  }

  /** @internal */
  _toDriverScalar(value: unknown): string | number | null {
    return this.#scalarToDriver(value, this.#customMode);
  }

  /** @internal */
  _toSQLScalar(value: unknown): string {
    return this.#scalarToSQL(value, this.#customMode);
  }

  /** @internal */
  _fromDriverScalar(value: unknown): unknown {
    return this.#scalarFromDriver(value, this.#customMode);
  }

  /**
   * True when values from the driver are used as they are.
   * @internal
   */
  get _readsDriverValueAsIs(): boolean {
    return (
      this.#dimensions === undefined &&
      this.#customMode === undefined &&
      this.fromDriverScalar === Column.prototype.fromDriverScalar
    );
  }

  /** @internal */
  _zodTypeScalar(z: typeof zod): zod.ZodType {
    const mode = this.#customMode;
    if (mode !== undefined) return mode.zodType;
    return this.zodTypeScalar(z);
  }

  /**
   * Converts a JavaScript value to the PostgreSQL driver format.
   * Handles array dimensions if configured, otherwise delegates to scalar implementation.
   */
  toDriver(value: this["ValType"] | Sql | null): string | number | null {
    if (value === null) return null;
    if (value instanceof Sql) return value.string;

    const mode = this.#customMode;
    if (!this.#dimensions) {
      // No dimensions - delegate to scalar implementation
      return this.#scalarToDriver(value, mode);
    }

    // Has dimensions - handle as array
    const arr = value as unknown[];
    const elements = arr.map((item) =>
      this.#toDriverArrayElement(item, 0, mode),
    );
    return elements as unknown as string;
  }

  /**
   * Helper to recursively process multi-dimensional arrays for toDriver.
   */
  #toDriverArrayElement(
    value: unknown,
    dimIndex: number,
    mode: ColumnMode<unknown> | undefined,
  ): unknown {
    const dimensions = this.#dimensions as readonly (number | null)[];
    if (dimIndex >= dimensions.length - 1) {
      // Innermost dimension - use scalar method
      return this.#scalarToDriver(value, mode);
    }
    // Not at innermost - recurse
    const arr = value as unknown[];
    return arr.map((item) =>
      this.#toDriverArrayElement(item, dimIndex + 1, mode),
    );
  }

  /**
   * Converts a JavaScript value to SQL string literal.
   * Handles array dimensions with ARRAY[...] syntax if configured.
   */
  toSQL(
    value: this["ValType"] | Sql | NonAggregateSqlFn | null,
    options?: { cast?: boolean },
  ): string {
    if (value === null) return "NULL";
    if (value instanceof SqlFn) return value.toSQL();
    if (value instanceof Sql) return value.string;

    if (!this.#dimensions) {
      // `sqlCastScalar` is a getter that builds a fresh type string, so read it
      // once — `insert`/`update` pass `cast: true` for every bulk cell.
      const cast = this.sqlCastScalar;
      const scalar = this.#scalarToSQL(value, this.#customMode);
      if (!options?.cast || !cast) return scalar;
      return `${scalar}::${cast}`;
    }

    // Handle array with ARRAY[...] syntax
    return this.#toSQLArray(value as unknown[], 0, options, this.#customMode);
  }

  /**
   * Converts a JavaScript value to a SQL literal that can stand on its own in a
   * SQL expression (e.g. in comparisons or function arguments).
   */
  toSQLExpression(value: this["ValType"] | Sql | null): string {
    const sql = this.toSQL(value);
    if (!this.#dimensions) return sql;
    return `${sql}::${this.sqlType}`;
  }

  /**
   * Helper to recursively process multi-dimensional arrays for toSQL.
   */
  #toSQLArray(
    arr: unknown[],
    dimIndex: number,
    options?: { cast?: boolean },
    mode?: ColumnMode<unknown>,
  ): string {
    const dimensions = this.#dimensions as readonly (number | null)[];
    if (arr.length === 0) {
      return "'{}'";
    }

    if (dimIndex >= dimensions.length - 1) {
      // Innermost dimension - elements are scalars
      const cast = options?.cast ? this.sqlCastScalar : null;
      let sql = "ARRAY[";
      for (let i = 0; i < arr.length; i++) {
        if (i !== 0) sql += ", ";
        const scalar = this.#scalarToSQL(arr[i], mode);
        sql += cast ? `${scalar}::${cast}` : scalar;
      }
      return `${sql}]`;
    }

    // Not at innermost - elements are arrays
    let sql = "ARRAY[";
    for (let i = 0; i < arr.length; i++) {
      if (i !== 0) sql += ", ";
      sql += this.#toSQLArray(arr[i] as unknown[], dimIndex + 1, options, mode);
    }
    return `${sql}]`;
  }

  /**
   * Converts a PostgreSQL result back to JavaScript value.
   * Handles array dimensions if configured, otherwise delegates to scalar implementation.
   */
  fromDriver(value: unknown): this["ValType"] | null {
    if (value === null) return null;

    const mode = this.#customMode;
    if (!this.#dimensions) {
      return this.#scalarFromDriver(value, mode) as this["ValType"] | null;
    }

    // Handle array from driver
    // PostgreSQL may return arrays as strings for certain types (like enum arrays)
    let arr: unknown[];
    if (typeof value === "string") {
      arr = parsePostgresArrayString(value);
    } else {
      arr = value as unknown[];
    }

    return this.#fromDriverArray(arr, 0, mode) as this["ValType"] | null;
  }

  /**
   * Helper to recursively process multi-dimensional arrays for fromDriver.
   */
  #fromDriverArray(
    arr: unknown[],
    dimIndex: number,
    mode: ColumnMode<unknown> | undefined,
  ): unknown[] {
    const dimensions = this.#dimensions as readonly (number | null)[];
    if (dimIndex >= dimensions.length - 1) {
      // Innermost dimension - convert scalars
      return arr.map((item) => this.#scalarFromDriver(item, mode));
    }

    // Not at innermost - recurse
    return arr.map((item) =>
      this.#fromDriverArray(item as unknown[], dimIndex + 1, mode),
    );
  }

  /**
   * Sets a default value for this column.
   * SQL equivalent: `DEFAULT <value>`
   * @param value - The default value, raw SQL, or scalar SQL function expression
   * @returns this column instance
   */
  default(value: this["ValType"] | Sql | NonAggregateSqlFn): HasDefault<this> {
    this.#default = value;
    return this as HasDefault<this>;
  }
  get hasDefault() {
    return this.#default !== undefined;
  }
  get getDefaultSqlStr(): string | undefined {
    if (this.#default === undefined) return undefined;
    return this.toSQL(this.#default);
  }

  /**
   * Marks this column as always generated (identity or generated always as expression).
   * SQL equivalent: `GENERATED ALWAYS`
   * @returns this column instance typed as `GeneratedAlways`
   */
  generatedAlways() {
    this.#generated = "ALWAYS";
    return this as GeneratedAlways<this>;
  }
  get isGeneratedAlways() {
    return this.#generated === "ALWAYS";
  }
  /**
   * Marks this column as generated by default (identity or generated by default as expression).
   * SQL equivalent: `GENERATED BY DEFAULT`
   * @returns this column instance typed as `GeneratedByDefault`
   */
  generatedByDefault() {
    this.#generated = "BY DEFAULT";
    return this as GeneratedByDefault<this>;
  }
  get isGeneratedByDefault() {
    return this.#generated === "BY DEFAULT";
  }
  get getGenerated() {
    return this.#generated;
  }

  /**
   * Marks this column as a PostgreSQL identity column.
   * SQL equivalent: `GENERATED ALWAYS|BY DEFAULT AS IDENTITY`
   * @returns this column instance typed as `GeneratedIdentity`
   */
  as(as: typeof identity | "IDENTITY"): GeneratedIdentity<this>;
  /**
   * Sets the SQL expression used for a generated column. Chain `.stored()` or
   * `.virtual()` to complete the column.
   * SQL equivalent: `GENERATED ALWAYS AS (<expression>) STORED|VIRTUAL`
   * @param as - A SQL string or `Sql` expression that defines the generated value
   */
  as(as: string | Sql): GeneratedExpression<this>;
  as(as: string | Sql) {
    this.#generatedAs = as;
    if (this.isIdentity) return this;
    return new GeneratedExpression((storage) => {
      this.#generatedStorage = storage;
      return this;
    });
  }
  get isIdentity() {
    return this.#generatedAs === identity;
  }
  /** The SQL that follows `GENERATED ... AS`. */
  get getGeneratedAs(): string | undefined {
    const as = this.#generatedAs;
    if (as === undefined || as === identity) return as;
    const expression = typeof as === "string" ? as : as.toSQL();
    return `(${expression}) ${this.#generatedStorage}`;
  }

  /**
   * Sets a foreign key reference for this column.
   *
   * The referenced column must share the same PostgreSQL type category.
   * PostgreSQL validates exact foreign-key compatibility.
   * SQL equivalent: `REFERENCES <table>(<column>)`
   * @param ref - A function returning the referenced column.
   * @returns this column instance
   */
  references(ref: () => StdTableColumn<PgTypedColumn<this["$"]["PgType"]>>) {
    this.#references = ref;
    return this as HasReferences<this>;
  }

  /**
   * Sets the `ON DELETE` action for this column's foreign key.
   * @param action - A PostgreSQL `ON DELETE` action.
   * @returns this column instance
   */
  onDelete(action: OnDeleteAction): this {
    this.#onDelete = action;
    return this;
  }

  /** Sets `ON DELETE CASCADE` for this column's foreign key. */
  onDeleteCascade(): this {
    return this.onDelete("CASCADE");
  }

  /** Sets `ON DELETE SET NULL` for this column's foreign key. */
  onDeleteSetNull(): this {
    return this.onDelete("SET NULL");
  }

  /** Sets `ON DELETE SET DEFAULT` for this column's foreign key. */
  onDeleteSetDefault(): this {
    return this.onDelete("SET DEFAULT");
  }

  /** Sets `ON DELETE RESTRICT` for this column's foreign key. */
  onDeleteRestrict(): this {
    return this.onDelete("RESTRICT");
  }

  /** Sets `ON DELETE NO ACTION` for this column's foreign key. */
  onDeleteNoAction(): this {
    return this.onDelete("NO ACTION");
  }

  get hasReferences(): boolean {
    return this.#references !== undefined;
  }
  get getReferencesCol(): StdTableColumn | null {
    return this.#references ? this.#references() : null;
  }
  get getReferencesOnDelete(): OnDeleteAction | null {
    return this.#references ? (this.#onDelete ?? null) : null;
  }

  /**
   * Attaches a column-level CHECK constraint.
   * SQL equivalent: `CONSTRAINT "{table}_{col}_check" CHECK (<expr>)`
   * @param fn - Function receiving the column and returning a filter or SQL expression.
   */
  check(fn: (c: this) => CheckExpression<this>) {
    this.#check = fn as unknown as (
      c: StdTableColumn,
    ) => AnyFilter | boolean | null | Sql;
    return this;
  }

  get getCheckFn() {
    return this.#check;
  }

  /**
   * Sets a function to be called during INSERT queries to generate a value.
   * @param fn - A function that returns the value to insert
   * @returns HasInsertFn<this>
   */
  $insertFn(fn: () => this["ValType"]) {
    this.#insertFn = fn;
    return this as HasInsertFn<this>;
  }
  get hasInsertFn() {
    return this.#insertFn !== undefined;
  }
  get getInsertFnVal(): this["ValType"] | null {
    return this.#insertFn ? this.#insertFn() : null;
  }

  /**
   * Sets a function to be called during UPDATE queries to generate a value.
   * @param fn - A function that returns the value to use in updates
   * @returns HasUpdateFn<this>
   */
  $updateFn(fn: () => this["ValType"]) {
    this.#updateFn = fn;
    return this as HasUpdateFn<this>;
  }
  get hasUpdateFn() {
    return this.#updateFn !== undefined;
  }
  get getUpdateFnVal(): this["ValType"] | null {
    return this.#updateFn ? this.#updateFn() : null;
  }

  /**
   * Specifies the TypeScript type for this column's value.
   * This is a compile-time only operation and does not affect runtime behavior.
   *
   * When an override is already active, `T` must extend the current value type;
   * use this to narrow or brand it.
   * @returns this column with the specified value type
   */
  $type<T extends TypeOverrideConstraint<this>>(): SetValueType<this, T> {
    // This is a type-level operation only - the column instance remains the same
    return this as unknown as SetValueType<this, T>;
  }

  /**
   * Replaces this column's runtime value representation.
   *
   * Apply it before defaults, insert/update functions, and `$type()`.
   * Applying it after `$type()` or applying it twice is a compile-time error.
   * @param mode - The custom mode used to encode and decode values.
   * @returns this column with the mode's value type
   */
  $mode<TValue>(
    mode: this["$"]["HasMode"] extends true
      ? ModeAlreadyAppliedError
      : this["$"]["HasValTypeOverridde"] extends true
        ? ModeAfterTypeError
        : ColumnMode<TValue>,
  ): SetModeType<this, TValue> {
    this.#customMode = mode as ColumnMode<unknown>;
    return this as SetModeType<this, TValue>;
  }

  /** Creates an `Arg` instance for this column, to be used in prepared queries.
   * @returns an `Arg` instance with the type of this column
   */
  arg() {
    return new Arg(
      this.toDriver.bind(this),
      this.sqlCast,
      this.fromDriver.bind(this),
    ) as Arg<this["ValType"]>;
  }

  /**
   * Applies an operator class to this column for index creation.
   *
   * @param opclass - The operator class to use (e.g., 'vector_l2_ops').
   * @returns an IndexOn instance wrapping this column and its opclass.
   */
  opclass(opclass: string): IndexOn<this> {
    return new IndexOn(this as unknown as StdTableColumn<this>, opclass);
  }

  /** @internal */
  _copyCustomModeTo(target: object): void {
    (target as Column<ColumnConfig, unknown, string>).#customMode =
      this.#customMode;
  }

  /** @internal */
  clone(): Column<TConfig, TColVal, TPgType> {
    const cloned = new (this.constructor as new (config: TConfig) => this)(
      this.config,
    );
    if (this.name) cloned._.setName(this.name);
    if (this.table) cloned._.setTable(this.table as unknown as StdTable);
    this._copyCustomModeTo(cloned);
    return cloned;
  }

  /**
   * Creates a nullable clone — strips `notNull` and `primaryKey` from the config.
   * Used to build column views for LEFT JOIN tables where all columns become nullable.
   *
   * **Subclass note:** This base implementation calls `new this.constructor(config)`.
   * Subclasses whose constructor takes additional arguments (e.g. `EnumedColumn`)
   * **must** override this method to supply those extra arguments.
   * @internal
   */
  cloneAsNullable(): Column<
    Omit<TConfig, "notNull" | "primaryKey">,
    TColVal,
    TPgType
  > {
    const {
      notNull: _nn,
      primaryKey: _pk,
      ...rest
    } = this.config as Record<string, unknown>;
    const cloned = new (
      this.constructor as new (
        config: ColumnConfig,
      ) => Column<Omit<TConfig, "notNull" | "primaryKey">, TColVal, TPgType>
    )(rest as Omit<TConfig, "notNull" | "primaryKey">);
    if (this.name) cloned._.setName(this.name);
    if (this.table) cloned._.setTable(this.table as unknown as StdTable);
    this._copyCustomModeTo(cloned);
    return cloned;
  }
}

/**
 * Returns a converter closure that avoids per-value null/dimension checks, or
 * null when driver values are used as they are.
 * Scalar columns inline the null guard and call the mode-aware scalar
 * converter; array-dimension columns fall back to the full `fromDriver`.
 */
export function resolveFromDriver(
  column: AnyColumn,
): ((value: unknown) => unknown) | null {
  if (column._readsDriverValueAsIs) return null;
  if (column.dimensions !== undefined) {
    return (value: unknown) => column.fromDriver(value);
  }
  return (value: unknown) =>
    value === null ? null : column._fromDriverScalar(value);
}

/** Column and operator class pair returned by `.opclass()`. */
export class IndexOn<TCol extends AnyColumn = AnyColumn> {
  static readonly [entityType] = "IndexOn";
  constructor(
    public readonly column: StdTableColumn<TCol>,
    public readonly opclassStr: string,
  ) {}
}
