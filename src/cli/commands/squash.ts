import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import chalk from "chalk";
import { createEmptySnapshot, type DDLStatement } from "durcno/migration";

import type { Options } from "..";
import { ensureMigrationsDirExists } from "../checks";
import { DEFAULT_MIGRATIONS_DIR } from "../consts";
import {
  getConnectorMigrationOptions,
  loadConfig,
  resolveConfigPath,
} from "../helpers";
import {
  loadMigrationGraph,
  type MigrationMeta,
  squashMigrationName,
  stringifyMigrationMeta,
  writeMigrationMeta,
} from "../migration-graph";
import { generateMigration } from "./generate";

const { bgGreen, bgRed, yellow, red, green, cyan, gray } = chalk;

export interface SquashOptions extends Options {
  force?: boolean;
  dryRun?: boolean;
}

function fail(message: string): never {
  console.error(`${bgRed.white("[ERROR]")} ${red(message)}`);
  process.exit(1);
}

export async function squash(
  start: string,
  end: string,
  options: SquashOptions,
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

  const activeNames = graph.active.map((migration) => migration.name);
  const resolveBoundary = (label: string, name: string): number => {
    const node = graph.nodes.get(name);
    if (!node) {
      fail(
        `${label} migration ${cyan(name)} not found.\n  ${gray(
          `Available migrations: ${activeNames.join(", ")}`,
        )}`,
      );
    }
    if (node.root !== name) {
      fail(
        `Migration ${cyan(name)} was squashed into ${cyan(node.root)}. Use ${cyan(node.root)} as the range boundary.`,
      );
    }
    const index = activeNames.indexOf(name);
    if (index === -1) {
      fail(`Migration ${cyan(name)} is not an active migration.`);
    }
    return index;
  };

  const startIdx = resolveBoundary("Start", start);
  const endIdx = resolveBoundary("End", end);
  if (startIdx > endIdx) {
    fail(
      `Start migration ${cyan(start)} must come before end migration ${cyan(end)}.`,
    );
  }

  const range = graph.active.slice(startIdx, endIdx + 1);
  if (range.length <= 1) {
    console.log(yellow("Only one migration in range. Nothing to squash."));
    process.exit(0);
  }

  const customMigrations = new Set<string>();
  for (const migration of range) {
    const upPath = join(migrationsDir, migration.name, "up.ts");
    const upModule = await import(upPath);
    const statements: DDLStatement[] = upModule.statements ?? [];
    if (statements.some((statement) => statement.isCustom)) {
      customMigrations.add(migration.name);
    }
  }

  if (customMigrations.size > 0 && !options.force) {
    console.error(
      bgRed.white("[ERROR]") +
        " " +
        red("Custom statements detected in migration range.") +
        "\n  " +
        yellow(
          "Custom statements (ddl.custom(...)) cannot be preserved in the squashed migration.",
        ) +
        "\n  " +
        gray(
          "Use --force to squash anyway (original migration folders stay intact).",
        ),
    );
    process.exit(1);
  }

  const beforeSnapshot = createEmptySnapshot();
  for (const migration of graph.active.slice(0, startIdx)) {
    const upPath = join(migrationsDir, migration.name, "up.ts");
    const upModule = await import(upPath);
    const statements: DDLStatement[] = upModule.statements;
    for (const statement of statements)
      statement.applyToSnapshot(beforeSnapshot);
  }

  const afterSnapshot = createEmptySnapshot();
  for (const migration of graph.active.slice(0, endIdx + 1)) {
    const upPath = join(migrationsDir, migration.name, "up.ts");
    const upModule = await import(upPath);
    const statements: DDLStatement[] = upModule.statements;
    for (const statement of statements)
      statement.applyToSnapshot(afterSnapshot);
  }

  // Only connector defaults apply: the SQL is regenerated from snapshots, so
  // per-migration options (e.g. for concurrent indexes) no longer matter.
  const migrationOptions = getConnectorMigrationOptions(config);
  const squashedUpTs = generateMigration(
    beforeSnapshot,
    afterSnapshot,
    "up",
    {},
    {},
    migrationOptions,
  );
  const squashedDownTs = generateMigration(
    afterSnapshot,
    beforeSnapshot,
    "down",
    {},
    {},
    migrationOptions,
  );

  if (squashedUpTs === null || squashedDownTs === null) {
    console.log(
      yellow("Squashed migration produces no changes. Nothing to write."),
    );
    process.exit(0);
  }

  const lastMigration = range[range.length - 1];
  if (!lastMigration) {
    console.log(yellow("Only one migration in range. Nothing to squash."));
    process.exit(0);
  }
  const newName = squashMigrationName(
    migrationsDir,
    lastMigration.name,
    graph.nodes.keys(),
  );

  if (options.dryRun) {
    console.log(
      yellow(
        `[DRY RUN] Would squash ${range.length} migrations into ${cyan(newName)}.`,
      ),
    );
    process.exit(0);
  }

  const newMeta: MigrationMeta = {
    squashedFrom: range.map((migration) => migration.name),
  };

  const tempDir = join(
    migrationsDir,
    `.tmp-squash-${process.pid}-${Date.now()}`,
  );
  const newDir = join(migrationsDir, newName);
  try {
    mkdirSync(tempDir, { recursive: true });
    writeFileSync(join(tempDir, "up.ts"), squashedUpTs);
    writeFileSync(join(tempDir, "down.ts"), squashedDownTs);
    writeFileSync(join(tempDir, "meta.json"), stringifyMigrationMeta(newMeta));
    renameSync(tempDir, newDir);

    const backups = range.map((migration) => {
      const metaPath = join(migration.node.dirPath, "meta.json");
      return {
        node: migration.node,
        metaPath,
        content: existsSync(metaPath) ? readFileSync(metaPath, "utf8") : null,
      };
    });

    try {
      for (const backup of backups) {
        writeMigrationMeta(backup.node.dirPath, {
          ...backup.node.meta,
          squashedInto: newName,
        });
      }
    } catch (error) {
      for (const backup of backups) {
        if (backup.content === null) {
          rmSync(backup.metaPath, { force: true });
        } else {
          writeFileSync(backup.metaPath, backup.content);
        }
      }
      rmSync(newDir, { recursive: true, force: true });
      throw error;
    }
  } catch (error) {
    rmSync(tempDir, { recursive: true, force: true });
    fail(
      `Failed to write squashed migration: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  console.log(
    bgGreen.white.bold("[SQUASHED]") +
      " " +
      green(`${cyan(String(range.length))} migrations into ${cyan(newName)}.`) +
      " " +
      gray(
        "Original migration folders remain intact and are marked squashed into the new migration.",
      ),
  );
  process.exit(0);
}
