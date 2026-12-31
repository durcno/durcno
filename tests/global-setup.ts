import fs from "node:fs";
import path, { isAbsolute, resolve } from "node:path";
import { type DatabaseMatrixEntry, databaseMatrix } from "./db-matrix";
import type { TestContainerInfo } from "./docker-utils";
import { startPostgresContainer, stopPostgresContainer } from "./docker-utils";
import { rmSync, runDurcno } from "./helpers";
import {
  cleanupStaleSharedServers,
  createQbTemplate,
  startSharedServers,
  stopSharedServers,
} from "./shared-db";
import vitestConfig from "./vitest.config";

let containerInfo: TestContainerInfo;

function isSameOrInside(target: string, parent: string): boolean {
  const relative = path.relative(parent, target);
  return (
    relative === "" || (!relative.startsWith("..") && !isAbsolute(relative))
  );
}

function safelyMatchesGlob(target: string, pattern: string): boolean {
  try {
    return path.matchesGlob(target, pattern);
  } catch {
    return false;
  }
}

/** Test paths and globs passed to Vitest, without its options. */
function getPathArgs(): string[] {
  return process.argv
    .slice(2)
    .filter((arg) => !arg.startsWith("-") && /[*/]/.test(arg));
}

function shouldStartGlobalDatabase(): boolean {
  if (process.argv[2] === "list") return false;

  const files = getPathArgs();
  if (files.length === 0) return true;

  const dir = vitestConfig.test?.dir ?? ".";
  const absoluteDir = resolve(__dirname, dir);
  const columnsDir = resolve(__dirname, "columns");
  const resolveBases = [absoluteDir, __dirname, process.cwd()];

  return files.some((file) => {
    const cleanedPath = file.replace(/:\d+(?::\d+)?$/, "");
    const candidates = isAbsolute(cleanedPath)
      ? [resolve(cleanedPath)]
      : resolveBases.map((base) => resolve(base, cleanedPath));

    return candidates.some((candidate) => {
      const matchesLiteralPath =
        isSameOrInside(candidate, columnsDir) ||
        isSameOrInside(columnsDir, candidate);

      if (matchesLiteralPath) return true;

      return safelyMatchesGlob(columnsDir, candidate);
    });
  });
}

const globalDbFile = resolve(__dirname, "global-db.json.tmp");

function selectedDatabaseEntries(): Array<[string, DatabaseMatrixEntry]> {
  const pathArgs = getPathArgs();
  if (pathArgs.length === 0) return Object.entries(databaseMatrix);

  const repoRoot = resolve(__dirname, "..");
  const selected = new Map<string, DatabaseMatrixEntry>();

  for (const [key, entry] of Object.entries(databaseMatrix)) {
    const absolute = resolve(__dirname, key);
    const matches = pathArgs.some((raw) => {
      const cleaned = raw.replace(/:\d+(?::\d+)?$/, "");
      const normalized = cleaned
        .replace(/^\.\//, "")
        .replace(/^tests\//, "")
        .replace(/\\/g, "/");
      if (key.includes(normalized)) return true;

      const candidates = [
        resolve(cleaned),
        resolve(repoRoot, cleaned),
        resolve(__dirname, cleaned),
        resolve(process.cwd(), cleaned),
      ];
      return candidates.some((candidate) => {
        if (absolute === candidate) return true;
        if (isSameOrInside(absolute, candidate)) return true;
        try {
          return path.matchesGlob(absolute, candidate);
        } catch {
          return false;
        }
      });
    });
    if (matches) selected.set(key, entry);
  }

  return [...selected.entries()];
}

export async function setup() {
  const selected = selectedDatabaseEntries();
  const images = [...new Set(selected.map(([, entry]) => entry.image))];
  const templateImages = [
    ...new Set(
      selected
        .filter(([, entry]) => entry.template === "qb")
        .map(([, entry]) => entry.image),
    ),
  ];

  try {
    if (images.length > 0) {
      await cleanupStaleSharedServers();
      const servers = await startSharedServers(images);
      for (const image of templateImages) {
        await createQbTemplate(image, servers[image]);
      }
    }

    const initializeGlobalDatabase = shouldStartGlobalDatabase();
    if (!initializeGlobalDatabase) return;

    console.log("Starting global PostgreSQL Database...");

    containerInfo = await startPostgresContainer({
      image: "postgis/postgis:18-3.6-alpine",
      maxRetries: 30,
      containerNamePrefix: "durcno-global-test",
    });

    // Write connection info to file for workers
    fs.writeFileSync(
      globalDbFile,
      JSON.stringify({
        TEST_DB_HOST: "localhost",
        TEST_DB_PORT: containerInfo.port.toString(),
        TEST_DB_USER: "testuser",
        TEST_DB_PASSWORD: "testpassword",
        TEST_DB_NAME: containerInfo.dbName,
      }),
    );

    // Run migrations for tests/columns
    // We need to generate and migrate using the global DB
    const columnsDir = resolve(__dirname, "columns");
    const configPath = resolve(columnsDir, "durcno.config.ts");
    const migrationsDirName = "migrations.test/shared";
    const migrationsDir = resolve(columnsDir, migrationsDirName);

    // Clean previous migrations if any (optional, but good for fresh start)
    rmSync(migrationsDir);

    try {
      for (const command of ["generate", "migrate"]) {
        runDurcno([command, "--config", configPath], {
          ...process.env,
          DB_PORT: containerInfo.port.toString(),
          DB_NAME: containerInfo.dbName,
          MIGRATIONS_DIR: `./${migrationsDirName}`,
        });
      }
    } catch (e) {
      console.error("Migration failed:", e);
      await stopPostgresContainer(containerInfo.container);
      throw e;
    }
  } catch (e) {
    console.error("Global test setup failed:", e);
    await cleanupStaleSharedServers().catch(() => {});
    throw e instanceof Error ? e : new Error(String(e));
  }
}

export async function teardown() {
  if (containerInfo) {
    await stopPostgresContainer(containerInfo.container);

    if (fs.existsSync(globalDbFile)) {
      fs.unlinkSync(globalDbFile);
    }
  }

  await stopSharedServers();
}
