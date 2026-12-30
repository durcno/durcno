import {
  type IndexExpressionFn,
  type IndexType,
  isIndexExpression,
  renderIndexExpression,
} from "../../indexes";
import type { Sql } from "../../sql";
import { camelToSnake } from "../../utils";
import { createUnqualifiedTableContext } from "../context";
import type { Snapshot } from "../snapshot";
import { DDLStatement } from "./statement";

/**
 * A key accepted by {@link CreateIndexBuilder}: a column name, a
 * `[column, opclass]` tuple, or an SQL expression.
 */
export type CreateIndexColumn =
  string | [string, string] | Sql | IndexExpressionFn;

/**
 * Create an index. Returns a chainable {@link CreateIndexBuilder}.
 *
 * @param name - The index name.
 * @returns A {@link CreateIndexBuilder} for chaining `.on()`, `.using()`, `.unique()`.
 *
 * @example
 * ```typescript
 * ddl.createIndex('idx_users_email')
 *   .on('public', 'users', ['email'])
 *   .using('btree')
 *   .unique();
 * ```
 */
export function createIndex(name: string): CreateIndexBuilder {
  return new CreateIndexBuilder(name);
}

/**
 * Chainable builder that constructs a `CREATE INDEX` DDL statement.
 *
 * Use {@link ddl.createIndex} to obtain an instance, then chain `.on()`,
 * and optionally `.using()` and `.unique()`.
 *
 * @example
 * ```typescript
 * ddl.createIndex('idx_users_email')
 *   .on('public', 'users', ['email'])
 *   .using('btree')
 *   .unique();
 * // CREATE UNIQUE INDEX idx_users_email ON "public"."users" USING btree ("email");
 * ```
 */
export class CreateIndexBuilder extends DDLStatement {
  readonly type = "createIndex" as const;
  private tableSchema = "";
  private tableName = "";
  private indexType: IndexType = "btree";
  private indexColumns: CreateIndexColumn[] = [];
  private isUnique = false;
  private isConcurrent = false;
  private wherePredicate?: string;

  /**
   * @param indexName - The name of the index to create.
   */
  constructor(private readonly indexName: string) {
    super();
  }

  /**
   * Build the index concurrently, without locking writes on the table.
   *
   * Generates: `CREATE INDEX CONCURRENTLY ...`
   *
   * @remarks
   * Concurrent index creation cannot run inside a transaction.
   * Set `transaction: false` in your migration options when using this.
   *
   * @returns `this` for chaining.
   */
  concurrently(): this {
    this.isConcurrent = true;
    return this;
  }

  /**
   * Specify the table and columns this index is created on.
   *
   * @param schema - The table's schema.
   * @param table - The table name.
   * @param columns - Optional array of columns or expressions to index.
   * @returns `this` for chaining.
   */
  on(schema: string, table: string, columns?: CreateIndexColumn[]): this {
    this.tableSchema = camelToSnake(schema);
    this.tableName = camelToSnake(table);
    if (columns) {
      this.indexColumns = columns;
    }
    return this;
  }

  /**
   * Specify the index method.
   *
   * @param type - The index type (`"btree"`, `"hash"`, `"gin"`, `"gist"`, etc.).
   * @param columns - Optional array of columns or expressions to index.
   * @returns `this` for chaining.
   */
  using(type: IndexType, columns?: CreateIndexColumn[]): this {
    this.indexType = type;
    if (columns) {
      this.indexColumns = columns;
    }
    return this;
  }

  /**
   * Make this a unique index.
   *
   * @returns `this` for chaining.
   */
  unique(): this {
    this.isUnique = true;
    return this;
  }

  /**
   * Add a WHERE predicate to create a partial index.
   *
   * SQL equivalent: `WHERE <predicate>`
   *
   * @param predicate - The SQL condition string for the partial index.
   * @returns `this` for chaining.
   */
  where(predicate: string): this {
    this.wherePredicate = predicate;
    return this;
  }

  #renderExpression(expression: Sql | IndexExpressionFn): string {
    return renderIndexExpression(
      expression,
      createUnqualifiedTableContext(this.tableSchema, this.tableName),
    );
  }

  toSQL(): string {
    const tableRelation = `"${this.tableSchema}"."${this.tableName}"`;
    const columns = this.indexColumns
      .map((c) => {
        if (typeof c === "string") return `"${c}"`;
        if (isIndexExpression(c)) {
          return `(${this.#renderExpression(c)})`;
        }
        return `"${c[0]}" ${c[1]}`;
      })
      .join(", ");
    const uniqueStr = this.isUnique ? " UNIQUE" : "";
    const concurrentlyStr = this.isConcurrent ? " CONCURRENTLY" : "";
    const whereStr = this.wherePredicate ? ` WHERE ${this.wherePredicate}` : "";
    return `CREATE${uniqueStr} INDEX${concurrentlyStr} ${this.indexName} ON ${tableRelation} USING ${this.indexType} (${columns})${whereStr};`;
  }

  applyToSnapshot(snapshot: Snapshot): void {
    const tableKey = `${this.tableSchema}.${this.tableName}`;
    const table = snapshot.tables[tableKey];
    if (!table) return;

    table.indexes[this.indexName] = {
      name: this.indexName,
      columns: this.indexColumns.map((c) => {
        if (typeof c === "string") return { name: c };
        if (isIndexExpression(c)) {
          return { expression: this.#renderExpression(c) };
        }
        return { name: c[0], opclass: c[1] };
      }),
      type: this.indexType,
      unique: this.isUnique,
      where: this.wherePredicate,
    };
  }
}

/**
 * Rename an index.
 *
 * @param schema - The schema of the index, which is that of its table.
 * @param oldName - The current index name.
 * @param newName - The new index name.
 * @returns A {@link RenameIndexStatement}.
 */
export function renameIndex(
  schema: string,
  oldName: string,
  newName: string,
): RenameIndexStatement {
  return new RenameIndexStatement(schema, oldName, newName);
}

/**
 * DDL statement builder that renames an existing index.
 *
 * Generates: `ALTER INDEX "<schema>".<oldName> RENAME TO <newName>;`
 */
export class RenameIndexStatement extends DDLStatement {
  readonly type = "renameIndex" as const;
  private readonly schema: string;

  constructor(
    schema: string,
    private readonly oldName: string,
    private readonly newName: string,
  ) {
    super();
    this.schema = camelToSnake(schema);
  }

  toSQL(): string {
    return `ALTER INDEX "${this.schema}".${this.oldName} RENAME TO ${this.newName};`;
  }

  applyToSnapshot(snapshot: Snapshot): void {
    for (const table of Object.values(snapshot.tables)) {
      const index = table.indexes[this.oldName];
      if (table.schema === this.schema && index) {
        delete table.indexes[this.oldName];
        table.indexes[this.newName] = { ...index, name: this.newName };
        break;
      }
    }
  }
}

/**
 * Drop an index.
 *
 * @param name - The index name.
 * @returns A {@link DropIndexStatement}.
 */
export function dropIndex(name: string): DropIndexStatement {
  return new DropIndexStatement(name);
}

/**
 * DDL statement builder that drops an existing index.
 *
 * Generates: `DROP INDEX [CONCURRENTLY] <name>;`
 *
 * @example
 * ```typescript
 * ddl.dropIndex('idx_users_email');
 * // DROP INDEX idx_users_email;
 *
 * ddl.dropIndex('idx_users_email').concurrently();
 * // DROP INDEX CONCURRENTLY idx_users_email;
 * ```
 */
export class DropIndexStatement extends DDLStatement {
  readonly type = "dropIndex" as const;
  private isConcurrent = false;

  /**
   * @param indexName - The name of the index to drop.
   */
  constructor(private readonly indexName: string) {
    super();
  }

  /**
   * Drop the index concurrently, without locking writes on the table.
   *
   * Generates: `DROP INDEX CONCURRENTLY ...`
   *
   * @remarks
   * Concurrent index drops cannot run inside a transaction.
   * Set `transaction: false` in your migration options when using this.
   *
   * @returns `this` for chaining.
   */
  concurrently(): this {
    this.isConcurrent = true;
    return this;
  }

  toSQL(): string {
    const concurrentlyStr = this.isConcurrent ? " CONCURRENTLY" : "";
    return `DROP INDEX${concurrentlyStr} ${this.indexName};`;
  }

  applyToSnapshot(snapshot: Snapshot): void {
    // Need to find which table has this index and remove it
    for (const table of Object.values(snapshot.tables)) {
      if (table.indexes[this.indexName]) {
        delete table.indexes[this.indexName];
        break;
      }
    }
  }
}
