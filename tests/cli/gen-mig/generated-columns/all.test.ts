/** A generated column is re-created to change its expression, with all that uses it. */
import fs from "node:fs";
import path from "node:path";
import { MIGRATION_NAME_REGEX } from "durcno/migration";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rmSync, runDurcno } from "../../../helpers";
import { createTestDatabase, type TestDatabaseInfo } from "../../../shared-db";

vi.setConfig({ testTimeout: 30_000 });

type Catalog = { name: string; oid: number; definition: string }[];

describe("durcno generate - generated columns", () => {
  const configPath = path.resolve(__dirname, "durcno.config.ts");
  const migrationsDir = path.resolve(__dirname, "migrations.test");

  let database: TestDatabaseInfo;
  let client: pg.Client;

  function run(scenario: string, args: string[]): string {
    return runDurcno(
      [...args, "--config", configPath],
      {
        ...process.env,
        SCENARIO: scenario,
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

  /** The columns, constraints and indexes of every table. */
  async function getCatalog(): Promise<Catalog> {
    const { rows } = await client.query(
      `SELECT attrelid::regclass || '.' || attname AS name, 0 AS oid,
              concat_ws(' ', format_type(atttypid, atttypmod), attnotnull,
                        attgenerated, pg_get_expr(adbin, adrelid)) AS definition
       FROM pg_attribute
       JOIN pg_class ON pg_class.oid = attrelid AND relkind = 'r'
       LEFT JOIN pg_attrdef ON adrelid = attrelid AND adnum = attnum
       WHERE relnamespace = 'public'::regnamespace
         AND attnum > 0 AND NOT attisdropped
       UNION ALL
       SELECT 'constraint ' || conname, oid::int,
              conrelid::regclass || ' ' || pg_get_constraintdef(oid)
       FROM pg_constraint
       WHERE connamespace = 'public'::regnamespace AND contype <> 'n'
       UNION ALL
       SELECT indexrelid::regclass::text, indexrelid::int,
              pg_get_indexdef(indexrelid)
       FROM pg_index JOIN pg_class ON pg_class.oid = indexrelid
       WHERE relnamespace = 'public'::regnamespace
       ORDER BY 1`,
    );
    return rows;
  }

  const withoutOids = (catalog: Catalog) =>
    catalog.map(({ name, definition }) => `${name}: ${definition}`);

  /** Applies the change of a scenario, runs `verify`, and rolls it back. */
  async function runScenario(
    scenario: string,
    generateArgs: string[],
    verify: (result: {
      output: string;
      before: Catalog;
      after: Catalog;
    }) => Promise<void>,
  ): Promise<void> {
    const before = await getCatalog();
    const output = run(scenario, ["generate", ...generateArgs]);
    const name = migrations()[1];
    const folder = path.join(migrationsDir, name);
    try {
      run(scenario, ["migrate"]);
      try {
        run(scenario, ["generate", "--check"]);
        await verify({ output, before, after: await getCatalog() });
      } finally {
        run(scenario, ["down", name]);
      }
      expect(withoutOids(await getCatalog())).toEqual(withoutOids(before));
    } finally {
      rmSync(folder);
    }
  }

  async function select(query: string): Promise<unknown[]> {
    const { rows } = await client.query({ text: query, rowMode: "array" });
    return rows;
  }

  beforeAll(async () => {
    rmSync(migrationsDir);
    database = await createTestDatabase(__filename);
    client = new pg.Client(database.connectionString);
    await client.connect();
    run("", ["generate"]);
    run("", ["migrate"]);
    await client.query(`
      INSERT INTO expression (a) VALUES (7);
      INSERT INTO renamed (base) VALUES (7);
      INSERT INTO retyped (base) VALUES (71);
      INSERT INTO converted (base) VALUES (7);
      INSERT INTO attached (base, result) VALUES (7, 100);
      INSERT INTO detached (base) VALUES (7);
      INSERT INTO virtual (base) VALUES (7);
    `);
  }, 120000);

  afterAll(async () => {
    await client?.end();
    await database?.drop();
  });

  it("should ignore changes that only affect formatting", () => {
    expect(run("formatted", ["generate"])).toContain("No changes detected");
  });

  it("should re-create everything that uses a changed column", async () => {
    await runScenario("expression", ["--yes"], async (result) => {
      expect(await select("SELECT result FROM expression")).toEqual([[15]]);

      const { before, after } = result;
      const dependents = (catalog: Catalog) =>
        withoutOids(catalog).filter((row) => !/^expression\.\w+:/.test(row));
      expect(dependents(after)).toEqual(dependents(before));

      // Only what uses the column is re-created
      const oldOids = new Set(before.map(({ oid }) => oid));
      expect(
        after.filter(({ oid }) => !oldOids.has(oid)).map(({ name }) => name),
      ).toEqual([
        "constraint expression_refs_result_fkey",
        "constraint expression_result_check",
        "constraint expression_result_key",
        "constraint result_id",
        "constraint result_limit",
        "constraint result_raw",
        "expression_result_index",
        "expression_result_key",
        "result_expression",
        "result_id",
        "result_partial",
      ]);
      expect(result.output).not.toContain("Warning");
    });
  });

  it("should use the new name of a renamed column", async () => {
    const args = ["--rename-column", "renamed.base=source"];
    await runScenario("renamed", args, async () => {
      expect(await select("SELECT source, result FROM renamed")).toEqual([
        [7, 21],
      ]);
    });
  });

  it("should change the type of a column that a generated one uses", async () => {
    await runScenario("retyped", [], async ({ after }) => {
      expect(await select("SELECT base, result FROM retyped")).toEqual([
        ["71", "7"],
      ]);
      expect(after.map(({ name }) => name)).toContain("retyped_result_index");
    });
  });

  it("should recompute the values when the type changes", async () => {
    await runScenario("converted", [], async ({ output }) => {
      expect(await select("SELECT third, copy FROM converted")).toEqual([
        ["2.3333", 7],
      ]);
      expect(output).not.toContain("Warning");
    });
  });

  it("should warn when a plain column becomes a generated one", async () => {
    await runScenario("attached", [], async ({ output }) => {
      expect(await select("SELECT result FROM attached")).toEqual([[14]]);
      expect(output).toMatch(/Warning: .*public\.attached\.result/);
    });
  });

  it("should keep the values when a column stops being generated", async () => {
    await runScenario("detached", [], async ({ output, before, after }) => {
      expect(await select("SELECT result FROM detached")).toEqual([[14]]);
      expect(output).not.toContain("Warning");
      const indexOid = (catalog: Catalog) =>
        catalog.find(({ name }) => name === "detached_result_index")?.oid;
      expect(indexOid(after)).toBe(indexOid(before));
    });
  });

  it("should re-create virtual columns", async () => {
    await runScenario("virtual", [], async ({ output }) => {
      expect(await select("SELECT stored, plain FROM virtual")).toEqual([
        [14, null],
      ]);
      expect(output).toMatch(/Warning: .*public\.virtual\.plain/);
      expect(output).not.toContain("public.virtual.stored");
    });
  });

  it("should drop a generated column before the column it uses", async () => {
    await runScenario("dropped", [], async ({ after }) => {
      const columns = after.filter(({ name }) => name.startsWith("dropped."));
      expect(columns.map(({ name }) => name)).toEqual(["dropped.id"]);
    });
  });
});
