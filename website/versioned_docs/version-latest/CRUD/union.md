---
sidebar_position: 1.2
---

# Union

Combine the rows of two or more `SELECT` queries with `UNION` or `UNION ALL`.

```typescript
const admins = db
  .from(Users)
  .select(() => ({ id: Users.id, username: Users.username }))
  .where(() => eq(Users.type, "admin"));

const archived = db
  .from(ArchivedUsers)
  .select(() => ({ id: ArchivedUsers.id, username: ArchivedUsers.username }));

const unique = await admins.union(archived); // duplicates removed
const everything = await admins.unionAll(archived); // duplicates kept
```

`.union()` and `.unionAll()` are available on any `SelectQuery` — after `.select()`. They return a `UnionQuery`, which can be chained with more operands:

```typescript
const rows = await admins.union(archived).unionAll(invited);
```

Each call adds one operand with the operator you chose, so mixed chains keep PostgreSQL's left-to-right evaluation.

## Operand rules

PostgreSQL matches set-operation columns by position, so every operand must select the same output columns, in the same order, with compatible TypeScript types.

The first query decides the result:

- output column names
- output row type
- the driver-value conversion plan

```typescript
const userIds = db
  .from(Users)
  .select(() => ({ id: Users.id, label: Users.username }));

const articleIds = db
  .from(Articles)
  .select(() => ({ id: Articles.id, label: Articles.title }));

// Type: { id: bigint; label: string }[]
await userIds.union(articleIds);
```

A different column count, an extra column, a missing column, or a mismatched value type is a compile-time error. TypeScript cannot see object key order, so Durcno also checks column names and order at build time and throws before the query reaches PostgreSQL:

```typescript
const idThenName = db
  .from(Users)
  .select(() => ({ id: Users.id, username: Users.username }));
const nameThenId = db
  .from(Users)
  .select(() => ({ username: Users.username, id: Users.id }));

idThenName.union(nameThenId);
// Error: UNION operands must select the same columns in the same order.
```

## Per-operand and combined clauses

Clauses added before `.union()` belong to that `SELECT`. Clauses added after it apply to the combined result.

```typescript
const recent = db
  .from(Users)
  .select(() => ({ id: Users.id, username: Users.username }))
  .where(() => eq(Users.status, "active"))
  .orderBy(() => desc(Users.createdAt))
  .limit(10);

const older = db
  .from(Users)
  .select(() => ({ id: Users.id, username: Users.username }))
  .where(() => eq(Users.status, "inactive"))
  .orderBy(() => desc(Users.createdAt))
  .limit(10);

const rows = await recent
  .unionAll(older)
  .orderBy(({ username }) => asc(username))
  .limit(20)
  .offset(0);
```

Both operands keep their own `LIMIT 10`; the final `LIMIT 20` applies to the combined result.

## Ordering a union

A union only exposes its output aliases, so `.orderBy()` receives an alias view. Table columns are not available at this point:

```typescript
await recent
  .unionAll(older)
  .orderBy(({ id, username }) => [asc(id), desc(username)]);
```

## Reusing a union

A union is a select query, so it can be used anywhere a select query is accepted.

```typescript
// As a CTE
const combined = db.with("combinedUsers").as(admins.union(archived));

const users = await db
  .with(combined)
  .from(combined)
  .select("*")
  .orderBy(() => asc(combined.username));

// In IN / EXISTS
const ids = db
  .from(Users)
  .select(() => ({ id: Users.id }))
  .where(() => eq(Users.type, "admin"))
  .union(db.from(ArchivedUsers).select(() => ({ id: ArchivedUsers.id })));

const posts = await db
  .from(Posts)
  .select("*")
  .where(() => isIn(Posts.userId, ids));
```

## Prepared queries

Both operands must share the same prepared flag, and the combined `LIMIT` / `OFFSET` accept `Arg` when prepared:

```typescript
const statement = prepare({ limit: Arg.number() }, ({ limit }) =>
  db
    .prepare()
    .from(Users)
    .select(() => ({ id: Users.id }))
    .union(
      db
        .prepare()
        .from(ArchivedUsers)
        .select(() => ({ id: ArchivedUsers.id })),
    )
    .limit(limit),
);
```

## Restrictions

- A union exposes no `.where()`, `.groupBy()`, `.having()`, joins, or locking clauses. Add those to an operand before `.union()`.
- Row locking (`FOR UPDATE` & co.) is not allowed on set operations.

## Related

- [Select](./select.md) — build the queries being combined.
- [With](./with.md) — reuse a combined result as a CTE.
- [Row Locking](./locking.md) — locking restrictions on set operations.
