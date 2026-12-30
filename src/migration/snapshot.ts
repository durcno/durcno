import { IndexOn, type OnDeleteAction } from "../columns/common";
import { check } from "../constraints/check";
import { foreignKeyConstraint } from "../constraints/foreign-key";
import { type ConstraintSuffix, chooseFreeName } from "../constraints/helpers";
import { primaryKeyConstraint } from "../constraints/primary-key";
import { uniqueConstraint } from "../constraints/unique";
import { is } from "../entity";
import { Enum } from "../enumtype";
import { appendFilterExpression } from "../filters/index";
import {
  type IndexType,
  isIndexExpression,
  renderIndexExpression,
} from "../indexes";
import { Query } from "../query-builders/query";
import { Sequence } from "../sequence";
import { type StdTableWithColumns, Table } from "../table";
import type { SnakeCase } from "../types";
import { createUnqualifiedTableContext } from "./context";

/**
 * Full database snapshot containing all tracked schema objects.
 *
 * A snapshot is a point-in-time representation of the database schema
 * used by the migration system to compute diffs and generate DDL.
 */
export interface Snapshot {
  /** All tracked tables, keyed by `"schema.name"`. */
  tables: Record<string, SnapshotTable>;
  /** All tracked enum types, keyed by `"schema.name"`. */
  enums: Record<string, SnapshotEnum>;
  /** All tracked sequences, keyed by `"schema.name"`. */
  sequences: Record<string, SnapshotSequence>;
}

/**
 * Snapshot of a single table including columns, indexes, and constraints.
 */
export interface SnapshotTable {
  /** The PostgreSQL schema this table belongs to (e.g. `"public"`). */
  schema: SnakeCase<string>;
  /** The table name. */
  name: SnakeCase<string>;
  /** Columns in the table, keyed by column name. */
  columns: Record<string, SnapshotColumn>;
  /** Indexes on the table, keyed by index name. */
  indexes: Record<string, SnapshotTableIndex>;
  /** CHECK constraints, keyed by constraint name. */
  checkConstraints: Record<string, SnapshotTableCheck>;
  /** UNIQUE constraints, including column-level ones, keyed by constraint name. */
  uniqueConstraints: Record<string, SnapshotTableUnique>;
  /** FOREIGN KEY constraints, including column-level ones, keyed by constraint name. */
  foreignKeys: Record<string, SnapshotTableForeignKey>;
  /** Composite PRIMARY KEY constraint, if defined. */
  primaryKeyConstraint?: SnapshotTablePrimaryKey;
}

/**
 * A foreign-key column reference used in {@link SnapshotTableForeignKey}.
 */
export interface SnapshotColumnRef {
  /** Schema of the referenced table. */
  schema: SnakeCase<string>;
  /** Name of the referenced table. */
  table: SnakeCase<string>;
  /** Name of the referenced column. */
  column: SnakeCase<string>;
  /** The `ON DELETE` action for this foreign key. */
  onDelete?: OnDeleteAction;
}

/**
 * Snapshot of a single column's metadata.
 */
export interface SnapshotColumn {
  /** The SQL type of the column (e.g. `"varchar(255)"`, `"integer"`). */
  type: string;
  /** Whether the column has a `NOT NULL` constraint. */
  notNull?: true;
  /** Whether the column is the table's primary key. */
  primaryKey?: true;
  /** The column's `DEFAULT` expression, as a raw SQL string. */
  default?: string;
  /** The `GENERATED` clause (e.g. `"ALWAYS"` or `"BY DEFAULT"`). */
  generated?: string;
  /** The `AS` expression for generated columns. */
  as?: string;
}

/**
 * Snapshot of a PostgreSQL `ENUM` type.
 */
export interface SnapshotEnum {
  /** The schema the enum belongs to. */
  schema: SnakeCase<string>;
  /** The enum type name. */
  name: SnakeCase<string>;
  /** Ordered list of allowed values. */
  values: string[];
}

/**
 * Snapshot of a PostgreSQL `SEQUENCE`.
 */
export interface SnapshotSequence {
  /** The schema the sequence belongs to. */
  schema: SnakeCase<string>;
  /** The sequence name. */
  name: SnakeCase<string>;
  /** `START WITH` value. */
  startWith?: number;
  /** `INCREMENT BY` value. */
  increment?: number;
  /** `MINVALUE` value. */
  minValue?: number;
  /** `MAXVALUE` value. */
  maxValue?: number;
  /** Whether the sequence wraps around (`CYCLE`). */
  cycle?: boolean;
  /** Number of sequence values to pre-allocate (`CACHE`). */
  cache?: number;
}

/**
 * Snapshot of a table index key: a column or an SQL expression.
 */
export type SnapshotTableIndexColumn =
  | {
      /** The column name. */
      name: string;
      /** Optional operator class for this specific column. */
      opclass?: string;
    }
  | {
      /** The raw SQL expression. */
      expression: string;
      /** Optional operator class for this expression. */
      opclass?: string;
    };

/**
 * Snapshot of a table index.
 */
export interface SnapshotTableIndex {
  /** The index name. */
  name: string;
  /** Columns included in the index. */
  columns: SnapshotTableIndexColumn[];
  /** The index method (e.g. `"btree"`, `"hash"`, `"gin"`, `"gist"`). */
  type: IndexType;
  /** Whether this is a unique index. */
  unique: boolean;
  /** Optional WHERE predicate for partial indexes. */
  where?: string;
}

/**
 * Snapshot of a CHECK constraint.
 */
export interface SnapshotTableCheck {
  /** The constraint name. */
  name: string;
  /** The check constraint SQL expression. */
  sql: string;
}

/**
 * Snapshot of a UNIQUE constraint.
 */
export interface SnapshotTableUnique {
  /** The constraint name. */
  name: string;
  /** The `"schema.table"` key of the owning table. */
  table: string;
  /** Column names that form the unique key. */
  columns: string[];
}

/**
 * Snapshot of a single-column FOREIGN KEY constraint.
 */
export interface SnapshotTableForeignKey {
  /** The constraint name. */
  name: string;
  /** The column that holds the reference. */
  column: string;
  /** The referenced column. */
  references: SnapshotColumnRef;
}

/**
 * Snapshot of a table-level PRIMARY KEY constraint.
 */
export interface SnapshotTablePrimaryKey {
  /** The constraint name. */
  name: string;
  /** The `"schema.table"` key of the owning table. */
  table: string;
  /** Column names that form the primary key. */
  columns: string[];
}

/**
 * Creates an empty {@link Snapshot} with no tables, enums, or sequences.
 *
 * @returns A new empty snapshot object.
 */
export function createEmptySnapshot(): Snapshot {
  return {
    enums: {},
    tables: {},
    sequences: {},
  };
}

/** The constraint and index names used in a schema, which share a namespace. */
function collectConstraintNames(
  snapshot: Snapshot,
  schema: string,
): Set<string> {
  const names = new Set<string>();
  for (const table of Object.values(snapshot.tables)) {
    if (table.schema !== schema) continue;
    for (const name in table.indexes) names.add(name);
    for (const name in table.checkConstraints) names.add(name);
    for (const name in table.uniqueConstraints) names.add(name);
    for (const name in table.foreignKeys) names.add(name);
    if (table.primaryKeyConstraint) names.add(table.primaryKeyConstraint.name);
  }
  return names;
}

/** The name PostgreSQL picks for a new unnamed constraint on a column. */
export function chooseConstraintName(
  snapshot: Snapshot,
  table: SnapshotTable,
  column: string,
  suffix: ConstraintSuffix,
): string {
  const taken = collectConstraintNames(snapshot, table.schema);
  return chooseFreeName(taken, table.name, column, suffix);
}

/**
 * Generates a {@link Snapshot} from an array of Durcno entities (tables, enums, sequences).
 *
 * This function introspects the provided entities to extract their schema metadata
 * and constructs a snapshot object that represents the current state of the database schema.
 * @param entities - An array of Durcno entities (tables, enums, sequences) to include in the snapshot.
 * @returns A {@link Snapshot} object representing the current state of the database schema.
 * @throws If a table defines both a column-level and a table-level primary key.
 */
export function snapshot(entities: unknown[]): Snapshot {
  const ss: Snapshot = {
    enums: {},
    tables: {},
    sequences: {},
  };
  for (const entity of entities) {
    if (is(entity, Enum)) {
      const enm = entity;
      ss.enums[`${enm.schemaSql}.${enm.nameSql}`] = {
        schema: enm.schemaSql,
        name: enm.nameSql,
        values: [...enm.values],
      };
    } else if (is(entity, Table)) {
      const table = entity;
      ss.tables[`${table._.schemaSql}.${table._.nameSql}`] = {
        schema: table._.schemaSql,
        name: table._.nameSql,
        columns: {},
        indexes: {},
        checkConstraints: {},
        uniqueConstraints: {},
        foreignKeys: {},
      };
      const tableEntry = ss.tables[`${table._.schemaSql}.${table._.nameSql}`];
      const columnReferences: Record<string, SnapshotColumnRef> = {};
      Object.entries(table._.columns).forEach(([_, col]) => {
        const {
          getReferencesCol: referencesCol,
          getReferencesOnDelete: referencesOnDelete,
        } = col;
        ss.tables[`${table._.schemaSql}.${table._.nameSql}`].columns[
          col.nameSql
        ] = {
          type: col.sqlType,
          default: col.getDefaultSqlStr,
          primaryKey: col.isPrimaryKey || undefined,
          notNull: col.isNotNull || undefined,
          generated: col.getGenerated,
          as: col.getGeneratedAs,
        };
        if (referencesCol !== null) {
          columnReferences[col.nameSql] = {
            schema: referencesCol.table._.schemaSql,
            table: referencesCol.table._.nameSql,
            column: referencesCol.nameSql,
            ...(referencesOnDelete !== null && {
              onDelete: referencesOnDelete,
            }),
          };
        }
      });
      const tableFks =
        table._.extra.foreignKeys?.(
          table as StdTableWithColumns,
          foreignKeyConstraint,
        ) ?? [];
      for (const foreignKey of tableFks) {
        const srcCol = foreignKey._.getColumn();
        const refCol = foreignKey._.getReference();
        if (srcCol.nameSql in tableEntry.columns) {
          const onDelete = foreignKey._.getOnDelete();
          columnReferences[srcCol.nameSql] = {
            schema: refCol.table._.schemaSql,
            table: refCol.table._.nameSql,
            column: refCol.nameSql,
            ...(onDelete !== undefined && { onDelete }),
          };
        }
      }
      const checkCtx = createUnqualifiedTableContext(
        table._.schema,
        table._.name,
      );
      (table._.extra.indexes?.(table as StdTableWithColumns) ?? []).forEach(
        (index) => {
          const whereExpr = index._.getWhere();
          let whereSql: string | undefined;
          if (whereExpr !== undefined) {
            const q = new Query("", () => []);
            appendFilterExpression(whereExpr, q, checkCtx);
            whereSql = q.sql;
          }
          ss.tables[`${table._.schemaSql}.${table._.nameSql}`].indexes[
            index._.getName(table)
          ] = {
            name: index._.getName(table),
            columns: index._.getColumns().map((col) => {
              if (col instanceof IndexOn) {
                return { name: col.column.nameSql, opclass: col.opclassStr };
              }
              if (isIndexExpression(col)) {
                return { expression: renderIndexExpression(col, checkCtx) };
              }
              return { name: col.nameSql };
            }),
            type: index._.getUsing(),
            unique: index._.getUnique(),
            where: whereSql,
          };
        },
      );
      (
        table._.extra.checkConstraints?.(table as StdTableWithColumns, check) ??
        []
      ).forEach((chk) => {
        ss.tables[`${table._.schemaSql}.${table._.nameSql}`].checkConstraints[
          chk.getName()
        ] = {
          name: chk.getName(),
          sql: chk.toSQL(checkCtx),
        };
      });
      for (const [colName, col] of Object.entries(table._.columns)) {
        if (!col.getCheckFn) continue;
        const constraintName = `${table._.nameSql}_${col.nameSql}_check`;
        const expr = col.getCheckFn(table._.columns[colName]);
        const q = new Query("", () => []);
        appendFilterExpression(expr, q, checkCtx);
        const sql = q.sql;
        ss.tables[`${table._.schemaSql}.${table._.nameSql}`].checkConstraints[
          constraintName
        ] = { name: constraintName, sql };
      }
      (
        table._.extra.uniqueConstraints?.(
          table as StdTableWithColumns,
          uniqueConstraint,
        ) ?? []
      ).forEach((uc) => {
        ss.tables[`${table._.schemaSql}.${table._.nameSql}`].uniqueConstraints[
          uc.getName()
        ] = {
          name: uc.getName(),
          table: table._.fullName,
          columns: uc.getColumns(),
        };
      });
      const pkConstraint = table._.extra.primaryKeyConstraint?.(
        table as StdTableWithColumns,
        primaryKeyConstraint,
      );
      if (pkConstraint) {
        // Validate: no column-level primaryKey should coexist with table-level primaryKeyConstraint
        const hasColumnLevelPK = Object.values(
          ss.tables[`${table._.schemaSql}.${table._.nameSql}`].columns,
        ).some((col) => col.primaryKey);
        if (hasColumnLevelPK) {
          throw new Error(
            `Table "${table._.schemaSql}"."${table._.nameSql}" has both a column-level primaryKey and a table-level primaryKeyConstraint. Remove one of them.`,
          );
        }
        ss.tables[
          `${table._.schemaSql}.${table._.nameSql}`
        ].primaryKeyConstraint = {
          name: pkConstraint.getName(),
          table: table._.fullName,
          columns: pkConstraint.getColumns(),
        };
      }
      // Column-level constraints come last: they take the names that are free
      for (const col of Object.values(table._.columns)) {
        if (!col.isUnique) continue;
        const name = chooseConstraintName(ss, tableEntry, col.nameSql, "key");
        tableEntry.uniqueConstraints[name] = {
          name,
          table: table._.fullName,
          columns: [col.nameSql],
        };
      }
      for (const [column, references] of Object.entries(columnReferences)) {
        const name = chooseConstraintName(ss, tableEntry, column, "fkey");
        tableEntry.foreignKeys[name] = { name, column, references };
      }
    } else if (is(entity, Sequence)) {
      const seq = entity;
      ss.sequences[`${seq.schemaSql}.${seq.nameSql}`] = {
        schema: seq.schemaSql,
        name: seq.nameSql,
        startWith: seq.config.startWith,
        increment: seq.config.increment,
        minValue: seq.config.minValue,
        maxValue: seq.config.maxValue,
        cycle: seq.config.cycle,
        cache: seq.config.cache,
      };
    }
  }
  return ss;
}
