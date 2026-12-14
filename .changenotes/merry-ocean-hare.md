---
bump: minor
---

# deps: make db drivers and winston optional peers

The database drivers and `winston` are now declared as optional peer dependencies with minimum supported versions: `pg@^8.0.0`, `postgres@^4.0.0`, `@electric-sql/pglite@^0.5.0`, and `winston@^3.17.0`. Nothing beyond the core entry point needs them, so package managers no longer install `winston` (or warn about missing drivers) for projects that never touch the logger or a given connector — and they warn when an installed driver is below the supported floor.

Install only the driver your connector uses:

```bash
npm install pg@^8       # durcno/connectors/pg
npm install postgres@^4 # durcno/connectors/postgres
npm install @electric-sql/pglite@^0.5 # durcno/connectors/pglite
npm install winston@^3  # durcno/logger, only for the built-in logger
```

The `bun` connector needs no package, since it uses Bun's built-in SQL client. `durcno init` installs the selected driver pinned to its supported range. `zod` also moves from a peer dependency to a regular dependency, since the core entry point uses it at runtime in every column's `zodType` — it no longer needs a separate install (or a matching version in yours) for durcno itself to work.
