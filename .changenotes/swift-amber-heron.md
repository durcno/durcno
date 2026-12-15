---
bump: major
---

# change(ext)!: move extension exports to durcno/ext/* subpaths

PostGIS, pgvector, and pg_trgm helpers are no longer exported from `durcno`. Import them from their extension entry points instead:

```ts
import { similar, similarity } from "durcno/ext/pgtrgm";
import { l2Distance, pgvector } from "durcno/ext/pgvector";
import { geography, stDistance, stDWithin } from "durcno/ext/postgis";
```

Names and behavior are unchanged — only the import source moves. The implementations now live under `src/ext/{postgis,pgvector,pgtrgm}`, so the root entry no longer loads extension code. `geobyte`, used by the PostGIS columns, is now an optional peer dependency: install it (`pnpm add geobyte`) only if you use `durcno/ext/postgis`.
