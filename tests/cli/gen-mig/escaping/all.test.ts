/** biome-ignore-all lint/suspicious/noTemplateCurlyInString: values under test */
/**
 * Values containing quotes, backslashes, backticks, `${` or CRLF must survive
 * schema -> migration file -> SQL unchanged.
 */
import fs from "node:fs";
import path from "node:path";
import { MIGRATION_NAME_REGEX } from "durcno/migration";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rmSync, runDurcno } from "../../../helpers";
import { createTestDatabase, type TestDatabaseInfo } from "../../../shared-db";

describe("durcno generate - escaping", () => {
  const configPath = path.resolve(__dirname, "durcno.config.ts");
  const migrationsDir = path.resolve(__dirname, "migrations.test");

  let containerInfo: TestDatabaseInfo;
  let client: pg.Client;

  function run(stage: number, ...args: string[]): string {
    return runDurcno(
      [...args, "--config", configPath],
      {
        ...process.env,
        STAGE: String(stage),
        DATABASE_PORT: String(containerInfo.port),
        DB_NAME: containerInfo.dbName,
      },
      __dirname,
    );
  }

  async function insertItem(code: string) {
    const result = await client.query(
      "INSERT INTO items (code) VALUES ($1) RETURNING *",
      [code],
    );
    return result.rows[0];
  }

  async function getLabels(): Promise<string[]> {
    const result = await client.query(
      "SELECT unnest(enum_range(NULL::label))::text AS label",
    );
    return result.rows.map((row) => row.label);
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

  it("[stage 1] should preserve values when creating entities", async () => {
    run(1, "generate");
    run(1, "migrate");

    expect(await getLabels()).toEqual(["it's", 'say "hi"', "back\\slash"]);
    expect(await insertItem("123")).toMatchObject({
      label: "it's",
      data: { a: 1 },
      note: "a\\b `c` ${d}\r\ne",
      digits: "123",
    });
    await expect(insertItem("ddd")).rejects.toThrow(/items_code_check/);
    await client.query("DELETE FROM items");
  });

  it("[stage 2] should preserve values when altering entities", async () => {
    run(2, "generate");
    run(2, "migrate");

    expect(await getLabels()).toEqual([
      "it's",
      "o'clock",
      'say "hi"',
      "back\\slash",
    ]);
    expect(await insertItem("12-3")).toMatchObject({
      data: { a: 'q"\\d', b: "it's `x` ${y}" },
      note: 'x\\y "z" `c` ${d}\r\ne',
      digits: "123",
      extra: "\\d `e` ${f}",
    });
    await expect(insertItem("123")).rejects.toThrow(/items_code_check/);
    await client.query("DELETE FROM items");
  });

  it("should replay migrations without drift", () => {
    expect(run(2, "generate")).toContain("No changes detected");
  });

  it("should restore values when rolling back", async () => {
    const latest = fs
      .readdirSync(migrationsDir)
      .filter((f) => MIGRATION_NAME_REGEX.test(f))
      .sort()
      .at(-1);
    run(2, "down", latest ?? "");

    expect(await insertItem("123")).toMatchObject({
      data: { a: 1 },
      note: "a\\b `c` ${d}\r\ne",
    });
  });
});
