/** Checks and indexes follow a rename in PostgreSQL, so they must not be re-created. */
import fs from "node:fs";
import path from "node:path";
import { MIGRATION_NAME_REGEX } from "durcno/migration";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rmSync, runDurcno } from "../../../helpers";
import { createTestDatabase, type TestDatabaseInfo } from "../../../shared-db";

vi.setConfig({ testTimeout: 30_000 });

describe("durcno generate - renames with checks and indexes", () => {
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

  /** The OID changes when a check or index is re-created. */
  async function getObjects(target = database): Promise<{
    oids: Record<string, number>;
    definitions: Record<string, string>;
  }> {
    const client = new pg.Client(target.connectionString);
    await client.connect();
    const { rows } = await client.query(
      `SELECT conname AS name, oid, pg_get_constraintdef(oid) AS definition
       FROM pg_constraint
       WHERE contype = 'c' AND conrelid IN (to_regclass('orders'), to_regclass('bills'))
       UNION ALL
       SELECT indexrelid::regclass::text, indexrelid, pg_get_indexdef(indexrelid)
       FROM pg_index
       WHERE NOT indisprimary AND indrelid IN (to_regclass('orders'), to_regclass('bills'))
       UNION ALL
       SELECT 'twice', 0, pg_get_expr(adbin, adrelid)
       FROM pg_attrdef JOIN pg_attribute ON attrelid = adrelid AND attnum = adnum
       WHERE attname = 'twice'`,
    );
    await client.end();
    return {
      oids: Object.fromEntries(rows.map((row) => [row.name, row.oid])),
      definitions: Object.fromEntries(
        rows.map((row) => [row.name, row.definition]),
      ),
    };
  }

  const definitions = (table: string, column: string, limit = 1000) => ({
    amount_limit: `CHECK ((${column} < ${limit}))`,
    amount_region: `CHECK (((${column} > 5) OR (region <> 'amount'::text)))`,
    [`${table}_${column}_check`]: `CHECK ((${column} > 0))`,
    [`${table}_${column}_region_index`]: `CREATE INDEX ${table}_${column}_region_index ON public.${table} USING btree (${column}, region)`,
    amount_expression: `CREATE INDEX amount_expression ON public.${table} USING btree (((${column} + 1))) WHERE (${column} > 10)`,
    twice: `(${column} * 2)`,
  });

  /** OIDs keyed by a name without the table and column, which change. */
  const stableOids = (
    oids: Record<string, number>,
    table: string,
    column: string,
  ) =>
    Object.fromEntries(
      Object.entries(oids).map(([name, oid]) => [
        name.replace(`${table}_${column}_`, ""),
        oid,
      ]),
    );

  beforeAll(async () => {
    rmSync(migrationsDir);
    database = await createTestDatabase(__filename);
    squashedDatabase = await createTestDatabase(__filename);
  }, 120000);

  afterAll(async () => {
    await database?.drop();
    await squashedDatabase?.drop();
  });

  it("[stage 1] should create the checks and indexes", async () => {
    run(1, ["generate"]);
    run(1, ["migrate"]);
    expect((await getObjects()).definitions).toEqual(
      definitions("orders", "amount"),
    );
  });

  it("[stage 2] should keep them when renaming and rolling back", async () => {
    const before = await getObjects();
    const oids = stableOids(before.oids, "orders", "amount");

    run(2, ["generate", "--rename-column", "orders.amount=total"]);
    run(2, ["migrate"]);
    const after = await getObjects();
    expect(after.definitions).toEqual(definitions("orders", "total"));
    expect(stableOids(after.oids, "orders", "total")).toEqual(oids);
    expect(run(2, ["generate"])).toContain("No changes detected");

    run(2, ["down", migrations()[1]]);
    expect(await getObjects()).toEqual(before);

    run(2, ["migrate"]);
    expect(await getObjects()).toEqual(after);
  });

  it("[stage 3] should re-create only a check that also changed", async () => {
    const before = await getObjects();

    run(3, ["generate", "--rename-column", "orders.total=sum"]);
    run(3, ["migrate"]);
    const after = await getObjects();
    expect(after.definitions).toEqual(definitions("orders", "sum", 2000));
    const { amount_limit: oldOid, ...kept } = stableOids(
      before.oids,
      "orders",
      "total",
    );
    const { amount_limit: newOid, ...oids } = stableOids(
      after.oids,
      "orders",
      "sum",
    );
    expect(oids).toEqual(kept);
    expect(newOid).not.toBe(oldOid);
    expect(run(3, ["generate"])).toContain("No changes detected");

    run(3, ["down", migrations()[2]]);
    expect((await getObjects()).definitions).toEqual(before.definitions);
    run(3, ["migrate"]);
  });

  it("[stage 4] should keep them when the table is renamed", async () => {
    const before = await getObjects();

    run(4, ["generate", "--rename-table", "orders=bills"]);
    run(4, ["migrate"]);
    const after = await getObjects();
    expect(after.definitions).toEqual(definitions("bills", "sum", 2000));
    expect(stableOids(after.oids, "bills", "sum")).toEqual(
      stableOids(before.oids, "orders", "sum"),
    );
    expect(run(4, ["generate"])).toContain("No changes detected");

    run(4, ["down", migrations()[3]]);
    expect(await getObjects()).toEqual(before);
  });

  it("should use the new names when squashing", async () => {
    const names = migrations();
    run(4, ["squash", names[0], names[3]]);
    run(4, ["migrate"], squashedDatabase);
    expect((await getObjects(squashedDatabase)).definitions).toEqual(
      definitions("bills", "sum", 2000),
    );
  });
});
