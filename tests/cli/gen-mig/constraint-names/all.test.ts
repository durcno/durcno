/** Constraints follow renames, also when earlier migrations left the old names. */
import fs from "node:fs";
import path from "node:path";
import { MIGRATION_NAME_REGEX } from "durcno/migration";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rmSync, runDurcno } from "../../../helpers";
import { createTestDatabase, type TestDatabaseInfo } from "../../../shared-db";

vi.setConfig({ testTimeout: 30_000 });

describe("durcno generate - constraint names", () => {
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

  function editMigration(
    name: string,
    file: "up.ts" | "down.ts",
    edit: (source: string) => string,
  ): void {
    const filePath = path.join(migrationsDir, name, file);
    const source = fs.readFileSync(filePath, "utf8");
    const edited = edit(source);
    expect(edited).not.toBe(source);
    fs.writeFileSync(filePath, edited);
  }

  /** Turns a migration into one from before constraints were renamed. */
  function removeConstraintRenames(source: string): string {
    return source.replace(/\n\.renameConstraint\(.*\)/g, "");
  }

  /** Maps each unique and foreign key constraint to its column and action. */
  async function getConstraints(
    target = database,
  ): Promise<Record<string, string>> {
    const client = new pg.Client(target.connectionString);
    await client.connect();
    const { rows } = await client.query(
      `SELECT c.conname, a.attname || ' ' || c.contype::text || c.confdeltype::text AS definition
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype IN ('u', 'f')
       AND c.conrelid IN (to_regclass('public.users'), to_regclass('public.members'))`,
    );
    await client.end();
    return Object.fromEntries(rows.map((row) => [row.conname, row.definition]));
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

  const longName = "identifier_assigned_by_the_external_identity_provider_name";
  const initial = {
    users_api_key_id_key: "api_key_id u ",
    uq_code: "code u ",
    "users_backup-code_key": "backup-code u ",
    users_identifier_assigned_by_the_external_identity_provider_key: `${longName} u `,
    users_email_key: "email u ",
    users_author_id_fkey: "author_id fc",
  };
  // Stage 2 stands for a rename that ran before constraints were renamed
  const oldNames = {
    ...initial,
    users_email_key: "mail u ",
    users_author_id_fkey: "writer_id fc",
  };
  const members = {
    members_api_key_id_key: "api_key_id u ",
    uq_code: "code u ",
    "members_backup-code_key": "backup-code u ",
    members_identifier_assigned_by_the_external_identity_provid_key: `${longName} u `,
    members_email_key: "email u ",
    members_writer_id_fkey: "writer_id fc",
  };
  const stages: Record<string, string>[] = [
    initial,
    oldNames,
    { ...oldNames, users_email_key1: "email u " },
    { ...members, members_mail_key: "mail u " },
    { ...members, members_contact_key: "contact u " },
    { members_writer_id_fkey: "writer_id fn" },
  ];

  it.each([
    { stage: 1, flags: [] },
    {
      stage: 2,
      flags: [
        "--rename-column",
        "users.email=mail",
        "--rename-column",
        "users.author_id=writer_id",
      ],
    },
    { stage: 3, flags: [] },
    { stage: 4, flags: ["--rename-table", "users=members"] },
    { stage: 5, flags: ["--rename-column", "members.mail=contact"] },
    { stage: 6, flags: [] },
  ])("[stage $stage] should use the names in the database", async (test) => {
    run(test.stage, ["generate", ...test.flags]);

    const name = migrations()[test.stage - 1];
    if (test.stage === 1) {
      editMigration(name, "up.ts", (source) =>
        source.replace(
          /(\.column\("code", .*), \{ unique: true \}\)/,
          '$1)\n.uniqueConstraint("uq_code", ["code"])',
        ),
      );
    } else if (test.stage === 2) {
      editMigration(name, "up.ts", removeConstraintRenames);
      editMigration(name, "down.ts", removeConstraintRenames);
    }
    run(test.stage, ["migrate"]);

    expect(await getConstraints()).toEqual(stages[test.stage - 1]);
    expect(run(test.stage, ["generate"])).toContain("No changes detected");
    expect(run(test.stage, ["generate", "--check"])).toContain(
      "Migrations match the current schema",
    );
  });

  it("should only rename the constraints of the renamed column", () => {
    const up = fs.readFileSync(
      path.join(migrationsDir, migrations()[4], "up.ts"),
      "utf8",
    );
    expect(up.match(/\.renameConstraint\(.*\)/g)).toEqual([
      '.renameConstraint("members_mail_key", "members_contact_key")',
    ]);
  });

  it("should restore the names when rolling back and apply again", async () => {
    const names = migrations();
    for (const stage of [6, 5, 4, 3, 2]) {
      run(6, ["down", names[stage - 1]]);
      expect(await getConstraints()).toEqual(stages[stage - 2]);
    }

    run(6, ["migrate"]);
    expect(await getConstraints()).toEqual(stages[5]);
  });

  it("should keep the names when squashing", async () => {
    const names = migrations();
    run(6, ["squash", names[0], names[4]]);
    run(6, ["migrate"], squashedDatabase);
    expect(await getConstraints(squashedDatabase)).toEqual(stages[5]);

    run(6, ["down", names[5]], squashedDatabase);
    expect(await getConstraints(squashedDatabase)).toEqual(stages[4]);
  });
});
