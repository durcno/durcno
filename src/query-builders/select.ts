import type { Column, SetValueType } from "../columns/common";
import type { QueryExecutor } from "../connectors/common";
import type { AnyCteWithColumns } from "../cte";
import { is, isTCol } from "../entity";
import {
  appendFilterExpression,
  type FilterExpression,
  type HavingExpression,
  type StdCondition,
} from "../filters/index";
import {
  type InferValueType,
  type ScopedSqlFn,
  SqlFn,
  setOwn,
} from "../functions/index";
import {
  isSelectQuery,
  type NormalizedScalar,
  type ScalarQueryLike,
  ScalarSubqueryFn,
  type ScalarSubqueryValue,
  type SubqueryHasArg,
  SubqueryOwnedSqlFn,
} from "../functions/subquery";
import { escIdentifier, Sql, toSqlValue } from "../sql";
import type {
  AnyColumn,
  AnyTableWithColumns,
  StdTableColumn,
  StdTableWithColumns,
  TableColumn,
  TableWithColumns,
  UnwrapTableColumn,
} from "../table";
import type {
  Prettify,
  RawRow,
  SelfOrArray,
  UnionToIntersection,
  Valueof,
} from "../types";
import type { AnySelectableSource } from "../virtual-table";
import type {
  AnyGroupByExpression,
  GroupByExpression,
  StdGroupByExpression,
} from "./groupby-clause";
import {
  applyProjectionRowsPlan,
  applyStarRowsPlan,
  buildProjectionRowsPlan,
  buildStarRowsPlan,
  buildWithClause,
  type ProjectionRowsPlan,
  type QueryClause,
  type RequireUnapplied,
  type SelectAliasesView,
  type StarRowsPlan,
} from "./helpers";
import type { OrderExpression } from "./orderby-clause";
import { type AnyArg, Arg } from "./prepare";
import { type AnyQuery, Query } from "./query";
import { QueryPromise } from "./query-promise";
import {
  type UnionEntry,
  type UnionOperand,
  UnionQuery,
  type UnionRowMarker,
  type UnionRowOf,
} from "./union";

// ============================================================================
// View types — shared by all callback-based chain methods
// ============================================================================

/** Maps a table's columns to `TableColumn` with schema/table metadata. */
type ViewColumns<
  TSchema extends string,
  TName extends string,
  TColumns extends Record<string, AnyColumn>,
> = {
  [K in keyof TColumns]: TableColumn<TSchema, TName, K, TColumns[K]>;
};

type NullableColumnConfig<TConfig> = {
  [C in keyof TConfig as C extends "notNull" | "primaryKey"
    ? never
    : C]: TConfig[C];
};

type NullableColumn<TCol extends AnyColumn> =
  UnwrapTableColumn<TCol> extends infer UCol extends AnyColumn
    ? UCol extends {
        $: {
          HasValTypeOverridde: true;
          ValTypeOverride: infer TOverride;
        };
      }
      ? SetValueType<
          Column<
            NullableColumnConfig<UCol["config"]>,
            UCol["$"]["TsType"],
            UCol["$"]["PgType"]
          >,
          TOverride
        >
      : Column<
          NullableColumnConfig<UCol["config"]>,
          UCol["$"]["TsType"],
          UCol["$"]["PgType"]
        >
    : never;

/** Same as `ViewColumns` but every column is nullable (notNull/primaryKey stripped). */
type NullableViewColumns<
  TSchema extends string,
  TName extends string,
  TColumns extends Record<string, AnyColumn>,
> = {
  [K in keyof TColumns]: TableColumn<
    TSchema,
    TName,
    K,
    NullableColumn<TColumns[K]>
  >;
};

/** Maps a single join entry to `{ tableName: columns }`. Left joins get nullable columns. */
type JoinView<TJoin> = TJoin extends {
  type: "left";
  table: {
    _: {
      schema: infer S extends string;
      name: infer N extends string;
    };
    $: {
      columns: infer C extends Record<string, AnyColumn>;
    };
  };
}
  ? Record<N, NullableViewColumns<S, N, C>>
  : TJoin extends {
        table: {
          _: {
            schema: infer S extends string;
            name: infer N extends string;
          };
          $: {
            columns: infer C extends Record<string, AnyColumn>;
          };
        };
      }
    ? Record<N, ViewColumns<S, N, C>>
    : never;

/** Full per-table view: base table + all joins, keyed by table name. */
type ColumnsView<
  TTSchema extends string,
  TTName extends string,
  TColumns extends Record<string, AnyColumn>,
  TJoins,
> = Record<TTName, ViewColumns<TTSchema, TTName, TColumns>> &
  (TJoins extends readonly (infer TJoin)[]
    ? UnionToIntersection<JoinView<TJoin>>
    : Record<never, never>);

/** Union of all `TableColumn` values across the view (for type constraints). */
type AllViewColumns<
  TTSchema extends string,
  TTName extends string,
  TColumns extends Record<string, AnyColumn>,
  TJoins,
> = Valueof<ViewColumns<TTSchema, TTName, TColumns>> | JoinsViewColumns<TJoins>;

type JoinsViewColumns<TJoins> = TJoins extends readonly (infer TJoin)[]
  ? TJoin extends {
      type: "left";
      table: {
        _: {
          schema: infer S extends string;
          name: infer N extends string;
        };
        $: {
          columns: infer C extends Record<string, AnyColumn>;
        };
      };
    }
    ? Valueof<NullableViewColumns<S, N, C>>
    : TJoin extends {
          table: {
            _: {
              schema: infer S extends string;
              name: infer N extends string;
            };
            $: {
              columns: infer C extends Record<string, AnyColumn>;
            };
          };
        }
      ? Valueof<ViewColumns<S, N, C>>
      : never
  : never;

// ============================================================================
// Type helpers (used in select-all / TReturn)
// ============================================================================

type MergeJoinedColumns<
  TColumns extends Record<string, AnyColumn>,
  TJoins,
> = Prettify<
  TColumns &
    (TJoins extends readonly (infer TJoin)[]
      ? UnionToIntersection<
          TJoin extends {
            table: {
              $: {
                columns: infer TJoinColumns extends Record<string, AnyColumn>;
              };
            };
          }
            ? TJoinColumns
            : never
        >
      : Record<never, never>)
>;

/** Resolved output columns of a select query. */
type SelectResolvedColumns<
  TColumns extends Record<string, AnyColumn>,
  TSelects,
  TJoins,
> = Prettify<
  TSelects extends Record<string, unknown>
    ? TSelects
    : MergeJoinedColumns<TColumns, TJoins>
>;

/** Join flavours. `left` is the only one that makes the joined columns nullable. */
type OnJoinType = "inner" | "left";
type JoinType = OnJoinType | "cross";

/** Shared shape for a single entry in the joins tuple. */
type JoinEntryOf<TType extends JoinType, TTable> = TType extends "cross"
  ? { type: "cross"; table: TTable }
  : { type: TType; table: TTable; on: StdCondition };

type JoinEntry = JoinEntryOf<JoinType, AnyTableWithColumns>;

/** Appends a join entry, starting the tuple when nothing is joined yet. */
type AppendJoin<
  TJoins,
  TType extends JoinType,
  TTable,
> = TJoins extends unknown[]
  ? [...TJoins, JoinEntryOf<TType, TTable>]
  : [JoinEntryOf<TType, TTable>];

type TableColumns<
  TTSchema extends string,
  TTName extends string,
  TTColumns extends Record<string, AnyColumn>,
> = {
  [K in keyof TTColumns]: TableColumn<TTSchema, TTName, K, TTColumns[K]>;
}[keyof TTColumns];

// ============================================================================
// Runtime helper — builds the namespaced view object
// ============================================================================

/** Columns view passed to clause callbacks, keyed by table name. */
type ColumnsViewRecord = Record<string, Record<string, StdTableColumn>>;

/**
 * Nullable column records, memoised per joined table.
 *
 * A `LEFT JOIN` needs every column of the joined table cloned nullable, and a
 * chain of joins asks for the same tables again and again. Tables are
 * per-schema singletons, so keying on the table object bounds the cache.
 *
 * The clones are shared by every view that mentions the table, so they must be
 * treated as read-only — the columns view exists only to be handed to
 * `eq(...)`, `asc(...)` and friends.
 */
const nullableColumnsCache = new WeakMap<
  StdTableWithColumns,
  Record<string, StdTableColumn>
>();

/** Returns the nullable clone of every column of `table`, built once per table. */
function buildNullableColumns(
  table: StdTableWithColumns,
): Record<string, StdTableColumn> {
  let cols = nullableColumnsCache.get(table);
  if (cols === undefined) {
    cols = {};
    for (const key in table._.columns) {
      cols[key] = table._.columns[key].cloneAsNullable() as StdTableColumn;
    }
    nullableColumnsCache.set(table, cols);
  }
  return cols;
}

/**
 * Builds the per-table columns view at runtime. Left join columns are cloned
 * nullable; the clones themselves come from {@link buildNullableColumns}.
 *
 * The result is a fresh top-level object — join methods copy it before adding
 * the table they join — but its per-table records are shared.
 */
function buildColumnsView(
  table: StdTableWithColumns,
  joins: JoinEntry[] | null,
): ColumnsViewRecord {
  const view: ColumnsViewRecord = {};
  view[table._.name] = table._.columns;
  if (joins) {
    for (const join of joins) {
      view[join.table._.name] =
        join.type === "left"
          ? buildNullableColumns(join.table as unknown as StdTableWithColumns)
          : join.table._.columns;
    }
  }
  return view;
}

// ============================================================================
// SelectBuilder
// ============================================================================

/** Replaces scalar select queries in a projection with their expression form. */
function normalizeSelects<TSelects extends Record<string, unknown>>(
  selects: TSelects,
): NormalizeSelects<TSelects> {
  let normalized: Record<string, unknown> | null = null;
  for (const key of Object.keys(selects)) {
    const value = selects[key];
    if (isSelectQuery(value)) {
      if (normalized === null) normalized = { ...selects };
      setOwn(normalized, key, new ScalarSubqueryFn(value));
    }
  }
  return (normalized ?? selects) as NormalizeSelects<TSelects>;
}

/** Partial view available during join — base table + already-joined tables. */
type JoinOnView<
  TTSchema extends string,
  TTName extends string,
  TColumns extends Record<string, AnyColumn>,
  TJoins,
  TJoinSchema extends string,
  TJoinName extends string,
  TJoinColumns extends Record<string, AnyColumn>,
> = ColumnsView<TTSchema, TTName, TColumns, TJoins> &
  Record<TJoinName, ViewColumns<TJoinSchema, TJoinName, TJoinColumns>>;

/**
 * Any item that can be selected in a `.select(...)` projection:
 * - TableColumn in query scope
 * - SqlFn in query scope
 * - Sql instance (raw SQL expression)
 * - `null` literal (SQL NULL)
 * - Primitive literals: `string | number | bigint | boolean`
 */
export type SelectableItem<
  TScopeColumns extends AnyColumn,
  TPrepare extends boolean = false,
> =
  | TScopeColumns
  | ScopedSqlFn<TScopeColumns, TPrepare extends true ? boolean : false>
  | Sql
  | null
  | string
  | number
  | bigint
  | boolean;

/** Any item accepted in a `.select(...)` projection, including scalar queries. */
export type SelectProjectionItem<
  TScopeColumns extends AnyColumn,
  TPrepare extends boolean = false,
> = SelectableItem<TScopeColumns, TPrepare> | ScalarQueryLike;

/** Projection keys whose value is a scalar select query. */
type QueryProjectionKeys<TSelects> = {
  [K in keyof TSelects]: TSelects[K] extends ScalarQueryLike ? K : never;
}[keyof TSelects];

/** Rejects multi-column and unprepared subqueries in a projection. */
type ValidSelectProjection<TSelects, TPrepare extends boolean> =
  TSelects extends Record<string, unknown>
    ? QueryProjectionKeys<TSelects> extends never
      ? TSelects
      : {
          [K in QueryProjectionKeys<TSelects>]: TSelects[K] extends ScalarQueryLike
            ? [ScalarSubqueryValue<TSelects[K]>] extends [never]
              ? never
              : TPrepare extends true
                ? TSelects[K]
                : SubqueryHasArg<TSelects[K]> extends true
                  ? never
                  : TSelects[K]
            : never;
        } & TSelects
    : TSelects;

/** Replaces accepted scalar queries with their expression form. */
export type NormalizeSelectItem<T> = T extends ScalarQueryLike
  ? NormalizedScalar<T>
  : T;

/** Normalized projection type stored by a `SelectQuery`. */
export type NormalizeSelects<TSelects> =
  TSelects extends Record<string, unknown>
    ? { [K in keyof TSelects]: NormalizeSelectItem<TSelects[K]> }
    : TSelects;

/** Resolves the TypeScript inferred return type for a single selected projection entry. */
export type InferSelectValue<T> = T extends {
  $isSelectQuery: true;
}
  ? ScalarSubqueryValue<T> | null
  : InferValueType<T>;

/** Infers the full row object type for an object-mapping `.select(...)` callback. */
export type InferSelectRow<TSelects> = {
  [K in keyof TSelects]: InferSelectValue<TSelects[K]>;
};

/**
 * The intermediate builder returned by `.innerJoin(table)` / `.leftJoin(table)`.
 *
 * The join is not committed until `.on(...)` supplies its condition, so a
 * pending join has no clause methods of its own and cannot reach SQL generation
 * half-written. It carries a commit closure rather than the originating
 * `SelectBuilder`, which is what lets it stay three generics wide.
 *
 * @typeParam TView - Columns view the `on` callback receives.
 * @typeParam TScopeColumns - Columns the `on` condition may reference.
 * @typeParam TResult - The `SelectBuilder` the join commits into.
 */
export class JoinBuilder<TView, TScopeColumns extends AnyColumn, TResult> {
  readonly #view: ColumnsViewRecord;
  readonly #commit: (on: StdCondition) => TResult;

  constructor(view: ColumnsViewRecord, commit: (on: StdCondition) => TResult) {
    this.#view = view;
    this.#commit = commit;
  }

  /** Supplies the `ON` condition and commits the join. */
  on(on: (view: TView) => FilterExpression<TScopeColumns>): TResult {
    return this.#commit(on(this.#view as unknown as TView));
  }
}

export class SelectBuilder<
  TTSchema extends string,
  TTName extends string,
  TColumns extends Record<string, AnyColumn>,
  TPrepare extends boolean,
  TJoins extends null | [JoinEntry, ...JoinEntry[]],
> {
  readonly #table: TableWithColumns<TTSchema, TTName, TColumns>;
  readonly #executor: QueryExecutor;
  readonly #prepare: TPrepare;
  readonly #$joins: TJoins;
  readonly #$distinctOn: StdTableColumn[] | undefined;
  readonly #$ctes: readonly AnyCteWithColumns[] | null;
  #cachedView: ColumnsViewRecord | null;

  /**
   * @param cachedView - Columns view of the builder this one derives from.
   *   Pass it only when `table` and `joins` are both forwarded unchanged; a
   *   stale view would hand callbacks the wrong nullability.
   */
  constructor(
    table: TableWithColumns<TTSchema, TTName, TColumns>,
    joins: TJoins,
    distinctOn: StdTableColumn[] | undefined,
    executor: QueryExecutor,
    prepare: TPrepare,
    ctes: readonly AnyCteWithColumns[] | null = null,
    cachedView: ColumnsViewRecord | null = null,
  ) {
    this.#table = table;
    this.#$joins = joins;
    this.#$distinctOn = distinctOn;
    this.#executor = executor;
    this.#prepare = prepare;
    this.#$ctes = ctes;
    this.#cachedView = cachedView;
  }

  /** Returns the memoized runtime columns view for this builder instance. */
  #getViewRecord(): ColumnsViewRecord {
    if (!this.#cachedView) {
      this.#cachedView = buildColumnsView(
        this.#table as unknown as StdTableWithColumns,
        this.#$joins,
      );
    }
    return this.#cachedView;
  }

  /** Columns view typed for the clause callbacks of this builder. */
  #getView(): ColumnsView<TTSchema, TTName, TColumns, TJoins> {
    return this.#getViewRecord() as unknown as ColumnsView<
      TTSchema,
      TTName,
      TColumns,
      TJoins
    >;
  }

  /** Appends a committed join and invalidates the cached columns view. */
  #appendJoin<TType extends JoinType, TTable extends AnyTableWithColumns>(
    entry: JoinEntryOf<TType, TTable>,
  ): SelectBuilder<
    TTSchema,
    TTName,
    TColumns,
    TPrepare,
    AppendJoin<TJoins, TType, TTable>
  > {
    const joins = this.#$joins;
    return new SelectBuilder<
      TTSchema,
      TTName,
      TColumns,
      TPrepare,
      AppendJoin<TJoins, TType, TTable>
    >(
      this.#table,
      (joins ? [...joins, entry] : [entry]) as unknown as AppendJoin<
        TJoins,
        TType,
        TTable
      >,
      // DISTINCT ON was resolved against the previous projection.
      undefined,
      this.#executor,
      this.#prepare,
      this.#$ctes,
      // `joins` changed, so the parent's cached view no longer matches.
      null,
    );
  }

  /** Commits a join whose condition has already been resolved. */
  #join<TType extends OnJoinType, TTable extends AnyTableWithColumns>(
    type: TType,
    table: TTable,
    on: StdCondition,
  ): SelectBuilder<
    TTSchema,
    TTName,
    TColumns,
    TPrepare,
    AppendJoin<TJoins, TType, TTable>
  > {
    return this.#appendJoin<TType, TTable>({
      type,
      table,
      on,
    } as JoinEntryOf<TType, TTable>);
  }

  innerJoin<
    TJoinTSchema extends string,
    TJoinTName extends string,
    TJoinColumns extends Record<string, AnyColumn>,
  >(
    table: TableWithColumns<TJoinTSchema, TJoinTName, TJoinColumns>,
  ): JoinBuilder<
    JoinOnView<
      TTSchema,
      TTName,
      TColumns,
      TJoins,
      TJoinTSchema,
      TJoinTName,
      TJoinColumns
    >,
    | AllViewColumns<TTSchema, TTName, TColumns, TJoins>
    | TableColumns<TJoinTSchema, TJoinTName, TJoinColumns>,
    SelectBuilder<
      TTSchema,
      TTName,
      TColumns,
      TPrepare,
      AppendJoin<
        TJoins,
        "inner",
        TableWithColumns<TJoinTSchema, TJoinTName, TJoinColumns>
      >
    >
  > {
    const view = { ...this.#getViewRecord() };
    // The joining table is reachable in its own `on`, and not nullable there —
    // a row that satisfies `ON` always has every column of the joined table.
    view[table._.name] = table._.columns as unknown as Record<
      string,
      StdTableColumn
    >;
    return new JoinBuilder(view, (on) => this.#join("inner", table, on));
  }

  leftJoin<
    TJoinTSchema extends string,
    TJoinTName extends string,
    TJoinColumns extends Record<string, AnyColumn>,
  >(
    table: TableWithColumns<TJoinTSchema, TJoinTName, TJoinColumns>,
  ): JoinBuilder<
    JoinOnView<
      TTSchema,
      TTName,
      TColumns,
      TJoins,
      TJoinTSchema,
      TJoinTName,
      TJoinColumns
    >,
    | AllViewColumns<TTSchema, TTName, TColumns, TJoins>
    | TableColumns<TJoinTSchema, TJoinTName, TJoinColumns>,
    SelectBuilder<
      TTSchema,
      TTName,
      TColumns,
      TPrepare,
      AppendJoin<
        TJoins,
        "left",
        TableWithColumns<TJoinTSchema, TJoinTName, TJoinColumns>
      >
    >
  > {
    const view = { ...this.#getViewRecord() };
    // The joining table is reachable in its own `on`, and not nullable there —
    // a row that satisfies `ON` always has every column of the joined table.
    view[table._.name] = table._.columns as unknown as Record<
      string,
      StdTableColumn
    >;
    return new JoinBuilder(view, (on) => this.#join("left", table, on));
  }

  crossJoin<
    TJoinTSchema extends string,
    TJoinTName extends string,
    TJoinColumns extends Record<string, AnyColumn>,
  >(
    table: TableWithColumns<TJoinTSchema, TJoinTName, TJoinColumns>,
  ): SelectBuilder<
    TTSchema,
    TTName,
    TColumns,
    TPrepare,
    AppendJoin<
      TJoins,
      "cross",
      TableWithColumns<TJoinTSchema, TJoinTName, TJoinColumns>
    >
  > {
    return this.#appendJoin({ type: "cross", table });
  }

  distinctOn(
    callback: (
      view: ColumnsView<TTSchema, TTName, TColumns, TJoins>,
    ) => SelfOrArray<AllViewColumns<TTSchema, TTName, TColumns, TJoins>>,
  ): Omit<
    SelectBuilder<TTSchema, TTName, TColumns, TPrepare, TJoins>,
    "distinctOn" | "innerJoin" | "leftJoin" | "crossJoin"
  > {
    const columns = callback(this.#getView());
    return new SelectBuilder(
      this.#table,
      this.#$joins,
      (Array.isArray(columns) ? columns : [columns]) as StdTableColumn[],
      this.#executor,
      this.#prepare,
      this.#$ctes,
      this.#cachedView,
    );
  }

  select(
    star: "*",
  ): SelectQuery<
    TTSchema,
    TTName,
    TColumns,
    TPrepare,
    TJoins,
    undefined,
    undefined,
    undefined
  >;
  select<
    TSelects extends Record<
      string,
      SelectProjectionItem<
        AllViewColumns<TTSchema, TTName, TColumns, TJoins>,
        TPrepare
      >
    >,
  >(
    callback: (
      view: ColumnsView<TTSchema, TTName, TColumns, TJoins>,
    ) => TSelects & ValidSelectProjection<TSelects, TPrepare>,
  ): SelectQuery<
    TTSchema,
    TTName,
    TColumns,
    TPrepare,
    TJoins,
    NormalizeSelects<TSelects>,
    undefined,
    undefined
  >;
  select<
    TSelects extends
      | Record<
          string,
          SelectProjectionItem<
            AllViewColumns<TTSchema, TTName, TColumns, TJoins>,
            TPrepare
          >
        >
      | undefined,
  >(
    starOrCallback:
      | "*"
      | ((
          view: ColumnsView<TTSchema, TTName, TColumns, TJoins>,
        ) => TSelects & ValidSelectProjection<TSelects, TPrepare>),
  ) {
    const selects =
      typeof starOrCallback === "function"
        ? starOrCallback(this.#getView())
        : undefined;
    return new SelectQuery(
      this.#table,
      this.#$joins,
      (selects === undefined ? undefined : normalizeSelects(selects)) as
        | NormalizeSelects<TSelects>
        | undefined,
      this.#$distinctOn,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      this.#executor,
      this.#prepare,
      this.#$ctes,
      this.#cachedView,
    );
  }
}

// ============================================================================
// Row locking (FOR UPDATE & co.)
// ============================================================================

/** PostgreSQL row-level lock strengths, one per locking-clause flavour. */
type LockStrength = "update" | "noKeyUpdate" | "share" | "keyShare";

/** SQL emitted for each `LockStrength`. */
const lockStrengthSql: Record<LockStrength, string> = {
  update: "FOR UPDATE",
  noKeyUpdate: "FOR NO KEY UPDATE",
  share: "FOR SHARE",
  keyShare: "FOR KEY SHARE",
};

/** Wait mode of a locking clause; `NOWAIT` and `SKIP LOCKED` cannot combine. */
type LockWaitMode = "nowait" | "skip";

/** Runtime state of a locking clause. Starts absent and never mutates. */
type RowLockState = {
  strength: LockStrength;
  of: readonly StdTableWithColumns[] | undefined;
  wait: LockWaitMode | undefined;
};

/**
 * Options of `.forUpdate()`/`.forNoKeyUpdate()`/`.forShare()`/`.forKeyShare()`.
 * `noWait` and `skipLocked` are mutually exclusive.
 */
export type LockOptions = {
  /**
   * Lock rows of only these tables. Each name must be part of the query's
   * FROM or JOIN — PostgreSQL rejects the others.
   */
  of?: SelfOrArray<AnyTableWithColumns>;
} & (
  | {
      /** Error out instead of waiting for the lock (`NOWAIT`). */
      noWait?: never;
      /** Skip rows another transaction already locked (`SKIP LOCKED`). */
      skipLocked?: never;
    }
  | {
      noWait: true;
      skipLocked?: never;
    }
  | {
      noWait?: never;
      skipLocked: true;
    }
);

/** Method names of the locking clause; a query holds at most one. */
type LockMethods = "forUpdate" | "forNoKeyUpdate" | "forShare" | "forKeyShare";

// ============================================================================
// SelectQuery
// ============================================================================

/** Makes all values of a select-inference record nullable. */
type Nullable<S> = {
  [K in keyof S]: S[K] | null;
};

/** Infers the select type for a single join entry, making columns nullable for left joins. */
type InferJoinSelect<TJoin> = TJoin extends {
  type: "left";
  table: { $: { inferSelect: infer S } };
}
  ? Nullable<S>
  : TJoin extends { table: { $: { inferSelect: infer S } } }
    ? S
    : Record<never, never>;

/** Result names contributed by one join entry. Distributes over a union of entries. */
type JoinSelectKeys<TJoin> = TJoin extends {
  table: { $: { inferSelect: infer S } };
}
  ? Extract<keyof S, string>
  : never;

/**
 * Names shared by two or more tables of a star select. The base table's names
 * seed the seen set, then each join adds its own names and any repeats.
 */
type StarConflictKeys<
  TJoins,
  TSeen extends string = never,
  TConflicts extends string = never,
> = TJoins extends readonly [infer TJoin, ...infer TRest]
  ? StarConflictKeys<
      TRest,
      TSeen | JoinSelectKeys<TJoin>,
      TConflicts | Extract<TSeen, JoinSelectKeys<TJoin>>
    >
  : TConflicts;

export class SelectQuery<
  TTSchema extends string,
  TTName extends string,
  TColumns extends Record<string, AnyColumn>,
  TPrepare extends boolean,
  TJoins extends null | [JoinEntry, ...JoinEntry[]],
  TSelects extends
    | Record<
        string,
        SelectableItem<
          AllViewColumns<TTSchema, TTName, TColumns, TJoins>,
          TPrepare
        >
      >
    | undefined,
  TWhere extends
    | FilterExpression<
        AllViewColumns<TTSchema, TTName, TColumns, TJoins>,
        TPrepare
      >
    | undefined,
  TOrderBy extends
    | OrderExpression<
        AllViewColumns<TTSchema, TTName, TColumns, TJoins>,
        TPrepare,
        TSelects
      >
    | OrderExpression<
        AllViewColumns<TTSchema, TTName, TColumns, TJoins>,
        TPrepare,
        TSelects
      >[]
    | undefined,
  TGroupBy extends
    | [AnyGroupByExpression, ...AnyGroupByExpression[]]
    | undefined = undefined,
  THaving extends
    | HavingExpression<
        AllViewColumns<TTSchema, TTName, TColumns, TJoins>,
        TPrepare
      >
    | undefined = undefined,
  TApplied extends QueryClause = never,
  TReturn = (TSelects extends Record<string, unknown>
    ? {
        [K in keyof TSelects]: InferSelectValue<TSelects[K]>;
      }
    : Prettify<
        Omit<
          TableWithColumns<TTSchema, TTName, TColumns>["$"]["inferSelect"] &
            (TJoins extends unknown[]
              ? UnionToIntersection<InferJoinSelect<TJoins[number]>>
              : Record<never, never>),
          TJoins extends readonly unknown[]
            ? StarConflictKeys<TJoins, Extract<keyof TColumns, string>>
            : never
        >
      >)[],
> extends QueryPromise<TReturn> {
  /** Marks a select query for scalar-expression normalization. */
  readonly $isSelectQuery = true;

  /** Phantom prepare flag used by scalar-expression operand checks. */
  declare readonly $prepare: TPrepare;

  /** Phantom scalar value, including the NULL a scalar subquery may return. */
  declare readonly $scalarValue: TSelects extends Record<string, unknown>
    ? InferSelectRow<TSelects>[keyof TSelects] | null
    : unknown;

  /** Phantom row shape, used to type set-operation operands. */
  declare readonly $selectRow: UnionRowMarker<UnionRowOf<TReturn>>;

  readonly #table: TableWithColumns<TTSchema, TTName, TColumns>;
  readonly #$select: TSelects;
  readonly #$distinctOn: StdTableColumn[] | undefined;
  readonly #$where: TWhere;
  readonly #$joins: TJoins;
  readonly #$orderBy: TOrderBy;
  readonly #$groupBy: TGroupBy;
  readonly #$having: THaving;
  #$limit: number | bigint | AnyArg | undefined;
  #$offset: number | bigint | AnyArg | undefined;
  readonly #$lock: RowLockState | undefined;
  readonly #executor: QueryExecutor;
  readonly #prepare: TPrepare;
  readonly #$ctes: readonly AnyCteWithColumns[] | null;
  #cachedView: ColumnsViewRecord | null;
  #cachedSelectAliases: Record<string, string> | null = null;
  #selectRowsPlan: ProjectionRowsPlan | null = null;
  #starRowsPlan: StarRowsPlan | null = null;

  /**
   * @param cachedView - Columns view of the query this one derives from. Pass
   *   it only when `table` and `joins` are both forwarded unchanged; a stale
   *   view would hand callbacks the wrong nullability.
   */
  constructor(
    table: TableWithColumns<TTSchema, TTName, TColumns>,
    joins: TJoins,
    select: TSelects,
    distinctOn: StdTableColumn[] | undefined,
    where: TWhere,
    orderBy: TOrderBy,
    groupBy: TGroupBy,
    having: THaving,
    limit: number | bigint | AnyArg | undefined,
    offset: number | bigint | AnyArg | undefined,
    lock: RowLockState | undefined,
    executor: QueryExecutor,
    prepare: TPrepare,
    ctes: readonly AnyCteWithColumns[] | null = null,
    cachedView: ColumnsViewRecord | null = null,
  ) {
    super();
    this.#table = table;
    this.#$select = select;
    this.#$distinctOn = distinctOn;
    this.#$joins = joins;
    this.#$where = where;
    this.#$orderBy = orderBy;
    this.#$groupBy = groupBy;
    this.#$having = having;
    this.#$limit = limit;
    this.#$offset = offset;
    this.#$lock = lock;
    this.#executor = executor;
    this.#prepare = prepare;
    this.#$ctes = ctes;
    this.#cachedView = cachedView;
  }

  /** Columns view typed for the clause callbacks of this query. */
  #getView(): ColumnsView<TTSchema, TTName, TColumns, TJoins> {
    if (!this.#cachedView) {
      this.#cachedView = buildColumnsView(
        this.#table as unknown as StdTableWithColumns,
        this.#$joins,
      );
    }
    return this.#cachedView as unknown as ColumnsView<
      TTSchema,
      TTName,
      TColumns,
      TJoins
    >;
  }

  /** Alias view typed for the clause callbacks of this query. */
  #getSelectAliases(): SelectAliasesView<TSelects> {
    if (!this.#cachedSelectAliases) {
      const select = this.#$select;
      const aliases: Record<string, string> = {};
      if (select) {
        for (const key in select) {
          aliases[key] = key;
        }
      }
      this.#cachedSelectAliases = aliases;
    }
    return this.#cachedSelectAliases as unknown as SelectAliasesView<TSelects>;
  }

  where(
    callback: (
      view: ColumnsView<TTSchema, TTName, TColumns, TJoins>,
    ) => FilterExpression<
      AllViewColumns<TTSchema, TTName, TColumns, TJoins>,
      TPrepare
    >,
  ): SelectQuery<
    TTSchema,
    TTName,
    TColumns,
    TPrepare,
    TJoins,
    TSelects,
    FilterExpression<
      AllViewColumns<TTSchema, TTName, TColumns, TJoins>,
      TPrepare
    >,
    TOrderBy,
    TGroupBy,
    THaving,
    TApplied
  > {
    const filter = callback(this.#getView());
    return new SelectQuery(
      this.#table,
      this.#$joins,
      this.#$select,
      this.#$distinctOn,
      filter,
      this.#$orderBy,
      this.#$groupBy,
      this.#$having,
      this.#$limit,
      this.#$offset,
      this.#$lock,
      this.#executor,
      this.#prepare,
      this.#$ctes,
      this.#cachedView,
    );
  }

  orderBy<
    TOrderBys extends SelfOrArray<
      OrderExpression<
        AllViewColumns<TTSchema, TTName, TColumns, TJoins>,
        TPrepare,
        TSelects
      >
    >,
  >(
    callback: (
      view: ColumnsView<TTSchema, TTName, TColumns, TJoins>,
      selects: SelectAliasesView<TSelects>,
    ) => TOrderBys,
  ): SelectQuery<
    TTSchema,
    TTName,
    TColumns,
    TPrepare,
    TJoins,
    TSelects,
    TWhere,
    TOrderBys,
    TGroupBy,
    THaving,
    TApplied
  > {
    const orderBy = callback(this.#getView(), this.#getSelectAliases());
    return new SelectQuery(
      this.#table,
      this.#$joins,
      this.#$select,
      this.#$distinctOn,
      this.#$where,
      orderBy,
      this.#$groupBy,
      this.#$having,
      this.#$limit,
      this.#$offset,
      this.#$lock,
      this.#executor,
      this.#prepare,
      this.#$ctes,
      this.#cachedView,
    );
  }

  /**
   * Adds an explicit GROUP BY clause. Overrides auto GROUP BY detection when set.
   *
   * ```ts
   * db.from(Users).select(() => ({ type: Users.type, total: count('*') }))
   *   .groupBy((_, { type }) => [type])
   * ```
   */
  groupBy<
    TItems extends SelfOrArray<
      GroupByExpression<
        AllViewColumns<TTSchema, TTName, TColumns, TJoins>,
        TPrepare,
        TSelects
      >
    >,
  >(
    callback: (
      view: ColumnsView<TTSchema, TTName, TColumns, TJoins>,
      selects: SelectAliasesView<TSelects>,
    ) => TItems,
  ): Omit<this, "groupBy" | LockMethods> {
    const result = callback(this.#getView(), this.#getSelectAliases());
    const items = Array.isArray(result) ? result : [result];
    return new SelectQuery(
      this.#table,
      this.#$joins,
      this.#$select,
      this.#$distinctOn,
      this.#$where,
      this.#$orderBy,
      items as unknown as [StdGroupByExpression, ...StdGroupByExpression[]],
      this.#$having,
      this.#$limit,
      this.#$offset,
      this.#$lock,
      this.#executor,
      this.#prepare,
      this.#$ctes,
      this.#cachedView,
    ) as unknown as Omit<this, "groupBy" | LockMethods>;
  }

  /**
   * Adds a HAVING clause to filter grouped results.
   *
   * ```typescript
   * db.from(Users).select(() => ({ type: Users.type, total: count('*') }))
   *   .groupBy(() => [Users.type])
   *   .having(() => gte(count('*'), 2))
   * ```
   */
  having<
    TH extends HavingExpression<
      AllViewColumns<TTSchema, TTName, TColumns, TJoins>,
      TPrepare
    >,
  >(
    callback: (view: ColumnsView<TTSchema, TTName, TColumns, TJoins>) => TH,
  ): Omit<this, "having" | LockMethods> {
    const having = callback(this.#getView());
    return new SelectQuery(
      this.#table,
      this.#$joins,
      this.#$select,
      this.#$distinctOn,
      this.#$where,
      this.#$orderBy,
      this.#$groupBy,
      having,
      this.#$limit,
      this.#$offset,
      this.#$lock,
      this.#executor,
      this.#prepare,
      this.#$ctes,
      this.#cachedView,
    ) as unknown as Omit<this, "having" | LockMethods>;
  }

  /** Limits the number of rows returned. Can be set once. */
  limit(
    this: RequireUnapplied<TApplied, "limit">,
    limit: TPrepare extends true
      ? number | bigint | Arg<number> | Arg<bigint>
      : number | bigint,
  ): SelectQuery<
    TTSchema,
    TTName,
    TColumns,
    TPrepare,
    TJoins,
    TSelects,
    TWhere,
    TOrderBy,
    TGroupBy,
    THaving,
    TApplied | "limit"
  >;
  limit(
    limit: number | bigint | AnyArg,
  ): SelectQuery<
    TTSchema,
    TTName,
    TColumns,
    TPrepare,
    TJoins,
    TSelects,
    TWhere,
    TOrderBy,
    TGroupBy,
    THaving,
    TApplied | "limit"
  > {
    return new SelectQuery(
      this.#table,
      this.#$joins,
      this.#$select,
      this.#$distinctOn,
      this.#$where,
      this.#$orderBy,
      this.#$groupBy,
      this.#$having,
      limit,
      this.#$offset,
      this.#$lock,
      this.#executor,
      this.#prepare,
      this.#$ctes,
      this.#cachedView,
    );
  }

  /** Skips rows before returning the result. Can be set once. */
  offset(
    this: RequireUnapplied<TApplied, "offset">,
    offset: TPrepare extends true
      ? number | bigint | Arg<number> | Arg<bigint>
      : number | bigint,
  ): SelectQuery<
    TTSchema,
    TTName,
    TColumns,
    TPrepare,
    TJoins,
    TSelects,
    TWhere,
    TOrderBy,
    TGroupBy,
    THaving,
    TApplied | "offset"
  >;
  offset(
    offset: number | bigint | AnyArg,
  ): SelectQuery<
    TTSchema,
    TTName,
    TColumns,
    TPrepare,
    TJoins,
    TSelects,
    TWhere,
    TOrderBy,
    TGroupBy,
    THaving,
    TApplied | "offset"
  > {
    return new SelectQuery(
      this.#table,
      this.#$joins,
      this.#$select,
      this.#$distinctOn,
      this.#$where,
      this.#$orderBy,
      this.#$groupBy,
      this.#$having,
      this.#$limit,
      offset,
      this.#$lock,
      this.#executor,
      this.#prepare,
      this.#$ctes,
      this.#cachedView,
    );
  }

  /**
   * Combines this query with another select query using `UNION`, removing
   * duplicate rows.
   *
   * Both queries must select the same output columns in the same order; the
   * first query names the result columns and supplies row conversion.
   *
   * @example
   * ```ts
   * active.union(archived);
   * ```
   */
  union(
    query: UnionOperand<TPrepare, UnionRowOf<TReturn>>,
  ): UnionQuery<
    TPrepare,
    UnionRowOf<TReturn>,
    SelectResolvedColumns<TColumns, TSelects, TJoins>
  > {
    return this.#union(query, false);
  }

  /**
   * Combines this query with another select query using `UNION ALL`, keeping
   * duplicate rows.
   *
   * @example
   * ```ts
   * recent.unionAll(archived);
   * ```
   */
  unionAll(
    query: UnionOperand<TPrepare, UnionRowOf<TReturn>>,
  ): UnionQuery<
    TPrepare,
    UnionRowOf<TReturn>,
    SelectResolvedColumns<TColumns, TSelects, TJoins>
  > {
    return this.#union(query, true);
  }

  /** Commits a set-operation operand with the chosen operator. */
  #union(
    query: UnionOperand<TPrepare, UnionRowOf<TReturn>>,
    all: boolean,
  ): UnionQuery<
    TPrepare,
    UnionRowOf<TReturn>,
    SelectResolvedColumns<TColumns, TSelects, TJoins>
  > {
    return new UnionQuery<
      TPrepare,
      UnionRowOf<TReturn>,
      SelectResolvedColumns<TColumns, TSelects, TJoins>
    >(
      [
        { query: this as unknown as UnionEntry["query"], all: false },
        { query: query as unknown as UnionEntry["query"], all },
      ],
      this.getResolvedColumns(),
      undefined,
      undefined,
      undefined,
      this.#executor,
      this.#prepare,
    );
  }

  /** Adds `FOR UPDATE` — exclusive locks; conflicts with every other strength. */
  forUpdate(options?: LockOptions): Omit<this, LockMethods> {
    return this.#lock("update", options);
  }

  /**
   * Adds `FOR NO KEY UPDATE` — like `FOR UPDATE`, but weak enough that
   * concurrent `FOR KEY SHARE` queries stay allowed (an update that touches no
   * unique keys).
   */
  forNoKeyUpdate(options?: LockOptions): Omit<this, LockMethods> {
    return this.#lock("noKeyUpdate", options);
  }

  /** Adds `FOR SHARE` — shared locks; conflicts with `FOR UPDATE` and `FOR NO KEY UPDATE`. */
  forShare(options?: LockOptions): Omit<this, LockMethods> {
    return this.#lock("share", options);
  }

  /** Adds `FOR KEY SHARE` — locks the key part only; conflicts only with `FOR UPDATE`. */
  forKeyShare(options?: LockOptions): Omit<this, LockMethods> {
    return this.#lock("keyShare", options);
  }

  #lock(strength: LockStrength, options: LockOptions | undefined) {
    const of = options?.of;
    const ofRows =
      of === undefined
        ? undefined
        : Array.isArray(of)
          ? (of as unknown as readonly StdTableWithColumns[])
          : ([of] as unknown as readonly StdTableWithColumns[]);
    return new SelectQuery(
      this.#table,
      this.#$joins,
      this.#$select,
      this.#$distinctOn,
      this.#$where,
      this.#$orderBy,
      this.#$groupBy,
      this.#$having,
      this.#$limit,
      this.#$offset,
      {
        strength,
        of: ofRows,
        wait:
          options?.noWait === true
            ? "nowait"
            : options?.skipLocked === true
              ? "skip"
              : undefined,
      },
      this.#executor,
      this.#prepare,
      this.#$ctes,
      this.#cachedView,
    ) as unknown as Omit<this, LockMethods>;
  }

  toQuery(parentQuery?: AnyQuery): Query<TReturn> {
    const query: Query<TReturn> = parentQuery
      ? (parentQuery as unknown as Query<TReturn>)
      : new Query<TReturn>("", this.handleRows.bind(this));

    if (this.#$ctes?.length) {
      buildWithClause(this.#$ctes, query);
    }

    query.sql += "SELECT ";
    const distinctOn = this.#$distinctOn;
    if (distinctOn?.length) {
      query.sql += "DISTINCT ON (";
      for (let i = 0; i < distinctOn.length; i++) {
        if (i !== 0) query.sql += ", ";
        query.sql += distinctOn[i].fullName;
      }
      query.sql += ") ";
    }
    const select = this.#$select;
    // Keys rather than entries: a projection of N items would otherwise allocate
    // N `[key, value]` pairs per query.
    const keys = select ? Object.keys(select) : [];
    if (select) {
      for (let i = 0; i < keys.length; i++) {
        if (i !== 0) query.sql += ", ";
        const key = keys[i];
        const item = select[key];
        if (item === null) {
          query.sql += `NULL AS "${escIdentifier(key)}"`;
        } else if (item instanceof SqlFn) {
          item.toQuery(query);
          query.sql += ` AS "${escIdentifier(key)}"`;
        } else if (isTCol(item)) {
          query.sql += `${item.fullName} AS "${escIdentifier(key)}"`;
        } else if (item instanceof Sql) {
          item.toQuery(query);
          query.sql += ` AS "${escIdentifier(key)}"`;
        } else {
          query.sql += `${toSqlValue(item)} AS "${escIdentifier(key)}"`;
        }
      }
    } else {
      query.sql += "*";
    }
    query.sql += " FROM ";
    query.sql += this.#table._.fullName;
    const joins = this.#$joins;
    if (joins) {
      for (const join of joins) {
        if (join.type === "cross") {
          query.sql += " CROSS JOIN ";
          query.sql += join.table._.fullName;
          continue;
        }
        query.sql += join.type === "left" ? " LEFT JOIN " : " INNER JOIN ";
        query.sql += join.table._.fullName;
        query.sql += " ON ";
        appendFilterExpression(join.on, query);
      }
    }
    if (this.#$where !== undefined) {
      query.sql += " WHERE ";
      appendFilterExpression(this.#$where, query);
    }
    if (this.#$groupBy?.length) {
      // Explicit GROUP BY — bypasses auto GROUP BY detection
      const groupBy = this.#$groupBy;
      query.sql += " GROUP BY ";
      for (let i = 0; i < groupBy.length; i++) {
        if (i !== 0) query.sql += ", ";
        const expr = groupBy[i];
        if (typeof expr === "string") {
          query.sql += `"${escIdentifier(expr)}"`;
        } else if (expr instanceof SqlFn) {
          expr.toQuery(query); // → floor(...)
        } else {
          query.sql += expr.fullName; // → "table"."col"
        }
      }
    } else if (select) {
      let hasAggregate = false;
      for (const key of keys) {
        const item = select[key];
        if (item instanceof SqlFn && item._.hasAggregate && !item._.hasWindow) {
          hasAggregate = true;
          break;
        }
      }
      if (hasAggregate) {
        const nonAggItems: Array<{ toQuery: (q: Query<unknown>) => void }> = [];
        // Columns are per-table singletons, so identity is a free key.
        const seenCols = new Set<StdTableColumn>();

        for (const key of keys) {
          const item = select[key];
          if (isTCol(item)) {
            const col = item as unknown as StdTableColumn;
            if (!seenCols.has(col)) {
              seenCols.add(col);
              nonAggItems.push(col);
            }
          } else if (
            item instanceof SqlFn &&
            !item._.hasAggregate &&
            !item._.hasWindow
          ) {
            // `referencedColumns` is a rebuilding getter, so read it once.
            const refs =
              "referencedColumns" in item ? item.referencedColumns : undefined;
            if (Array.isArray(refs) && refs.length > 0) {
              for (const col of refs) {
                if (isTCol(col)) {
                  const tableCol = col;
                  if (!seenCols.has(tableCol)) {
                    seenCols.add(tableCol);
                    nonAggItems.push(tableCol);
                  }
                }
              }
            } else if (!(item instanceof SubqueryOwnedSqlFn)) {
              nonAggItems.push(item);
            }
          }
        }

        if (nonAggItems.length > 0) {
          query.sql += " GROUP BY ";
          for (let i = 0; i < nonAggItems.length; i++) {
            if (i !== 0) query.sql += ", ";
            nonAggItems[i].toQuery(query);
          }
        }
      }
    }
    // HAVING — emitted after GROUP BY (explicit or auto)
    if (this.#$having !== undefined) {
      query.sql += " HAVING ";
      appendFilterExpression(this.#$having, query);
    }
    if (this.#$orderBy) {
      const orders = Array.isArray(this.#$orderBy)
        ? this.#$orderBy
        : [this.#$orderBy];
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
    if (this.#$lock) {
      const lock = this.#$lock;
      query.sql += " ";
      query.sql += lockStrengthSql[lock.strength];
      const of = lock.of;
      if (of !== undefined) {
        query.sql += " OF ";
        for (let i = 0; i < of.length; i++) {
          if (i !== 0) query.sql += ", ";
          query.sql += `"${of[i]._.nameSql}"`;
        }
      }
      if (lock.wait === "nowait") {
        query.sql += " NOWAIT";
      } else if (lock.wait === "skip") {
        query.sql += " SKIP LOCKED";
      }
    }
    return query;
  }

  async execute(): Promise<TReturn> {
    const query = this.toQuery();
    query.sql += ";";
    const res = await this.#executor.execQuery(query);
    const rows = this.#executor.getRows(res);
    return this.handleRows(rows);
  }

  /**
   * Returns the resolved output columns of this query.
   */
  getResolvedColumns(): SelectResolvedColumns<TColumns, TSelects, TJoins> {
    if (this.#$select) {
      return { ...this.#$select } as SelectResolvedColumns<
        TColumns,
        TSelects,
        TJoins
      >;
    }
    const cols: Record<string, AnySelectableSource> = {
      ...this.#table._.columns,
    };
    this.#$joins?.forEach((j) => {
      Object.assign(cols, j.table._.columns);
    });
    return cols as SelectResolvedColumns<TColumns, TSelects, TJoins>;
  }

  handleRows(rows: RawRow[]) {
    if (this.#$select !== undefined) {
      if (rows.length === 0) return [] as TReturn;
      if (!this.#selectRowsPlan) {
        this.#selectRowsPlan = buildProjectionRowsPlan(
          this.#$select as Record<string, unknown>,
          Object.keys(rows[0]),
        );
      }
      return applyProjectionRowsPlan(rows, this.#selectRowsPlan) as TReturn;
    }
    if (rows.length === 0) return [] as TReturn;
    if (!this.#starRowsPlan) {
      this.#starRowsPlan = buildStarRowsPlan(
        this.#table as unknown as StdTableWithColumns,
        this.#$joins,
        Object.keys(rows[0]),
      );
    }
    return applyStarRowsPlan(rows, this.#starRowsPlan) as TReturn;
  }
}
