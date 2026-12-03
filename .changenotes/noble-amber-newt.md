---
bump: minor
---

# feat(qb): add union and union all support

Select queries now support `UNION` and `UNION ALL` through `.union()` and `.unionAll()`. Both return a `UnionQuery` that can append more operands, order the combined result by its output aliases, and apply `LIMIT` / `OFFSET`. Clauses added before `.union()` stay local to that SELECT.

Operands must select the same output columns in the same order with matching types. The first query defines output names, row type, and value conversion; a runtime check rejects operands whose column order differs, which TypeScript cannot detect. Prepared operands must share the same prepared flag, while the combined limits accept `Arg`.

A union is itself a select query, so it can be used as a CTE, a scalar subquery, or in `isIn` / `exists`.

```ts
const admins = db
  .from(Users)
  .select(() => ({ id: Users.id, username: Users.username }))
  .where(() => eq(Users.type, "admin"));

const archived = db
  .from(ArchivedUsers)
  .select(() => ({ id: ArchivedUsers.id, username: ArchivedUsers.username }));

const rows = await admins
  .union(archived)
  .orderBy(({ username }) => asc(username))
  .limit(50);
```
