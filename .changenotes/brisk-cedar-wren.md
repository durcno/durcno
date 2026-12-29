---
bump: patch
---

# fix(qb): keep `limit` and `offset` single-use across the whole chain

`.limit()` and `.offset()` now return a `SelectQuery` or `UnionQuery` instead of an `Omit<...>` of one. A second call is a type error anywhere later in the chain; previously the restriction was lost after the next method:

```ts
const query = db.from(Users).select("*").limit(10);

query.where(() => eq(Users.type, "admin")).limit(5);
// Before: compiled, and silently replaced the first limit
// After: type error, `.limit() is already set`
```

Limited queries can also be assigned to a variable that holds the original query:

```ts
let query = db.from(Users).select("*");
if (paginate) query = query.limit(10);
```

**Upgrading:** code that sets `limit` or `offset` twice in one chain no longer compiles. Remove the earlier call, since the last one was the one used. SQL output is unchanged.
