import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import chalk from "chalk";
import { type MigrationOptions, snapshot } from "durcno/migration";
import prompts from "prompts";
import {
  type ConstraintSuffix,
  chooseFreeName,
  defaultConstraintName,
} from "../../constraints/helpers";
import type {
  Snapshot,
  SnapshotColumn,
  SnapshotColumnRef,
  SnapshotSequence,
  SnapshotTable,
  SnapshotTableForeignKey,
  SnapshotTableIndex,
  SnapshotTableIndexColumn,
} from "../../migration/snapshot";
import { renameSqlColumns } from "../../migration/sql-rename";
import type { Options } from "..";
import { ensureNoEntityCollisions } from "../checks";
import { DEFAULT_MIGRATIONS_DIR, POSTGRES_DEFAULT_SCHEMA } from "../consts";
import {
  getConnectorMigrationOptions,
  loadConfig,
  resolveConfigPath,
} from "../helpers";
import {
  createEmptyMigrationGraph,
  loadMigrationGraph,
  type MigrationGraph,
  nextMigrationName,
  replayActiveMigrations,
} from "../migration-graph";
import { mayUseColumn, sqlEqual } from "../sql-compare";
import { getOrderedDependencies } from "../utils";

const { cyan, yellow, red, gray, green, bgGreen } = chalk;

/** Mapping of `"schema.oldName"` to `"schema.newName"` for renamed tables. */
export interface RenamedTables {
  [oldKey: string]: string;
}

/** Mapping of `"schema.table"` to `{ oldCol: newCol }` for renamed columns. */
export interface RenamedColumns {
  [tableKey: string]: Record<string, string>;
}

export interface GenerateOptions extends Options {
  /** Treat unresolved potential renames as drop + create instead of prompting. */
  yes?: boolean;
  /** Table renames in `schema.old=schema.new` form; the schema defaults to `public`. */
  renameTable?: string[];
  /** Column renames in `schema.table.old=new` form; the schema defaults to `public`. */
  renameColumn?: string[];
  /** Check migrations against the schema without writing a migration. */
  check?: boolean;
}

interface TableRenameCandidate {
  prevKey: string;
  tableSchema: string;
  tableName: string;
  targets: string[];
}

interface ColumnRenameCandidate {
  tableKey: string;
  tableSchema: string;
  tableName: string;
  droppedColumn: string;
  targets: string[];
}

function onCancel() {
  console.log(`${yellow("[QUIT]")} ${gray("Generation cancelled.")}`);
  process.exit(0);
}

function fail(message: string): never {
  console.error(red(`Error: ${message}`));
  process.exit(1);
}

/** Resolves a user-provided table name against snapshot keys, defaulting to `public`. */
function resolveTableKey(
  name: string,
  tables: Record<string, SnapshotTable>,
): string | undefined {
  if (name in tables) return name;
  const withDefaultSchema = `${POSTGRES_DEFAULT_SCHEMA}.${name}`;
  return withDefaultSchema in tables ? withDefaultSchema : undefined;
}

/** Parses repeatable `--rename-table old=new` flags into a rename mapping. */
function parseTableRenames(
  mappings: string[],
  prev: Snapshot,
  curr: Snapshot,
): RenamedTables {
  const renames: RenamedTables = {};

  for (const mapping of mappings) {
    const separator = mapping.indexOf("=");
    if (separator <= 0 || separator === mapping.length - 1) {
      fail(
        `Invalid --rename-table "${mapping}". Expected old=new, e.g. public.users=public.members.`,
      );
    }

    const oldInput = mapping.slice(0, separator).trim();
    const newInput = mapping.slice(separator + 1).trim();
    if (!oldInput || !newInput) {
      fail(
        `Invalid --rename-table "${mapping}". Expected old=new, e.g. public.users=public.members.`,
      );
    }

    const oldKey = resolveTableKey(oldInput, prev.tables);
    const newKey = resolveTableKey(newInput, curr.tables);

    if (!oldKey) {
      fail(`Table "${oldInput}" does not exist in the previous snapshot.`);
    }
    if (!newKey) {
      fail(`Table "${newInput}" does not exist in the current schema.`);
    }
    if (oldKey === newKey) {
      fail(`Table rename "${mapping}" must use different old and new names.`);
    }
    if (oldKey in curr.tables) {
      fail(`Table "${oldKey}" still exists in the current schema.`);
    }
    if (newKey in prev.tables) {
      fail(`Table "${newKey}" already exists in the previous snapshot.`);
    }
    if (prev.tables[oldKey].schema !== curr.tables[newKey].schema) {
      fail(`Table rename "${mapping}" must stay in the same schema.`);
    }
    if (oldKey in renames) {
      fail(`Table "${oldKey}" already has a rename declared.`);
    }
    if (Object.values(renames).includes(newKey)) {
      fail(`Table "${newKey}" is already the target of another rename.`);
    }

    renames[oldKey] = newKey;
  }

  return renames;
}

/** Parses repeatable `--rename-column table.old=new` flags into a rename mapping. */
function parseColumnRenames(
  mappings: string[],
  prev: Snapshot,
  curr: Snapshot,
  renamedTables: RenamedTables,
): RenamedColumns {
  const renames: RenamedColumns = {};

  for (const mapping of mappings) {
    const separator = mapping.indexOf("=");
    if (separator <= 0 || separator === mapping.length - 1) {
      fail(
        `Invalid --rename-column "${mapping}". Expected table.old=new, e.g. public.users.name=full_name.`,
      );
    }

    const source = mapping.slice(0, separator).trim();
    const newColumn = mapping.slice(separator + 1).trim();
    const dot = source.lastIndexOf(".");
    if (!newColumn || dot <= 0 || dot === source.length - 1) {
      fail(
        `Invalid --rename-column "${mapping}". Expected table.old=new, e.g. public.users.name=full_name.`,
      );
    }

    const tableInput = source.slice(0, dot);
    const oldColumn = source.slice(dot + 1);

    let currKey = resolveTableKey(tableInput, curr.tables);
    if (!currKey) {
      const prevKey = resolveTableKey(tableInput, prev.tables);
      if (prevKey && renamedTables[prevKey]) {
        currKey = renamedTables[prevKey];
      }
    }
    if (!currKey) {
      fail(`Table "${tableInput}" does not exist in the current snapshot.`);
    }

    const prevKey =
      Object.entries(renamedTables).find(
        ([, target]) => target === currKey,
      )?.[0] ?? currKey;
    const prevTable = prev.tables[prevKey];
    const currTable = curr.tables[currKey];

    if (!prevTable) {
      fail(`Table "${tableInput}" does not exist in the previous snapshot.`);
    }
    if (!(oldColumn in prevTable.columns)) {
      fail(
        `Column "${oldColumn}" does not exist in previous table "${prevKey}".`,
      );
    }
    if (!(newColumn in currTable.columns)) {
      fail(
        `Column "${newColumn}" does not exist in current table "${currKey}".`,
      );
    }
    if (oldColumn === newColumn) {
      fail(`Column rename "${mapping}" must use different old and new names.`);
    }
    if (oldColumn in currTable.columns) {
      fail(`Column "${oldColumn}" still exists in current table "${currKey}".`);
    }
    if (newColumn in prevTable.columns) {
      fail(
        `Column "${newColumn}" already exists in previous table "${prevKey}".`,
      );
    }

    if (!renames[currKey]) renames[currKey] = {};
    const tableRenames = renames[currKey];
    if (oldColumn in tableRenames) {
      fail(
        `Column "${oldColumn}" in "${currKey}" already has a rename declared.`,
      );
    }
    if (Object.values(tableRenames).includes(newColumn)) {
      fail(
        `Column "${newColumn}" in "${currKey}" is already the target of another rename.`,
      );
    }

    tableRenames[oldColumn] = newColumn;
  }

  return renames;
}

/**
 * Detects tables that were potentially renamed by comparing dropped and added tables.
 * Explicit renames are excluded so only ambiguous pairs remain.
 */
function findTableRenameCandidates(
  prev: Snapshot,
  curr: Snapshot,
  renamedTables: RenamedTables,
): TableRenameCandidate[] {
  const renamedFrom = new Set(Object.keys(renamedTables));
  const renamedTo = new Set(Object.values(renamedTables));

  const droppedTables = Object.keys(prev.tables).filter(
    (key) => !(key in curr.tables) && !renamedFrom.has(key),
  );
  const addedTables = Object.keys(curr.tables).filter(
    (key) => !(key in prev.tables) && !renamedTo.has(key),
  );

  const candidates: TableRenameCandidate[] = [];
  for (const prevKey of droppedTables) {
    const prevTable = prev.tables[prevKey];
    const targets = addedTables.filter(
      (key) => curr.tables[key].schema === prevTable.schema,
    );
    if (targets.length > 0) {
      candidates.push({
        prevKey,
        tableSchema: prevTable.schema,
        tableName: prevTable.name,
        targets,
      });
    }
  }

  return candidates;
}

/**
 * Detects columns that were potentially renamed by comparing dropped and added columns
 * within tables that exist in both snapshots (accounting for table renames).
 */
function findColumnRenameCandidates(
  prev: Snapshot,
  curr: Snapshot,
  renamedTables: RenamedTables,
  renamedColumns: RenamedColumns,
): ColumnRenameCandidate[] {
  const candidates: ColumnRenameCandidate[] = [];

  for (const prevKey of Object.keys(prev.tables)) {
    const currKey = renamedTables[prevKey] ?? prevKey;
    const currTable = curr.tables[currKey];
    if (!currTable) continue;

    const prevTable = prev.tables[prevKey];
    const columnRenames = renamedColumns[currKey] ?? {};
    const renamedFrom = new Set(Object.keys(columnRenames));
    const renamedTo = new Set(Object.values(columnRenames));

    const droppedColumns = Object.keys(prevTable.columns).filter(
      (name) => !(name in currTable.columns) && !renamedFrom.has(name),
    );
    const addedColumns = Object.keys(currTable.columns).filter(
      (name) => !(name in prevTable.columns) && !renamedTo.has(name),
    );

    if (droppedColumns.length === 0 || addedColumns.length === 0) continue;

    for (const droppedColumn of droppedColumns) {
      candidates.push({
        tableKey: currKey,
        tableSchema: currTable.schema,
        tableName: currTable.name,
        droppedColumn,
        targets: addedColumns,
      });
    }
  }

  return candidates;
}

/** Prompts the user to confirm each potential table rename. */
async function promptTableRenames(
  candidates: TableRenameCandidate[],
  curr: Snapshot,
  renames: RenamedTables,
): Promise<RenamedTables> {
  const claimed = new Set(Object.values(renames));

  for (const candidate of candidates) {
    const targets = candidate.targets.filter((key) => !claimed.has(key));
    if (targets.length === 0) continue;

    const { choice } = await prompts(
      {
        type: "select",
        name: "choice",
        message: `Is the table "${candidate.tableSchema}"."${candidate.tableName}" renamed to?`,
        choices: [
          ...targets.map((key) => ({
            title: curr.tables[key].name,
            value: key,
          })),
          { title: "No, it was deleted", value: "" },
        ],
      },
      { onCancel },
    );

    if (choice) {
      renames[candidate.prevKey] = choice;
      claimed.add(choice);
    }
  }

  return renames;
}

/** Prompts the user to confirm each potential column rename. */
async function promptColumnRenames(
  candidates: ColumnRenameCandidate[],
  renames: RenamedColumns,
): Promise<RenamedColumns> {
  const claimedByTable = new Map<string, Set<string>>();
  for (const [tableKey, columnRenames] of Object.entries(renames)) {
    claimedByTable.set(tableKey, new Set(Object.values(columnRenames)));
  }

  for (const candidate of candidates) {
    const claimed = claimedByTable.get(candidate.tableKey) ?? new Set<string>();
    const targets = candidate.targets.filter((name) => !claimed.has(name));
    if (targets.length === 0) continue;

    const tableName = `"${candidate.tableSchema}"."${candidate.tableName}"`;
    const { choice } = await prompts(
      {
        type: "select",
        name: "choice",
        message: `Is the column "${candidate.droppedColumn}" in ${tableName} renamed to?`,
        choices: [
          ...targets.map((name) => ({ title: name, value: name })),
          { title: "No, it was deleted", value: "" },
        ],
      },
      { onCancel },
    );

    if (choice) {
      if (!renames[candidate.tableKey]) renames[candidate.tableKey] = {};
      renames[candidate.tableKey][candidate.droppedColumn] = choice;
      claimed.add(choice);
      claimedByTable.set(candidate.tableKey, claimed);
    }
  }

  return renames;
}

/** Fails with actionable flags when renames cannot be confirmed non-interactively. */
function failPendingRenames(
  tableCandidates: TableRenameCandidate[],
  columnCandidates: ColumnRenameCandidate[],
): never {
  const lines = ["Potential table/column renames need confirmation.", ""];

  for (const candidate of tableCandidates) {
    const table = `"${candidate.tableSchema}"."${candidate.tableName}"`;
    lines.push(`  table ${table} may be renamed to:`);
    for (const target of candidate.targets) {
      lines.push(`    --rename-table ${candidate.prevKey}=${target}`);
    }
  }

  for (const candidate of columnCandidates) {
    const table = `"${candidate.tableSchema}"."${candidate.tableName}"`;
    lines.push(
      `  column "${candidate.droppedColumn}" in ${table} may be renamed to:`,
    );
    for (const target of candidate.targets) {
      lines.push(
        `    --rename-column ${candidate.tableKey}.${candidate.droppedColumn}=${target}`,
      );
    }
  }

  lines.push(
    "",
    "Re-run with the matching rename flag, or pass --yes to treat them as drop + create.",
  );

  console.error(red(`Error: ${lines[0]}`));
  console.error(lines.slice(1).join("\n"));
  process.exit(1);
}

async function resolveRenames(
  prev: Snapshot,
  curr: Snapshot,
  options: GenerateOptions,
): Promise<{ renamedTables: RenamedTables; renamedColumns: RenamedColumns }> {
  const renamedTables = parseTableRenames(
    options.renameTable ?? [],
    prev,
    curr,
  );
  const renamedColumns = parseColumnRenames(
    options.renameColumn ?? [],
    prev,
    curr,
    renamedTables,
  );

  const tableCandidates = findTableRenameCandidates(prev, curr, renamedTables);
  const interactive =
    !options.yes && process.stdin.isTTY && process.env.CI !== "true";

  if (interactive) {
    await promptTableRenames(tableCandidates, curr, renamedTables);
    const columnCandidates = findColumnRenameCandidates(
      prev,
      curr,
      renamedTables,
      renamedColumns,
    );
    await promptColumnRenames(columnCandidates, renamedColumns);
    return { renamedTables, renamedColumns };
  }

  const columnCandidates = findColumnRenameCandidates(
    prev,
    curr,
    renamedTables,
    renamedColumns,
  );
  if (tableCandidates.length === 0 && columnCandidates.length === 0) {
    return { renamedTables, renamedColumns };
  }

  if (!options.yes) {
    failPendingRenames(tableCandidates, columnCandidates);
  }

  const count = tableCandidates.length + columnCandidates.length;
  console.log(
    yellow(
      `[SKIP] Treating ${count} potential rename${count === 1 ? "" : "s"} as drop + create.`,
    ),
  );

  return { renamedTables, renamedColumns };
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

/** Whether a name ends like a default one: `_key`, `_key1` and so on. */
function isDefaultLikeName(name: string, suffix: ConstraintSuffix): boolean {
  return new RegExp(`_${suffix}\\d*$`).test(name);
}

/**
 * Names the column-level constraints of `curr`. Existing ones keep their name
 * from `prev`, which can differ from the default after an old rename. When the
 * table or column is renamed now, default names follow and custom names stay.
 */
function assignConstraintNames(
  prev: Snapshot,
  curr: Snapshot,
  renamedTables: RenamedTables,
  renamedColumns: RenamedColumns,
): void {
  const prevKeys = Object.fromEntries(
    Object.entries(renamedTables).map(([from, to]) => [to, from]),
  );

  for (const [key, table] of Object.entries(curr.tables)) {
    const prevTable = prev.tables[prevKeys[key] ?? key];
    const prevConstraints =
      prevTable && renameTableColumns(prevTable, renamedColumns[key] ?? {});
    const prevUniques = Object.values(prevConstraints?.uniqueConstraints ?? {});
    const prevForeignKeys = Object.values(prevConstraints?.foreignKeys ?? {});

    const renamedTo = new Set(Object.values(renamedColumns[key] ?? {}));

    const uniques = Object.values(table.uniqueConstraints);
    const foreignKeys = Object.values(table.foreignKeys);
    table.uniqueConstraints = {};
    table.foreignKeys = {};
    // `schema.ts` can only name unique constraints of two or more columns
    for (const unique of uniques) {
      if (unique.columns.length > 1) {
        table.uniqueConstraints[unique.name] = unique;
      }
    }

    // Names from `prev` stay taken, so none can collide in `up.ts` or `down.ts`
    const taken = new Set([
      ...collectConstraintNames(prev, table.schema),
      ...collectConstraintNames(curr, table.schema),
    ]);
    const chooseName = (
      prevName: string | undefined,
      column: string,
      suffix: ConstraintSuffix,
    ): string => {
      const isRenamed = prevTable?.name !== table.name || renamedTo.has(column);
      if (prevName && !(isRenamed && isDefaultLikeName(prevName, suffix))) {
        return prevName;
      }
      // The constraint may keep its own name if that is the new default
      if (prevName) taken.delete(prevName);
      const name = chooseFreeName(taken, table.name, column, suffix);
      if (prevName) taken.add(prevName);
      taken.add(name);
      return name;
    };

    for (const unique of uniques) {
      if (unique.columns.length > 1) continue;
      const [column] = unique.columns;
      const prevUnique = prevUniques.find(
        ({ columns }) => columns.length === 1 && columns[0] === column,
      );
      const name = chooseName(prevUnique?.name, column, "key");
      table.uniqueConstraints[name] = { ...unique, name };
    }
    for (const foreignKey of foreignKeys) {
      const { column } = foreignKey;
      const prevForeignKey = prevForeignKeys.find((fk) => fk.column === column);
      const name = chooseName(prevForeignKey?.name, column, "fkey");
      table.foreignKeys[name] = { ...foreignKey, name };
    }
  }
}

/** Whether `generate` would find nothing to write for the current schema. */
export async function migrationsMatchSchema(
  migrationsDir: string,
  configPath: string,
  schemaPath: string,
  graph: MigrationGraph,
): Promise<boolean> {
  const migrationState = await replayActiveMigrations(migrationsDir, graph);
  const exports = await import(resolve(dirname(configPath), schemaPath));
  const currentState = snapshot(Object.values(exports));
  assignConstraintNames(migrationState, currentState, {}, {});
  return generateMigration(migrationState, currentState, "up") === null;
}

export async function generate(options: GenerateOptions) {
  const configPath = resolveConfigPath(options.config);
  const config = await loadConfig(configPath);

  const migrationsDir = resolve(
    dirname(configPath),
    config.out || DEFAULT_MIGRATIONS_DIR,
  );
  const schemaFile = resolve(
    configPath ? dirname(configPath) : process.cwd(),
    config.schema,
  );
  const exports = await import(schemaFile);
  const entities = Object.values(exports);
  let ssCurrent: Snapshot;
  try {
    ssCurrent = snapshot(entities);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  if (options.check) {
    let checkGraph: MigrationGraph;
    if (existsSync(migrationsDir)) {
      try {
        checkGraph = loadMigrationGraph(migrationsDir);
      } catch (error) {
        fail(error instanceof Error ? error.message : String(error));
      }
    } else {
      checkGraph = createEmptyMigrationGraph();
    }
    const matches = await migrationsMatchSchema(
      migrationsDir,
      configPath,
      config.schema,
      checkGraph,
    );
    if (!matches) {
      fail(
        "Migrations do not match the current schema. Run durcno generate to create a migration.",
      );
    }
    console.log(green("[OK] Migrations match the current schema."));
    process.exit(0);
  }
  if (!existsSync(migrationsDir)) {
    mkdirSync(migrationsDir, { recursive: true });
  }

  let graph: ReturnType<typeof loadMigrationGraph>;
  try {
    graph = loadMigrationGraph(migrationsDir);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
  // Apply active migrations (squashed originals are skipped) to build the previous snapshot
  const ssPrevious = await replayActiveMigrations(migrationsDir, graph);

  ensureNoEntityCollisions(exports);
  const ssCurrentVerify = snapshot(entities);
  if (JSON.stringify(ssCurrent) !== JSON.stringify(ssCurrentVerify)) {
    console.error(
      red(
        "Error: Schema snapshots are inconsistent. Two consecutive snapshots produced different results.",
      ),
    );
    process.exit(1);
  }

  const { renamedTables, renamedColumns } = await resolveRenames(
    ssPrevious,
    ssCurrent,
    options,
  );

  assignConstraintNames(ssPrevious, ssCurrent, renamedTables, renamedColumns);

  // Read migration option defaults from the connector class (if any)
  const connectorMigrationOpts = getConnectorMigrationOptions(config);

  const migrationUpTs = generateMigration(
    ssPrevious,
    ssCurrent,
    "up",
    renamedTables,
    renamedColumns,
    connectorMigrationOpts,
  );

  // Build reverse rename mappings for the down migration
  const reverseRenamedTables: RenamedTables = {};
  for (const [oldKey, newKey] of Object.entries(renamedTables)) {
    reverseRenamedTables[newKey] = oldKey;
  }

  const reverseRenamedColumns: RenamedColumns = {};
  for (const [tableKey, colMap] of Object.entries(renamedColumns)) {
    // Find the prev table key for this curr table key
    const prevKey =
      Object.entries(renamedTables).find(([, v]) => v === tableKey)?.[0] ??
      tableKey;
    reverseRenamedColumns[prevKey] = {};
    for (const [oldCol, newCol] of Object.entries(colMap)) {
      reverseRenamedColumns[prevKey][newCol] = oldCol;
    }
  }

  const migrationDnTs = generateMigration(
    ssCurrent,
    ssPrevious,
    "down",
    reverseRenamedTables,
    reverseRenamedColumns,
    connectorMigrationOpts,
  );

  if (migrationUpTs === null) {
    console.log(yellow("No changes detected. Skipping migration creation."));
    process.exit(0);
  }

  const migrationName: string = nextMigrationName(migrationsDir);
  const migrationDir = resolve(migrationsDir, migrationName);
  mkdirSync(migrationDir, { recursive: true });

  writeFileSync(resolve(migrationDir, "up.ts"), migrationUpTs);
  writeFileSync(
    resolve(migrationDir, "down.ts"),
    migrationDnTs ?? generateNoOpMigration(connectorMigrationOpts),
  );

  const migrationsRelativePath = relative(process.cwd(), migrationsDir);
  console.log(
    `${bgGreen.white.bold("[CREATED]")} ${cyan(migrationName)} at ${cyan(`${migrationsRelativePath}/`)}`,
  );

  const recreatedColumns = findRecreatedColumns(
    ssPrevious.tables,
    ssCurrent.tables,
    renamedTables,
    renamedColumns,
  );
  for (const { table, column, losesValues } of recreatedColumns) {
    if (!losesValues) continue;
    console.warn(
      yellow(
        `Warning: The migration drops ${table}.${column} and adds it again. Its current values will be lost.`,
      ),
    );
  }
}

interface GenerateState {
  usesCol: boolean;
  usesSql: boolean;
  /** Keys of the tables that new foreign keys can already point to. */
  readyTables: Set<string>;
  foreignKeys: ForeignKeyStatements;
  /** Foreign keys that go away with their column, under their old names. */
  droppedWithColumn: {
    table: SnapshotTable;
    foreignKey: SnapshotTableForeignKey;
  }[];
}

/** Collects foreign key changes, which run before and after all others. */
class ForeignKeyStatements {
  readonly #drops = new Map<string, string[]>();
  readonly #adds = new Map<string, string[]>();

  /** Drops a foreign key before any other change, so it needs its old names. */
  drop(table: SnapshotTable, { name, column }: SnapshotTableForeignKey): void {
    this.#push(
      this.#drops,
      table,
      `.dropForeignKey(${jsString(name)}, ${jsString(column)})`,
    );
  }

  /** Adds a foreign key after all tables are created and changed. */
  add(
    table: SnapshotTable,
    foreignKey: SnapshotTableForeignKey,
    state: GenerateState,
  ): void {
    const { name, column, references } = foreignKey;
    this.#push(
      this.#adds,
      table,
      `.addForeignKey(${jsString(name)}, ${jsString(column)}, ${genColumnReference(references, state)})`,
    );
  }

  get drops(): string[] {
    return [...this.#drops].map(([table, actions]) =>
      [table, ...actions].join("\n"),
    );
  }

  get adds(): string[] {
    return [...this.#adds].map(([table, actions]) =>
      [table, ...actions].join("\n"),
    );
  }

  #push(
    statements: Map<string, string[]>,
    table: SnapshotTable,
    action: string,
  ): void {
    const key = `ddl.alterTable(${jsString(table.schema)}, ${jsString(table.name)})`;
    const actions = statements.get(key);
    if (actions) actions.push(action);
    else statements.set(key, [action]);
  }
}

/** The `"schema.name"` key of the table that a foreign key points to. */
function referencedTable({ references }: SnapshotTableForeignKey): string {
  return `${references.schema}.${references.table}`;
}

/** Serializes a string as a double-quoted JavaScript literal for generated code. */
function jsString(value: string): string {
  return JSON.stringify(value);
}

/**
 * Serializes SQL as a template literal, which keeps embedded quotes readable.
 * `\r` is escaped because template literals normalize raw CRLF to LF.
 */
function jsTemplate(value: string): string {
  const escaped = value.replace(/\\|`|\$(?=\{)/g, "\\$&").replace(/\r/g, "\\r");
  return `\`${escaped}\``;
}

/** Generates a `col(...)` call for a foreign-key target. */
function genColumnReference(
  ref: SnapshotColumnRef,
  state: GenerateState,
): string {
  state.usesCol = true;
  const target = `col(${jsString(ref.schema)}, ${jsString(ref.table)}, ${jsString(ref.column)})`;
  return ref.onDelete
    ? `${target}.onDelete(${jsString(ref.onDelete)})`
    : target;
}

/** Generates the code for one index key. */
function genIndexColumn(
  column: SnapshotTableIndexColumn,
  state: GenerateState,
): string {
  if ("expression" in column) {
    state.usesSql = true;
    return `sql.raw(${jsString(column.expression)})`;
  }
  return column.opclass
    ? `[${jsString(column.name)}, ${jsString(column.opclass)}]`
    : jsString(column.name);
}

/** Generates a `ddl.createIndex(...)` statement for a snapshot index. */
function genCreateIndexStatement(
  schema: string,
  table: string,
  index: SnapshotTableIndex,
  state: GenerateState,
): string {
  const columns = index.columns
    .map((column) => genIndexColumn(column, state))
    .join(", ");
  let statement = `ddl.createIndex(${jsString(index.name)}).on(${jsString(schema)}, ${jsString(table)}, [${columns}]).using(${jsString(index.type)})`;
  if (index.unique) statement += ".unique()";
  if (index.where) statement += `.where(${jsString(index.where)})`;
  return statement;
}

/**
 * Generates TypeScript migration file exporting DDL statement objects.
 */
export function generateMigration(
  prev: Snapshot,
  curr: Snapshot,
  direction: "up" | "down",
  renamedTables: RenamedTables = {},
  renamedColumns: RenamedColumns = {},
  defaultOptions?: MigrationOptions,
): string | null {
  const statements: string[] = [];
  const foreignKeys = new ForeignKeyStatements();
  const state: GenerateState = {
    usesCol: false,
    usesSql: false,
    readyTables: new Set(),
    foreignKeys,
    droppedWithColumn: [],
  };

  // Renamed tables should not be dropped or created
  const renamedFromKeys = new Set(Object.keys(renamedTables));
  const prevKeys = Object.fromEntries(
    Object.entries(renamedTables).map(([from, to]) => [to, from]),
  );

  const prevSchemas = new Set(
    Object.keys(prev.tables).map((tableName) => tableName.split(".")[0]),
  );
  const currSchemas = new Set(
    Object.keys(curr.tables).map((tableName) => tableName.split(".")[0]),
  );

  // Create new schemas
  for (const currSchema of currSchemas.values()) {
    if (
      !prevSchemas.has(currSchema) &&
      currSchema !== POSTGRES_DEFAULT_SCHEMA
    ) {
      statements.push(`ddl.createSchema(${jsString(currSchema)})`);
    }
  }

  // Rename tables
  for (const [oldKey, newKey] of Object.entries(renamedTables)) {
    const oldTable = prev.tables[oldKey];
    const newTable = curr.tables[newKey];
    if (oldTable && newTable) {
      statements.push(
        `ddl.renameTable(${jsString(oldTable.schema)}, ${jsString(oldTable.name)}, ${jsString(newTable.name)})`,
      );
    }
  }

  // Drop tables (excluding renamed ones)
  const droppedTables = Object.keys(
    orderTables(prev.tables, "depsLast"),
  ).filter((name) => !(name in curr.tables) && !renamedFromKeys.has(name));
  for (const [index, tableName] of droppedTables.entries()) {
    const table = prev.tables[tableName];
    // In a cycle, a table that is dropped earlier is still referenced
    const earlier = droppedTables.slice(0, index);
    for (const foreignKey of Object.values(table.foreignKeys)) {
      if (earlier.includes(referencedTable(foreignKey))) {
        foreignKeys.drop(table, foreignKey);
      }
    }
    statements.push(
      `ddl.dropTable(${jsString(table.schema)}, ${jsString(table.name)})`,
    );
  }

  // Drop enums
  for (const enumName in prev.enums) {
    if (!(enumName in curr.enums)) {
      const enm = prev.enums[enumName];
      statements.push(
        `ddl.dropType(${jsString(enm.schema)}, ${jsString(enm.name)})`,
      );
    }
  }

  // Create/modify enums
  for (const enumName in curr.enums) {
    if (!prev.enums[enumName]) {
      // New enum
      const enm = curr.enums[enumName];
      const values = enm.values.map(jsString).join(", ");
      statements.push(
        `ddl.createType(${jsString(enm.schema)}, ${jsString(enm.name)}, { asEnum: [${values}] })`,
      );
    } else {
      // Check for added values
      const prevValues = prev.enums[enumName].values;
      const currValues = curr.enums[enumName].values;

      if (direction === "up") {
        // Check for removed values (FAIL)
        const removedValues = prevValues.filter((v) => !currValues.includes(v));
        if (removedValues.length > 0) {
          console.error(
            red(
              `Error: Enum "${enumName}" has removed values: ${removedValues.join(", ")}`,
            ),
          );
          console.error(
            yellow("Help: PostgreSQL does not support removing enum values."),
          );
          process.exit(1);
        }

        // Check for reordered values (FAIL)
        const commonValues = prevValues.filter((v) => currValues.includes(v));
        const currCommonIndices = commonValues.map((v) =>
          currValues.indexOf(v),
        );
        for (let i = 1; i < currCommonIndices.length; i++) {
          if (currCommonIndices[i] < currCommonIndices[i - 1]) {
            console.error(
              red(
                `Error: Enum "${enumName}" has reordered values. Original: [${prevValues.join(", ")}], New: [${currValues.join(", ")}]`,
              ),
            );
            process.exit(1);
          }
        }
      }

      const addedValues = currValues.filter((v) => !prevValues.includes(v));
      const removedValuesCount = prevValues.filter(
        (v) => !currValues.includes(v),
      ).length;

      if (addedValues.length > 0 || removedValuesCount > 0) {
        if (direction === "up" && addedValues.length > 0) {
          const enm = curr.enums[enumName];
          for (const addedValue of addedValues) {
            const addedIndex = currValues.indexOf(addedValue);
            let afterValue: string | null = null;
            for (let i = addedIndex - 1; i >= 0; i--) {
              if (prevValues.includes(currValues[i])) {
                afterValue = currValues[i];
                break;
              }
            }
            let beforeValue: string | null = null;
            for (let i = addedIndex + 1; i < currValues.length; i++) {
              if (prevValues.includes(currValues[i])) {
                beforeValue = currValues[i];
                break;
              }
            }

            if (afterValue !== null) {
              statements.push(
                `ddl.alterType(${jsString(enm.schema)}, ${jsString(enm.name)}).addValue(${jsString(addedValue)}, { after: ${jsString(afterValue)} })`,
              );
            } else if (beforeValue !== null) {
              statements.push(
                `ddl.alterType(${jsString(enm.schema)}, ${jsString(enm.name)}).addValue(${jsString(addedValue)}, { before: ${jsString(beforeValue)} })`,
              );
            } else {
              statements.push(
                `ddl.alterType(${jsString(enm.schema)}, ${jsString(enm.name)}).addValue(${jsString(addedValue)})`,
              );
            }
          }
        }
      }
    }
  }

  // Drop sequences
  for (const seqName in prev.sequences) {
    if (!(seqName in curr.sequences)) {
      const seq = prev.sequences[seqName];
      statements.push(
        `ddl.dropSequence(${jsString(seq.schema)}, ${jsString(seq.name)})`,
      );
    }
  }

  // Create/modify sequences
  for (const seqName in curr.sequences) {
    const seq = curr.sequences[seqName];
    const prevSeq = prev.sequences[seqName];
    if (!prevSeq) {
      statements.push(genSequenceStatement("createSequence", seq));
    } else if (!sequencesEqual(prevSeq, seq)) {
      statements.push(genSequenceStatement("alterSequence", seq));
    }
  }

  // Create/modify tables
  const prevTables = renameReferences(
    prev.tables,
    renamedTables,
    renamedColumns,
    curr.tables,
  );
  const recreatedColumns = findRecreatedColumns(
    prevTables,
    curr.tables,
    renamedTables,
    renamedColumns,
  );
  dropReferencesTo(
    recreatedColumns,
    prevTables,
    curr.tables,
    renamedTables,
    foreignKeys,
  );
  // Tables whose changes a foreign key could block
  const changedTables = new Set(droppedTables);
  const recreatedIn = (tableName: string) =>
    new Set(
      recreatedColumns
        .filter(({ table }) => table === tableName)
        .map(({ column }) => column),
    );
  for (const tableName of Object.keys(orderTables(curr.tables, "depsFirst"))) {
    const currTable = curr.tables[tableName];

    const prevTable = prevTables[prevKeys[tableName] ?? tableName];

    if (!prevTable) {
      // Create new table, which can reference itself
      state.readyTables.add(tableName);
      const tableBuilder: string[] = [
        `ddl.createTable(${jsString(currTable.schema)}, ${jsString(currTable.name)})`,
      ];
      for (const [colName, col] of Object.entries(currTable.columns)) {
        tableBuilder.push(
          `.column(${jsString(colName)}, ${jsTemplate(col.type)}, ${genDdlColumnOptions(currTable, colName, state)})`,
        );
      }
      for (const chk of Object.values(currTable.checkConstraints)) {
        tableBuilder.push(
          `.check(${jsString(chk.name)}, ${jsTemplate(chk.sql)})`,
        );
      }
      for (const uc of Object.values(currTable.uniqueConstraints)) {
        const column = columnConstraints(currTable, uc.columns[0]);
        if (column.unique === uc) continue;
        const cols = uc.columns.map(jsString).join(", ");
        tableBuilder.push(`.uniqueConstraint(${jsString(uc.name)}, [${cols}])`);
      }
      if (currTable.primaryKeyConstraint) {
        const pk = currTable.primaryKeyConstraint;
        const cols = pk.columns.map(jsString).join(", ");
        tableBuilder.push(
          `.primaryKeyConstraint(${jsString(pk.name)}, [${cols}])`,
        );
      }
      statements.push(tableBuilder.join("\n"));

      for (const foreignKey of Object.values(currTable.foreignKeys)) {
        if (!isInlineForeignKey(currTable, foreignKey, state)) {
          foreignKeys.add(currTable, foreignKey, state);
        }
      }

      // Create indexes
      for (const idx of Object.values(currTable.indexes)) {
        statements.push(
          genCreateIndexStatement(currTable.schema, currTable.name, idx, state),
        );
      }
      continue;
    }

    // Existing table: generate ALTER statements
    const statementCount = statements.length;
    generateAlterTableStmts(
      prevTable,
      currTable,
      statements,
      renamedColumns[tableName] ?? {},
      recreatedIn(tableName),
      state,
    );
    if (statements.length > statementCount) changedTables.add(tableName);
    state.readyTables.add(tableName);
  }

  // PostgreSQL drops a foreign key with its column, but that can be too late
  for (const { table, foreignKey } of state.droppedWithColumn) {
    if (changedTables.has(referencedTable(foreignKey))) {
      foreignKeys.drop(table, foreignKey);
    }
  }
  statements.unshift(...foreignKeys.drops);
  statements.push(...foreignKeys.adds);

  // Drop schemas
  for (const prevSchema of prevSchemas.values()) {
    if (
      !currSchemas.has(prevSchema) &&
      prevSchema !== POSTGRES_DEFAULT_SCHEMA
    ) {
      statements.push(`ddl.dropSchema(${jsString(prevSchema)})`);
    }
  }

  if (statements.length === 0) return null;

  const colImport = state.usesCol ? "col, " : "";
  const sqlImport = state.usesSql ? ", sql" : "";

  // TypeScript migration file content
  return `import { ${colImport}type DDLStatement, ddl, type MigrationOptions${sqlImport} } from "durcno/migration";

export const options: MigrationOptions = ${stringifyMigrationOpts(defaultOptions ?? {})};

export const statements: DDLStatement[] = [
  ${statements.join(",\n  ")},
];
`;
}

/** Generates a no-op migration file with an empty statements array. */
function generateNoOpMigration(defaultOptions?: MigrationOptions): string {
  return `import { type DDLStatement, ddl, type MigrationOptions } from "durcno/migration";

export const options: MigrationOptions = ${stringifyMigrationOpts(defaultOptions ?? {})};

export const statements: DDLStatement[] = [];
`;
}

/**
 * Serializes a {@link MigrationOptions} object into a TypeScript object literal
 * string suitable for embedding in a typescript migration file.
 */
function stringifyMigrationOpts(opts: MigrationOptions): string {
  const options = { ...opts };
  if (options.transaction === undefined) options.transaction = true;

  const lines: string[] = [];
  for (const [key, value] of Object.entries(options)) {
    if (value === undefined) continue;
    lines.push(`  ${key}: ${JSON.stringify(value)},`);
  }

  return `{\n${lines.join("\n")}\n}`;
}

/** Serializes a sequence into a `ddl` call. */
function genSequenceStatement(
  method: "createSequence" | "alterSequence",
  seq: SnapshotSequence,
): string {
  const opts: string[] = [];
  if (seq.startWith !== undefined) opts.push(`startWith: ${seq.startWith}`);
  if (seq.increment !== undefined) opts.push(`increment: ${seq.increment}`);
  if (seq.minValue !== undefined) opts.push(`minValue: ${seq.minValue}`);
  if (seq.maxValue !== undefined) opts.push(`maxValue: ${seq.maxValue}`);
  if (seq.cycle) opts.push("cycle: true");
  if (seq.cache !== undefined) opts.push(`cache: ${seq.cache}`);

  const args = [jsString(seq.schema), jsString(seq.name)];
  if (opts.length > 0) args.push(`{ ${opts.join(", ")} }`);
  return `ddl.${method}(${args.join(", ")})`;
}

/** Compares sequence options; one left out equals its PostgreSQL default. */
function sequencesEqual(a: SnapshotSequence, b: SnapshotSequence): boolean {
  return (
    a.startWith === b.startWith &&
    a.minValue === b.minValue &&
    a.maxValue === b.maxValue &&
    (a.increment ?? 1) === (b.increment ?? 1) &&
    (a.cache ?? 1) === (b.cache ?? 1) &&
    (a.cycle ?? false) === (b.cycle ?? false)
  );
}

/**
 * Returns a table as it is after its columns are renamed. PostgreSQL updates
 * everything that uses them on `RENAME COLUMN`.
 */
function renameTableColumns(
  table: SnapshotTable,
  /** Mapping of old to new column names. */
  renames: Record<string, string>,
): SnapshotTable {
  const renamed = (name: string) =>
    Object.hasOwn(renames, name) ? renames[name] : name;
  const renameKey = <T extends { columns: string[] }>(constraint: T): T => ({
    ...constraint,
    columns: constraint.columns.map(renamed),
  });
  const mapValues = <T>(record: Record<string, T>, map: (value: T) => T) =>
    Object.fromEntries(
      Object.entries(record).map(([name, value]) => [name, map(value)]),
    );

  return {
    schema: table.schema,
    name: table.name,
    columns: Object.fromEntries(
      Object.entries(table.columns).map(([name, column]) => {
        const expression = generatedExpression(column);
        return [
          renamed(name),
          expression === undefined
            ? column
            : { ...column, as: renameSqlColumns(expression, renames) },
        ];
      }),
    ),
    checkConstraints: mapValues(table.checkConstraints, (check) => ({
      ...check,
      sql: renameSqlColumns(check.sql, renames),
    })),
    uniqueConstraints: mapValues(table.uniqueConstraints, renameKey),
    foreignKeys: mapValues(table.foreignKeys, (foreignKey) => ({
      ...foreignKey,
      column: renamed(foreignKey.column),
    })),
    primaryKeyConstraint:
      table.primaryKeyConstraint && renameKey(table.primaryKeyConstraint),
    indexes: mapValues(table.indexes, (index) => ({
      ...index,
      where: index.where && renameSqlColumns(index.where, renames),
      columns: index.columns.map((column) =>
        "expression" in column
          ? {
              ...column,
              expression: renameSqlColumns(column.expression, renames),
            }
          : { ...column, name: renamed(column.name) },
      ),
    })),
  };
}

/**
 * Returns the tables with foreign keys that point to the new names of renamed
 * tables and columns. PostgreSQL updates them on `RENAME`.
 */
function renameReferences(
  tables: Snapshot["tables"],
  renamedTables: RenamedTables,
  renamedColumns: RenamedColumns,
  /** The tables after the renames. */
  currTables: Snapshot["tables"],
): Snapshot["tables"] {
  const renameReference = (ref: SnapshotColumnRef): SnapshotColumnRef => {
    const key = `${ref.schema}.${ref.table}`;
    const newKey = renamedTables[key] ?? key;
    const columns = renamedColumns[newKey] ?? {};
    return {
      ...ref,
      table: currTables[newKey]?.name ?? ref.table,
      column: Object.hasOwn(columns, ref.column)
        ? (columns[ref.column] as SnapshotColumnRef["column"])
        : ref.column,
    };
  };

  return Object.fromEntries(
    Object.entries(tables).map(([key, table]) => [
      key,
      {
        ...table,
        foreignKeys: Object.fromEntries(
          Object.entries(table.foreignKeys).map(([name, foreignKey]) => [
            name,
            {
              ...foreignKey,
              references: renameReference(foreignKey.references),
            },
          ]),
        ),
      },
    ]),
  );
}

/** The expression of a generated column. Identity columns have none. */
function generatedExpression(column: SnapshotColumn): string | undefined {
  if (!column.generated || !column.as) return undefined;
  return /^\s*identity\b/i.test(column.as) ? undefined : column.as;
}

/**
 * Whether PostgreSQL can turn a generated column into a plain one in place.
 * Virtual columns, the default from version 18, store no values to keep.
 */
function canDropExpression(expression: string): boolean {
  return /\bstored\s*$/i.test(expression);
}

interface RecreatedColumn {
  /** The `"schema.name"` key of the table, after renames. */
  table: string;
  /** The column name, after renames. */
  column: string;
  /** Whether the column holds values that the new one cannot compute. */
  losesValues: boolean;
}

/**
 * Finds the generated columns that must be dropped and added again to change
 * them. PostgreSQL can only set a new expression in place from version 17.
 */
function findRecreatedColumns(
  prevTables: Snapshot["tables"],
  currTables: Snapshot["tables"],
  renamedTables: RenamedTables,
  renamedColumns: RenamedColumns,
): RecreatedColumn[] {
  const prevKeys = Object.fromEntries(
    Object.entries(renamedTables).map(([from, to]) => [to, from]),
  );

  return Object.entries(currTables).flatMap(([table, { columns }]) => {
    const prevTable = prevTables[prevKeys[table] ?? table];
    if (!prevTable) return [];
    const prevColumns = renameTableColumns(
      prevTable,
      renamedColumns[table] ?? {},
    ).columns;
    const retyped = new Set(
      Object.keys(columns).filter(
        (name) =>
          name in prevColumns && prevColumns[name].type !== columns[name].type,
      ),
    );

    return Object.keys(columns).flatMap((column) => {
      const prevColumn = prevColumns[column];
      const currColumn = columns[column];
      if (!prevColumn) return [];
      const prevExpression = generatedExpression(prevColumn);
      const currExpression = generatedExpression(currColumn);

      let isRecreated: boolean;
      if (currExpression === undefined) {
        isRecreated =
          prevExpression !== undefined &&
          !currColumn.as &&
          !canDropExpression(prevExpression);
      } else if (prevExpression === undefined) {
        // Identity changes are not supported, and must not replace a key
        isRecreated = !prevColumn.as;
      } else {
        // PostgreSQL converts the stored values to a new type instead of
        // computing them again, and cannot change the type of a column it uses
        isRecreated =
          !sqlEqual(prevExpression, currExpression) ||
          retyped.has(column) ||
          mayUseColumn(currExpression, retyped);
      }
      const losesValues =
        prevExpression === undefined || currExpression === undefined;
      return isRecreated ? [{ table, column, losesValues }] : [];
    });
  });
}

/**
 * Drops the foreign keys that point to re-created columns, which would block
 * the drop. Removes them from `prevTables`, so that they are added back.
 */
function dropReferencesTo(
  recreatedColumns: RecreatedColumn[],
  prevTables: Snapshot["tables"],
  currTables: Snapshot["tables"],
  renamedTables: RenamedTables,
  foreignKeys: ForeignKeyStatements,
): void {
  for (const [prevKey, prevTable] of Object.entries(prevTables)) {
    // A dropped table is already gone
    if (!((renamedTables[prevKey] ?? prevKey) in currTables)) continue;
    const dropped = Object.values(prevTable.foreignKeys).filter((foreignKey) =>
      recreatedColumns.some(
        ({ table, column }) =>
          table === referencedTable(foreignKey) &&
          column === foreignKey.references.column,
      ),
    );
    for (const foreignKey of dropped) {
      foreignKeys.drop(prevTable, foreignKey);
      delete prevTable.foreignKeys[foreignKey.name];
    }
  }
}

/**
 * Pairs constraints or indexes that differ only in their name, as a mapping of
 * old to new names. Expects columns to be compared under their new names.
 */
function findNameChanges<T>(
  prev: Record<string, T>,
  curr: Record<string, T>,
  /** Compares everything but the name. */
  isEqual: (a: T, b: T) => boolean,
): Map<string, string> {
  const renames = new Map<string, string>();
  const added = Object.keys(curr).filter((name) => !(name in prev));
  for (const name in prev) {
    if (name in curr) continue;
    const index = added.findIndex((newName) =>
      isEqual(prev[name], curr[newName]),
    );
    if (index !== -1) renames.set(name, added.splice(index, 1)[0]);
  }
  return renames;
}

/**
 * Generates the statements that turn one version of a table into another:
 * column, constraint, and index changes.
 */
function generateAlterTableStmts(
  prevTable: SnapshotTable,
  currTable: SnapshotTable,
  statements: string[],
  columnRenames: Record<string, string>,
  /** Columns to drop and add again, under their new names. */
  recreatedColumns: Set<string>,
  state: GenerateState,
): void {
  // Kept apart so they run before column drops, which remove constraints too
  const droppedConstraints: string[] = [];
  const renames = Object.entries(columnRenames).map(
    ([oldCol, newCol]) =>
      `.renameColumn(${jsString(oldCol)}, ${jsString(newCol)})`,
  );

  // Compare everything as the column renames leave it
  const prevRenamed = renameTableColumns(prevTable, columnRenames);

  const isRecreated = (name: string) => recreatedColumns.has(name);
  // PostgreSQL drops constraints and indexes together with their column
  const isDroppedColumn = (name: string) =>
    !(name in currTable.columns) || isRecreated(name);
  const isAddedColumn = (name: string) =>
    !(name in prevRenamed.columns) || isRecreated(name);
  const usesRecreated = (sql: string) => mayUseColumn(sql, recreatedColumns);

  const alterStatements = genColumnChanges(
    prevRenamed,
    currTable,
    isDroppedColumn,
    isAddedColumn,
    state,
  );

  // Constraints that `.addColumn()` already creates
  const addedWithColumn = new Set<string>();
  for (const colName of Object.keys(currTable.columns).filter(isAddedColumn)) {
    const { unique, foreignKey } = columnConstraints(currTable, colName);
    if (unique) addedWithColumn.add(unique.name);
    if (foreignKey && isInlineForeignKey(currTable, foreignKey, state)) {
      addedWithColumn.add(foreignKey.name);
    }
  }

  const prevChecks = prevRenamed.checkConstraints;
  const currChecks = currTable.checkConstraints;
  const prevUniques = prevRenamed.uniqueConstraints;
  const currUniques = currTable.uniqueConstraints;
  const prevForeignKeys = prevRenamed.foreignKeys;
  const currForeignKeys = currTable.foreignKeys;

  // Constraints that only got another name
  const constraintRenames = new Map([
    ...findNameChanges(
      prevChecks,
      currChecks,
      (a, b) => sqlEqual(a.sql, b.sql) && !usesRecreated(a.sql),
    ),
    ...findNameChanges(
      prevUniques,
      currUniques,
      (a, b) =>
        a.columns.join(",") === b.columns.join(",") &&
        !a.columns.some(isRecreated),
    ),
    ...findNameChanges(
      prevForeignKeys,
      currForeignKeys,
      (a, b) =>
        a.column === b.column &&
        !isRecreated(a.column) &&
        JSON.stringify(a.references) === JSON.stringify(b.references),
    ),
  ]);
  const renamedConstraints = new Set(constraintRenames.values());
  for (const [oldName, newName] of constraintRenames) {
    renames.push(
      `.renameConstraint(${jsString(oldName)}, ${jsString(newName)})`,
    );
  }

  // Check constraints
  const checkUnchanged = (name: string) =>
    sqlEqual(prevChecks[name]?.sql, currChecks[name]?.sql) &&
    !usesRecreated(currChecks[name].sql);

  for (const name in prevChecks) {
    if (checkUnchanged(name) || constraintRenames.has(name)) continue;
    droppedConstraints.push(`.dropConstraint(${jsString(name)})`);
  }
  for (const name in currChecks) {
    if (checkUnchanged(name) || renamedConstraints.has(name)) continue;
    alterStatements.push(
      `.addCheck(${jsString(name)}, ${jsTemplate(currChecks[name].sql)})`,
    );
  }

  // Unique constraints
  const uniqueUnchanged = (name: string) =>
    prevUniques[name]?.columns.join(",") ===
      currUniques[name]?.columns.join(",") &&
    !currUniques[name].columns.some(isRecreated);

  for (const name in prevUniques) {
    if (uniqueUnchanged(name) || constraintRenames.has(name)) continue;
    if (prevUniques[name].columns.every(isDroppedColumn)) continue;
    droppedConstraints.push(`.dropConstraint(${jsString(name)})`);
  }
  for (const name in currUniques) {
    if (uniqueUnchanged(name) || addedWithColumn.has(name)) continue;
    if (renamedConstraints.has(name)) continue;
    const { columns } = currUniques[name];
    alterStatements.push(
      columnConstraints(currTable, columns[0]).unique?.name === name
        ? `.addUnique(${jsString(columns[0])})`
        : `.addUniqueConstraint(${jsString(name)}, [${columns.map(jsString).join(", ")}])`,
    );
  }

  // Foreign keys
  const foreignKeyUnchanged = (name: string) =>
    JSON.stringify(prevForeignKeys[name]) ===
      JSON.stringify(currForeignKeys[name]) &&
    !isRecreated(currForeignKeys[name].column);

  for (const name in prevForeignKeys) {
    if (foreignKeyUnchanged(name) || constraintRenames.has(name)) continue;
    const foreignKey = prevTable.foreignKeys[name];
    if (isDroppedColumn(prevForeignKeys[name].column)) {
      state.droppedWithColumn.push({ table: prevTable, foreignKey });
    } else {
      state.foreignKeys.drop(prevTable, foreignKey);
    }
  }
  for (const name in currForeignKeys) {
    if (foreignKeyUnchanged(name) || addedWithColumn.has(name)) continue;
    if (renamedConstraints.has(name)) continue;
    state.foreignKeys.add(currTable, currForeignKeys[name], state);
  }

  // Handle primary key constraint changes
  const prevPk = prevRenamed.primaryKeyConstraint;
  const currPk = currTable.primaryKeyConstraint;

  if (prevPk && !currPk) {
    droppedConstraints.push(`.dropConstraint(${jsString(prevPk.name)})`);
  } else if (!prevPk && currPk) {
    const cols = currPk.columns.map(jsString).join(", ");
    alterStatements.push(
      `.addPrimaryKeyConstraint(${jsString(currPk.name)}, [${cols}])`,
    );
  } else if (prevPk && currPk) {
    const prevCols = prevPk.columns.join(",");
    const currCols = currPk.columns.join(",");
    if (
      prevPk.name !== currPk.name ||
      prevCols !== currCols ||
      currPk.columns.some(isRecreated)
    ) {
      droppedConstraints.push(`.dropConstraint(${jsString(prevPk.name)})`);
      const cols = currPk.columns.map(jsString).join(", ");
      alterStatements.push(
        `.addPrimaryKeyConstraint(${jsString(currPk.name)}, [${cols}])`,
      );
    }
  }

  const prevIndexes = prevRenamed.indexes;
  const currIndexes = currTable.indexes;
  const indexUsesRecreated = ({ columns, where }: SnapshotTableIndex) =>
    (where !== undefined && usesRecreated(where)) ||
    columns.some((column) =>
      "expression" in column
        ? usesRecreated(column.expression)
        : isRecreated(column.name),
    );
  const indexRenames = findNameChanges(
    prevIndexes,
    currIndexes,
    (a, b) => indexesEqual(a, b) && !indexUsesRecreated(a),
  );
  const renamedIndexes = new Set(indexRenames.values());
  const indexUnchanged = (name: string) =>
    name in prevIndexes &&
    name in currIndexes &&
    indexesEqual(prevIndexes[name], currIndexes[name]) &&
    !indexUsesRecreated(currIndexes[name]);

  // Drop removed or changed indexes (must happen before columns are dropped)
  for (const name in prevIndexes) {
    if (indexUnchanged(name) || indexRenames.has(name)) continue;
    statements.push(`ddl.dropIndex(${jsString(name)})`);
  }

  alterStatements.unshift(...droppedConstraints, ...renames);
  if (alterStatements.length > 0) {
    statements.push(
      `ddl.alterTable(${jsString(currTable.schema)}, ${jsString(currTable.name)})\n${alterStatements.join("\n")}`,
    );
  }

  for (const [oldName, newName] of indexRenames) {
    statements.push(
      `ddl.renameIndex(${jsString(currTable.schema)}, ${jsString(oldName)}, ${jsString(newName)})`,
    );
  }

  // Create new or changed indexes (must happen after columns are added)
  for (const name in currIndexes) {
    if (indexUnchanged(name) || renamedIndexes.has(name)) continue;
    statements.push(
      genCreateIndexStatement(
        currTable.schema,
        currTable.name,
        currIndexes[name],
        state,
      ),
    );
  }
}

/**
 * Generates the column drops, additions, and alterations of a table.
 *
 * A generated column blocks dropping or retyping the columns it uses, and needs
 * new ones to exist. It is therefore dropped first and added last.
 */
function genColumnChanges(
  prevTable: SnapshotTable,
  currTable: SnapshotTable,
  isDropped: (name: string) => boolean,
  isAdded: (name: string) => boolean,
  state: GenerateState,
): string[] {
  const isPrevGenerated = (name: string) =>
    generatedExpression(prevTable.columns[name]) !== undefined;
  const isCurrGenerated = (name: string) =>
    generatedExpression(currTable.columns[name]) !== undefined;
  const genAddColumn = (name: string) =>
    `.addColumn(${jsString(name)}, ${jsTemplate(currTable.columns[name].type)}, ${genDdlColumnOptions(currTable, name, state)})`;

  const kept = Object.keys(currTable.columns).filter((name) => !isAdded(name));
  const dropped = Object.keys(prevTable.columns).filter(isDropped);

  const changes = [
    // Identity columns are not changed
    ...kept
      .filter((name) => isPrevGenerated(name) && !currTable.columns[name].as)
      .map((name) => `.dropExpression(${jsString(name)})`),
    ...[
      ...dropped.filter(isPrevGenerated),
      ...dropped.filter((name) => !isPrevGenerated(name)),
    ].map((name) => `.dropColumn(${jsString(name)})`),
  ];
  for (const name in currTable.columns) {
    if (!isAdded(name)) {
      changes.push(
        ...genColumnAlterations(
          name,
          prevTable.columns[name],
          currTable.columns[name],
        ),
      );
    } else if (!isCurrGenerated(name)) {
      changes.push(genAddColumn(name));
    }
  }
  for (const name in currTable.columns) {
    if (isAdded(name) && isCurrGenerated(name)) {
      changes.push(genAddColumn(name));
    }
  }
  return changes;
}

/** Generates the type, `NOT NULL`, and default changes of a kept column. */
function genColumnAlterations(
  name: string,
  prevCol: SnapshotColumn,
  currCol: SnapshotColumn,
): string[] {
  const changes: string[] = [];
  if (currCol.type !== prevCol.type) {
    changes.push(
      `.alterColumnType(${jsString(name)}, ${jsTemplate(currCol.type)})`,
    );
  }
  if (currCol.notNull !== prevCol.notNull) {
    changes.push(
      currCol.notNull
        ? `.setNotNull(${jsString(name)})`
        : `.dropNotNull(${jsString(name)})`,
    );
  }
  if (!sqlEqual(prevCol.default, currCol.default)) {
    changes.push(
      currCol.default
        ? `.setDefault(${jsString(name)}, ${jsTemplate(currCol.default)})`
        : `.dropDefault(${jsString(name)})`,
    );
  }
  return changes;
}

/** Compares everything but the name. */
function indexesEqual(a: SnapshotTableIndex, b: SnapshotTableIndex): boolean {
  if (a.type !== b.type) return false;
  if (a.unique !== b.unique) return false;
  if (!sqlEqual(a.where, b.where)) return false;
  if (a.columns.length !== b.columns.length) return false;
  for (let i = 0; i < a.columns.length; i++) {
    const aCol = a.columns[i];
    const bCol = b.columns[i];
    if ("expression" in aCol || "expression" in bCol) {
      if (!("expression" in aCol) || !("expression" in bCol)) return false;
      if (!sqlEqual(aCol.expression, bCol.expression)) return false;
    } else if (aCol.name !== bCol.name) {
      return false;
    }
    if (aCol.opclass !== bCol.opclass) return false;
  }
  return true;
}

/** Whether a constraint has the name PostgreSQL gives it by default. */
function hasDefaultName(
  table: SnapshotTable,
  name: string,
  column: string,
  suffix: ConstraintSuffix,
): boolean {
  return name === defaultConstraintName(table.name, column, suffix);
}

/** Finds the constraints of a column that need no explicit name. */
function columnConstraints(table: SnapshotTable, column: string) {
  return {
    unique: Object.values(table.uniqueConstraints).find(
      ({ name, columns }) =>
        columns.length === 1 &&
        columns[0] === column &&
        hasDefaultName(table, name, column, "key"),
    ),
    foreignKey: Object.values(table.foreignKeys).find(
      (foreignKey) =>
        foreignKey.column === column &&
        hasDefaultName(table, foreignKey.name, column, "fkey"),
    ),
  };
}

/** Whether a new column can create its foreign key itself. */
function isInlineForeignKey(
  table: SnapshotTable,
  foreignKey: SnapshotTableForeignKey,
  state: GenerateState,
): boolean {
  return (
    hasDefaultName(table, foreignKey.name, foreignKey.column, "fkey") &&
    state.readyTables.has(referencedTable(foreignKey))
  );
}

function genDdlColumnOptions(
  table: SnapshotTable,
  colName: string,
  state: GenerateState,
) {
  const col = table.columns[colName];
  const { unique, foreignKey } = columnConstraints(table, colName);
  const opts: string[] = [];
  if (col.primaryKey) opts.push("primaryKey: true");
  if (col.notNull) opts.push("notNull: true");
  if (unique) opts.push("unique: true");
  if (col.default !== undefined)
    opts.push(`default: ${jsTemplate(col.default)}`);
  if (col.generated) opts.push(`generated: ${jsString(col.generated)}`);
  if (col.as) opts.push(`as: ${jsTemplate(col.as)}`);
  if (foreignKey && isInlineForeignKey(table, foreignKey, state)) {
    opts.push(
      `references: ${genColumnReference(foreignKey.references, state)}`,
    );
  }
  return `{ ${opts.join(", ")} }`;
}

function orderTables(
  tables: Record<string, SnapshotTable>,
  order: "depsFirst" | "depsLast",
) {
  const tablesSorted = Object.keys(tables).sort();

  const tablesDependencies: Record<string, string[]> = Object.fromEntries(
    Object.entries(tables).map(([tableName, table]) => {
      const references = Object.values(table.foreignKeys)
        .map(({ references }) => `${references.schema}.${references.table}`)
        .filter((table) => table !== tableName);
      return [tableName, references];
    }),
  );

  let tablesOrdered = getOrderedDependencies(tablesSorted, tablesDependencies);
  if (order === "depsLast") {
    tablesOrdered = tablesOrdered.reverse();
  }

  return Object.fromEntries(
    tablesOrdered.map((tableName) => [tableName, tables[tableName]]),
  );
}
