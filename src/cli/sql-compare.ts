import {
  isTrivia,
  lexSql,
  lowerAscii,
  SQL_KEYWORDS,
  type SqlToken,
  unquoteIdentifier,
} from "../migration/sql-lexer";

const PLAIN_IDENTIFIER = /^[a-z_][a-z0-9_$]*$/;

/**
 * Returns whether two SQL expressions differ only in spelling: whitespace,
 * comments, keyword case, `!=` vs `<>`, optional identifier quotes, and
 * redundant parentheses.
 *
 * Never returns `true` for expressions that could behave differently. Equal
 * expressions it does not recognize (`IN` vs `= ANY`) return `false`.
 */
export function sqlEqual(
  a: string | undefined,
  b: string | undefined,
): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  const left = canonicalize(a);
  const right = canonicalize(b);
  return (
    left !== null &&
    right !== null &&
    left.length === right.length &&
    left.every((token, i) => token === right[i])
  );
}

/**
 * Whether an expression may use one of the columns. Errs towards `true`: a
 * function or a type of the same name also counts.
 */
export function mayUseColumn(sql: string, columns: Set<string>): boolean {
  return lexSql(sql).some(({ type, text }) => {
    if (type === "word") return columns.has(lowerAscii(text));
    if (type !== "quoted") return false;
    const name = unquoteIdentifier(text);
    return name === null ? columns.size > 0 : columns.has(name);
  });
}

/** Returns comparable tokens, or `null` when the SQL is malformed. */
function canonicalize(sql: string): string[] | null {
  const tokens: string[] = [];
  for (const token of lexSql(sql)) {
    if (token.unterminated) return null;
    if (isTrivia(token)) continue;
    tokens.push(canonicalToken(token));
  }
  return removeRedundantParens(tokens);
}

function canonicalToken({ type, text }: SqlToken): string {
  switch (type) {
    case "word":
      return `word ${lowerAscii(text)}`;
    case "quoted": {
      const name = unquoteIdentifier(text);
      return name !== null &&
        PLAIN_IDENTIFIER.test(name) &&
        !SQL_KEYWORDS.has(name)
        ? `word ${name}`
        : `quoted ${text}`;
    }
    case "operator":
      return text === "!=" ? "<>" : text;
    case "punctuation":
      return text;
    default:
      return `${type} ${text}`;
  }
}

/** Drops parentheses around the whole expression or another pair. */
function removeRedundantParens(tokens: string[]): string[] | null {
  const closing = new Map<number, number>();
  const open: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === "(") {
      open.push(i);
    } else if (tokens[i] === ")") {
      const start = open.pop();
      if (start === undefined) return null;
      closing.set(start, i);
    }
  }
  if (open.length > 0) return null;

  const removed = new Set<number>();
  for (const [start, end] of closing) {
    const wrapsAll = isWholeExpression(start, end, tokens.length, closing);
    const isDoubled = closing.get(start - 1) === end + 1;
    if ((wrapsAll || isDoubled) && isScalar(tokens, start, end)) {
      removed.add(start).add(end);
    }
  }
  return tokens.filter((_, i) => !removed.has(i));
}

/** Whether only further parentheses surround this pair. */
function isWholeExpression(
  start: number,
  end: number,
  length: number,
  closing: Map<number, number>,
): boolean {
  if (start + end !== length - 1) return false;
  for (let i = 0; i < start; i++) {
    if (closing.get(i) !== length - 1 - i) return false;
  }
  return true;
}

/**
 * Whether parentheses only group a value. They carry meaning around a row
 * (`(a, b)`), a subquery (`IN ((SELECT …))`), and `(t.*)`.
 */
function isScalar(tokens: string[], start: number, end: number): boolean {
  if (end === start + 1) return false;
  if (/^word (select|with|values|table)$/.test(tokens[start + 1])) return false;
  if (tokens[end - 1] === "*") return false;
  let depth = 0;
  for (let i = start + 1; i < end; i++) {
    if (tokens[i] === "(" || tokens[i] === "[") depth++;
    else if (tokens[i] === ")" || tokens[i] === "]") depth--;
    else if (tokens[i] === "," && depth === 0) return false;
  }
  return true;
}
