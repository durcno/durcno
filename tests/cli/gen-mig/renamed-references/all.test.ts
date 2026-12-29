/** Foreign keys follow a renamed target in PostgreSQL, so they must not be re-created. */
import fs from "node:fs";
import path from "node:path";
import { MIGRATION_NAME_REGEX } from "durcno/migration";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rmSync, runDurcno } from "../../../helpers";
import { createTestDatabase, type TestDatabaseInfo } from "../../../shared-db";

vi.setConfig({ testTimeout: 30_000 });

describe("durcno generate - renamed foreign key targets", () => {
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
  async function getForeignKeys(target = database): Promise<{
    oids: Record<string, number>;
    definitions: Record<string, string>;
  }> {
    const client = new pg.Client(target.connectionString);
    await client.connect();
    const { rows } = await client.query(
      `SELECT conname, oid, pg_get_constraintdef(oid) AS definition
       FROM pg_constraint
       WHERE connamespace = 'public'::regnamespace AND contype = 'f'`,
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
    run(1, ["generate"]);
    run(1, ["migrate"]);
  }, 120000);

  afterAll(async () => {
    await database?.drop();
    await squashedDatabase?.drop();
  });

  /** Foreign keys of a stage; the one on the renamed table takes its name. */
  function definitions(table: string, column: string, onDelete = "CASCADE") {
    return {
      [`${table}_parent_id_fkey`]: `FOREIGN KEY (parent_id) REFERENCES ${table}(${column})`,
      posts_user_id_fkey: `FOREIGN KEY (user_id) REFERENCES ${table}(${column}) ON DELETE ${onDelete}`,
      posts_editor_id_fkey: `FOREIGN KEY (editor_id) REFERENCES ${table}(${column})`,
    };
  }

  it.each([
    {
      stage: 2,
      renamed: "table",
      flags: ["--rename-table", "users=accounts"],
      from: { table: "users", column: "id" },
      to: { table: "accounts", column: "id" },
    },
    {
      stage: 3,
      renamed: "column",
      flags: ["--rename-column", "accounts.id=account_id"],
      from: { table: "accounts", column: "id" },
      to: { table: "accounts", column: "account_id" },
    },
  ])(
    "[stage $stage] should keep foreign keys to a renamed $renamed",
    async ({ stage, flags, from, to }) => {
      const before = await getForeignKeys();
      expect(before.definitions).toEqual(definitions(from.table, from.column));
      const { [`${from.table}_parent_id_fkey`]: ownOid, ...oids } = before.oids;
      const after = {
        oids: { ...oids, [`${to.table}_parent_id_fkey`]: ownOid },
        definitions: definitions(to.table, to.column),
      };

      run(stage, ["generate", ...flags]);
      run(stage, ["migrate"]);
      expect(await getForeignKeys()).toEqual(after);
      expect(run(stage, ["generate"])).toContain("No changes detected");

      run(stage, ["down", migrations()[stage - 1]]);
      expect(await getForeignKeys()).toEqual(before);

      run(stage, ["migrate"]);
      expect(await getForeignKeys()).toEqual(after);
    },
  );

  it("[stage 4] should re-create only a foreign key that also changed", async () => {
    const before = await getForeignKeys();

    run(4, [
      "generate",
      "--rename-table",
      "accounts=members",
      "--rename-column",
      "members.account_id=member_id",
    ]);
    run(4, ["migrate"]);
    const after = await getForeignKeys();
    expect(after.definitions).toEqual(
      definitions("members", "member_id", "SET NULL"),
    );
    expect(after.oids.posts_editor_id_fkey).toBe(
      before.oids.posts_editor_id_fkey,
    );
    expect(after.oids.members_parent_id_fkey).toBe(
      before.oids.accounts_parent_id_fkey,
    );
    expect(after.oids.posts_user_id_fkey).not.toBe(
      before.oids.posts_user_id_fkey,
    );
    expect(run(4, ["generate"])).toContain("No changes detected");

    run(4, ["down", migrations()[3]]);
    expect((await getForeignKeys()).definitions).toEqual(before.definitions);
    run(4, ["migrate"]);
  });

  it("should reference the new names when squashing", async () => {
    const names = migrations();
    run(4, ["squash", names[0], names[2]]);
    run(4, ["migrate"], squashedDatabase);
    expect((await getForeignKeys(squashedDatabase)).definitions).toEqual(
      definitions("members", "member_id", "SET NULL"),
    );
  });
});
