import { dirname, join, resolve } from "node:path";
import chalk from "chalk";
import type { DDLStatement, MigrationOptions } from "durcno/migration";
import type { ConnectorClient } from "../../connectors/common";
import type { Options } from "..";
import { ensureMigrationsDirExists, migrationsTableExists } from "../checks";
import { DEFAULT_MIGRATIONS_DIR } from "../consts";
import { loadConfig, resolveConfigPath } from "../helpers";
import {
  evaluateMigration,
  getRealizedMigrationOrder,
  loadMigrationGraph,
} from "../migration-graph";
import {
  acquireMigrationLock,
  deleteMigrationRecord,
  executeMigrationStatements,
  getActiveAppliedNames,
  readMigrationRecords,
} from "../migration-history";

const { bgGreen, dim, cyan, yellow, red, gray } = chalk;

function fail(message: string): never {
  console.error(red(`[ERROR] ${message}`));
  process.exit(1);
}

export async function down(m: string, options: Options): Promise<void> {
  const configPath = resolveConfigPath(options.config);
  const config = await loadConfig(configPath);
  config.connector.options.pool = {
    ...config.connector.options.pool,
    max: 1,
  };
  config.connector.options.logger = undefined;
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
    fail(error instanceof Error ? error.message : String(error));
  }

  if (!graph.nodes.has(m)) {
    if (graph.purgedNames.has(m)) {
      fail(
        `Migration ${cyan(m)} was purged and can no longer be rolled back individually. Roll back the active squashed migration instead.`,
      );
    }
    fail(
      `Migration ${cyan(m)} not found.\n  ${gray(
        `Available migrations: ${graph.active.map((migration) => migration.name).join(", ")}`,
      )}`,
    );
  }

  const client = connector.getClient();
  await client.connect();

  try {
    await acquireMigrationLock(client);
    let applied = new Set<string>();
    if (await migrationsTableExists(client)) {
      const records = await readMigrationRecords(client);
      applied = getActiveAppliedNames(records);
    }

    const realized = getRealizedMigrationOrder(graph, applied);
    const targetIdx = realized.lastIndexOf(m);
    if (targetIdx === -1) {
      const node = graph.nodes.get(m);
      if (node && node.root !== m) {
        fail(
          `Migration ${cyan(m)} was squashed into ${cyan(node.root)}. Roll back ${cyan(node.root)} to undo the whole squashed range.`,
        );
      }
      if (
        node &&
        node.replacements.length > 0 &&
        evaluateMigration(graph, m, applied) === "adoptable"
      ) {
        fail(
          `Migration ${cyan(m)} is ready to be adopted, not applied yet. Run ${cyan("durcno migrate")} first.`,
        );
      }
      fail(`Migration ${cyan(m)} is not applied.`);
    }

    for (let i = realized.length - 1; i >= targetIdx; i--) {
      const name = realized[i];
      if (!name) continue;
      try {
        await runDownMigration(name, migrationsDir, client);
      } catch (error) {
        console.error(
          red(`Failed to rollback migration ${yellow(name)}:`),
          error,
        );
        await client.close();
        process.exit(1);
      }
    }
  } catch (error) {
    console.error(red("Failed to rollback migration:"), error);
    await client.close().catch(() => {});
    process.exit(1);
  }

  await client.close();
  process.exit(0);
}

export async function runDownMigration(
  migrationDirName: string,
  migrationsDirPath: string,
  client: ConnectorClient,
) {
  const downPath = join(migrationsDirPath, migrationDirName, "down.ts");
  const migrationModule = await import(downPath);
  const statements: DDLStatement[] = migrationModule.statements ?? [];
  const options: MigrationOptions = migrationModule.options ?? {};

  await executeMigrationStatements(statements, options, client, async () => {
    // Rolling back the first migration drops the tracking table itself.
    if (await migrationsTableExists(client)) {
      await deleteMigrationRecord(client, migrationDirName);
    }
  });

  console.log(
    bgGreen.white.bold("[REVERTED]") +
      " " +
      yellow(`Migration ${cyan(migrationDirName)}`) +
      dim("."),
  );
}
