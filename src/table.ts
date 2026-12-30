import type { Column } from "./columns/common";
import type { Check, CheckExpression } from "./constraints/check";
import type { ForeignKey, ForeignKeyFn } from "./constraints/foreign-key";
import type {
  PrimaryKeyConstraint,
  PrimaryKeyConstraintFn,
} from "./constraints/primary-key";
import type {
  UniqueConstraint,
  UniqueConstraintFn,
} from "./constraints/unique";
import type { Index } from "./indexes";
import { entityType } from "./symbols";
import type { CamelToSnake, Key, Prettify, SnakeCase, Valueof } from "./types";
import { camelToSnake } from "./utils";

// biome-ignore lint/suspicious/noExplicitAny: AnyColumn is a wildcard type for any column
export type AnyColumn = Column<any, any, any>;

type TableExtra<
  TSchema extends string,
  TName extends string,
  TColumns extends Record<string, AnyColumn>,
> = {
  indexes?: (...args: [TableWithColumns<TSchema, TName, TColumns>]) => Index[];
  primaryKeyConstraint?: (
    table: TableWithColumns<TSchema, TName, TColumns>,
    primaryKey: PrimaryKeyConstraintFn,
  ) => PrimaryKeyConstraint;
  uniqueConstraints?: (
    table: TableWithColumns<TSchema, TName, TColumns>,
    unique: UniqueConstraintFn,
  ) => UniqueConstraint[];
  checkConstraints?: (
    table: TableWithColumns<TSchema, TName, TColumns>,
    check: (
      name: string,
      expr: CheckExpression<
        Valueof<TableWithColumns<TSchema, TName, TColumns>["_"]["columns"]>
      >,
    ) => Check,
  ) => Check[];
  foreignKeys?: (
    table: TableWithColumns<TSchema, TName, TColumns>,
    foreignKey: ForeignKeyFn,
  ) => ForeignKey[];
};

type TableConfig<
  TSchema extends string,
  TName extends string,
  TColumns extends Record<string, AnyColumn>,
> = {
  /** The raw table name as provided by the user (may be camelCase). */
  readonly name: TName;
  /** The snake_case version of {@link TableConfig.name} used in generated SQL. */
  readonly nameSql: SnakeCase<CamelToSnake<TName>>;
  /** The raw schema identifier as provided by the user (may be camelCase). */
  readonly schema: TSchema;
  /** The snake_case version of {@link TableConfig.schema} used in generated SQL. */
  readonly schemaSql: SnakeCase<CamelToSnake<TSchema>>;
  /** Fully-qualified table name as a double-quoted SQL identifier: `"schema"."table"`. */
  readonly fullName: `"${CamelToSnake<TSchema>}"."${CamelToSnake<TName>}"`;
  readonly columns: {
    [ColName in keyof TColumns]: TableColumn<
      TSchema,
      TName,
      ColName,
      TColumns[ColName]
    >;
  };
  /** Pre-built index keyed by snake_case SQL column name for fast lookups. */
  readonly columnsBySql: {
    readonly [K: string]: TableColumn<TSchema, TName, string, AnyColumn>;
  };
  readonly extra: TableExtra<TSchema, TName, TColumns>;
};

export type UnwrapTableColumn<T> = T extends {
  $: { baseColumn: infer B extends AnyColumn };
}
  ? B
  : T;

export type TableColumn<
  TTSchema extends string,
  TTName extends string,
  TName extends Key,
  TColumn extends AnyColumn,
> = UnwrapTableColumn<TColumn> & {
  /** Phantom type markers carrying the schema and table name for inference. */
  $: {
    schema: TTSchema;
    table: TTName;
    baseColumn: UnwrapTableColumn<TColumn>;
  };
  name: TName;
  /** The snake_case column name used in generated SQL. */
  nameSql: SnakeCase<CamelToSnake<Extract<TName, string>>>;
  table: StdTable;
};

export type StdTableColumn<TCol extends AnyColumn = AnyColumn> = TableColumn<
  string,
  string,
  Key,
  TCol
>;

export type TableAnyColumn<TCol extends AnyColumn = AnyColumn> =
  StdTableColumn<TCol>;

export type AnyScalarColumn = AnyColumn & {
  config: { dimension?: undefined };
};

function bindNameNTable(table: StdTable, columns: Record<string, AnyColumn>) {
  for (const [ColName, col] of Object.entries(columns)) {
    col._.setName(ColName);
    col._.setTable(table);
  }
  return columns;
}

export class Table<
  TSchema extends string,
  TName extends string,
  TColumns extends Record<string, AnyColumn>,
> {
  /** Typed `string` so subclasses can declare their own brand. */
  static readonly [entityType]: string = "Table";
  readonly $!: {
    /** Inferred select model shape (all columns mapped to their select types). */
    inferSelect: Prettify<{
      [ColName in keyof TColumns]: TColumns[ColName]["ValTypeSelect"];
    }>;
    /** Inferred insert model shape (generated-always columns omitted; columns with defaults, generated-by-default columns, and nullable columns are optional). */
    inferInsert: Prettify<
      {
        [ColName in keyof TColumns as TColumns[ColName]["ValTypeInsert"] extends never
          ? never
          : undefined extends TColumns[ColName]["ValTypeInsert"]
            ? never
            : ColName]: TColumns[ColName]["ValTypeInsert"];
      } & {
        [ColName in keyof TColumns as TColumns[ColName]["ValTypeInsert"] extends never
          ? never
          : undefined extends TColumns[ColName]["ValTypeInsert"]
            ? ColName
            : never]?: Exclude<TColumns[ColName]["ValTypeInsert"], undefined>;
      }
    >;
    /** Inferred update model shape (primary key and generated-always columns omitted; all other columns optional). */
    inferUpdate: Prettify<{
      [ColName in keyof TColumns as TColumns[ColName]["ValTypeUpdate"] extends never
        ? never
        : ColName]?: Exclude<TColumns[ColName]["ValTypeUpdate"], undefined>;
    }>;
    columns: TColumns;
  };
  _: TableConfig<TSchema, TName, TColumns>;

  constructor(
    schema: TSchema,
    name: TName,
    columns: TColumns,
    extra: TableExtra<TSchema, TName, TColumns>,
  ) {
    bindNameNTable(this as unknown as StdTable, columns);
    const schemaSql = camelToSnake(schema);
    const nameSql = camelToSnake(name);
    this._ = {
      schema,
      schemaSql,
      name,
      nameSql,
      fullName: (schema !== ""
        ? `"${schemaSql}"."${nameSql}"`
        : nameSql) as TableConfig<TSchema, TName, TColumns>["fullName"],
      columns: columns as TableConfig<TSchema, TName, TColumns>["columns"],
      columnsBySql: Object.fromEntries(
        Object.values(columns).map((col) => [col.nameSql, col]),
      ) as TableConfig<TSchema, TName, TColumns>["columnsBySql"],
      extra,
    };
  }
}

export type StdTable = Table<string, string, Record<string, AnyColumn>>;

// biome-ignore lint/suspicious/noExplicitAny: <>
export type AnyTable = Table<any, any, any>;

export type TableWithColumns<
  TTSchema extends string,
  TTName extends string,
  TColumns extends Record<string, AnyColumn>,
> = Table<TTSchema, TTName, TColumns> &
  Table<TTSchema, TTName, TColumns>["_"]["columns"];

export type StdTableWithColumns = TableWithColumns<
  string,
  string,
  Record<string, AnyColumn>
>;

/**
 * A table widened for use as a constraint. `Table` is invariant in its columns,
 * so the slots stay `any`; the column accessors live on `_`.
 */
export type AnyTableWithColumns = AnyTable;

export type TableWCorNever<T> =
  T extends TableWithColumns<infer TTSchema, infer TTName, infer TColumns>
    ? TColumns extends Record<string, AnyColumn>
      ? TableWithColumns<TTSchema, TTName, TColumns>
      : never
    : never;

export type IsTableWC<T> = T extends AnyTableWithColumns ? true : false;

/**
 * Infers the select model shape of a table (all columns mapped to their select types).
 *
 * @example
 * ```typescript
 * type User = InferSelect<typeof Users>;
 * ```
 */
export type InferSelect<T> = T extends { $: { inferSelect: infer S } }
  ? S
  : never;
/** Alias for {@link InferSelect}. */
export type InferSelectModel<T> = InferSelect<T>;

/**
 * Infers the insert model shape of a table.
 * Generated-always columns are omitted; columns with defaults,
 * generated-by-default columns, and nullable columns are optional.
 *
 * @example
 * ```typescript
 * type NewUser = InferInsert<typeof Users>;
 * ```
 */
export type InferInsert<T> = T extends { $: { inferInsert: infer I } }
  ? I
  : never;
/** Alias for {@link InferInsert}. */
export type InferInsertModel<T> = InferInsert<T>;

/**
 * Infers the update model shape of a table.
 * Primary key and generated-always columns are omitted; all other columns are
 * optional.
 *
 * @example
 * ```typescript
 * type UserUpdate = InferUpdate<typeof Users>;
 * ```
 */
export type InferUpdate<T> = T extends { $: { inferUpdate: infer U } }
  ? U
  : never;
/** Alias for {@link InferUpdate}. */
export type InferUpdateModel<T> = InferUpdate<T>;

/** Infers the insert value type of an individual column. */
export type InferInsertValue<TCol> = TCol extends { ValTypeInsert: infer V }
  ? V
  : never;

/** Infers the update value type of an individual column. */
export type InferUpdateValue<TCol> = TCol extends { ValTypeUpdate: infer V }
  ? V
  : never;

/**
 * Creates a typed table definition with column accessors.
 *
 * @example
 * ```ts
 * import { table, pk, varchar } from "durcno";
 *
 * export const Users = table("public", "users", {
 *   id: pk(),
 *   email: varchar({ length: 255 }),
 * });
 * ```
 */
export function table<
  TSchema extends string,
  TName extends string,
  TColumns extends Record<string, AnyColumn>,
>(
  schema: TSchema,
  name: TName,
  columns: TColumns,
  extra?: TableExtra<TSchema, TName, TColumns>,
) {
  const table = new Table(schema, name, columns, extra ?? {});
  for (const colName in table._.columns) {
    Object.defineProperty(table, colName, {
      get() {
        return table._.columns[colName];
      },
    });
  }
  return table as TableWithColumns<TSchema, TName, TColumns>;
}

export class One<
  TTSchema extends string,
  TTName extends string,
  TTColumns extends Record<string, AnyColumn>,
  TCol extends TableWithColumns<TTSchema, TTName, TTColumns>[keyof TTColumns],
> {
  readonly t: "One" = "One";
  readonly table: TableWithColumns<TTSchema, TTName, TTColumns>;
  readonly col: TCol;

  constructor(table: TableWithColumns<TTSchema, TTName, TTColumns>, col: TCol) {
    this.table = table;
    this.col = col;
  }
}

/**
 * Defines a one-to-one relation where the foreign key is on the **related** table.
 *
 * @param table - The related table that holds the foreign key column
 * @param col - The foreign key column on the related table
 *
 * @example
 * ```ts
 * export const UsersRelations = relations(Users, () => ({
 *   profile: one(UserProfiles, UserProfiles.userId),
 * }));
 * ```
 */
export function one<
  TTSchema extends string,
  TTName extends string,
  TTColumns extends Record<string, AnyColumn>,
  TCol extends TableWithColumns<TTSchema, TTName, TTColumns>[keyof TTColumns],
>(table: TableWithColumns<TTSchema, TTName, TTColumns>, col: TCol) {
  return new One(table, col);
}

export class Many<
  TTSchema extends string,
  TTName extends string,
  TTColumns extends Record<string, AnyColumn>,
  TCol extends TableWithColumns<TTSchema, TTName, TTColumns>[keyof TTColumns],
> {
  readonly t: "Many" = "Many";
  readonly table: TableWithColumns<TTSchema, TTName, TTColumns>;
  readonly col: TCol;

  constructor(table: TableWithColumns<TTSchema, TTName, TTColumns>, col: TCol) {
    this.table = table;
    this.col = col;
  }
}

/**
 * Defines a one-to-many relation where the foreign key is on the **target** table.
 *
 * @param table - The target table that contains the foreign key
 * @param col - The foreign key column on the target table referencing this table
 *
 * @example
 * ```ts
 * export const UsersRelations = relations(Users, () => ({
 *   posts: many(Posts, Posts.userId),
 * }));
 * ```
 */
export function many<
  TTSchema extends string,
  TTName extends string,
  TTColumns extends Record<string, AnyColumn>,
  TCol extends TableWithColumns<TTSchema, TTName, TTColumns>[keyof TTColumns],
>(table: TableWithColumns<TTSchema, TTName, TTColumns>, col: TCol) {
  return new Many(table, col);
}

export class Fk<
  TTSchema extends string,
  TTName extends string,
  TTColumns extends Record<string, AnyColumn>,
  TCol extends TableAnyColumn,
> {
  readonly t: "Fk" = "Fk";
  readonly col: TCol;
  readonly table: TableWithColumns<TTSchema, TTName, TTColumns>;

  constructor(col: TCol, table: TableWithColumns<TTSchema, TTName, TTColumns>) {
    this.col = col;
    this.table = table;
  }
}

/**
 * Defines a many-to-one relation where the foreign key is on the **current** table.
 *
 * @param col - The foreign key column on the current table
 * @param table - The referenced table that the foreign key points to
 *
 * @example
 * ```ts
 * export const PostsRelations = relations(Posts, () => ({
 *   author: fk(Posts.userId, Users),
 * }));
 * ```
 */
export function fk<
  TTSchema extends string,
  TTName extends string,
  TTColumns extends Record<string, AnyColumn>,
  TCol extends TableAnyColumn,
>(col: TCol, table: TableWithColumns<TTSchema, TTName, TTColumns>) {
  return new Fk(col, table);
}

/** Any relation, widened so concrete `Many`/`One`/`Fk` instances stay assignable. */
export type AnyRelation = {
  readonly [TRelation in "Many" | "One" | "Fk"]: {
    readonly t: TRelation;
    readonly table: AnyTableWithColumns;
    readonly col: TableAnyColumn;
  };
}["Many" | "One" | "Fk"];

export class Relations<
  TTSchema extends string,
  TTName extends string,
  TTColumns extends Record<string, AnyColumn>,
  TRelations extends Record<string, AnyRelation>,
> {
  static readonly [entityType] = "Relation";
  readonly table: TableWithColumns<TTSchema, TTName, TTColumns>;
  readonly map: TRelations;

  constructor(
    table: TableWithColumns<TTSchema, TTName, TTColumns>,
    relations: TRelations,
  ) {
    this.table = table;
    this.map = relations;
  }
}

export type StdRelations = Relations<
  string,
  string,
  Record<string, AnyColumn>,
  Record<
    string,
    | Many<string, string, Record<string, AnyColumn>, StdTableColumn>
    | One<string, string, Record<string, AnyColumn>, StdTableColumn>
    | Fk<string, string, Record<string, AnyColumn>, StdTableColumn>
  >
>;

// biome-ignore lint/suspicious/noExplicitAny: any relation map is the wildcard this alias exists for
export type AnyRelations = Relations<any, any, any, any>;

export type StdTableFullName = `"${string}"."${string}"`;

export function relations<
  TTSchema extends string,
  TTName extends string,
  TColumns extends Record<string, AnyColumn>,
  TRelations extends Record<string, AnyRelation>,
>(
  table: TableWithColumns<TTSchema, TTName, TColumns>,
  relations: () => TRelations,
) {
  return () => new Relations(table, relations());
}
