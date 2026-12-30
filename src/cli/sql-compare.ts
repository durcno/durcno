import { lexSql, type SqlToken } from "../migration/sql-lexer";

/**
 * Keywords that PostgreSQL treats differently when quoted: `"user"` is a column
 * but `user` is a function, and `"char"` and `char` are different types.
 */
const KEYWORDS = new Set(
  (
    "all analyse analyze and any array as asc asymmetric authorization " +
    "between bigint binary bit boolean both case cast char character " +
    "check coalesce collate collation column concurrently constraint " +
    "create cross current_catalog current_date current_role " +
    "current_schema current_time current_timestamp current_user dec " +
    "decimal default deferrable desc distinct do else end except " +
    "exists extract false fetch float for foreign freeze from full " +
    "grant greatest group grouping having ilike in initially inner " +
    "inout int integer intersect interval into is isnull join json " +
    "json_array json_arrayagg json_exists json_object json_objectagg " +
    "json_query json_scalar json_serialize json_table json_value " +
    "lateral leading least left like limit localtime localtimestamp " +
    "merge_action national natural nchar none normalize not notnull " +
    "null nullif numeric offset on only or order out outer overlaps " +
    "overlay placing position precision primary real references " +
    "returning right row select session_user setof similar smallint " +
    "some substring symmetric system_user table tablesample then time " +
    "timestamp to trailing treat trim true union unique user using " +
    "values varchar variadic verbose when where window with " +
    "xmlattributes xmlconcat xmlelement xmlexists xmlforest " +
    "xmlnamespaces xmlparse xmlpi xmlroot xmlserialize xmltable"
  ).split(" "),
);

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
      const name = unquote(text);
      return name !== null && PLAIN_IDENTIFIER.test(name) && !KEYWORDS.has(name)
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

function isTrivia(token: SqlToken): boolean {
  return token.type === "space" || token.type === "comment";
}

/** Returns `null` for `U&"…"`, whose escapes are not decoded. */
function unquote(text: string): string | null {
  return text.startsWith('"') ? text.slice(1, -1).replaceAll('""', '"') : null;
}

/** PostgreSQL folds only ASCII letters in multi-byte encodings. */
function lowerAscii(text: string): string {
  return text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}
