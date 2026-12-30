import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rmSync, runDurcno } from "../../../helpers";
import { createTestDatabase, type TestDatabaseInfo } from "../../../shared-db";

describe("durcno generate - computed columns", () => {
  const configPath = path.resolve(__dirname, "durcno.config.ts");

  let database: TestDatabaseInfo;
  let client: pg.Client;

  const run = (...args: string[]) =>
    runDurcno(
      [...args, "--config", configPath],
      {
        ...process.env,
        DATABASE_PORT: String(database.port),
        DB_NAME: database.dbName,
      },
      __dirname,
    );

  beforeAll(async () => {
    rmSync(path.resolve(__dirname, "migrations.test"));
    database = await createTestDatabase(__filename);
    client = new pg.Client(database.connectionString);
    await client.connect();
  }, 120000);

  afterAll(async () => {
    await client?.end();
    await database?.drop();
  });

  it("should create stored and virtual columns", async () => {
    run("generate");
    run("migrate");

    const { rows: columns } = await client.query({
      text: `SELECT attname, attgenerated FROM pg_attribute
             WHERE attrelid = 'computed'::regclass AND attgenerated <> ''
             ORDER BY attnum`,
      rowMode: "array",
    });
    expect(columns).toEqual([
      ["stored", "s"],
      ["virtual", "v"],
    ]);

    await client.query("INSERT INTO computed (base) VALUES (7)");
    const { rows } = await client.query("SELECT * FROM computed");
    expect(rows).toEqual([
      expect.objectContaining({
        stored: "7-7",
        virtual: 14,
      }),
    ]);
  });
});
