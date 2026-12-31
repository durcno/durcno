import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { ConnectorClient } from "durcno";

export const cliBin = path.resolve(__dirname, "../dist/bin.cjs");

export function rmSync(folderPath: string) {
  if (fs.existsSync(folderPath)) {
    fs.rmSync(folderPath, { recursive: true, force: true });
  }
}

export type RunDurcnoResult = {
  status: number | null;
  stdout: string;
  stderr: string;
};

export function runDurcnoRaw(
  args: string[],
  env: Record<string, string>,
  cwd?: string,
  input?: string,
): RunDurcnoResult {
  const result = spawnSync(process.execPath, [cliBin, ...args], {
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    encoding: "utf8",
    env: env,
    cwd: cwd ?? __dirname,
    input,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

export function runDurcno(
  args: string[],
  env: Record<string, string>,
  cwd?: string,
): string {
  const result = runDurcnoRaw(args, env, cwd);
  if (result.status !== 0) {
    throw new Error(
      `durcno ${args.join(" ")} failed with exit code ${result.status}: ${result.stderr}`,
    );
  }
  return result.stdout + result.stderr;
}

type CleanupPlan = {
  /** Child-first deletes; empty when the schema has a foreign-key cycle. */
  deleteSql: string;
  /** Fallback that also resets sequences. */
  truncateSql: string;
};

const cleanupPlans = new WeakMap<ConnectorClient, CleanupPlan>();

function quoteIdent(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function orderTables(
  tables: string[],
  edges: Array<{ child: string; parent: string }>,
): string[] | null {
  const tableSet = new Set(tables);
  const childrenByParent = new Map<string, string[]>();

  for (const { child, parent } of edges) {
    // Self-references are handled by deleting every row in one statement.
    if (child === parent) continue;
    if (!tableSet.has(child) || !tableSet.has(parent)) continue;
    const children = childrenByParent.get(parent);
    if (children) children.push(child);
    else childrenByParent.set(parent, [child]);
  }

  const ordered: string[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();
  let hasCycle = false;

  const visit = (table: string) => {
    if (visited.has(table)) return;
    if (visiting.has(table)) {
      hasCycle = true;
      return;
    }
    visiting.add(table);
    for (const child of childrenByParent.get(table) ?? []) visit(child);
    visiting.delete(table);
    visited.add(table);
    ordered.push(table);
  };

  for (const table of tables) visit(table);
  return hasCycle ? null : ordered;
}

async function buildCleanupPlan(client: ConnectorClient): Promise<CleanupPlan> {
  const tablesResult = await client.query(`
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> 'migrations'
  `);
  const tables = (client.getRows(tablesResult) as { tablename: string }[]).map(
    (row) => row.tablename,
  );

  if (tables.length === 0) return { deleteSql: "", truncateSql: "" };

  const fkResult = await client.query(`
    SELECT child.relname AS child, parent.relname AS parent
    FROM pg_constraint c
    JOIN pg_class child ON child.oid = c.conrelid
    JOIN pg_class parent ON parent.oid = c.confrelid
    JOIN pg_namespace n ON n.oid = child.relnamespace
    WHERE c.contype = 'f' AND n.nspname = 'public'
  `);
  const ordered = orderTables(
    tables,
    client.getRows(fkResult) as { child: string; parent: string }[],
  );

  const serialResult = await client.query(`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (column_default LIKE 'nextval(%' OR is_identity = 'YES')
  `);
  const tableSet = new Set(tables);
  const resets = (
    client.getRows(serialResult) as {
      table_name: string;
      column_name: string;
    }[]
  )
    .filter(({ table_name }) => tableSet.has(table_name))
    .map(
      ({ table_name, column_name }) =>
        `SELECT setval(pg_get_serial_sequence(${quoteLiteral(quoteIdent(table_name))}, ${quoteLiteral(column_name)}), 1, false);`,
    );

  return {
    deleteSql: ordered
      ? [
          ...ordered.map((table) => `DELETE FROM ${quoteIdent(table)};`),
          ...resets,
        ].join("\n")
      : "",
    truncateSql: `TRUNCATE TABLE ${tables
      .map(quoteIdent)
      .join(", ")} RESTART IDENTITY CASCADE`,
  };
}

async function getCleanupPlan(client: ConnectorClient): Promise<CleanupPlan> {
  const cached = cleanupPlans.get(client);
  if (cached) return cached;
  const plan = await buildCleanupPlan(client);
  cleanupPlans.set(client, plan);
  return plan;
}

/**
 * Delete all rows from public tables, children before parents, and restart
 * owned sequences. Cheaper than TRUNCATE for the small fixtures query tests use.
 * Falls back to TRUNCATE when the schema has a foreign-key cycle.
 * Expects an already-connected ConnectorClient instance.
 */
export async function cleanTables(client: ConnectorClient): Promise<void> {
  const plan = await getCleanupPlan(client);
  if (plan.deleteSql) await client.query(plan.deleteSql);
  else if (plan.truncateSql) await client.query(plan.truncateSql);
}
