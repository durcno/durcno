import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATION_NAME_REGEX } from "durcno/migration";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rmSync, runDurcno } from "../../../helpers";

describe("durcno squash with PGlite", () => {
  const configPath = path.resolve(__dirname, "durcno.config.ts");
  const migrationsDir = path.resolve(__dirname, "migrations.test");
  let tempDir: string;
  let dbPath: string;

  function run(stage: number, ...args: string[]): string {
    return runDurcno(
      [...args, "--config", configPath],
      { ...process.env, STAGE: String(stage), PGLITE_DB_PATH: dbPath },
      __dirname,
    );
  }

  function getMigrationFolders(): string[] {
    return fs
      .readdirSync(migrationsDir)
      .filter((name) => MIGRATION_NAME_REGEX.test(name))
      .sort();
  }

  beforeAll(() => {
    rmSync(migrationsDir);
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "durcno-squash-pglite-"));
    dbPath = path.join(tempDir, "db");
  });

  afterAll(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("should apply a squashed migration on a fresh database", async () => {
    run(1, "generate");
    run(2, "generate");
    const [first = "", second = ""] = getMigrationFolders();
    run(2, "squash", first, second);
    const squashed = getMigrationFolders().at(-1) ?? "";

    // PGlite rejects joined scripts, so the squash must keep its defaults.
    for (const file of ["up.ts", "down.ts"]) {
      expect(
        fs.readFileSync(path.join(migrationsDir, squashed, file), "utf8"),
      ).toContain('execution: "sequential"');
    }

    expect(run(2, "migrate")).toContain(squashed);

    const db = new PGlite(dbPath);
    try {
      const tables = await db.query<{ tablename: string }>(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
      );
      expect(tables.rows.map((row) => row.tablename)).toEqual([
        "posts",
        "users",
      ]);
    } finally {
      await db.close();
    }
  }, 30000);
});
