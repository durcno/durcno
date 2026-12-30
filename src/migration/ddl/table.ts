import type { OnDeleteAction } from "../../columns/common";
import { defaultConstraintName } from "../../constraints/helpers";
import type { SnakeCase } from "../../types";
import { camelToSnake } from "../../utils";
import {
  chooseConstraintName,
  type Snapshot,
  type SnapshotColumn,
  type SnapshotColumnRef,
  type SnapshotTable,
  type SnapshotTableCheck,
  type SnapshotTablePrimaryKey,
  type SnapshotTableUnique,
} from "../snapshot";
import { renameSqlColumns } from "../sql-rename";
import { DDLStatement } from "./statement";

/**
 * Defines a foreign-key reference from a column to another table's column.
 *
 * @see {@link ColumnOptions["references"]}
 */
interface ColumnReference {
  /** Schema of the referenced table. */
  schema: string;
  /** Name of the referenced table. */
  table: string;
  /** Name of the referenced column. */
  column: string;
  /** The `ON DELETE` action (`CASCADE`, `SET NULL`, `RESTRICT`, etc.). */
  onDelete?: OnDeleteAction;
}

/**
 * Creates a reference to a table column, used as a foreign-key target.
 *
 * @example
 * ```typescript
 * ddl.createTable('public', 'posts')
 *   .column('user_id', 'bigint', {
 *     references: col('public', 'users', 'id').onDelete('CASCADE'),
 *   });
 * ```
 */
export function col(
  schema: string,
  table: string,
  column: string,
): ColumnReferenceBuilder {
  return new ColumnReferenceBuilder(schema, table, column);
}

/** Chainable builder for the target of a `REFERENCES` clause. */
export class ColumnReferenceBuilder {
  readonly #reference: ColumnReference;

  constructor(schema: string, table: string, column: string) {
    this.#reference = {
      schema: camelToSnake(schema),
      table: camelToSnake(table),
      column,
    };
  }

  /** Set the `ON DELETE` action. */
  onDelete(action: OnDeleteAction): this {
    this.#reference.onDelete = action;
    return this;
  }

  /** Returns the reference as a plain object. */
  toReference(): ColumnReference {
    return { ...this.#reference };
  }
}

function resolveReference(
  ref: ColumnReference | ColumnReferenceBuilder,
): ColumnReference {
  return ref instanceof ColumnReferenceBuilder ? ref.toReference() : ref;
}

function toSnapshotRef(
  reference: ColumnReference | ColumnReferenceBuilder,
): SnapshotColumnRef {
  const ref = resolveReference(reference);
  const snapshotRef: SnapshotColumnRef = {
    schema: camelToSnake(ref.schema),
    table: camelToSnake(ref.table),
    column: camelToSnake(ref.column),
  };
  if (ref.onDelete !== undefined) snapshotRef.onDelete = ref.onDelete;
  return snapshotRef;
}

/**
 * Options that can be applied to a column when creating or altering a table.
 *
 * @see {@link CreateTableBuilder.column}
 * @see {@link AlterTableBuilder.addColumn}
 */
export interface ColumnOptions {
  /** Add a `NOT NULL` constraint. */
  notNull?: boolean;
  /** Make this column the table's primary key. */
  primaryKey?: boolean;
  /** Add a `UNIQUE` constraint. */
  unique?: boolean;
  /** A raw SQL expression for the `DEFAULT` clause. */
  default?: string;
  /** The `GENERATED` strategy (`"ALWAYS"` or `"BY DEFAULT"`). */
  generated?: string;
  /** The `AS` expression for generated columns. */
  as?: string;
  /** A foreign-key reference to another table's column, built with {@link col}. */
  references?: ColumnReference | ColumnReferenceBuilder;
}

interface ColumnDef {
  name: string;
  type: string;
  options: ColumnOptions;
}

interface CheckDef {
  name: string;
  sql: string;
}

interface UniqueConstraintDef {
  name: string;
  columns: string[];
}

interface PrimaryKeyConstraintDef {
  name: string;
  columns: string[];
}

/**
 * Quotes a constraint name only when PostgreSQL could not read it otherwise.
 * Other names stay bare, so a mixed-case one keeps matching its folded form.
 */
function constraintIdentifier(name: string): string {
  const isValid =
    /^[a-z_\u0080-\u{10ffff}][\w$\u0080-\u{10ffff}]*$/iu.test(name) ||
    /^".*"$/.test(name);
  return isValid ? name : `"${name.replaceAll('"', '""')}"`;
}

/**
 * Generates a SQL column definition string from column metadata.
 * Used by both CREATE TABLE and ALTER TABLE statements.
 */
function toColumnDef(
  name: string,
  type: string,
  options: ColumnOptions = {},
): string {
  let def = `"${name}" ${type}`;

  if (options.primaryKey) def += " PRIMARY KEY";
  if (options.references) {
    const ref = resolveReference(options.references);
    def += ` REFERENCES "${ref.schema}"."${ref.table}"("${ref.column}")`;
    if (ref.onDelete) {
      def += ` ON DELETE ${ref.onDelete}`;
    }
  }
  if (options.unique) def += " UNIQUE";
  if (options.notNull) def += " NOT NULL";
  if (options.default !== undefined) def += ` DEFAULT ${options.default}`;
  if (options.generated) {
    def += ` GENERATED ${options.generated} AS ${options.as}`;
  }

  return def;
}

/** Adds a column to a snapshot table, and its constraints as named ones. */
function addSnapshotColumn(
  snapshot: Snapshot,
  table: SnapshotTable,
  name: string,
  type: string,
  options: ColumnOptions,
): void {
  const column: SnapshotColumn = { type };
  if (options.notNull) column.notNull = true;
  if (options.primaryKey) column.primaryKey = true;
  if (options.default !== undefined) column.default = options.default;
  if (options.generated) column.generated = options.generated;
  if (options.as) column.as = options.as;
  table.columns[name] = column;

  if (options.unique) addSnapshotUnique(snapshot, table, name);
  if (options.references) {
    const fkName = chooseConstraintName(snapshot, table, name, "fkey");
    table.foreignKeys[fkName] = {
      name: fkName,
      column: name,
      references: toSnapshotRef(options.references),
    };
  }
}

/** Adds an unnamed unique constraint, with the name PostgreSQL gives it. */
function addSnapshotUnique(
  snapshot: Snapshot,
  table: SnapshotTable,
  column: string,
): void {
  const name = chooseConstraintName(snapshot, table, column, "key");
  table.uniqueConstraints[name] = {
    name,
    table: `${table.schema}.${table.name}`,
    columns: [column],
  };
}

/** Removes the constraints PostgreSQL drops together with a column. */
function dropSnapshotColumnConstraints(
  table: SnapshotTable,
  column: string,
): void {
  for (const [name, constraint] of Object.entries(table.uniqueConstraints)) {
    if (constraint.columns.includes(column)) {
      delete table.uniqueConstraints[name];
    }
  }
  for (const [name, foreignKey] of Object.entries(table.foreignKeys)) {
    if (foreignKey.column === column) delete table.foreignKeys[name];
  }
  if (table.primaryKeyConstraint?.columns.includes(column)) {
    delete table.primaryKeyConstraint;
  }
}

/** Finds the foreign keys that point to a table, from any table. */
function referencesTo(
  snapshot: Snapshot,
  schema: string,
  table: string,
): SnapshotColumnRef[] {
  return Object.values(snapshot.tables)
    .flatMap(({ foreignKeys }) => Object.values(foreignKeys))
    .map(({ references }) => references)
    .filter((ref) => ref.schema === schema && ref.table === table);
}

/** Renames a column in the checks, indexes, and generated columns of a table. */
function renameSnapshotExpressions(
  table: SnapshotTable,
  oldName: string,
  newName: string,
): void {
  const rename = (sql: string) => renameSqlColumns(sql, { [oldName]: newName });

  for (const check of Object.values(table.checkConstraints)) {
    check.sql = rename(check.sql);
  }
  for (const index of Object.values(table.indexes)) {
    if (index.where) index.where = rename(index.where);
    for (const column of index.columns) {
      if ("expression" in column) {
        column.expression = rename(column.expression);
      } else if (column.name === oldName) {
        column.name = newName;
      }
    }
  }
  for (const column of Object.values(table.columns)) {
    // Identity options hold no columns
    if (column.as && !/^\s*identity\b/i.test(column.as)) {
      column.as = rename(column.as);
    }
  }
}

/** Renames a constraint of any kind. */
function renameSnapshotConstraint(
  table: SnapshotTable,
  oldName: string,
  newName: string,
): void {
  if (table.primaryKeyConstraint?.name === oldName) {
    table.primaryKeyConstraint.name = newName;
    return;
  }
  for (const constraints of [
    table.checkConstraints,
    table.uniqueConstraints,
    table.foreignKeys,
  ] as Record<string, { name: string }>[]) {
    const constraint = constraints[oldName];
    if (constraint) {
      delete constraints[oldName];
      constraints[newName] = { ...constraint, name: newName };
      return;
    }
  }
}

/** Removes a constraint of any kind by its name. */
function dropSnapshotConstraint(table: SnapshotTable, name: string): void {
  if (table.primaryKeyConstraint?.name === name) {
    delete table.primaryKeyConstraint;
    return;
  }
  for (const constraints of [
    table.checkConstraints,
    table.uniqueConstraints,
    table.foreignKeys,
  ]) {
    if (name in constraints) {
      delete constraints[name];
      return;
    }
  }
  // The constraint may have been renamed by hand to its default name
  for (const [key, { columns }] of Object.entries(table.uniqueConstraints)) {
    if (
      columns.length === 1 &&
      defaultConstraintName(table.name, columns[0], "key") === name
    ) {
      delete table.uniqueConstraints[key];
    }
  }
}

/**
 * Create a new table. Returns a chainable {@link CreateTableBuilder}.
 *
 * @param schema - The schema to create the table in.
 * @param name - The table name.
 * @returns A {@link CreateTableBuilder} for chaining `.column()`, `.check()`, etc.
 */
export function createTable(schema: string, name: string): CreateTableBuilder {
  return new CreateTableBuilder(schema, name);
}

/**
 * Chainable builder that constructs a `CREATE TABLE` DDL statement.
 *
 * Use {@link ddl.createTable} to obtain an instance, then chain
 * `.column()`, `.check()`, `.uniqueConstraint()`, and `.primaryKeyConstraint()`.
 *
 * @example
 * ```typescript
 * ddl.createTable('public', 'users')
 *   .column('id', 'serial', { primaryKey: true })
 *   .column('name', 'varchar(255)', { notNull: true })
 *   .column('email', 'varchar(255)', { notNull: true, unique: true })
 *   .check('name_length', 'length("name") > 0')
 *   .uniqueConstraint('users_name_email_unique', ['name', 'email']);
 * ```
 */
export class CreateTableBuilder extends DDLStatement {
  readonly type = "createTable" as const;
  private readonly schema: SnakeCase;
  private readonly name: SnakeCase;
  private columns: ColumnDef[] = [];
  private checks: CheckDef[] = [];
  private _uniqueConstraints: UniqueConstraintDef[] = [];
  private _primaryKeyConstraint?: PrimaryKeyConstraintDef;

  /**
   * @param schema - The PostgreSQL schema to create the table in.
   * @param name - The table name.
   */
  constructor(schema: string, name: string) {
    super();
    this.schema = camelToSnake(schema);
    this.name = camelToSnake(name);
  }

  /**
   * Add a column to the table.
   *
   * @param colName - Column name.
   * @param type - SQL type (e.g. `"varchar(255)"`, `"integer"`, `"serial"`).
   * @param options - Column options (constraints, default, references, etc.).
   * @returns `this` for chaining.
   */
  column(colName: string, type: string, options: ColumnOptions = {}): this {
    this.columns.push({ name: colName, type, options });
    return this;
  }

  /**
   * Add a CHECK constraint to the table.
   *
   * @param chkName - Constraint name.
   * @param sql - The CHECK expression as a SQL string.
   * @returns `this` for chaining.
   */
  check(chkName: string, sql: string): this {
    this.checks.push({
      name: chkName,
      sql,
    });
    return this;
  }

  /**
   * Add a table-level UNIQUE constraint spanning one or more columns.
   *
   * @param ucName - Constraint name.
   * @param columns - Column names that form the unique key.
   * @returns `this` for chaining.
   */
  uniqueConstraint(ucName: string, columns: string[]): this {
    this._uniqueConstraints.push({ name: ucName, columns });
    return this;
  }

  /**
   * Add a composite PRIMARY KEY constraint.
   *
   * @param pkName - Constraint name.
   * @param columns - Column names that form the primary key.
   * @returns `this` for chaining.
   */
  primaryKeyConstraint(pkName: string, columns: string[]): this {
    this._primaryKeyConstraint = { name: pkName, columns };
    return this;
  }

  toSQL(): string {
    const relation = `"${this.schema}"."${this.name}"`;

    const entries: string[] = [];

    for (const col of this.columns) {
      entries.push(`  ${toColumnDef(col.name, col.type, col.options)}`);
    }

    for (const chk of this.checks) {
      entries.push(
        `  CONSTRAINT ${constraintIdentifier(chk.name)} CHECK (${chk.sql})`,
      );
    }

    for (const uc of this._uniqueConstraints) {
      const cols = uc.columns.map((c) => `"${c}"`).join(", ");
      entries.push(
        `  CONSTRAINT ${constraintIdentifier(uc.name)} UNIQUE (${cols})`,
      );
    }

    if (this._primaryKeyConstraint) {
      const pk = this._primaryKeyConstraint;
      const cols = pk.columns.map((c) => `"${c}"`).join(", ");
      entries.push(
        `  CONSTRAINT ${constraintIdentifier(pk.name)} PRIMARY KEY (${cols})`,
      );
    }

    return `CREATE TABLE ${relation} (\n${entries.join(",\n")}\n);`;
  }

  applyToSnapshot(snapshot: Snapshot): void {
    const key = `${this.schema}.${this.name}`;
    const tableKey = `${this.schema}.${this.name}`;
    const checkConstraints: Record<string, SnapshotTableCheck> = {};
    for (const chk of this.checks) {
      checkConstraints[chk.name] = {
        name: chk.name,
        sql: chk.sql,
      };
    }

    const uniqueConstraints: Record<string, SnapshotTableUnique> = {};
    for (const uc of this._uniqueConstraints) {
      uniqueConstraints[uc.name] = {
        name: uc.name,
        table: tableKey,
        columns: [...uc.columns],
      };
    }

    let primaryKeyConstraint: SnapshotTablePrimaryKey | undefined;
    if (this._primaryKeyConstraint) {
      primaryKeyConstraint = {
        name: this._primaryKeyConstraint.name,
        table: tableKey,
        columns: [...this._primaryKeyConstraint.columns],
      };
    }

    const table: SnapshotTable = {
      schema: this.schema,
      name: this.name,
      columns: {},
      indexes: {},
      checkConstraints,
      uniqueConstraints,
      foreignKeys: {},
      primaryKeyConstraint,
    };
    snapshot.tables[key] = table;
    for (const col of this.columns) {
      addSnapshotColumn(snapshot, table, col.name, col.type, col.options);
    }
  }
}

/**
 * Drop a table.
 *
 * @param schema - The schema of the table.
 * @param name - The table name.
 * @returns A {@link DropTableStatement}.
 */
export function dropTable(schema: string, name: string): DropTableStatement {
  return new DropTableStatement(schema, name);
}

/**
 * DDL statement that drops an existing table.
 *
 * Generates: `DROP TABLE "schema"."name";`
 *
 * @example
 * ```typescript
 * ddl.dropTable('public', 'users');
 * // DROP TABLE "public"."users";
 * ```
 */
export class DropTableStatement extends DDLStatement {
  readonly type = "dropTable" as const;
  private readonly schema: SnakeCase;
  private readonly name: SnakeCase;

  /**
   * @param schema - The schema of the table.
   * @param name - The table name to drop.
   */
  constructor(schema: string, name: string) {
    super();
    this.schema = camelToSnake(schema);
    this.name = camelToSnake(name);
  }

  toSQL(): string {
    const relation = `"${this.schema}"."${this.name}"`;
    return `DROP TABLE ${relation};`;
  }

  applyToSnapshot(snapshot: Snapshot): void {
    const key = `${this.schema}.${this.name}`;
    delete snapshot.tables[key];
  }
}

/**
 * Rename a table.
 *
 * @param schema - The schema of the table.
 * @param oldName - The current table name.
 * @param newName - The new table name.
 * @returns A {@link RenameTableStatement}.
 */
export function renameTable(
  schema: string,
  oldName: string,
  newName: string,
): RenameTableStatement {
  return new RenameTableStatement(schema, oldName, newName);
}

/**
 * DDL statement that renames an existing table.
 *
 * Generates: `ALTER TABLE "schema"."oldName" RENAME TO "newName";`
 *
 * @example
 * ```typescript
 * ddl.renameTable('public', 'users', 'accounts');
 * // ALTER TABLE "public"."users" RENAME TO "accounts";
 * ```
 */
export class RenameTableStatement extends DDLStatement {
  readonly type = "renameTable" as const;
  private readonly schema: SnakeCase;
  private readonly oldName: SnakeCase;
  private readonly newName: SnakeCase;

  /**
   * @param schema - The schema of the table.
   * @param oldName - The current table name.
   * @param newName - The new table name.
   */
  constructor(schema: string, oldName: string, newName: string) {
    super();
    this.schema = camelToSnake(schema);
    this.oldName = camelToSnake(oldName);
    this.newName = camelToSnake(newName);
  }

  toSQL(): string {
    const relation = `"${this.schema}"."${this.oldName}"`;
    return `ALTER TABLE ${relation} RENAME TO "${this.newName}";`;
  }

  applyToSnapshot(snapshot: Snapshot): void {
    const oldKey = `${this.schema}.${this.oldName}`;
    const newKey = `${this.schema}.${this.newName}`;
    const table = snapshot.tables[oldKey];
    if (!table) return;
    // PostgreSQL updates the foreign keys that point to the table
    for (const ref of referencesTo(snapshot, this.schema, this.oldName)) {
      ref.table = this.newName;
    }
    table.name = this.newName;
    snapshot.tables[newKey] = table;
    delete snapshot.tables[oldKey];
  }
}

type AlterTableAction =
  | { type: "addColumn"; name: string; colType: string; options: ColumnOptions }
  | { type: "dropColumn"; name: string }
  | { type: "renameColumn"; oldName: string; newName: string }
  | { type: "renameConstraint"; oldName: string; newName: string }
  | { type: "alterColumnType"; name: string; newType: string }
  | { type: "addUnique"; column: string }
  | { type: "dropConstraint"; name: string }
  | { type: "setNotNull"; column: string }
  | { type: "dropNotNull"; column: string }
  | { type: "setDefault"; column: string; defaultValue: string }
  | { type: "dropDefault"; column: string }
  | { type: "dropExpression"; column: string }
  | { type: "addCheck"; name: string; sql: string }
  | { type: "addUniqueConstraint"; name: string; columns: string[] }
  | { type: "addPrimaryKeyConstraint"; name: string; columns: string[] }
  | {
      type: "addForeignKey";
      constraintName: string;
      column: string;
      references: ColumnReference | ColumnReferenceBuilder;
    }
  | { type: "dropForeignKey"; constraintName: string; column: string };

/**
 * Alter an existing table. Returns a chainable {@link AlterTableBuilder}.
 *
 * @param schema - The schema of the table.
 * @param name - The table name.
 * @returns An {@link AlterTableBuilder} for chaining `.addColumn()`, `.dropColumn()`, etc.
 */
export function alterTable(schema: string, name: string): AlterTableBuilder {
  return new AlterTableBuilder(schema, name);
}

/**
 * Chainable builder that constructs `ALTER TABLE` DDL statements.
 *
 * Supports adding/dropping columns, changing types, toggling constraints,
 * and managing defaults. Each chained method appends an action that produces
 * a separate `ALTER TABLE ... ;` SQL statement when {@link toSQL} is called.
 *
 * Use {@link ddl.alterTable} to obtain an instance.
 *
 * @example
 * ```typescript
 * ddl.alterTable('public', 'users')
 *   .addColumn('age', 'integer', { notNull: true, default: '0' })
 *   .dropColumn('legacy_field')
 *   .setNotNull('email')
 *   .addUniqueConstraint('users_email_unique', ['email']);
 * ```
 */
export class AlterTableBuilder extends DDLStatement {
  readonly type = "alterTable" as const;
  private readonly schema: SnakeCase;
  private readonly name: SnakeCase;
  private actions: AlterTableAction[] = [];

  /**
   * @param schema - The schema of the table to alter.
   * @param name - The table name.
   */
  constructor(schema: string, name: string) {
    super();
    this.schema = camelToSnake(schema);
    this.name = camelToSnake(name);
  }

  /**
   * Add a new column to the table.
   *
   * @param name - Column name.
   * @param type - SQL type (e.g. `"varchar(255)"`).
   * @param options - Column constraints and options.
   * @returns `this` for chaining.
   */
  addColumn(name: string, type: string, options: ColumnOptions = {}): this {
    this.actions.push({ type: "addColumn", name, colType: type, options });
    return this;
  }

  /**
   * Drop a column from the table.
   *
   * @param name - The column name to drop.
   * @returns `this` for chaining.
   */
  dropColumn(name: string): this {
    this.actions.push({ type: "dropColumn", name });
    return this;
  }

  /**
   * Rename a column.
   *
   * @param oldName - The current column name.
   * @param newName - The new column name.
   * @returns `this` for chaining.
   */
  renameColumn(oldName: string, newName: string): this {
    this.actions.push({ type: "renameColumn", oldName, newName });
    return this;
  }

  /**
   * Rename a constraint. The index behind a unique or primary key constraint
   * is renamed with it.
   *
   * @param oldName - The current constraint name.
   * @param newName - The new constraint name.
   * @returns `this` for chaining.
   */
  renameConstraint(oldName: string, newName: string): this {
    this.actions.push({ type: "renameConstraint", oldName, newName });
    return this;
  }

  /**
   * Change the type of an existing column.
   *
   * @param name - The column name.
   * @param newType - The new SQL type.
   * @returns `this` for chaining.
   */
  alterColumnType(name: string, newType: string): this {
    this.actions.push({ type: "alterColumnType", name, newType });
    return this;
  }

  /**
   * Add a column-level UNIQUE constraint.
   *
   * @param column - The column name.
   * @returns `this` for chaining.
   */
  addUnique(column: string): this {
    this.actions.push({ type: "addUnique", column });
    return this;
  }

  /**
   * Drop a named constraint (UNIQUE, CHECK, or PRIMARY KEY).
   *
   * @param name - The constraint name.
   * @returns `this` for chaining.
   */
  dropConstraint(name: string): this {
    this.actions.push({ type: "dropConstraint", name });
    return this;
  }

  /**
   * Set `NOT NULL` on a column.
   *
   * @param column - The column name.
   * @returns `this` for chaining.
   */
  setNotNull(column: string): this {
    this.actions.push({ type: "setNotNull", column });
    return this;
  }

  /**
   * Drop `NOT NULL` from a column, making it nullable.
   *
   * @param column - The column name.
   * @returns `this` for chaining.
   */
  dropNotNull(column: string): this {
    this.actions.push({ type: "dropNotNull", column });
    return this;
  }

  /**
   * Set or change the DEFAULT value for a column.
   *
   * @param column - The column name.
   * @param defaultValue - The new default value as a raw SQL expression.
   * @returns `this` for chaining.
   */
  setDefault(column: string, defaultValue: string): this {
    this.actions.push({ type: "setDefault", column, defaultValue });
    return this;
  }

  /**
   * Drop the DEFAULT value from a column.
   *
   * @param column - The column name.
   * @returns `this` for chaining.
   */
  dropDefault(column: string): this {
    this.actions.push({ type: "dropDefault", column });
    return this;
  }

  /**
   * Turn a stored generated column into a plain one, keeping its values.
   *
   * @param column - The column name.
   * @returns `this` for chaining.
   */
  dropExpression(column: string): this {
    this.actions.push({ type: "dropExpression", column });
    return this;
  }

  /**
   * Add a CHECK constraint to the table.
   *
   * @param name - Constraint name.
   * @param sql - The CHECK expression as a SQL string.
   * @returns `this` for chaining.
   */
  addCheck(name: string, sql: string): this {
    this.actions.push({
      type: "addCheck",
      name,
      sql,
    });
    return this;
  }

  /**
   * Add a table-level UNIQUE constraint spanning one or more columns.
   *
   * @param name - Constraint name.
   * @param columns - Column names that form the unique key.
   * @returns `this` for chaining.
   */
  addUniqueConstraint(name: string, columns: string[]): this {
    this.actions.push({ type: "addUniqueConstraint", name, columns });
    return this;
  }

  /**
   * Add a composite PRIMARY KEY constraint.
   *
   * @param name - Constraint name.
   * @param columns - Column names that form the primary key.
   * @returns `this` for chaining.
   */
  addPrimaryKeyConstraint(name: string, columns: string[]): this {
    this.actions.push({ type: "addPrimaryKeyConstraint", name, columns });
    return this;
  }

  /**
   * Add a foreign key constraint to an existing column.
   *
   * @param constraintName - The explicit constraint name.
   * @param column - The column name.
   * @param references - The foreign key reference target, built with {@link col}.
   * @returns `this` for chaining.
   */
  addForeignKey(
    constraintName: string,
    column: string,
    references: ColumnReference | ColumnReferenceBuilder,
  ): this {
    this.actions.push({
      type: "addForeignKey",
      constraintName,
      column,
      references,
    });
    return this;
  }

  /**
   * Drop a foreign key constraint from a column.
   *
   * @param constraintName - The constraint name to drop.
   * @param column - The column whose FK is being dropped.
   * @returns `this` for chaining.
   */
  dropForeignKey(constraintName: string, column: string): this {
    this.actions.push({ type: "dropForeignKey", constraintName, column });
    return this;
  }

  toSQL(): string {
    const relation = `"${this.schema}"."${this.name}"`;

    const statements: string[] = [];

    for (const action of this.actions) {
      switch (action.type) {
        case "addColumn":
          statements.push(
            `ALTER TABLE ${relation} ADD COLUMN ${toColumnDef(action.name, action.colType, action.options)};`,
          );
          break;
        case "dropColumn":
          statements.push(
            `ALTER TABLE ${relation} DROP COLUMN "${action.name}";`,
          );
          break;
        case "renameColumn":
          statements.push(
            `ALTER TABLE ${relation} RENAME COLUMN "${action.oldName}" TO "${action.newName}";`,
          );
          break;
        case "renameConstraint":
          statements.push(
            `ALTER TABLE ${relation} RENAME CONSTRAINT ${constraintIdentifier(action.oldName)} TO ${constraintIdentifier(action.newName)};`,
          );
          break;
        case "alterColumnType":
          statements.push(
            `ALTER TABLE ${relation} ALTER COLUMN "${action.name}" TYPE ${action.newType};`,
          );
          break;
        case "addUnique":
          statements.push(
            `ALTER TABLE ${relation} ADD UNIQUE ("${action.column}");`,
          );
          break;
        case "dropConstraint":
          statements.push(
            `ALTER TABLE ${relation} DROP CONSTRAINT ${constraintIdentifier(action.name)};`,
          );
          break;
        case "setNotNull":
          statements.push(
            `ALTER TABLE ${relation} ALTER COLUMN "${action.column}" SET NOT NULL;`,
          );
          break;
        case "dropNotNull":
          statements.push(
            `ALTER TABLE ${relation} ALTER COLUMN "${action.column}" DROP NOT NULL;`,
          );
          break;
        case "setDefault":
          statements.push(
            `ALTER TABLE ${relation} ALTER COLUMN "${action.column}" SET DEFAULT ${action.defaultValue};`,
          );
          break;
        case "dropDefault":
          statements.push(
            `ALTER TABLE ${relation} ALTER COLUMN "${action.column}" DROP DEFAULT;`,
          );
          break;
        case "dropExpression":
          statements.push(
            `ALTER TABLE ${relation} ALTER COLUMN "${action.column}" DROP EXPRESSION;`,
          );
          break;
        case "addCheck":
          statements.push(
            `ALTER TABLE ${relation} ADD CONSTRAINT ${constraintIdentifier(action.name)} CHECK (${action.sql});`,
          );
          break;
        case "addUniqueConstraint": {
          const cols = action.columns.map((c) => `"${c}"`).join(", ");
          statements.push(
            `ALTER TABLE ${relation} ADD CONSTRAINT ${constraintIdentifier(action.name)} UNIQUE (${cols});`,
          );
          break;
        }
        case "addPrimaryKeyConstraint": {
          const cols = action.columns.map((c) => `"${c}"`).join(", ");
          statements.push(
            `ALTER TABLE ${relation} ADD CONSTRAINT ${constraintIdentifier(action.name)} PRIMARY KEY (${cols});`,
          );
          break;
        }
        case "addForeignKey": {
          const ref = resolveReference(action.references);
          const refTable = `"${ref.schema}"."${ref.table}"`;
          const onDelete = ref.onDelete ? ` ON DELETE ${ref.onDelete}` : "";
          statements.push(
            `ALTER TABLE ${relation} ADD CONSTRAINT ${constraintIdentifier(action.constraintName)} FOREIGN KEY ("${action.column}") REFERENCES ${refTable}("${ref.column}")${onDelete};`,
          );
          break;
        }
        case "dropForeignKey": {
          statements.push(
            `ALTER TABLE ${relation} DROP CONSTRAINT ${constraintIdentifier(action.constraintName)};`,
          );
          break;
        }
      }
    }

    return statements.join("\n");
  }

  applyToSnapshot(snapshot: Snapshot): void {
    const key = `${this.schema}.${this.name}`;
    const table = snapshot.tables[key];
    if (!table) return;

    for (const action of this.actions) {
      switch (action.type) {
        case "addColumn":
          addSnapshotColumn(
            snapshot,
            table,
            action.name,
            action.colType,
            action.options,
          );
          break;
        case "dropColumn":
          delete table.columns[action.name];
          dropSnapshotColumnConstraints(table, action.name);
          break;
        case "renameColumn": {
          const col = table.columns[action.oldName];
          if (col) {
            table.columns[action.newName] = col;
            delete table.columns[action.oldName];
            // PostgreSQL updates everything that uses the column
            renameSnapshotExpressions(table, action.oldName, action.newName);
            const constraints = Object.values(table.uniqueConstraints);
            if (table.primaryKeyConstraint) {
              constraints.push(table.primaryKeyConstraint);
            }
            for (const constraint of constraints) {
              constraint.columns = constraint.columns.map((name) =>
                name === action.oldName ? action.newName : name,
              );
            }
            for (const foreignKey of Object.values(table.foreignKeys)) {
              if (foreignKey.column === action.oldName) {
                foreignKey.column = action.newName;
              }
            }
            for (const ref of referencesTo(snapshot, this.schema, this.name)) {
              if (ref.column === action.oldName) {
                ref.column = camelToSnake(action.newName);
              }
            }
          }
          break;
        }
        case "renameConstraint":
          renameSnapshotConstraint(table, action.oldName, action.newName);
          break;
        case "alterColumnType":
          if (table.columns[action.name]) {
            table.columns[action.name].type = action.newType;
          }
          break;
        case "addUnique":
          if (table.columns[action.column]) {
            addSnapshotUnique(snapshot, table, action.column);
          }
          break;
        case "dropConstraint":
          dropSnapshotConstraint(table, action.name);
          break;
        case "setNotNull":
          if (table.columns[action.column]) {
            table.columns[action.column].notNull = true;
          }
          break;
        case "dropNotNull":
          if (table.columns[action.column]) {
            delete table.columns[action.column].notNull;
          }
          break;
        case "setDefault":
          if (table.columns[action.column]) {
            table.columns[action.column].default = action.defaultValue;
          }
          break;
        case "dropDefault":
          if (table.columns[action.column]) {
            delete table.columns[action.column].default;
          }
          break;
        case "dropExpression":
          if (table.columns[action.column]) {
            delete table.columns[action.column].generated;
            delete table.columns[action.column].as;
          }
          break;
        case "addCheck": {
          table.checkConstraints[action.name] = {
            name: action.name,
            sql: action.sql,
          };
          break;
        }
        case "addUniqueConstraint": {
          const tableKey = `${this.schema}.${this.name}`;
          if (!table.uniqueConstraints) table.uniqueConstraints = {};
          table.uniqueConstraints[action.name] = {
            name: action.name,
            table: tableKey,
            columns: [...action.columns],
          };
          break;
        }
        case "addPrimaryKeyConstraint": {
          const tableKey = `${this.schema}.${this.name}`;
          table.primaryKeyConstraint = {
            name: action.name,
            table: tableKey,
            columns: [...action.columns],
          };
          break;
        }
        case "addForeignKey": {
          table.foreignKeys[action.constraintName] = {
            name: action.constraintName,
            column: action.column,
            references: toSnapshotRef(action.references),
          };
          break;
        }
        case "dropForeignKey": {
          if (action.constraintName in table.foreignKeys) {
            delete table.foreignKeys[action.constraintName];
            break;
          }
          // The database may use another name than the snapshot expects
          for (const [name, foreignKey] of Object.entries(table.foreignKeys)) {
            if (foreignKey.column === action.column) {
              delete table.foreignKeys[name];
            }
          }
          break;
        }
      }
    }
  }
}
