---
sidebar_position: 4
---

# Delete

Use `db.deleteFrom()` to remove rows from a table. The delete builder supports filtering and returning deleted data.

## Methods

### Query methods (DeleteQuery)

| Method              | Description                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------- |
| `.where(condition)` | Filter which rows will be deleted                                                         |
| `.returning(cols)`  | Specify columns or aliased expressions to return after delete (use `"*"` for all columns) |

## Basic Usage

### Delete with WHERE

Always use `.where()` to specify which rows to delete:

```typescript
import { eq } from "durcno";
import { db } from "./db/index.ts";
import { Users } from "./db/schema.ts";

// Delete a specific user
await db.deleteFrom(Users).where(eq(Users.id, 1n));
```

:::warning
Without a `.where()` clause, the delete will remove **all rows** from the table. Always include a filter unless you intend to delete everything.
:::

## Complex Filters

Use filter operators for complex conditions:

```typescript
import { and, eq, lte, or } from "durcno";

// Delete all admin users
await db.deleteFrom(Users).where(eq(Users.type, "admin"));

// Delete users matching multiple conditions
await db
  .deleteFrom(Users)
  .where(
    and(eq(Users.type, "user"), lte(Users.createdAt, new Date("2023-01-01"))),
  );

// Delete users matching either condition
await db
  .deleteFrom(Users)
  .where(
    or(eq(Users.email, "spam@example.com"), eq(Users.username, "spammer")),
  );
```

## Returning Deleted Data

Use `.returning()` to get data from deleted rows:

```typescript
// Return specific columns from deleted rows
const deleted = await db
  .deleteFrom(Users)
  .where(eq(Users.id, 1n))
  .returning({ id: true, username: true });
// Type: { id: bigint; username: string }[]

// Return all columns except some
const deleted = await db
  .deleteFrom(Users)
  .where(eq(Users.id, 1n))
  .returning({ createdAt: false });
// Type: { id: bigint; username: string; email: string | null; type: "admin" | "user" }[]

// Return all columns using the wildcard
const deleted = await db
  .deleteFrom(Users)
  .where(eq(Users.id, 1n))
  .returning("*");
// Type: { id: bigint; username: string; email: string | null; type: "admin" | "user"; ... }[]
```

### Aliased Returning

Use a direct object to rename output keys or project scalar expressions. Values may be columns of the deleted table, scalar `SqlFn`s, or raw `sql` fragments:

```typescript
import { eq, lower, sql } from "durcno";

const deleted = await db
  .deleteFrom(Users)
  .where(eq(Users.id, 1n))
  .returning({
    userId: Users.id,
    name: Users.username,
    loweredName: lower(Users.username),
    nameLength: sql<number>`length(${Users.username})`,
  });
// Type: { userId: bigint; name: string; loweredName: string; nameLength: number }[]
```

Aliased expressions cannot be mixed with boolean `true`/`false` flags in the same object. Aggregate and window expressions are rejected, matching PostgreSQL.

### Without Returning

Without `.returning()`, the delete returns `null`:

```typescript
const result = await db.deleteFrom(Users).where(eq(Users.id, 1n));
// Type: null
```

## Method Chaining Order

`.where()` and `.returning()` can be chained in any order:

```typescript
// These are equivalent
await db.deleteFrom(Users).where(eq(Users.id, 1n)).returning({ id: true });
await db.deleteFrom(Users).returning({ id: true }).where(eq(Users.id, 1n));
```

## Delete All Rows

To delete all rows from a table (use with caution):

```typescript
// ⚠️ Deletes ALL rows from the table
await db.deleteFrom(Users);
```

:::danger
Deleting all rows is irreversible. Consider using a WHERE clause or creating a backup before performing bulk deletions.
:::

## Practical Examples

### Soft Delete Pattern

Instead of actually deleting, you might update a flag:

```typescript
// Soft delete - mark as deleted instead of removing
await db
  .update(Users)
  .set({ deletedAt: sql`NOW()` })
  .where(eq(Users.id, 1n));
```

### Delete with Confirmation

Return deleted data to confirm what was removed:

```typescript
const deletedUsers = await db
  .deleteFrom(Users)
  .where(eq(Users.type, "user"))
  .returning({ id: true, username: true, email: true });

console.log(`Deleted ${deletedUsers.length} users:`);
deletedUsers.forEach((user) => {
  console.log(`  - ${user.username} (${user.email})`);
});
```

### Cascade Considerations

When deleting rows that have foreign key relationships, ensure you handle cascades appropriately in your schema or delete related records first:

```typescript
// Delete user's posts first (if no cascade)
await db.deleteFrom(Posts).where(eq(Posts.userId, 1n));

// Then delete the user
await db.deleteFrom(Users).where(eq(Users.id, 1n));
```

## Related

- [Filters](../Expressions/filters.md) — Complete list of filter operators for `.where()` conditions.
