/** PostgreSQL keeps constraint names through renames, so migrations must too. */
import fs from "node:fs";
import path from "node:path";
import { MIGRATION_NAME_REGEX } from "durcno/migration";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rmSync, runDurcno } from "../../../helpers";
import { createTestDatabase, type TestDatabaseInfo } from "../../../shared-db";

vi.setConfig({ testTimeout: 30_000 });

describe("durcno generate - constraint names", () => {
  const configPath = path.resolve(__dirname, "durcno.config.ts");
  const migrationsDir = path.resolve(__dirname, "migrations.test");

  let database: TestDatabaseInfo;
  let squashedDatabase: TestDatabaseInfo;

  function run(stage: number, args: string[], target = database): string {
    return runDurcno(
      [...args, "--config", configPath],
      {
        ...process.env,
        STAGE: String(stage),
        DATABASE_PORT: String(target.port),
        DB_NAME: target.dbName,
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

  /** Maps each unique and foreign key constraint to its column and action. */
  async function getConstraints(
    target = database,
  ): Promise<Record<string, string>> {
    const client = new pg.Client(target.connectionString);
    await client.connect();
    const { rows } = await client.query(
      `SELECT c.conname, a.attname || ' ' || c.contype || c.confdeltype AS definition
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype IN ('u', 'f')
       AND c.conrelid IN (to_regclass('public.users'), to_regclass('public.members'))`,
    );
    await client.end();
    return Object.fromEntries(rows.map((row) => [row.conname, row.definition]));
  }

  beforeAll(async () => {
    rmSync(migrationsDir);
    database = await createTestDatabase(__filename);
    squashedDatabase = await createTestDatabase(__filename);
  }, 120000);

  afterAll(async () => {
    await database?.drop();
    await squashedDatabase?.drop();
  });

  const unchanged = {
    users_api_key_id_key: "api_key_id u ",
    "users_backup-code_key": "backup-code u ",
    users_code_key: "code u ",
    users_identifier_assigned_by_the_external_identity_provider_key:
      "identifier_assigned_by_the_external_identity_provider_name u ",
  };
  const renamed = {
    ...unchanged,
    users_email_key: "mail u ",
    users_author_id_fkey: "writer_id fc",
  };
  const added = { ...renamed, users_email_key1: "email u " };
  const stages = [
    {
      ...unchanged,
      users_email_key: "email u ",
      users_author_id_fkey: "author_id fc",
    },
    renamed,
    added,
    added,
    { users_author_id_fkey: "writer_id fn" },
  ];

  it.each([
    { stage: 1, flags: [] },
    {
      stage: 2,
      flags: [
        "--rename-column",
        "users.email=mail",
        "--rename-column",
        "users.author_id=writer_id",
      ],
    },
    { stage: 3, flags: [] },
    { stage: 4, flags: ["--rename-table", "users=members"] },
    { stage: 5, flags: [] },
  ])("[stage $stage] should use the names in the database", async (test) => {
    run(test.stage, ["generate", ...test.flags]);
    run(test.stage, ["migrate"]);

    expect(await getConstraints()).toEqual(stages[test.stage - 1]);
    expect(run(test.stage, ["generate"])).toContain("No changes detected");
    expect(run(test.stage, ["generate", "--check"])).toContain(
      "Migrations match the current schema",
    );
  });

  it("should restore the names when rolling back and apply again", async () => {
    const names = migrations();
    for (const stage of [5, 4, 3, 2]) {
      run(5, ["down", names[stage - 1]]);
      expect(await getConstraints()).toEqual(stages[stage - 2]);
    }

    run(5, ["migrate"]);
    expect(await getConstraints()).toEqual(stages[4]);
  });

  it("should keep the names when squashing", async () => {
    const names = migrations();
    run(5, ["squash", names[0], names[3]]);
    run(5, ["migrate"], squashedDatabase);
    expect(await getConstraints(squashedDatabase)).toEqual(stages[4]);

    run(5, ["down", names[4]], squashedDatabase);
    expect(await getConstraints(squashedDatabase)).toEqual(stages[3]);
  });
});
