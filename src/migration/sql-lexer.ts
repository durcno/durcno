/**
 * Kinds of SQL token. `string` covers prefixed literals (`E'…'`, `U&'…'`),
 * and `dollar` covers dollar-quoted bodies.
 */
export type SqlTokenType =
  | "space"
  | "comment"
  | "word"
  | "quoted"
  | "string"
  | "dollar"
  | "number"
  | "operator"
  | "punctuation";

export interface SqlToken {
  type: SqlTokenType;
  text: string;
  /** Set when a quoted token or block comment runs to the end of the input. */
  unterminated?: true;
}

/**
 * Keywords that PostgreSQL treats differently when quoted: `"user"` is a column
 * but `user` is a function, and `"char"` and `char` are different types.
 */
export const SQL_KEYWORDS = new Set(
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

const SPACE = /[ \t\n\r\f\v]+/y;
const LINE_COMMENT = /--[^\n\r]*/y;
const STRING_PREFIX = /(?:[eEbBxXnN]|[uU]&)(?=')/y;
const QUOTED_PREFIX = /[uU]&(?=")/y;
const WORD = /[A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*/y;
const DOLLAR_TAG = /\$(?:[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)?\$/y;
const NUMBER =
  /0[xXoObB][\da-fA-F_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?/y;
const OPERATOR = /[~!@#^&|`?+\-*/%<>=]+/y;
/** An operator ending in `+` or `-` must contain one of these characters. */
const OPERATOR_KEEPS_SIGN = /[~!@#^&|`?%]/;

function matchAt(regex: RegExp, input: string, index: number): string {
  regex.lastIndex = index;
  return regex.exec(input)?.[0] ?? "";
}

/**
 * Splits SQL into tokens following PostgreSQL's `scan.l`. Lossless: joining
 * every token's `text` returns the input.
 */
export function lexSql(input: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  let i = 0;

  const push = (type: SqlTokenType, end: number, terminated = true) => {
    const token: SqlToken = { type, text: input.slice(i, end) };
    if (!terminated) token.unterminated = true;
    tokens.push(token);
    i = end;
  };

  while (i < input.length) {
    const space = matchAt(SPACE, input, i);
    if (space) {
      push("space", i + space.length);
      continue;
    }

    const lineComment = matchAt(LINE_COMMENT, input, i);
    if (lineComment) {
      push("comment", i + lineComment.length);
      continue;
    }

    if (input.startsWith("/*", i)) {
      const { end, terminated } = scanBlockComment(input, i);
      push("comment", end, terminated);
      continue;
    }

    const stringPrefix = matchAt(STRING_PREFIX, input, i);
    if (stringPrefix || input[i] === "'") {
      const { end, terminated } = scanQuoted(
        input,
        i + stringPrefix.length,
        "'",
        stringPrefix.toLowerCase() === "e",
      );
      push("string", end, terminated);
      continue;
    }

    const quotedPrefix = matchAt(QUOTED_PREFIX, input, i);
    if (quotedPrefix || input[i] === '"') {
      const { end, terminated } = scanQuoted(
        input,
        i + quotedPrefix.length,
        '"',
        false,
      );
      push("quoted", end, terminated);
      continue;
    }

    const tag = matchAt(DOLLAR_TAG, input, i);
    if (tag) {
      const close = input.indexOf(tag, i + tag.length);
      push(
        "dollar",
        close === -1 ? input.length : close + tag.length,
        close !== -1,
      );
      continue;
    }

    const word = matchAt(WORD, input, i);
    if (word) {
      push("word", i + word.length);
      continue;
    }

    const number = matchAt(NUMBER, input, i);
    if (number) {
      push("number", i + number.length);
      continue;
    }

    const operator = matchOperator(input, i);
    if (operator) {
      push("operator", i + operator.length);
      continue;
    }

    push("punctuation", i + (input.startsWith("::", i) ? 2 : 1));
  }

  return tokens;
}

/** Block comments nest in PostgreSQL. */
function scanBlockComment(input: string, start: number) {
  let depth = 1;
  let end = start + 2;
  while (end < input.length && depth > 0) {
    if (input.startsWith("/*", end)) {
      depth++;
      end += 2;
    } else if (input.startsWith("*/", end)) {
      depth--;
      end += 2;
    } else {
      end++;
    }
  }
  return { end, terminated: depth === 0 };
}

/** Scans from an opening quote; a doubled quote is an escaped quote. */
function scanQuoted(
  input: string,
  start: number,
  quote: string,
  backslashEscapes: boolean,
) {
  let end = start + 1;
  while (end < input.length) {
    if (backslashEscapes && input[end] === "\\") {
      end += 2;
    } else if (input[end] !== quote) {
      end++;
    } else if (input[end + 1] === quote) {
      end += 2;
    } else {
      return { end: end + 1, terminated: true };
    }
  }
  return { end: input.length, terminated: false };
}

function matchOperator(input: string, index: number): string {
  let operator = matchAt(OPERATOR, input, index);
  // A comment start ends the operator.
  const comment = operator.search(/--|\/\*/);
  if (comment > 0) operator = operator.slice(0, comment);
  // `a=-1` is `=` followed by `-1`, not a `=-` operator.
  while (
    operator.length > 1 &&
    /[+-]$/.test(operator) &&
    !OPERATOR_KEEPS_SIGN.test(operator)
  ) {
    operator = operator.slice(0, -1);
  }
  return operator;
}

export function isTrivia(token: SqlToken): boolean {
  return token.type === "space" || token.type === "comment";
}

/** Returns `null` for `U&"…"`, whose escapes are not decoded. */
export function unquoteIdentifier(text: string): string | null {
  return text.startsWith('"') ? text.slice(1, -1).replaceAll('""', '"') : null;
}

/** PostgreSQL folds only ASCII letters in multi-byte encodings. */
export function lowerAscii(text: string): string {
  return text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}
