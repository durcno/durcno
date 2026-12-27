---
bump: patch
---

# fix(cli): escape values in generated migrations

`durcno generate` now escapes every value it writes to `up.ts` and `down.ts`. Backslashes, backticks, `${`, and CRLF line endings in checks, defaults, and generated expressions reach PostgreSQL unchanged. Previously, a check such as `"code" ~ '^\d+$'` silently became `'^d+$'`.

Changing a JSON default no longer produces a migration file with a syntax error:

```ts
// Before
.setDefault("data", "'{"a":1}'::jsonb")

// After
.setDefault("data", `'{"a":1}'::jsonb`)
```

The SQL built from migrations is fixed too. Enum labels containing a single quote, such as `it's`, are escaped, and column names in `REFERENCES` and `ADD UNIQUE` are quoted, so columns named with reserved words like `user` or `order` work.

**Upgrading:** if an existing migration lost backslashes, the next `durcno generate` creates a migration that corrects the affected checks and defaults. Review it before running `durcno migrate`. Generated column expressions are not compared, so check any that contain backslashes by hand.
