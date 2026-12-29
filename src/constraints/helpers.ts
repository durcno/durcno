/** `NAMEDATALEN - 1`: the longest identifier PostgreSQL stores, in bytes. */
const MAX_IDENTIFIER_BYTES = 63;

/** Suffixes PostgreSQL gives to unique and foreign key constraint names. */
export type ConstraintSuffix = "key" | "fkey";

const encoder = new TextEncoder();

function byteLength(value: string): number {
  return encoder.encode(value).length;
}

/** Cuts a string to a byte length without splitting a character. */
function clip(value: string, maxBytes: number): string {
  let clipped = "";
  let bytes = 0;
  for (const char of value) {
    bytes += byteLength(char);
    if (bytes > maxBytes) break;
    clipped += char;
  }
  return clipped;
}

/**
 * The name PostgreSQL gives a single-column constraint that has none. Follows
 * `makeObjectName`, which shortens the longer of the table and column names.
 */
export function defaultConstraintName(
  table: string,
  column: string,
  suffix: string,
): string {
  const available = MAX_IDENTIFIER_BYTES - byteLength(suffix) - 2;
  let tableBytes = byteLength(table);
  let columnBytes = byteLength(column);
  while (tableBytes + columnBytes > available) {
    if (tableBytes > columnBytes) tableBytes--;
    else columnBytes--;
  }
  return `${clip(table, tableBytes)}_${clip(column, columnBytes)}_${suffix}`;
}

/** Picks a free default name, numbering it as PostgreSQL does: `_key1`, `_key2`. */
export function chooseFreeName(
  taken: Set<string>,
  table: string,
  column: string,
  suffix: ConstraintSuffix,
): string {
  let name = defaultConstraintName(table, column, suffix);
  for (let i = 1; taken.has(name); i++) {
    name = defaultConstraintName(table, column, `${suffix}${i}`);
  }
  return name;
}
