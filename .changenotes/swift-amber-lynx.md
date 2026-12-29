---
bump: patch
---

# impr(connectors/pglite): support PGlite v0.6

The `pglite` connector now supports `@electric-sql/pglite` v0.6, which moves from PostgreSQL 18 to PostgreSQL 19. It is built and tested against v0.6, and `durcno init` installs it for new projects. v0.5 keeps working, so you can upgrade when you are ready:

```bash
npm install @electric-sql/pglite@^0.6
```

**Upgrading:** PGlite v0.6 cannot open a data directory created by v0.5. Recreate it, or dump it with v0.5 and restore it with v0.6. In-memory databases are not affected.
