import fs from "node:fs";
import path from "node:path";
import { database, defineConfig } from "durcno";
import { pg } from "durcno/connectors/pg";
import { Client } from "pg";
import * as schema from "./schema";

type TestDb = ReturnType<typeof database<typeof schema>>;

type TestEnv = {
  TEST_DB_HOST: string;
  TEST_DB_PORT: string;
  TEST_DB_USER: string;
  TEST_DB_PASSWORD: string;
  TEST_DB_NAME: string;
};

type CleanableTable = { _: { nameSql: unknown } };

export interface TestContext {
  db: TestDb;
  client: Client;
}

let _context: TestContext | null = null;
let _env: TestEnv | null = null;

function getEnv(): TestEnv {
  if (_env) return _env;
  const globalDbPath = path.resolve(__dirname, "../global-db.json.tmp");
  if (!fs.existsSync(globalDbPath)) {
    throw new Error("global-db.json.tmp missing. Did global setup run?");
  }
  _env = JSON.parse(fs.readFileSync(globalDbPath, "utf-8")) as TestEnv;
  return _env;
}

/**
 * Initialize the shared test context for column tests.
 */
export async function initTestContext(): Promise<TestContext> {
  if (_context) {
    return _context;
  }

  const env = getEnv();

  const db = database(
    schema,
    defineConfig({
      schema: "./schema.ts",
      connector: pg({
        pool: { max: 1 },
        dbCredentials: {
          host: env.TEST_DB_HOST,
          port: parseInt(env.TEST_DB_PORT, 10),
          user: env.TEST_DB_USER,
          password: env.TEST_DB_PASSWORD,
          database: env.TEST_DB_NAME,
        },
      }),
    }),
  );

  const client = new Client({
    host: env.TEST_DB_HOST,
    port: parseInt(env.TEST_DB_PORT, 10),
    user: env.TEST_DB_USER,
    password: env.TEST_DB_PASSWORD,
    database: env.TEST_DB_NAME,
  });
  try {
    await client.connect();
  } catch (error) {
    await db.close();
    throw error;
  }

  _context = { db, client };
  return _context;
}

/**
 * Clean specific tables from the database.
 * Call this in beforeEach with the tables used in the test.
 */
export async function cleanTestData(
  tables: CleanableTable[] = [],
): Promise<void> {
  if (!_context) {
    throw new Error(
      "Test context not initialized. Call initTestContext first.",
    );
  }

  const tableNames = new Set<string>();
  for (const table of tables) {
    const tableName = table._.nameSql;
    if (typeof tableName === "string") {
      tableNames.add(`"${tableName.replace(/"/g, '""')}"`);
    } else {
      console.warn("Could not determine table name for cleanup:", table);
    }
  }
  if (tableNames.size === 0) return;

  await _context.client.query(
    `TRUNCATE TABLE ${[...tableNames].join(", ")} RESTART IDENTITY CASCADE`,
  );
}

/**
 * Cleanup and close the test context.
 * Call this in afterAll of test files.
 */
export async function destroyTestContext(): Promise<void> {
  if (_context) {
    const context = _context;
    _context = null;
    try {
      await context.client.end();
    } finally {
      await context.db.close();
    }
  }
}

/**
 * Get the current test db instance from the _context.
 */
export function getDb(): TestDb {
  if (!_context) {
    throw new Error(
      "Test context not initialized. Call initTestContext first.",
    );
  }
  return _context.db;
}

// Re-export schema for convenience
export { schema };
