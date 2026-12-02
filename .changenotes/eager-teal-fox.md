---
bump: minor
---

# feat(columns): add tsquery, macaddr8, and xml columns

Add a `tsquery` column for storing parsed full-text search queries. Values map to `string` in TypeScript, and the column works directly with `tsMatch`, `tsRank`, `tsHeadline`, `querytree`, and `numnode`.

```typescript
import { notNull, pk, table, tsquery } from "durcno";

export const SavedSearches = table("public", "savedSearches", {
  id: pk(),
  query: tsquery({ notNull }),
});
```

PostgreSQL normalizes parsed queries, so stored values read back in canonical textual form, for example `'fat' & 'rat'`. The column supports the standard config options, array dimensions, Zod validation, and migration generation.

Add `macaddr8` for EUI-64 MAC addresses. It accepts six- and eight-byte input, stores both in eight-byte form, and reads back the canonical colon notation.

```typescript
import { macaddr8, notNull, pk, table } from "durcno";

export const Interfaces = table("public", "interfaces", {
  id: pk(),
  address: macaddr8({ notNull }),
});
```

Add `xml` for well-formed XML documents and content fragments. Values map to `string`, and PostgreSQL enforces well-formedness on writes. The type has no comparison operators in PostgreSQL, so text comparison and indexing require an explicit cast.

```typescript
import { notNull, pk, table, xml } from "durcno";

export const Documents = table("public", "documents", {
  id: pk(),
  content: xml({ notNull }),
});
```
