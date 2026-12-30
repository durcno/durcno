import { escIdentifier } from "../sql";
import {
  isTrivia,
  lexSql,
  lowerAscii,
  SQL_KEYWORDS,
  type SqlToken,
  unquoteIdentifier,
} from "./sql-lexer";

/** Words that a column reference can directly follow. */
const WORDS_BEFORE_COLUMN = new Set(
  (
    "all and any asymmetric between both case distinct else escape for from " +
    "ilike in leading like not or placing some symmetric then to trailing " +
    "variadic when zone"
  ).split(" "),
);

/**
 * Renames columns in an expression, as PostgreSQL does on `RENAME COLUMN`.
 * Functions, types, and literals that share a column's name are left alone.
 *
 * Unquoted keywords are never renamed, even where they could be a column.
 */
export function renameSqlColumns(
  sql: string,
  /** Mapping of old to new column names. */
  renames: Record<string, string>,
): string {
  const tokens = lexSql(sql);
  if (tokens.some((token) => token.unterminated)) return sql;
  const code = tokens.filter((token) => !isTrivia(token));

  // Decide first: replacing a token must not affect how its neighbors are read
  const columns = code.flatMap((token, i) => {
    const name = columnName(token);
    return name !== null && Object.hasOwn(renames, name) && isColumn(code, i)
      ? [{ token, newName: renames[name] }]
      : [];
  });
  for (const { token, newName } of columns) {
    token.text = `"${escIdentifier(newName)}"`;
  }
  return tokens.map((token) => token.text).join("");
}

function columnName(token: SqlToken): string | null {
  if (token.type === "quoted") return unquoteIdentifier(token.text);
  if (token.type !== "word") return null;
  const name = lowerAscii(token.text);
  return SQL_KEYWORDS.has(name) ? null : name;
}

/** Whether the name at `index` is in a place where only a column can be. */
function isColumn(code: SqlToken[], index: number): boolean {
  const next = code[index + 1];
  // Function call, qualifier, named argument, or typed literal
  if (next && ["(", ".", "=>", ":="].includes(next.text)) return false;
  if (next?.type === "string") return false;

  // A qualified name is a column if its first part could be one
  let start = index;
  while (code[start - 1]?.text === "." && isName(code[start - 2])) start -= 2;

  const prev = code[start - 1];
  if (!prev) return true;
  if (prev.type === "operator") return true;
  if (prev.type === "word") {
    return WORDS_BEFORE_COLUMN.has(lowerAscii(prev.text));
  }
  // `extract(year FROM …)` names a field
  if (prev.text === "(") {
    return !(
      code[start - 2]?.text.toLowerCase() === "extract" &&
      next?.text.toLowerCase() === "from"
    );
  }
  return prev.text === "[" || prev.text === "," || prev.text === ":";
}

function isName(token: SqlToken | undefined): boolean {
  return token?.type === "word" || token?.type === "quoted";
}
