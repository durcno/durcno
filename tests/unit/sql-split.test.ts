import { describe, expect, it } from "vitest";
import { splitSqlScript } from "../../src/cli/sql-split";

describe("splitSqlScript", () => {
  it("splits on top-level semicolons", () => {
    expect(splitSqlScript("select 1; select 2;")).toEqual([
      { type: "sql", sql: "select 1" },
      { type: "sql", sql: "select 2" },
    ]);
  });

  it("keeps semicolons inside strings and quoted identifiers", () => {
    expect(splitSqlScript(`select 'a;b', "c;d";`)).toEqual([
      { type: "sql", sql: `select 'a;b', "c;d"` },
    ]);
  });

  it("handles escaped quotes", () => {
    expect(splitSqlScript("select 'it''s; fine';")).toEqual([
      { type: "sql", sql: "select 'it''s; fine'" },
    ]);
    expect(splitSqlScript(`select "a""b;c";`)).toEqual([
      { type: "sql", sql: `select "a""b;c"` },
    ]);
  });

  it("treats backslashes as escapes only in E-strings", () => {
    expect(splitSqlScript("select E'it\\'s; fine'; select 2;")).toEqual([
      { type: "sql", sql: "select E'it\\'s; fine'" },
      { type: "sql", sql: "select 2" },
    ]);
    expect(splitSqlScript("select 'a\\'; select 2;")).toEqual([
      { type: "sql", sql: "select 'a\\'" },
      { type: "sql", sql: "select 2" },
    ]);
  });

  it("keeps dollar-quoted bodies intact", () => {
    const sql =
      "create function f() returns void as $body$ begin; perform 1; end; $body$ language plpgsql";
    expect(splitSqlScript(`${sql};`)).toEqual([{ type: "sql", sql }]);
  });

  it.each([
    [
      "a BEGIN ATOMIC body",
      "create function f() returns int begin atomic select 1; select 2; end",
    ],
    [
      "CASE inside a BEGIN ATOMIC body",
      "CREATE FUNCTION f(a int) RETURNS int BEGIN /* ; */ ATOMIC SELECT 1; SELECT CASE WHEN a > 0 THEN (CASE a WHEN 1 THEN 2 END) END; SELECT 3; END",
    ],
    [
      "a rule with several commands",
      "create rule r as on insert to t do also (select 1; select (2); select 3)",
    ],
  ])("keeps %s intact", (_name, sql) => {
    expect(splitSqlScript(`${sql}; select 4;`)).toEqual([
      { type: "sql", sql },
      { type: "sql", sql: "select 4" },
    ]);
  });

  it.each([
    "begin; select 1; end; select 2",
    "select case when true then 1 end; select 2",
    `select 1 as "begin", 2 as atomic; select 2`,
    "select 1); select 2",
  ])("still splits %s", (sql) => {
    expect(splitSqlScript(sql)).toEqual(
      sql.split("; ").map((part) => ({ type: "sql", sql: part })),
    );
  });

  it("ignores semicolons in comments", () => {
    expect(splitSqlScript("select 1 -- ; comment\n; select 2;")).toEqual([
      { type: "sql", sql: "select 1 -- ; comment" },
      { type: "sql", sql: "select 2" },
    ]);
    expect(splitSqlScript("select 1 /* ; /* nested ; */ ; */;")).toEqual([
      { type: "sql", sql: "select 1 /* ; /* nested ; */ ; */" },
    ]);
  });

  it("drops comment-only statements", () => {
    expect(splitSqlScript("-- nothing here;\n/* or here; */")).toEqual([]);
  });

  it("supports scripts made only of meta commands", () => {
    expect(splitSqlScript("\\dt\n\\dn\n")).toEqual([
      { type: "meta", command: "\\dt" },
      { type: "meta", command: "\\dn" },
    ]);
  });
});
