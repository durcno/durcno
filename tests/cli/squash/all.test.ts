import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { MIGRATION_NAME_REGEX } from "durcno/migration";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cliBin, rmSync, runDurcno } from "../../helpers";
import { createTestDatabase, type TestDatabaseInfo } from "../../shared-db";

describe("durcno squash command", () => {
  const configPath = path.resolve(__dirname, "durcno.config.ts");
  const migrationsDir = path.resolve(__dirname, "migrations.test");

  let containerA: TestDatabaseInfo;
  let containerB: TestDatabaseInfo;
  let clientA: pg.Client;
  let clientB: pg.Client;

  let m1: string;
  let m2: string;
  let m3: string;
  let m4: string;
  let m5: string;
  let m6: string;
  let squash1: string;
  let squash2: string;
  let squash3: string;

  function environment(info: TestDatabaseInfo): Record<string, string> {
    return {
      ...process.env,
      DATABASE_PORT: String(info.port),
      DB_NAME: info.dbName,
    };
  }

  function getMigrationFolders(): string[] {
    if (!fs.existsSync(migrationsDir)) return [];
    return fs
      .readdirSync(migrationsDir)
      .filter((f) => MIGRATION_NAME_REGEX.test(f))
      .sort();
  }

  function findSquashFolders(): string[] {
    return getMigrationFolders().filter((folder) => {
      const metaPath = path.join(migrationsDir, folder, "meta.json");
      if (!fs.existsSync(metaPath)) return false;
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
        squashedFrom?: unknown;
      };
      return Array.isArray(meta.squashedFrom);
    });
  }

  function readMeta(folder: string): Record<string, unknown> {
    const metaPath = path.join(migrationsDir, folder, "meta.json");
    if (!fs.existsSync(metaPath)) return {};
    return JSON.parse(fs.readFileSync(metaPath, "utf8")) as Record<
      string,
      unknown
    >;
  }

  function runGenerate(version: number): { success: boolean; output: string } {
    try {
      const output = runDurcno(
        ["generate", "--config", configPath],
        {
          ...environment(containerA),
          MIGRATION_VERSION: String(version),
        },
        __dirname,
      );
      return { success: true, output };
    } catch (e) {
      return {
        success: false,
        output: e instanceof Error ? e.message : String(e),
      };
    }
  }

  function runMigrate(info: TestDatabaseInfo): {
    success: boolean;
    output: string;
  } {
    try {
      const output = runDurcno(
        ["migrate", "--config", configPath],
        environment(info),
        __dirname,
      );
      return { success: true, output };
    } catch (e) {
      return {
        success: false,
        output: e instanceof Error ? e.message : String(e),
      };
    }
  }

  function runStatus(
    info: TestDatabaseInfo,
    all = false,
  ): { success: boolean; output: string } {
    const args = ["status", "--config", configPath];
    if (all) args.push("--all");
    try {
      const output = runDurcno(args, environment(info), __dirname);
      return { success: true, output };
    } catch (e) {
      return {
        success: false,
        output: e instanceof Error ? e.message : String(e),
      };
    }
  }

  function runDown(
    name: string,
    info: TestDatabaseInfo,
  ): { success: boolean; output: string } {
    try {
      const output = runDurcno(
        ["down", name, "--config", configPath],
        environment(info),
        __dirname,
      );
      return { success: true, output };
    } catch (e) {
      return {
        success: false,
        output: e instanceof Error ? e.message : String(e),
      };
    }
  }

  function runSquash(
    start: string,
    end: string,
    opts?: { force?: boolean; dryRun?: boolean },
  ): { success: boolean; output: string } {
    const args = ["squash", start, end, "--config", configPath];
    if (opts?.force) args.push("--force");
    if (opts?.dryRun) args.push("--dry-run");
    try {
      const output = runDurcno(args, environment(containerA), __dirname);
      return { success: true, output };
    } catch (e) {
      return {
        success: false,
        output: e instanceof Error ? e.message : String(e),
      };
    }
  }

  function runPurge(opts?: { target?: string; dryRun?: boolean }): {
    success: boolean;
    output: string;
  } {
    const args = ["purge"];
    if (opts?.target) args.push(opts.target);
    args.push("--config", configPath);
    if (opts?.dryRun) args.push("--dry-run");
    try {
      const output = runDurcno(args, environment(containerA), __dirname);
      return { success: true, output };
    } catch (e) {
      return {
        success: false,
        output: e instanceof Error ? e.message : String(e),
      };
    }
  }

  function runGenerateCheck(version: number): {
    success: boolean;
    output: string;
  } {
    try {
      const output = runDurcno(
        ["generate", "--check", "--config", configPath],
        {
          ...environment(containerA),
          MIGRATION_VERSION: String(version),
        },
        __dirname,
      );
      return { success: true, output };
    } catch (e) {
      return {
        success: false,
        output: e instanceof Error ? e.message : String(e),
      };
    }
  }

  function writeMeta(folder: string, meta: Record<string, unknown>) {
    fs.writeFileSync(
      path.join(migrationsDir, folder, "meta.json"),
      JSON.stringify(meta, null, 2),
    );
  }

  function createFolder(name: string, meta?: Record<string, unknown>) {
    fs.mkdirSync(path.join(migrationsDir, name), { recursive: true });
    if (meta !== undefined) writeMeta(name, meta);
  }

  function parseMigrationNameMs(name: string): number {
    const match =
      /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})(\.\d{3}Z)$/.exec(name);
    if (!match) throw new Error(`Invalid migration name: ${name}`);
    return Date.parse(
      `${match[1]}T${match[2]}:${match[3]}:${match[4]}${match[5]}`,
    );
  }

  async function getRowState(
    client: pg.Client,
  ): Promise<{ name: string; squashedInto: string | null }[]> {
    const result = await client.query<{
      name: string;
      squashed_into: string | null;
    }>("SELECT name, squashed_into FROM durcno.migrations ORDER BY name");
    return result.rows.map((row) => ({
      name: row.name,
      squashedInto: row.squashed_into,
    }));
  }

  async function getActiveNames(client: pg.Client): Promise<string[]> {
    const result = await client.query<{ name: string }>(
      "SELECT name FROM durcno.migrations WHERE squashed_into IS NULL ORDER BY name",
    );
    return result.rows.map((row) => row.name);
  }

  async function hasTable(client: pg.Client, table: string): Promise<boolean> {
    const result = await client.query<{ exists: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = $1
      ) AS exists`,
      [table],
    );
    return result.rows[0]?.exists === true;
  }

  async function getColumns(
    client: pg.Client,
    table: string,
  ): Promise<string[]> {
    const result = await client.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1
       ORDER BY column_name`,
      [table],
    );
    return result.rows.map((row) => row.column_name);
  }

  beforeAll(async () => {
    rmSync(migrationsDir);

    containerA = await createTestDatabase(__filename);
    containerB = await createTestDatabase(__filename);

    clientA = new pg.Client(containerA.connectionString);
    clientB = new pg.Client(containerB.connectionString);
    await clientA.connect();
    await clientB.connect();
  }, 120000);

  afterAll(async () => {
    await clientA?.end().catch(console.error);
    await clientB?.end().catch(console.error);
    await containerA?.drop();
    await containerB?.drop();
  });

  // ── PHASE 1: Generate migrations; advance A to m3 and B only to m2 ──────────

  it("[gen 1] should generate and apply initial migration on both databases", () => {
    expect(runGenerate(1).success).toBe(true);
    const folders = getMigrationFolders();
    expect(folders).toHaveLength(1);
    m1 = folders[0] ?? "";

    expect(runMigrate(containerA).success).toBe(true);
    expect(runMigrate(containerB).success).toBe(true);
  });

  it("[gen 2] should generate and apply migration 2 on both databases", () => {
    expect(runGenerate(2).success).toBe(true);
    const folders = getMigrationFolders();
    expect(folders).toHaveLength(2);
    m2 = folders[1] ?? "";

    expect(runMigrate(containerA).success).toBe(true);
    expect(runMigrate(containerB).success).toBe(true);
  });

  it("[gen 3] should generate migration 3 and apply it only on database A", () => {
    expect(runGenerate(3).success).toBe(true);
    const folders = getMigrationFolders();
    expect(folders).toHaveLength(3);
    m3 = folders[2] ?? "";

    expect(runMigrate(containerA).success).toBe(true);
  });

  // ── PHASE 2: Squash validation ─────────────────────────────────────────────

  it("[error] should fail when start migration does not exist", () => {
    const result = runSquash("1999-01-01T00-00-00.000Z", m2);
    expect(result.success).toBe(false);
    expect(result.output).toContain("not found");
    expect(getMigrationFolders()).toHaveLength(3);
  });

  it("[error] should fail when end migration does not exist", () => {
    const result = runSquash(m1, "2099-01-01T00-00-00.000Z");
    expect(result.success).toBe(false);
    expect(result.output).toContain("not found");
    expect(getMigrationFolders()).toHaveLength(3);
  });

  it("[error] should fail when start comes after end", () => {
    const result = runSquash(m3, m1);
    expect(result.success).toBe(false);
    expect(result.output).toContain("must come before");
    expect(getMigrationFolders()).toHaveLength(3);
  });

  it("[error] should exit when only one migration in range", () => {
    const result = runSquash(m1, m1);
    expect(result.success).toBe(true);
    expect(result.output).toContain("Nothing to squash");
    expect(getMigrationFolders()).toHaveLength(3);
  });

  // ── PHASE 3: Non-destructive squash with custom statements ─────────────────

  let m2UpContent = "";

  it("[custom] should inject custom statement into migration 2", () => {
    const upPath = path.join(migrationsDir, m2, "up.ts");
    const originalContent = fs.readFileSync(upPath, "utf8");
    m2UpContent = originalContent.replace(
      /];(\s*)$/,
      `  ddl.custom("SELECT 1;"),\n];$1`,
    );
    fs.writeFileSync(upPath, m2UpContent);
    expect(fs.readFileSync(upPath, "utf8")).toContain(
      'ddl.custom("SELECT 1;")',
    );
  });

  it("[custom] should fail without --force and leave files untouched", () => {
    const result = runSquash(m1, m3);
    expect(result.success).toBe(false);
    expect(result.output).toContain("Custom statements");
    expect(result.output).toContain("--force");
    expect(getMigrationFolders()).toHaveLength(3);
    expect(fs.readFileSync(path.join(migrationsDir, m2, "up.ts"), "utf8")).toBe(
      m2UpContent,
    );
  });

  it("[custom] should create a new squash folder and keep originals with --force", async () => {
    const m1UpBefore = fs.readFileSync(
      path.join(migrationsDir, m1, "up.ts"),
      "utf8",
    );
    const m3UpBefore = fs.readFileSync(
      path.join(migrationsDir, m3, "up.ts"),
      "utf8",
    );

    const result = runSquash(m1, m3, { force: true });
    expect(result.success).toBe(true);
    expect(result.output).toContain("SQUASHED");

    const folders = getMigrationFolders();
    expect(folders).toHaveLength(4);

    const squashes = findSquashFolders();
    expect(squashes).toHaveLength(1);
    squash1 = squashes[0] ?? "";

    // Original folders and their up/down files remain untouched.
    expect(folders).toContain(m1);
    expect(folders).toContain(m2);
    expect(folders).toContain(m3);
    expect(fs.readFileSync(path.join(migrationsDir, m1, "up.ts"), "utf8")).toBe(
      m1UpBefore,
    );
    expect(fs.readFileSync(path.join(migrationsDir, m2, "up.ts"), "utf8")).toBe(
      m2UpContent,
    );
    expect(fs.readFileSync(path.join(migrationsDir, m3, "up.ts"), "utf8")).toBe(
      m3UpBefore,
    );

    expect(readMeta(m1).squashedInto).toBe(squash1);
    expect(readMeta(m2).squashedInto).toBe(squash1);
    expect(readMeta(m3).squashedInto).toBe(squash1);

    const squashMeta = readMeta(squash1);
    expect(squashMeta.squashedFrom).toEqual([m1, m2, m3]);
    expect(parseMigrationNameMs(squash1)).toBeGreaterThanOrEqual(
      parseMigrationNameMs(m3) + 1000,
    );
    expect(parseMigrationNameMs(squash1)).toBeLessThan(
      parseMigrationNameMs(m3) + 2000,
    );

    // squash itself does not connect to or mutate the databases.
    expect((await getRowState(clientA)).map((r) => r.name)).toEqual([
      m1,
      m2,
      m3,
    ]);
    expect((await getRowState(clientB)).map((r) => r.name)).toEqual([m1, m2]);
  }, 30000);

  it("[state] should check active migrations against the current schema", () => {
    expect(runGenerateCheck(3).success).toBe(true);

    const mismatch = runGenerateCheck(2);
    expect(mismatch.success).toBe(false);
    expect(mismatch.output).toContain("do not match the current schema");
    expect(mismatch.output).toContain("durcno generate");
  });

  it("[generate] should ignore contents of replaced migrations", () => {
    const m3UpPath = path.join(migrationsDir, m3, "up.ts");
    const original = fs.readFileSync(m3UpPath, "utf8");
    try {
      fs.writeFileSync(
        m3UpPath,
        "throw new Error('should not be imported');\n",
      );
      const result = runGenerate(3);
      expect(result.success).toBe(true);
      expect(result.output).toContain("No changes detected");
    } finally {
      fs.writeFileSync(m3UpPath, original);
    }
  }, 30000);

  it("[validation] should reject inconsistent squash metadata", () => {
    const s1MetaPath = path.join(migrationsDir, squash1, "meta.json");
    const m2MetaPath = path.join(migrationsDir, m2, "meta.json");
    const s1Original = fs.readFileSync(s1MetaPath, "utf8");
    const m2Original = fs.readFileSync(m2MetaPath, "utf8");
    const fakeSquash = "2099-01-01T00-00-00.000Z";
    const fakeTarget = "2098-01-01T00-00-00.000Z";
    const interleaved = new Date(parseMigrationNameMs(m1) + 1)
      .toISOString()
      .replaceAll(":", "-");
    const cleanup: string[] = [fakeSquash, fakeTarget, interleaved];

    try {
      // Pointer to squash not listed in its squashedFrom manifest.
      writeMeta(squash1, {
        ...readMeta(squash1),
        squashedFrom: [m1, m3],
      });
      const notListed = runGenerateCheck(3);
      expect(notListed.success).toBe(false);
      expect(notListed.output).toContain(
        'not listed in its "squashedFrom" manifest',
      );
      fs.writeFileSync(s1MetaPath, s1Original);

      // Manifest entry whose existing folder no longer points back.
      const m2Meta = { ...readMeta(m2) };
      delete m2Meta.squashedInto;
      writeMeta(m2, m2Meta);
      const reassigned = runGenerateCheck(3);
      expect(reassigned.success).toBe(false);
      expect(reassigned.output).toContain(
        `expects "${m2}" to point to it via "squashedInto"`,
      );
      fs.writeFileSync(m2MetaPath, m2Original);

      // Squash folder without squashedFrom metadata.
      writeMeta(squash1, {});
      const legacy = runGenerateCheck(3);
      expect(legacy.success).toBe(false);
      expect(legacy.output).toContain('has no "squashedFrom" manifest');
      fs.writeFileSync(s1MetaPath, s1Original);

      // Overlapping manifests claiming the same migration.
      createFolder(fakeSquash, { squashedFrom: [m2] });
      const overlap = runGenerateCheck(3);
      expect(overlap.success).toBe(false);
      expect(overlap.output).toContain("listed as replaced by both squash");
      fs.rmSync(path.join(migrationsDir, fakeSquash), {
        recursive: true,
        force: true,
      });

      // Orphaned squash manifest whose replacement folder exists unlinked.
      createFolder(fakeTarget);
      createFolder(fakeSquash, { squashedFrom: [fakeTarget] });
      const orphan = runGenerateCheck(3);
      expect(orphan.success).toBe(false);
      expect(orphan.output).toContain(
        `expects "${fakeTarget}" to point to it via "squashedInto"`,
      );
      fs.rmSync(path.join(migrationsDir, fakeSquash), {
        recursive: true,
        force: true,
      });
      fs.rmSync(path.join(migrationsDir, fakeTarget), {
        recursive: true,
        force: true,
      });

      // Active migration sorted inside the replaced range.
      expect(parseMigrationNameMs(interleaved)).toBeLessThan(
        parseMigrationNameMs(m2),
      );
      createFolder(interleaved);
      const interleaving = runGenerateCheck(3);
      expect(interleaving.success).toBe(false);
      expect(interleaving.output).toContain(
        `sorts inside the range replaced by squash "${squash1}"`,
      );
    } finally {
      fs.writeFileSync(s1MetaPath, s1Original);
      fs.writeFileSync(m2MetaPath, m2Original);
      for (const folder of cleanup) {
        fs.rmSync(path.join(migrationsDir, folder), {
          recursive: true,
          force: true,
        });
      }
    }
  });

  it("[custom] should report adoptable/partial states in status before adoption", () => {
    const statusA = runStatus(containerA);
    expect(statusA.success).toBe(true);
    expect(statusA.output).toContain(
      `◆ adoptable  ${squash1}  3 of 3 originals applied`,
    );
    expect(statusA.output).toContain("1 adoptable. Run durcno migrate");

    const statusB = runStatus(containerB, true);
    expect(statusB.success).toBe(true);
    expect(statusB.output).toContain(
      [
        `◐ partial    ${squash1}  2 of 3 originals applied`,
        `  ├ squashed ${m1}  applied`,
        `  ├ squashed ${m2}  applied`,
        `  └ squashed ${m3}  not applied`,
        "",
        "1 partial. Run durcno migrate",
      ].join("\n"),
    );
  }, 30000);

  it("[adopt] should refuse adoption when tracking table lacks squashed_into", async () => {
    await clientA.query(
      "ALTER TABLE durcno.migrations DROP COLUMN squashed_into",
    );
    try {
      const result = runMigrate(containerA);
      expect(result.success).toBe(false);
      expect(result.output).toContain("missing the squashed_into column");
      expect(result.output).toContain("revision before the squash");

      const rows = await clientA.query<{ name: string }>(
        "SELECT name FROM durcno.migrations ORDER BY name",
      );
      expect(rows.rows.map((row) => row.name).sort()).toEqual(
        [m1, m2, m3].sort(),
      );
    } finally {
      await clientA.query(
        "ALTER TABLE durcno.migrations ADD COLUMN squashed_into varchar(100)",
      );
    }
  });

  it("[adopt] should adopt the squash on A without re-running SQL", async () => {
    const result = runMigrate(containerA);
    expect(result.success).toBe(true);
    expect(result.output).toContain("adopted squash of 3");

    expect(await getActiveNames(clientA)).toEqual([squash1]);
    const rowsA = await getRowState(clientA);
    expect(rowsA).toHaveLength(4);
    for (const old of [m1, m2, m3]) {
      expect(rowsA.find((row) => row.name === old)?.squashedInto).toBe(squash1);
    }
    expect(rowsA.find((row) => row.name === squash1)?.squashedInto).toBeNull();

    expect(await hasTable(clientA, "users")).toBe(true);
    expect(await hasTable(clientA, "posts")).toBe(true);
    expect(await getColumns(clientA, "users")).toContain("bio");
  });

  it("[lock] should report waiting for another migration run", async () => {
    const lockKey =
      "hashtextextended(current_database() || ':durcno.migrations', 0)";
    await clientA.query(`SELECT pg_advisory_lock(${lockKey})`);
    const child = spawn(
      process.execPath,
      [cliBin, "migrate", "--config", configPath],
      { env: environment(containerA), cwd: __dirname },
    );
    try {
      const exitCode = new Promise((resolve) => child.on("exit", resolve));
      await new Promise<void>((resolve, reject) => {
        let output = "";
        child.stdout.on("data", (chunk) => {
          output += chunk;
          if (output.includes("Waiting for another migration run")) resolve();
        });
        child.on("exit", () => reject(new Error(`Did not wait: ${output}`)));
      });
      expect(child.exitCode).toBeNull();

      await clientA.query(`SELECT pg_advisory_unlock(${lockKey})`);
      expect(await exitCode).toBe(0);
    } finally {
      child.kill();
      await clientA.query("SELECT pg_advisory_unlock_all()");
    }

    expect(runMigrate(containerA).output).not.toContain("Waiting for another");
  }, 30000);

  it("[adopt] should finish old chain then adopt on partially applied B", async () => {
    const result = runMigrate(containerB);
    expect(result.success).toBe(true);
    expect(result.output).toContain(m3);
    expect(result.output).toContain("adopted squash of 3");

    expect(await getActiveNames(clientB)).toEqual([squash1]);
    const rowsB = await getRowState(clientB);
    expect(rowsB).toHaveLength(4);
    for (const old of [m1, m2, m3]) {
      expect(rowsB.find((row) => row.name === old)?.squashedInto).toBe(squash1);
    }
    expect(rowsB.find((row) => row.name === squash1)?.squashedInto).toBeNull();
    expect(await hasTable(clientB, "posts")).toBe(true);
  });

  it("[status] should show applied squash and replaced history with --all", () => {
    const status = runStatus(containerA, true);
    expect(status.success).toBe(true);
    expect(status.output).toMatch(
      new RegExp(
        `✔ applied    ${squash1}  \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}  squash of 3\\n  ├ squashed ${m1}\\n`,
      ),
    );
    expect(status.output).toContain("\n1 applied.");
    expect(status.output).not.toContain("Run durcno migrate");

    expect(runStatus(containerA).output).not.toContain(m1);
  }, 30000);

  it("[gen 4-6] should generate remaining migrations from the squashed baseline", () => {
    expect(runGenerate(4).success).toBe(true);
    m4 =
      getMigrationFolders().find(
        (name) => name !== m1 && name !== m2 && name !== m3 && name !== squash1,
      ) ?? "";

    expect(runGenerate(5).success).toBe(true);
    const foldersAfter5 = getMigrationFolders();
    m5 =
      foldersAfter5.find(
        (name) =>
          name !== m1 &&
          name !== m2 &&
          name !== m3 &&
          name !== squash1 &&
          name !== m4,
      ) ?? "";

    expect(runGenerate(6).success).toBe(true);
    const foldersAfter6 = getMigrationFolders();
    m6 =
      foldersAfter6.find(
        (name) =>
          name !== m1 &&
          name !== m2 &&
          name !== m3 &&
          name !== squash1 &&
          name !== m4 &&
          name !== m5,
      ) ?? "";

    expect(foldersAfter6).toHaveLength(7);
  }, 30000);

  // ── PHASE 4: Squashing an unapplied middle range preserves ordering ────────

  it("[unapplied] should squash m4..m5 while keeping m6 active", async () => {
    const result = runSquash(m4, m5);
    expect(result.success).toBe(true);

    expect(getMigrationFolders()).toHaveLength(8);
    const squashes = findSquashFolders();
    expect(squashes).toHaveLength(2);
    squash2 = squashes.find((name) => name !== squash1) ?? "";

    expect(readMeta(m4).squashedInto).toBe(squash2);
    expect(readMeta(m5).squashedInto).toBe(squash2);
    expect(readMeta(m6).squashedInto).toBeUndefined();

    // DB rows must still be untouched before migrate.
    expect(await getActiveNames(clientA)).toEqual([squash1]);
  });

  it("[unapplied] should generate without changes using resolver ordering", () => {
    const result = runGenerate(6);
    expect(result.success).toBe(true);
    expect(result.output).toContain("No changes detected");
    expect(getMigrationFolders()).toHaveLength(8);
  }, 30000);

  it("[unapplied] should apply squash then later active migration in order", async () => {
    const result = runMigrate(containerA);
    expect(result.success).toBe(true);
    expect(result.output).toContain(squash2);
    expect(result.output).toContain(m6);

    expect(await getActiveNames(clientA)).toEqual(
      [squash1, m6, squash2].sort(),
    );
    const rows = await getRowState(clientA);
    expect(rows.find((row) => row.name === m4)).toBeUndefined();
    expect(rows.find((row) => row.name === m5)).toBeUndefined();
    expect(rows.find((row) => row.name === m6)?.squashedInto).toBeNull();

    expect(await hasTable(clientA, "comments")).toBe(true);
    expect(await getColumns(clientA, "posts")).toContain("views");
    expect(await getColumns(clientA, "posts")).toContain("slug");
  });

  // ── PHASE 5: Squashing a squash, adoption, and down boundaries ─────────────

  it("[transitive] should squash a prior squash and another migration", () => {
    const result = runSquash(squash2, m6);
    expect(result.success).toBe(true);

    expect(getMigrationFolders()).toHaveLength(9);
    const squashes = findSquashFolders();
    expect(squashes).toHaveLength(3);
    squash3 =
      squashes.find((name) => name !== squash1 && name !== squash2) ?? "";

    expect(readMeta(squash2).squashedInto).toBe(squash3);
    expect(readMeta(m6).squashedInto).toBe(squash3);
    // Earlier pointers stay in place; resolution follows the chain.
    expect(readMeta(m4).squashedInto).toBe(squash2);
    expect(readMeta(m5).squashedInto).toBe(squash2);
  });

  it("[transitive] should generate without changes after transitive squash", () => {
    const result = runGenerate(6);
    expect(result.success).toBe(true);
    expect(result.output).toContain("No changes detected");
  }, 30000);

  it("[transitive] should adopt the new squash over active children", async () => {
    // Nested squashes count their originals, not the inner squash itself.
    const adoptable = runStatus(containerA, true);
    expect(adoptable.output).toContain(
      [
        `◆ adoptable  ${squash3}  3 of 3 originals applied`,
        `  ├ squashed ${squash2}  applied`,
        `  │ ├ squashed ${m4}`,
        `  │ └ squashed ${m5}`,
        `  └ squashed ${m6}  applied`,
      ].join("\n"),
    );
    expect(runStatus(containerB).output).toContain(
      `○ pending    ${squash3}  squash of 3`,
    );

    const result = runMigrate(containerA);
    expect(result.success).toBe(true);
    expect(result.output).toContain("adopted squash of 3");

    expect(await getActiveNames(clientA)).toEqual([squash1, squash3].sort());
    const rows = await getRowState(clientA);
    expect(rows.find((row) => row.name === squash2)?.squashedInto).toBe(
      squash3,
    );
    expect(rows.find((row) => row.name === m6)?.squashedInto).toBe(squash3);
  }, 30000);

  it("[error] should reject boundaries that cut inside a squash group", () => {
    const result = runSquash(m4, squash3);
    expect(result.success).toBe(false);
    expect(result.output).toContain("was squashed into");
    expect(result.output).toContain("Use");
  });

  it("[down] should reject rolling back a squashed migration", () => {
    const result = runDown(m4, containerA);
    expect(result.success).toBe(false);
    expect(result.output).toContain("was squashed into");
    expect(result.output).toContain("Roll back");
  });

  it("[down] should reject rolling back a squashed squash", () => {
    const result = runDown(squash2, containerA);
    expect(result.success).toBe(false);
    expect(result.output).toContain("was squashed into");
  });

  it("[down] should roll back the active squash and its whole range", async () => {
    const result = runDown(squash3, containerA);
    expect(result.success).toBe(true);
    expect(result.output).toContain("REVERTED");

    expect(await getActiveNames(clientA)).toEqual([squash1]);
    const rows = await getRowState(clientA);
    expect(rows.find((row) => row.name === squash3)).toBeUndefined();
    // Superseded historical rows stay in place.
    expect(rows.find((row) => row.name === squash2)?.squashedInto).toBe(
      squash3,
    );
    expect(rows.find((row) => row.name === m6)?.squashedInto).toBe(squash3);

    expect(await hasTable(clientA, "comments")).toBe(false);
    expect(await getColumns(clientA, "users")).toContain("bio");
  });

  it("[down] should reapply the squash freshly after rollback", async () => {
    const result = runMigrate(containerA);
    expect(result.success).toBe(true);

    expect(await getActiveNames(clientA)).toEqual([squash1, squash3].sort());
    const rows = await getRowState(clientA);
    expect(rows.find((row) => row.name === squash3)?.squashedInto).toBeNull();
    expect(await hasTable(clientA, "comments")).toBe(true);
    expect(await getColumns(clientA, "posts")).toContain("slug");
  });

  it("[unsquash] should reapply originals after rolling back and removing a squash", async () => {
    expect(runDown(squash3, containerA).success).toBe(true);

    const squashDir = path.join(migrationsDir, squash3);
    const backupDir = path.join(migrationsDir, "squash-backup");
    const originals = [squash2, m6];
    const metas = originals.map((name) => readMeta(name));
    fs.renameSync(squashDir, backupDir);
    try {
      for (const [i, name] of originals.entries()) {
        const { squashedInto: _, ...meta } = metas[i] ?? {};
        writeMeta(name, meta);
      }

      // A failed history write must roll the schema change back with it.
      await clientA.query(`
        CREATE FUNCTION reject_history() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'history rejected'; END $$;
        CREATE TRIGGER reject_history BEFORE INSERT ON durcno.migrations
        FOR EACH ROW EXECUTE FUNCTION reject_history();
      `);
      const rejected = runMigrate(containerA);
      await clientA.query("DROP FUNCTION reject_history CASCADE");
      expect(rejected.success).toBe(false);
      expect(rejected.output).toContain("history rejected");
      expect(await hasTable(clientA, "comments")).toBe(false);
      const rows = await getRowState(clientA);
      expect(rows.find((row) => row.name === squash2)?.squashedInto).toBe(
        squash3,
      );

      // Rows left behind by the rolled-back squash must not block reapplying.
      expect(runMigrate(containerA).success).toBe(true);
      expect(await getActiveNames(clientA)).toEqual(
        [squash1, ...originals].sort(),
      );
      expect(await hasTable(clientA, "comments")).toBe(true);
    } finally {
      fs.renameSync(backupDir, squashDir);
      for (const [i, name] of originals.entries()) {
        writeMeta(name, metas[i] ?? {});
      }
    }

    expect(runMigrate(containerA).success).toBe(true);
    expect(await getActiveNames(clientA)).toEqual([squash1, squash3].sort());
  }, 30000);

  it("[dry-run] should not write files when previewing a squash", () => {
    const before = getMigrationFolders();
    const result = runSquash(squash1, squash3, { dryRun: true });
    expect(result.success).toBe(true);
    expect(result.output).toContain("[DRY RUN]");
    expect(getMigrationFolders()).toEqual(before);
  });

  it("[stale] should warn about applied rows with no migration folder", async () => {
    const staleName = "1999-01-01T00-00-00.000Z";
    await clientA.query('INSERT INTO durcno.migrations ("name") VALUES ($1)', [
      staleName,
    ]);
    try {
      const status = runStatus(containerA);
      expect(status.success).toBe(true);
      expect(status.output).toContain("Applied migrations not found");
      expect(status.output).toContain(staleName);

      const migrate = runMigrate(containerA);
      expect(migrate.success).toBe(true);
      expect(migrate.output).toContain("Applied migrations not found");
      expect(migrate.output).toContain(staleName);
    } finally {
      await clientA.query('DELETE FROM durcno.migrations WHERE "name" = $1', [
        staleName,
      ]);
    }
  });

  it("[final] should detect no changes at the end", () => {
    const result = runGenerate(6);
    expect(result.output).toContain("No changes detected");
    expect(getMigrationFolders()).toHaveLength(9);
  }, 30000);

  it("[purge] should preview without deleting folders", () => {
    const before = getMigrationFolders();
    const result = runPurge({ dryRun: true });
    expect(result.success).toBe(true);
    expect(result.output).toContain("[DRY RUN]");
    expect(getMigrationFolders()).toEqual(before);
    expect(runGenerateCheck(6).success).toBe(true);
  });

  it("[purge] should purge only the replaced folders of one squash", () => {
    const result = runPurge({ target: squash1 });
    expect(result.success).toBe(true);
    expect(result.output).toContain("[PURGED]");

    const folders = getMigrationFolders();
    expect(folders).not.toContain(m1);
    expect(folders).not.toContain(m2);
    expect(folders).not.toContain(m3);
    expect(folders).toHaveLength(6);

    expect(readMeta(squash1).squashedFrom).toEqual([m1, m2, m3]);
    expect(runGenerateCheck(6).success).toBe(true);
  });

  it("[purge] should purge all remaining replaced folders", () => {
    const result = runPurge();
    expect(result.success).toBe(true);
    expect(result.output).toContain("[PURGED]");

    expect(getMigrationFolders()).toEqual([squash1, squash3].sort());
    expect(readMeta(squash3).squashedFrom).toEqual([squash2, m6]);
    expect(runGenerateCheck(6).success).toBe(true);
  });

  it("[purge] should reject pending squash when stale applied rows exist", async () => {
    await clientA.query(
      'UPDATE durcno.migrations SET "squashed_into" = $2 WHERE "name" = $1',
      [squash3, "hidden"],
    );
    await clientA.query('INSERT INTO durcno.migrations ("name") VALUES ($1)', [
      m4,
    ]);
    try {
      const result = runMigrate(containerA);
      expect(result.success).toBe(false);
      expect(result.output).toContain("active applied migrations not found");
      expect(result.output).toContain(m4);
    } finally {
      await clientA.query('DELETE FROM durcno.migrations WHERE "name" = $1', [
        m4,
      ]);
      await clientA.query(
        'UPDATE durcno.migrations SET "squashed_into" = NULL WHERE "name" = $1',
        [squash3],
      );
    }
  });

  it("[purge] should report logical replacement count when adopting", async () => {
    await clientA.query(
      'UPDATE durcno.migrations SET "squashed_into" = NULL WHERE "name" = $1',
      [squash2],
    );
    await clientA.query(
      'UPDATE durcno.migrations SET "squashed_into" = NULL WHERE "name" = $1',
      [m6],
    );
    await clientA.query(
      'UPDATE durcno.migrations SET "squashed_into" = $2 WHERE "name" = $1',
      [squash3, "hidden"],
    );

    // A purged inner squash counts as one: its own manifest is gone.
    expect(runStatus(containerA).output).toContain(
      `◆ adoptable  ${squash3}  2 of 2 originals applied`,
    );
    const result = runMigrate(containerA);
    expect(result.success).toBe(true);
    expect(result.output).toContain("adopted squash of 2 migrations");
    expect(await getActiveNames(clientA)).toEqual([squash1, squash3].sort());
  });

  it("[purge] should reject a squash that still needs a purged migration", async () => {
    await clientA.query(
      'UPDATE durcno.migrations SET "squashed_into" = $2 WHERE "name" = $1',
      [squash1, "hidden"],
    );
    await clientA.query(
      'UPDATE durcno.migrations SET "squashed_into" = NULL WHERE "name" = $1',
      [m1],
    );
    try {
      const result = runMigrate(containerA);
      expect(result.success).toBe(false);
      expect(result.output).toContain(
        `Purged migrations still needed by this database: ${m2}, ${m3}.`,
      );

      const status = runStatus(containerA, true);
      expect(status.success).toBe(true);
      expect(status.output).toContain(
        [
          `✖ blocked    ${squash1}  1 of 3 originals applied`,
          `  ├ purged   ${m1}  applied`,
          `  ├ purged   ${m2}  not applied`,
        ].join("\n"),
      );
      expect(status.output).toContain(
        `Purged migrations still needed by this database: ${m2}, ${m3}.`,
      );
      expect(status.output).not.toContain("Run durcno migrate to update");
    } finally {
      await clientA.query(
        'UPDATE durcno.migrations SET "squashed_into" = NULL WHERE "name" = $1',
        [squash1],
      );
      await clientA.query(
        'UPDATE durcno.migrations SET "squashed_into" = $2 WHERE "name" = $1',
        [m1, squash1],
      );
    }
  }, 30000);

  it("[purge] should still generate without changes after purging", () => {
    const result = runGenerate(6);
    expect(result.success).toBe(true);
    expect(result.output).toContain("No changes detected");
    expect(getMigrationFolders()).toEqual([squash1, squash3].sort());
  }, 30000);

  it("[purge] should apply the surviving squash on a fresh database", async () => {
    const result = runMigrate(containerB);
    expect(result.success).toBe(true);
    expect(await getActiveNames(clientB)).toEqual([squash1, squash3].sort());
    expect(await hasTable(clientB, "comments")).toBe(true);
    expect(await getColumns(clientB, "posts")).toContain("slug");
    expect(runStatus(containerB).success).toBe(true);
  });
});
