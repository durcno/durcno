import { describe, expect, it } from "vitest";
import { lexSql } from "../../src/migration/sql-lexer";

describe("lexSql", () => {
  it.each([
    `select 'it''s', E'a\\'b', U&'\\0041', "a""b", $tag$ ; $tag$ -- end`,
    `/* a /* nested */ b */ x::int[] >= -1.5e-3 @> $1 "open`,
    "'unterminated",
  ])("is lossless for %s", (sql) => {
    const text = lexSql(sql).map((token) => token.text);
    expect(text.join("")).toBe(sql);
  });
});
