import { dirname, join, resolve } from "node:path";
import chalk from "chalk";

import type { ConnectorClient } from "../../connectors/common";
import type { DDLStatement, MigrationOptions } from "../../migration";
import type { Options } from "..";
import {
  ensureMigrationsDirExists as checkMigrationsDirExists,
  migrationsTableExists,
} from "../checks";
import { DEFAULT_MIGRATIONS_DIR } from "../consts";
import { loadConfig, resolveConfigPath } from "../helpers";
import {
  countOriginals,
  getKnownReplacementNames,
  loadMigrationGraph,
  type MigrationAction,
  planMigrations,
} from "../migration-graph";
import {
  acquireMigrationLock,
  adoptMigration,
  executeMigrationStatements,
  getActiveAppliedNames,
  getMigrationTableColumns,
  insertMigrationRecord,
  MISSING_SQUASH_COLUMN_MESSAGE,
  readMigrationRecords,
  revertAdoption,
} from "../migration-history";
import { runDownMigration } from "./down";
import { migrationsMatchSchema } from "./generate";

const { bgGreen, bgYellow, dim, gray, yellow, green, cyan, red } = chalk;

export async function migrate(options: Options): Promise<void> {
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

  checkMigrationsDirExists(migrationsDir);
  let graph: ReturnType<typeof loadMigrationGraph>;
  try {
    graph = loadMigrationGraph(migrationsDir);
  } catch (error) {
    console.error(
      red(`[ERROR] ${error instanceof Error ? error.message : String(error)}`),
    );
    process.exit(1);
  }

  const client = connector.getClient();
  await client.connect();
  try {
    const matches = await migrationsMatchSchema(
      migrationsDir,
      configPath,
      config.schema,
      graph,
    );
    if (!matches) {
      console.log(
        yellow(
          "[WARN] Active migrations do not match the current schema. Run durcno generate to add a migration.",
        ),
      );
    }
  } catch (error) {
    console.log(
      yellow(
        `[WARN] Could not compare migrations with the current schema: ${
          error instanceof Error ? error.message : String(error)
        }`,
      ),
    );
  }
  const executedActions: MigrationAction[] = [];

  try {
    await acquireMigrationLock(client);
    const tableExists = await migrationsTableExists(client);
    let applied = new Set<string>();
    if (tableExists) {
      const records = await readMigrationRecords(client);
      applied = getActiveAppliedNames(records);
    }
    const knownReplacements = getKnownReplacementNames(graph);
    const stale = [...applied].filter(
      (name) => !graph.nodes.has(name) && !knownReplacements.has(name),
    );
    if (stale.length > 0) {
      console.log(
        yellow(
          `[WARN] Applied migrations not found in the migrations directory: ${stale.join(", ")}`,
        ),
      );
    }
    let actions: MigrationAction[];
    try {
      actions = planMigrations(graph, applied);
    } catch (error) {
      console.error(
        red(
          `[ERROR] ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
      await client.close();
      process.exit(1);
    }
    if (actions.length > 0 && stale.length > 0) {
      console.error(
        red(
          `[ERROR] Cannot apply pending migrations because the database has active applied migrations not found in the migrations directory: ${stale.join(", ")}. Restore the missing migration folders or resolve the database state before migrating.`,
        ),
      );
      await client.close();
      process.exit(1);
    }
    if (tableExists && actions.some((action) => action.type === "adopt")) {
      const columns = await getMigrationTableColumns(client);
      if (!columns.has("squashed_into")) {
        console.error(red(`[ERROR] ${MISSING_SQUASH_COLUMN_MESSAGE}`));
        await client.close();
        process.exit(1);
      }
    }

    for (const action of actions) {
      if (action.type === "apply") {
        await runUpMigration(action.name, migrationsDir, client);
        executedActions.push(action);
      } else {
        await adoptMigration(client, graph, action.name);
        executedActions.push(action);
        const { total } = countOriginals(graph, action.name, applied);
        console.log(
          bgGreen.white.bold("[APPLIED]") +
            " " +
            green(`Migration ${cyan(action.name)}`) +
            dim(
              ` (adopted squash of ${total} migration${total === 1 ? "" : "s"}).`,
            ),
        );
      }
    }

    if (actions.length === 0) {
      console.log(gray("No pending migrations. Database is up to date."));
    }
  } catch (e) {
    console.error(e);
    if (executedActions.length > 0) {
      console.log(
        "\n" +
          bgYellow.black.bold("[ROLLBACK]") +
          " " +
          yellow("Migration failed. Reverting applied migrations...") +
          "\n",
      );
      for (const action of [...executedActions].reverse()) {
        try {
          if (action.type === "apply") {
            await runDownMigration(action.name, migrationsDir, client);
          } else {
            await revertAdoption(client, graph, action.name);
          }
        } catch (revertError) {
          console.error(revertError);
        }
      }
    }
    await client.close();
    process.exit(1);
  }

  await client.close();
  process.exit(0);
}

export async function runUpMigration(
  migrationDirName: string,
  migrationsDir: string,
  client: ConnectorClient,
) {
  const upPath = join(migrationsDir, migrationDirName, "up.ts");
  const migrationModule = await import(upPath);
  const statements: DDLStatement[] = migrationModule.statements ?? [];
  const options: MigrationOptions = migrationModule.options ?? {};

  await executeMigrationStatements(statements, options, client, () =>
    insertMigrationRecord(client, migrationDirName),
  );

  console.log(
    bgGreen.white.bold("[APPLIED]") +
      " " +
      green(`Migration ${cyan(migrationDirName)}`) +
      dim("."),
  );
}
