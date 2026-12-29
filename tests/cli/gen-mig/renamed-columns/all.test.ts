/** Constraints follow a column rename in PostgreSQL, so they must not be re-created. */
import fs from "node:fs";
import path from "node:path";
import { MIGRATION_NAME_REGEX } from "durcno/migration";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rmSync, runDurcno } from "../../../helpers";
import { createTestDatabase, type TestDatabaseInfo } from "../../../shared-db";

vi.setConfig({ testTimeout: 30_000 });

describe("durcno generate - renamed columns with constraints", () => {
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

  /** The OID changes when a constraint is re-created. */
  async function getConstraints(target = database): Promise<{
    oids: Record<string, number>;
    definitions: Record<string, string>;
  }> {
    const client = new pg.Client(target.connectionString);
    await client.connect();
    const { rows } = await client.query(
      `SELECT conname, oid, pg_get_constraintdef(oid) AS definition
       FROM pg_constraint
       WHERE conrelid = 'items'::regclass AND contype IN ('p', 'u')`,
    );
    await client.end();
    return {
      oids: Object.fromEntries(rows.map((row) => [row.conname, row.oid])),
      definitions: Object.fromEntries(
        rows.map((row) => [row.conname, row.definition]),
      ),
    };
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

  const initial = {
    pk_items: "PRIMARY KEY (tenant_id, item_id)",
    unique_items_name_and_sku: "UNIQUE (name, sku)",
  };
  const renamed = {
    pk_items: "PRIMARY KEY (tenant_id, product_id)",
    unique_items_name_and_sku: "UNIQUE (name, code)",
  };
  const changed = {
    ...renamed,
    unique_items_name_and_sku: "UNIQUE (name, reference, tenant_id)",
  };

  it("[stage 1] should create the constraints", async () => {
    run(1, ["generate"]);
    run(1, ["migrate"]);
    expect((await getConstraints()).definitions).toEqual(initial);
  });

  it("[stage 2] should keep the constraints when renaming and rolling back", async () => {
    const { oids } = await getConstraints();

    run(2, [
      "generate",
      "--rename-column",
      "items.item_id=product_id",
      "--rename-column",
      "items.sku=code",
    ]);
    run(2, ["migrate"]);
    expect(await getConstraints()).toEqual({ oids, definitions: renamed });
    expect(run(2, ["generate"])).toContain("No changes detected");

    run(2, ["down", migrations()[1]]);
    expect(await getConstraints()).toEqual({ oids, definitions: initial });

    run(2, ["migrate"]);
    expect(await getConstraints()).toEqual({ oids, definitions: renamed });
  });

  it("[stage 3] should re-create only a constraint that also changed", async () => {
    const before = await getConstraints();

    run(3, ["generate", "--rename-column", "items.code=reference"]);
    run(3, ["migrate"]);
    const after = await getConstraints();
    expect(after.definitions).toEqual(changed);
    expect(after.oids.pk_items).toBe(before.oids.pk_items);
    expect(run(3, ["generate"])).toContain("No changes detected");

    run(3, ["down", migrations()[2]]);
    expect((await getConstraints()).definitions).toEqual(renamed);
  });

  it("should use the new column names when squashing", async () => {
    const names = migrations();
    run(3, ["squash", names[0], names[1]]);
    run(3, ["migrate"], squashedDatabase);
    expect((await getConstraints(squashedDatabase)).definitions).toEqual(
      changed,
    );
  });

  it("[stage 4] should rename a constraint that only got another name", async () => {
    run(3, ["migrate"]);
    const { oids } = await getConstraints();

    run(4, ["generate"]);
    run(4, ["migrate"]);
    const { unique_items_name_and_sku: definition, ...others } = changed;
    expect(await getConstraints()).toEqual({
      oids: {
        pk_items: oids.pk_items,
        unique_items_reference: oids.unique_items_name_and_sku,
      },
      definitions: { ...others, unique_items_reference: definition },
    });
    expect(run(4, ["generate"])).toContain("No changes detected");
  });
});
