import chalk from "chalk";
import { Migrations } from "durcno";
import type { ConnectorClient } from "../connectors/common";
import type { DDLStatement, MigrationOptions } from "../migration";
import type { MigrationGraph } from "./migration-graph";

/** Shown when a squash must be adopted but the tracking table predates squashing. */
export const MISSING_SQUASH_COLUMN_MESSAGE =
  "Tracking table is missing the squashed_into column. Check out the revision before the squash, run durcno migrate, then return to this revision and migrate again. If no migration adds the column yet, run durcno generate there first.";

/** Takes the session lock shared by `migrate` and `down`, saying so when it has to wait. */
export async function acquireMigrationLock(
  client: ConnectorClient,
): Promise<void> {
  const key = "hashtextextended(current_database() || ':' || $1, 0)";
  const args = [`${Migrations._.schema}.${Migrations._.name}`];
  const res = await client.query(
    `SELECT pg_try_advisory_lock(${key}) AS "locked"`,
    args,
  );
  if (client.getRows(res)[0]?.locked === true) return;
  console.log(chalk.yellow("Waiting for another migration run to finish..."));
  await client.query(`SELECT pg_advisory_lock(${key})`, args);
}

export interface MigrationRecord {
  name: string;
  createdAt: Date;
  squashedInto: string | null;
}

function coerceDate(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return new Date(0);
}

export async function getMigrationTableColumns(
  client: ConnectorClient,
): Promise<Set<string>> {
  const res = await client.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = $1 AND table_name = $2`,
    [Migrations._.schema, Migrations._.name],
  );
  const rows = client.getRows(res);
  return new Set(
    rows
      .map((row) => row.column_name)
      .filter((value): value is string => typeof value === "string"),
  );
}

export async function readMigrationRecords(
  client: ConnectorClient,
): Promise<MigrationRecord[]> {
  const columns = await getMigrationTableColumns(client);
  const hasPointers = columns.has("squashed_into");
  const sql = hasPointers
    ? `SELECT "name", "created_at", "squashed_into"
       FROM ${Migrations._.fullName}
       ORDER BY "created_at"`
    : `SELECT "name", "created_at"
       FROM ${Migrations._.fullName}
       ORDER BY "created_at"`;
  const res = await client.query(sql);
  return client.getRows(res).map((row) => ({
    name: String(row.name),
    createdAt: coerceDate(row.created_at),
    squashedInto:
      hasPointers && typeof row.squashed_into === "string"
        ? row.squashed_into
        : null,
  }));
}

export function getActiveAppliedNames(records: MigrationRecord[]): Set<string> {
  return new Set(
    records
      .filter((record) => record.squashedInto === null)
      .map((record) => record.name),
  );
}

/**
 * Records a migration as applied, replacing any superseded row left by a
 * rolled-back squash. Deletes first instead of upserting because older tracking
 * tables have no `squashed_into` column to clear.
 */
export async function insertMigrationRecord(
  client: ConnectorClient,
  name: string,
): Promise<void> {
  await deleteMigrationRecord(client, name);
  await client.query(
    `INSERT INTO ${Migrations._.fullName} ("name") VALUES ($1)`,
    [name],
  );
}

export async function deleteMigrationRecord(
  client: ConnectorClient,
  name: string,
): Promise<void> {
  await client.query(`DELETE FROM ${Migrations._.fullName} WHERE "name" = $1`, [
    name,
  ]);
}

export async function adoptMigration(
  client: ConnectorClient,
  graph: MigrationGraph,
  name: string,
): Promise<void> {
  const node = graph.nodes.get(name);
  if (!node) throw new Error(`Migration "${name}" does not exist.`);
  const columns = await getMigrationTableColumns(client);
  if (!columns.has("squashed_into")) {
    throw new Error(MISSING_SQUASH_COLUMN_MESSAGE);
  }

  await client.query("BEGIN;");
  try {
    const existingRes = await client.query(
      `SELECT "name" FROM ${Migrations._.fullName} WHERE "name" = $1`,
      [name],
    );
    const exists = client.getRows(existingRes).length > 0;
    if (exists) {
      await client.query(
        `UPDATE ${Migrations._.fullName}
         SET "squashed_into" = NULL
         WHERE "name" = $1`,
        [name],
      );
    } else {
      await client.query(
        `INSERT INTO ${Migrations._.fullName} ("name") VALUES ($1)`,
        [name],
      );
    }

    for (const child of node.replacements) {
      await client.query(
        `UPDATE ${Migrations._.fullName}
         SET "squashed_into" = $1
         WHERE "name" = $2 AND "squashed_into" IS NULL`,
        [name, child],
      );
    }
    await client.query("COMMIT;");
  } catch (error) {
    await client.query("ROLLBACK;").catch(() => {});
    throw error;
  }
}

export async function revertAdoption(
  client: ConnectorClient,
  graph: MigrationGraph,
  name: string,
): Promise<void> {
  const node = graph.nodes.get(name);
  if (!node) return;
  const columns = await getMigrationTableColumns(client);
  const hasPointers = columns.has("squashed_into");

  await client.query("BEGIN;");
  try {
    if (hasPointers) {
      for (const child of node.replacements) {
        await client.query(
          `UPDATE ${Migrations._.fullName}
           SET "squashed_into" = NULL
           WHERE "name" = $1 AND "squashed_into" = $2`,
          [child, name],
        );
      }
    }
    await client.query(
      `DELETE FROM ${Migrations._.fullName} WHERE "name" = $1`,
      [name],
    );
    await client.query("COMMIT;");
  } catch (error) {
    await client.query("ROLLBACK;").catch(() => {});
    throw error;
  }
}

/**
 * Runs migration statements, then `updateHistory`. Both share one transaction
 * unless the migration opts out, so schema and history cannot diverge.
 */
export async function executeMigrationStatements(
  statements: DDLStatement[],
  options: MigrationOptions,
  client: ConnectorClient,
  updateHistory: () => Promise<void>,
): Promise<void> {
  const useTransaction = options.transaction ?? true;
  const execution = options.execution ?? "joined";

  try {
    if (useTransaction) await client.query("BEGIN;");
    if (execution === "sequential") {
      for (const statement of statements) {
        await client.query(statement.toSQL());
      }
    } else if (statements.length > 0) {
      await client.query(
        statements.map((statement) => statement.toSQL()).join("\n"),
      );
    }
    await updateHistory();
    if (useTransaction) await client.query("COMMIT;");
  } catch (error) {
    if (useTransaction) {
      await client.query("ROLLBACK;").catch(() => {});
    }
    throw error;
  }
}
