import fs from "node:fs";
import path from "node:path";
import { MIGRATION_NAME_REGEX } from "durcno/migration";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rmSync, runDurcno } from "../../../helpers";
import { createTestDatabase, type TestDatabaseInfo } from "../../../shared-db";

vi.setConfig({ testTimeout: 30_000 });

describe("durcno generate - sequence changes", () => {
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

  function latestMigration(): string {
    return fs
      .readdirSync(migrationsDir)
      .filter((f) => MIGRATION_NAME_REGEX.test(f))
      .sort()
      .at(-1) as string;
  }

  /** `bigint` options come back as strings. */
  async function getSequence() {
    const { rows } = await client.query(
      `SELECT seqstart, seqincrement, seqmin, seqmax, seqcycle, seqcache,
              (SELECT last_value FROM order_seq)
       FROM pg_sequence WHERE seqrelid = 'order_seq'::regclass`,
    );
    return rows[0];
  }

  const stages = [
    {
      seqstart: "100",
      seqincrement: "5",
      seqmin: "10",
      seqmax: "1000",
      seqcycle: true,
      seqcache: "10",
      last_value: "300",
    },
    {
      seqstart: "1",
      seqincrement: "2",
      seqmin: "1",
      seqmax: "5000",
      seqcycle: false,
      seqcache: "1",
      last_value: "300",
    },
    {
      seqstart: "500",
      seqincrement: "-1",
      seqmin: "-9223372036854775808",
      seqmax: "500",
      seqcycle: false,
      seqcache: "1",
      last_value: "300",
    },
  ];

  beforeAll(async () => {
    rmSync(migrationsDir);
    database = await createTestDatabase(__filename);
    client = new pg.Client(database.connectionString);
    await client.connect();
    run(1, ["generate"]);
    run(1, ["migrate"]);
    await client.query("SELECT setval('order_seq', 300)");
  }, 120000);

  afterAll(async () => {
    await client?.end();
    await database?.drop();
  });

  it.each([
    [2, "{ increment: 2, maxValue: 5000 }"],
    [3, "{ increment: -1, maxValue: 500 }"],
  ])("[stage %i] should alter the sequence in place", async (stage, opts) => {
    run(stage, ["generate"]);
    const up = fs.readFileSync(
      path.join(migrationsDir, latestMigration(), "up.ts"),
      "utf8",
    );
    expect(up).toContain(`ddl.alterSequence("public", "order_seq", ${opts})`);
    expect(up).not.toContain("plain_seq");

    run(stage, ["migrate"]);
    expect(await getSequence()).toEqual(stages[stage - 1]);
    run(stage, ["generate", "--check"]);
  });

  it("should restore the previous options when rolling back", async () => {
    run(3, ["down", latestMigration()]);
    expect(await getSequence()).toEqual(stages[1]);
  });
});
