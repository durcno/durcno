import { describe, expect, it } from "vitest";
import {
  parsePostgresArrayString,
  parsePostgresArrayValue,
  serializePostgresArray,
} from "../../src/array";
import { Arg } from "../../src/query-builders/prepare";

describe("parsePostgresArrayString", () => {
  it("parses an empty array", () => {
    expect(parsePostgresArrayString("{}")).toEqual([]);
  });

  it("parses plain elements", () => {
    expect(parsePostgresArrayString("{a,b,c}")).toEqual(["a", "b", "c"]);
  });

  it("parses quoted elements with commas and escapes", () => {
    expect(parsePostgresArrayString('{"a,b","c\\"d","e\\\\f"}')).toEqual([
      "a,b",
      'c"d',
      "e\\f",
    ]);
  });

  it("parses NULL elements", () => {
    expect(parsePostgresArrayString("{a,NULL,b}")).toEqual(["a", null, "b"]);
  });

  it("parses nested arrays", () => {
    expect(parsePostgresArrayString("{{1,2},{3,4}}")).toEqual([
      ["1", "2"],
      ["3", "4"],
    ]);
  });
});

describe("parsePostgresArrayValue", () => {
  it("passes through JavaScript arrays", () => {
    expect(parsePostgresArrayValue(["a", "b"])).toEqual(["a", "b"]);
  });

  it("parses PostgreSQL array strings", () => {
    expect(parsePostgresArrayValue("{a,b}")).toEqual(["a", "b"]);
  });

  it("returns null for other values", () => {
    expect(parsePostgresArrayValue(42)).toBeNull();
    expect(parsePostgresArrayValue(null)).toBeNull();
  });
});

describe("serializePostgresArray", () => {
  it("serializes an empty array", () => {
    expect(serializePostgresArray([])).toBe("{}");
  });

  it("quotes and escapes string elements", () => {
    expect(serializePostgresArray(["a", "b,c", 'd"e', "f\\g", null])).toBe(
      '{"a","b,c","d\\"e","f\\\\g",NULL}',
    );
  });

  it("serializes non-string elements", () => {
    expect(serializePostgresArray([1, 2, true, false, null])).toBe(
      "{1,2,true,false,NULL}",
    );
  });
});

describe("Arg array helpers", () => {
  it("Arg.textArray serializes values and casts to text[]", () => {
    const arg = Arg.textArray();
    expect(arg.cast).toBe("text[]");
    expect(arg.handler(["a", "b,c", null])).toBe('{"a","b,c",NULL}');
  });

  it("Arg.array serializes values for the requested cast", () => {
    const arg = Arg.array<number | null>("int8[]");
    expect(arg.cast).toBe("int8[]");
    expect(arg.handler([1, 2, null])).toBe("{1,2,NULL}");
  });
});
