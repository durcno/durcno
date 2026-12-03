/**
 * Parses a PostgreSQL array literal such as `{val1,val2,val3}` into a
 * JavaScript array, handling nested arrays, quoted values, and `NULL` elements.
 */
export function parsePostgresArrayString(str: string): unknown[] {
  if (str === "{}") return [];

  const inner = str.slice(1, -1);
  const result: unknown[] = [];
  let depth = 0;
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < inner.length; i++) {
    const char = inner[i];

    if (char === '"' && (i === 0 || inner[i - 1] !== "\\")) {
      inQuotes = !inQuotes;
      current += char;
    } else if (!inQuotes && char === "{") {
      depth++;
      current += char;
    } else if (!inQuotes && char === "}") {
      depth--;
      current += char;
    } else if (!inQuotes && char === "," && depth === 0) {
      result.push(parsePostgresArrayElement(current));
      current = "";
    } else {
      current += char;
    }
  }

  if (current) {
    result.push(parsePostgresArrayElement(current));
  }

  return result;
}

/** Parses a single element from a PostgreSQL array string. */
function parsePostgresArrayElement(element: string): unknown {
  if (element.startsWith("{") && element.endsWith("}")) {
    return parsePostgresArrayString(element);
  }

  if (element.startsWith('"') && element.endsWith('"')) {
    return element.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }

  if (element === "NULL") {
    return null;
  }

  return element;
}

/**
 * Accepts a driver value that is already a JavaScript array or a PostgreSQL
 * array string, returning `null` for any other shape.
 */
export function parsePostgresArrayValue(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return parsePostgresArrayString(value);
  return null;
}

/** Serializes values as a PostgreSQL array literal string. */
export function serializePostgresArray(
  values: readonly (string | number | bigint | boolean | null)[],
): string {
  let out = "{";
  for (let i = 0; i < values.length; i++) {
    if (i !== 0) out += ",";
    const value = values[i];
    if (value === null) {
      out += "NULL";
    } else if (typeof value === "string") {
      out += `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
    } else {
      out += value.toString();
    }
  }
  return `${out}}`;
}
