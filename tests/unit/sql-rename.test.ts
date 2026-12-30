import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { renameSqlColumns } from "../../src/migration/sql-rename";
import {
  COLUMNS,
  createSqlDb,
  EXPRESSIONS,
  quote,
  storedForm,
} from "./sql-expressions";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

describe("renameSqlColumns", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createSqlDb();
  });

  afterAll(async () => {
    await db.close();
  });

  it.each(Object.keys(COLUMNS))(
    "renames %s like PostgreSQL",
    async (column) => {
      const newName = 'new "x';
      // How PostgreSQL stores each check after it renamed the column itself
      for (const [i, sql] of EXPRESSIONS.entries()) {
        await db.query(`ALTER TABLE t ADD CONSTRAINT c${i} CHECK (${sql}\n)`);
      }
      await db.query(
        `ALTER TABLE t RENAME COLUMN ${quote(column)} TO ${quote(newName)}`,
      );
      const { rows } = await db.query<{ name: string; def: string }>(
        `SELECT conname AS name, pg_get_constraintdef(oid) AS def
       FROM pg_constraint WHERE conrelid = 't'::regclass AND contype = 'c'`,
      );
      const expected = new Map(rows.map(({ name, def }) => [name, def]));

      const wrong: string[] = [];
      for (const [i, sql] of EXPRESSIONS.entries()) {
        const renamed = renameSqlColumns(sql, { [column]: newName });
        if ((await storedForm(db, renamed)) !== expected.get(`c${i}`)) {
          wrong.push(`${sql}  ->  ${renamed}`);
        }
        await db.query(`ALTER TABLE t DROP CONSTRAINT c${i}`);
      }
      await db.query(
        `ALTER TABLE t RENAME COLUMN ${quote(newName)} TO ${quote(column)}`,
      );
      expect(wrong).toEqual([]);
    },
  );

  it.each([
    ["swapped names", "a > b", { a: "b", b: "a" }, `"b" > "a"`],
    ["spaces and comments", "a /* a */ > 1", { a: "b" }, `"b" /* a */ > 1`],
    ["unquoted keywords", `user = "user"`, { user: "x" }, `user = "x"`],
    ["malformed SQL", "a = 'a", { a: "b" }, "a = 'a"],
    ["inherited keys", "constructor > 1", {}, "constructor > 1"],
  ])("handles %s", (_, sql, renames, expected) => {
    expect(renameSqlColumns(sql, renames)).toBe(expected);
  });
});
