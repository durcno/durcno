import fs from "node:fs";
import path from "node:path";
import { MIGRATION_NAME_REGEX } from "durcno/migration";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rmSync, runDurcno } from "../../../helpers";
import { createTestDatabase, type TestDatabaseInfo } from "../../../shared-db";

vi.setConfig({ testTimeout: 30_000 });

describe("durcno generate - expression changes", () => {
  const configPath = path.resolve(__dirname, "durcno.config.ts");
  const migrationsDir = path.resolve(__dirname, "migrations.test");

  let database: TestDatabaseInfo;
  let client: pg.Client;

  function run(stage: number, args: string[]): string {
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

  function migrations(): string[] {
    return fs
      .readdirSync(migrationsDir)
      .filter((f) => MIGRATION_NAME_REGEX.test(f))
      .sort();
  }

  /** The default, check and indexes as PostgreSQL stores them. */
  async function getDefinitions(): Promise<string[]> {
    const { rows } = await client.query<{ def: string }>(
      `SELECT pg_get_expr(adbin, adrelid) AS def FROM pg_attrdef
        WHERE adrelid = 'items'::regclass
       UNION ALL
       SELECT pg_get_constraintdef(oid) FROM pg_constraint
        WHERE conname = 'items_name_check'
       UNION ALL
       SELECT pg_get_indexdef(indexrelid) FROM pg_index
        WHERE indrelid = 'items'::regclass AND NOT indisprimary
       ORDER BY 1`,
    );
    return rows.map(({ def }) => def);
  }

  beforeAll(async () => {
    rmSync(migrationsDir);
    database = await createTestDatabase(__filename);
    client = new pg.Client(database.connectionString);
    await client.connect();
    run(1, ["generate"]);
    run(1, ["migrate"]);
  }, 120000);

  afterAll(async () => {
    await client?.end();
    await database?.drop();
  });

  it("should ignore changes that only affect formatting", () => {
    const before = migrations();
    expect(run(2, ["generate"])).toContain("No changes detected");
    run(2, ["generate", "--check"]);
    expect(migrations()).toEqual(before);
  });

  it("should detect every change in meaning and roll it back", async () => {
    const before = await getDefinitions();
    run(3, ["generate"]);
    run(3, ["migrate"]);
    run(3, ["generate", "--check"]);

    const after = await getDefinitions();
    expect(after).toHaveLength(4);
    expect(after.filter((def) => before.includes(def))).toEqual([]);

    run(3, ["down", migrations().at(-1) as string]);
    expect(await getDefinitions()).toEqual(before);
  });
});
