---
bump: minor
---

# feat(functions/string): add split and extract functions

Adds six PostgreSQL string functions: `splitPart`, `stringToArray`, `arrayToString`, `regexpSplitToArray`, `substr`, and `replace`. Each is typed against text columns and infers nullability from its operands, including text array columns for the array functions.

```ts
await db.from(Users).select(() => ({
  domain: splitPart(Users.email, "@", 2),
  parts: stringToArray(Users.email, "@"),
  joined: arrayToString(stringToArray(Users.email, "@"), " at "),
  slug: replace(Users.username, " ", "-"),
}));
```

`stringToArray` and `arrayToString` accept an optional `nullString`. `nullString` and regex `flags` accept any text expression — columns, SQL functions, raw `sql` fragments, or prepared `Arg`s — not only literals. A non-null `nullString` in `stringToArray` turns matching fields into `null` elements, so its return type becomes `(string | null)[]`; `arrayToString` omits `null` entries unless `nullString` replaces them. Text array columns, array-returning function results, array literals, prepared `Arg`s, and raw `sql` values are accepted.

Prepared text arrays can be bound with `Arg.textArray()`, or `Arg.array(cast)` for other array types. Values are serialized into PostgreSQL array literals and cast to the requested SQL array type.

```ts
await prepare(
  { tags: Arg.textArray() },
  (args) =>
    db.prepare().from(Users).select(() => ({
      tags: arrayToString(args.tags, ", "),
    })),
).run(db, { tags: ["typescript", "postgres"] });
```

`regexpSplitToArray` splits using a POSIX pattern with optional flags, and `substr` supports an optional count. Negative `splitPart` indices count from the end of the string.
