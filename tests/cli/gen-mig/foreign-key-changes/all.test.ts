/** Foreign keys are added, changed and dropped, in an order that can run. */
import fs from "node:fs";
import path from "node:path";
import { MIGRATION_NAME_REGEX } from "durcno/migration";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rmSync, runDurcno } from "../../../helpers";
import { createTestDatabase, type TestDatabaseInfo } from "../../../shared-db";

describe("durcno generate - foreign key changes", () => {
  const configPath = path.resolve(__dirname, "durcno.config.ts");
  const migrationsDir = path.resolve(__dirname, "migrations.test");

  let containerInfo: TestDatabaseInfo;
  let client: pg.Client;

  function run(stage: number, ...args: string[]): string {
    return runScenario("", stage, ...args);
  }

  function runScenario(
    scenario: string,
    stage: number,
    ...args: string[]
  ): string {
    return runDurcno(
      [...args, "--config", configPath],
      {
        ...process.env,
        STAGE: String(stage),
        SCENARIO: scenario,
        DATABASE_PORT: String(containerInfo.port),
        DB_NAME: containerInfo.dbName,
      },
      __dirname,
    );
  }

  function latestMigration(): string {
    const latest = fs
      .readdirSync(migrationsDir)
      .filter((f) => MIGRATION_NAME_REGEX.test(f))
      .sort()
      .at(-1);
    if (!latest) throw new Error("No migration was generated");
    return latest;
  }

  function readLatest(file: "up.ts" | "down.ts"): string {
    return fs.readFileSync(
      path.join(migrationsDir, latestMigration(), file),
      "utf-8",
    );
  }

  /** Maps each foreign key on posts to its `pg_constraint.confdeltype`. */
  async function getForeignKeys(): Promise<Record<string, string>> {
    const result = await client.query(
      `SELECT conname, confdeltype::text AS action FROM pg_constraint
       WHERE contype = 'f' AND conrelid = 'public.posts'::regclass`,
    );
    return Object.fromEntries(
      result.rows.map((row) => [row.conname, row.action]),
    );
  }

  /** The names of the foreign keys on all tables. */
  async function getForeignKeyNames(): Promise<string[]> {
    const { rows } = await client.query(
      `SELECT conname FROM pg_constraint
       WHERE contype = 'f' AND connamespace = 'public'::regnamespace
       ORDER BY conname`,
    );
    return rows.map(({ conname }) => conname);
  }

  beforeAll(async () => {
    rmSync(migrationsDir);
    containerInfo = await createTestDatabase(__filename);
    client = new pg.Client(containerInfo.connectionString);
    await client.connect();
  }, 120000);

  afterAll(async () => {
    await client?.end().catch(console.error);
    await containerInfo?.drop();
  });

  const author = { posts_author_id_fkey: "c" };
  const added = 'col("public", "users", "id"))';
  const changed = 'col("public", "users", "id").onDelete("SET NULL"))';

  it.each([
    {
      stage: 1,
      up: 'references: col("public", "users", "id").onDelete("CASCADE") }',
      down: null,
      foreignKeys: author,
    },
    {
      stage: 2,
      up: added,
      down: null,
      foreignKeys: { ...author, posts_editor_id_fkey: "a" },
    },
    {
      stage: 3,
      up: changed,
      down: added,
      foreignKeys: { ...author, posts_editor_id_fkey: "n" },
    },
    { stage: 4, up: null, down: changed, foreignKeys: author },
  ])(
    "[stage $stage] should generate and apply foreign keys",
    async ({ stage, up, down, foreignKeys }) => {
      run(stage, "generate");

      for (const [file, expected] of [
        ["up.ts", up],
        ["down.ts", down],
      ] as const) {
        const content = readLatest(file);
        expect(content).not.toContain('"schema":');
        if (expected === null) {
          // `col` is imported only when it is used
          expect(content).not.toMatch(/\bcol\b/);
        } else {
          expect(content).toContain("import { col, type DDLStatement,");
          expect(content).toContain(expected);
        }
      }

      run(stage, "migrate");
      expect(await getForeignKeys()).toEqual(foreignKeys);
      expect(run(stage, "generate")).toContain("No changes detected");
    },
  );

  it.each([
    {
      scenario: "cycle",
      added: ["players_team_id_fkey", "teams_leader_id_fkey"],
    },
    { scenario: "column", removed: "towns_country_code_fkey" },
    { scenario: "table", removed: "books_author_id_fkey" },
    { scenario: "self", added: ["folders_parent_code_fkey"] },
    { scenario: "generated" },
  ])(
    "should apply and roll back the $scenario scenario",
    async ({ scenario, added = [], removed }) => {
      const before = await getForeignKeyNames();
      runScenario(scenario, 4, "generate", "--yes");
      const name = latestMigration();
      try {
        runScenario(scenario, 4, "migrate");
        try {
          runScenario(scenario, 4, "generate", "--check");
          expect(await getForeignKeyNames()).toEqual(
            [...before.filter((key) => key !== removed), ...added].sort(),
          );
        } finally {
          runScenario(scenario, 4, "down", name);
        }
        expect(await getForeignKeyNames()).toEqual(before);
      } finally {
        rmSync(path.join(migrationsDir, name));
      }
    },
  );

  it("should restore the foreign key when rolling back", async () => {
    run(4, "down", latestMigration());

    expect(await getForeignKeys()).toEqual({
      ...author,
      posts_editor_id_fkey: "n",
    });
  });
});
