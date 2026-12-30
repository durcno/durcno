import { lexSql } from "../migration/sql-lexer";

export type SqlPart =
  { type: "sql"; sql: string } | { type: "meta"; command: string };

/**
 * Splits a SQL script into executable statements.
 *
 * Semicolons inside strings, quoted identifiers, dollar-quoted bodies,
 * comments, parentheses, and `BEGIN ATOMIC` function bodies do not terminate a
 * statement. A script made only of meta commands (one per line) is returned as
 * meta parts.
 */
export function splitSqlScript(input: string): SqlPart[] {
  const meta = parseMetaScript(input);
  if (meta) return meta;

  const parts: SqlPart[] = [];
  let buffer = "";
  let hasContent = false;
  let parenDepth = 0;
  /** Open `BEGIN ATOMIC` and `CASE` blocks, which both close with `END`. */
  let blockDepth = 0;
  let previous = "";

  const pushStatement = () => {
    if (hasContent) parts.push({ type: "sql", sql: buffer.trim() });
    buffer = "";
    hasContent = false;
    parenDepth = 0;
    blockDepth = 0;
    previous = "";
  };

  for (const { type, text } of lexSql(input)) {
    if (text === ";" && parenDepth === 0 && blockDepth === 0) {
      pushStatement();
      continue;
    }
    buffer += text;
    if (type === "space" || type === "comment") continue;
    hasContent = true;

    const token = type === "word" ? text.toLowerCase() : text;
    if (token === "(") parenDepth++;
    else if (token === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (token === "atomic" && previous === "begin") blockDepth = 1;
    else if (token === "case" && blockDepth > 0) blockDepth++;
    else if (token === "end" && blockDepth > 0) blockDepth--;
    previous = token;
  }

  pushStatement();
  return parts;
}

function parseMetaScript(input: string): SqlPart[] | null {
  const trimmed = input.trim();
  if (!trimmed.startsWith("\\")) return null;

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0 || !lines.every((line) => line.startsWith("\\"))) {
    return null;
  }

  return lines.map((command) => ({ type: "meta", command }));
}
