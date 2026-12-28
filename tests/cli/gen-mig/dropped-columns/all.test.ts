/** PostgreSQL drops a column's constraints with it, so they must go first. */
import fs from "node:fs";
import path from "node:path";
import { MIGRATION_NAME_REGEX } from "durcno/migration";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rmSync, runDurcno } from "../../../helpers";
import { createTestDatabase, type TestDatabaseInfo } from "../../../shared-db";

vi.setConfig({ testTimeout: 30_000 });

describe("durcno generate - dropped columns with constraints", () => {
  const configPath = path.resolve(__dirname, "durcno.config.ts");
  const migrationsDir = path.resolve(__dirname, "migrations.test");

  let database: TestDatabaseInfo;
  let client: pg.Client;

  function run(stage: number, ...args: string[]): string {
    return runDurcno(
      [...args, "--config", configPath],
      {
        ...process.env,
        STAGE: String(stage),
        DATABASE_PORT: String(database.port),
        DB_NAME: database.dbName,
      },
      __dirname,
    );
  }

  async function getItems(): Promise<{
    columns: string[];
    constraints: string[];
  }> {
    const { rows } = await client.query(
      `SELECT
         ARRAY(SELECT attname::text FROM pg_attribute
           WHERE attrelid = 'items'::regclass AND attnum > 0 AND NOT attisdropped
           ORDER BY attname) AS columns,
         ARRAY(SELECT conname::text FROM pg_constraint
           WHERE conrelid = 'items'::regclass AND contype IN ('p', 'u', 'c')
           ORDER BY conname) AS constraints`,
    );
    return rows[0];
  }

  beforeAll(async () => {
    rmSync(migrationsDir);
    database = await createTestDatabase(__filename);
    client = new pg.Client(database.connectionString);
    await client.connect();
  }, 120000);

  afterAll(async () => {
    await client?.end().catch(console.error);
    await database?.drop();
  });

  const initial = {
    columns: ["item_id", "min_price", "name", "price", "sku", "tenant_id"],
    constraints: [
      "check_items_min_price",
      "pk_items",
      "unique_items_name_and_sku",
    ],
  };
  const dropped = { columns: ["name", "price", "tenant_id"], constraints: [] };

  it.each([
    { stage: 1, expected: initial },
    { stage: 2, expected: dropped },
  ])("[stage $stage] should generate and apply", async (test) => {
    run(test.stage, "generate");
    run(test.stage, "migrate");

    expect(await getItems()).toEqual(test.expected);
    expect(run(test.stage, "generate")).toContain("No changes detected");
  });

  it("should restore columns and constraints when rolling back", async () => {
    const latest = fs
      .readdirSync(migrationsDir)
      .filter((f) => MIGRATION_NAME_REGEX.test(f))
      .sort()
      .at(-1);
    if (!latest) throw new Error("No migration folders found");

    run(2, "down", latest);
    expect(await getItems()).toEqual(initial);

    run(2, "migrate");
    expect(await getItems()).toEqual(dropped);
  });
});
