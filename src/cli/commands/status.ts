import { dirname, resolve } from "node:path";
import chalk from "chalk";

import type { Options } from "..";
import { ensureMigrationsDirExists, migrationsTableExists } from "../checks";
import { DEFAULT_MIGRATIONS_DIR } from "../consts";
import { loadConfig, resolveConfigPath } from "../helpers";
import {
  countOriginals,
  evaluateMigration,
  formatPurgedBlockers,
  getKnownReplacementNames,
  getPurgedBlockers,
  loadMigrationGraph,
  type MigrationGraph,
  type MigrationState,
} from "../migration-graph";
import {
  getActiveAppliedNames,
  readMigrationRecords,
} from "../migration-history";
import { migrationsMatchSchema } from "./generate";

const { dim, cyan, yellow, green, red } = chalk;

export interface StatusOptions extends Options {
  all?: boolean;
}

/** Display order of the summary line; each state keeps a distinct icon so it reads without color. */
const STATES: [
  state: MigrationState,
  icon: string,
  color: (text: string) => string,
][] = [
  ["applied", "✔", green],
  ["adoptable", "◆", cyan],
  ["partial", "◐", yellow],
  ["blocked", "✖", red],
  ["pending", "○", yellow],
];
const STATE_WIDTH = Math.max(...STATES.map(([state]) => state.length));

/** Local time as `YYYY-MM-DD HH:mm:ss`, the format of the Swedish locale. */
function formatTime(date: Date): string {
  return date.toLocaleString("sv-SE");
}

function formatOriginals(
  graph: MigrationGraph,
  name: string,
  applied: Set<string>,
): string {
  const originals = countOriginals(graph, name, applied);
  return `${originals.applied} of ${originals.total} originals applied`;
}

/** Prints the migrations a squash replaced as a tree, including purged ones. */
function printReplacements(
  graph: MigrationGraph,
  name: string,
  applied: Set<string>,
  showProgress: boolean,
  indent = "  ",
): void {
  const replacements = graph.nodes.get(name)?.replacements ?? [];
  for (const [i, child] of replacements.entries()) {
    const isLast = i === replacements.length - 1;
    const node = graph.nodes.get(child);
    const label = (node ? "squashed" : "purged").padEnd(8);
    let progress = "";
    if (showProgress) {
      const originals = countOriginals(graph, child, applied);
      if (originals.applied === originals.total) progress = "  applied";
      else if (originals.applied === 0) progress = "  not applied";
      else progress = `  ${formatOriginals(graph, child, applied)}`;
    }
    console.log(
      dim(`${indent}${isLast ? "└" : "├"} ${label} ${child}${progress}`),
    );
    printReplacements(
      graph,
      child,
      applied,
      // Everything under an applied squash is applied; no need to repeat it.
      showProgress && !applied.has(child),
      `${indent}${isLast ? " " : "│"} `,
    );
  }
}

export async function status(options: StatusOptions): Promise<void> {
  const configPath = resolveConfigPath(options.config);
  const config = await loadConfig(configPath);
  const { connector } = config;
  const migrationsDir = resolve(
    dirname(configPath),
    config.out || DEFAULT_MIGRATIONS_DIR,
  );

  ensureMigrationsDirExists(migrationsDir);
  let graph: ReturnType<typeof loadMigrationGraph>;
  try {
    graph = loadMigrationGraph(migrationsDir);
  } catch (error) {
    console.error(
      red(`[ERROR] ${error instanceof Error ? error.message : String(error)}`),
    );
    process.exit(1);
  }

  if (graph.active.length === 0) {
    console.log(yellow("No migrations found."));
    process.exit(0);
  }
  const warnings: string[] = [];
  try {
    const matches = await migrationsMatchSchema(
      migrationsDir,
      configPath,
      config.schema,
      graph,
    );
    if (!matches) {
      warnings.push(
        "Active migrations do not match the current schema. Run durcno generate to add a migration.",
      );
    }
  } catch (error) {
    warnings.push(
      `Could not compare migrations with the current schema: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  connector.options.pool = { ...connector.options.pool, max: 1 };
  connector.options.logger = undefined;
  const client = connector.getClient();
  await client.connect();

  let records: Awaited<ReturnType<typeof readMigrationRecords>> = [];
  if (await migrationsTableExists(client)) {
    records = await readMigrationRecords(client);
  }
  const applied = getActiveAppliedNames(records);
  const knownReplacements = getKnownReplacementNames(graph);
  const stale = [...applied].filter(
    (name) => !graph.nodes.has(name) && !knownReplacements.has(name),
  );

  const appliedAt = new Map(
    records.map((record) => [record.name, record.createdAt]),
  );
  const counts = new Map<MigrationState, number>();
  const blockers: string[] = [];

  for (const { name, node } of graph.active) {
    const state = evaluateMigration(graph, name, applied);
    counts.set(state, (counts.get(state) ?? 0) + 1);

    const details: string[] = [];
    const time = appliedAt.get(name);
    if (state === "applied" && time) details.push(formatTime(time));
    const inProgress =
      state === "adoptable" || state === "partial" || state === "blocked";
    if (inProgress) {
      details.push(formatOriginals(graph, name, applied));
    } else if (node.replacements.length > 0) {
      const { total } = countOriginals(graph, name, applied);
      details.push(`squash of ${total}`);
    }
    if (state === "blocked") {
      blockers.push(...getPurgedBlockers(graph, name, applied));
    }

    const [, icon, color] = STATES.find(([key]) => key === state) ?? STATES[0];
    const label = color(`${icon} ${state.padEnd(STATE_WIDTH)}`);
    console.log([label, name, ...details.map((text) => dim(text))].join("  "));
    if (options.all) printReplacements(graph, name, applied, inProgress);
  }

  const summary = STATES.filter(([state]) => counts.has(state))
    .map(([state]) => `${counts.get(state)} ${state}`)
    .join(", ");
  const outstanding = graph.active.length - (counts.get("applied") ?? 0);
  // `migrate` refuses to run while migrations are blocked or folders are missing.
  const canMigrate =
    outstanding > 0 && blockers.length === 0 && stale.length === 0;
  console.log(
    `\n${summary}.${canMigrate ? " Run durcno migrate to update this database." : ""}`,
  );

  if (blockers.length > 0) {
    warnings.push(formatPurgedBlockers(blockers));
  }
  if (stale.length > 0) {
    warnings.push(
      `Applied migrations not found in the migrations directory: ${stale.join(", ")}`,
    );
  }
  for (const warning of warnings) console.log(yellow(`[WARN] ${warning}`));

  await client.close();
}
