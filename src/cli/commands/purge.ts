import { rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import chalk from "chalk";

import type { Options } from "..";
import { ensureMigrationsDirExists, getMigrationFolderNames } from "../checks";
import { DEFAULT_MIGRATIONS_DIR } from "../consts";
import { loadConfig, resolveConfigPath } from "../helpers";
import { loadMigrationGraph } from "../migration-graph";

const { bgGreen, dim, cyan, green, yellow, red } = chalk;

export interface PurgeOptions extends Options {
  dryRun?: boolean;
}

function fail(message: string): never {
  console.error(`${red("[ERROR]")} ${red(message)}`);
  process.exit(1);
}

export async function purge(
  squashName: string | undefined,
  options: PurgeOptions,
): Promise<void> {
  const configPath = resolveConfigPath(options.config);
  const config = await loadConfig(configPath);
  const migrationsDir = resolve(
    dirname(configPath),
    config.out || DEFAULT_MIGRATIONS_DIR,
  );

  ensureMigrationsDirExists(migrationsDir);
  let graph: ReturnType<typeof loadMigrationGraph>;
  try {
    graph = loadMigrationGraph(migrationsDir);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  if (squashName) {
    const rootNode = graph.nodes.get(squashName);
    if (!rootNode) {
      if (graph.purgedNames.has(squashName)) {
        fail(`Migration ${cyan(squashName)} was already purged.`);
      }
      fail(
        `Migration ${cyan(squashName)} not found.\n  ${dim(
          `Available migrations: ${graph.active
            .map((migration) => migration.name)
            .join(", ")}`,
        )}`,
      );
    }
    if (rootNode.root !== squashName) {
      fail(
        `Migration ${cyan(squashName)} was squashed into ${cyan(rootNode.root)}. Purge ${cyan(rootNode.root)} instead.`,
      );
    }
    if (rootNode.replacements.length === 0) {
      fail(`Migration ${cyan(squashName)} is not a squash migration.`);
    }
  }

  const rawNames = getMigrationFolderNames(migrationsDir).sort();
  const targets = rawNames.filter((name) => {
    const node = graph.nodes.get(name);
    if (!node || node.root === name) return false;
    return squashName === undefined || node.root === squashName;
  });

  if (targets.length === 0) {
    console.log(yellow("Nothing to purge."));
    process.exit(0);
  }

  const depthOf = (name: string): number => {
    let depth = 0;
    const seen = new Set<string>();
    let current = graph.nodes.get(name);
    while (
      current &&
      current.root !== current.name &&
      !seen.has(current.name)
    ) {
      seen.add(current.name);
      depth += 1;
      const next = current.meta.squashedInto;
      if (!next) break;
      current = graph.nodes.get(next);
    }
    return depth;
  };
  targets.sort((a, b) => depthOf(b) - depthOf(a) || a.localeCompare(b));

  if (options.dryRun) {
    for (const target of targets) {
      console.log(
        yellow(`[DRY RUN] Would remove migration folder ${cyan(target)}.`),
      );
    }
    process.exit(0);
  }

  try {
    for (const target of targets) {
      rmSync(join(migrationsDir, target), { recursive: true, force: true });
    }
  } catch (error) {
    fail(
      `Failed to purge migrations: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  console.log(
    bgGreen.white.bold("[PURGED]") +
      " " +
      green(
        `${targets.length} migration folder${
          targets.length === 1 ? "" : "s"
        } removed.`,
      ),
  );
  process.exit(0);
}
