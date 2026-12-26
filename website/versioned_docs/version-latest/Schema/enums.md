---
sidebar_position: 1.4
---

# Enums

Enums are type-safe representations of PostgreSQL ENUM types. Durcno provides a fully type-safe API for defining and using enums in your schema with complete TypeScript inference.

## Basic Enum Definition

Create an enum using the `enumtype()` function and export it:

```typescript
import { enumtype } from "durcno";

export const UserRole = enumtype("public", "userRole", [
  "admin",
  "moderator",
  "user",
]);
export const Status = enumtype("public", "status", [
  "active",
  "inactive",
  "pending",
]);
```

## Using Enums in Tables

Use the `.enumed()` method to create an enum column in your table:

```typescript
import { enumtype, notNull, pk, table, varchar } from "durcno";

export const UserRole = enumtype("public", "userRole", [
  "admin",
  "moderator",
  "user",
]);
export const Status = enumtype("public", "status", [
  "active",
  "inactive",
  "pending",
]);

export const Users = table("public", "users", {
  id: pk(),
  name: varchar({ length: 255, notNull }),
  role: UserRole.enumed({ notNull }),
  status: Status.enumed({ notNull }).default("active"),
});
```

## Enum Options

The `enumtype()` function accepts the following parameters:

| Parameter | Type                | Required | Description                       |
| --------- | ------------------- | -------- | --------------------------------- |
| `schema`  | `string`            | Yes      | The schema name for the enum type |
| `name`    | `string`            | Yes      | The name of the enum type         |
| `values`  | `readonly string[]` | Yes      | Array of allowed enum values      |

### Basic Enum

```typescript
export const Priority = enumtype("public", "priority", [
  "low",
  "medium",
  "high",
]);
```

### Enum with Schema

```typescript
export const Priority = enumtype("public", "priority", [
  "low",
  "medium",
  "high",
]);
```

## Column Options

The `.enumed()` method accepts a configuration object with standard column options:

```typescript
export const Status = enumtype("public", "status", [
  "active",
  "inactive",
  "pending",
]);

export const Tasks = table("public", "tasks", {
  id: pk(),
  // Required enum column
  status: Status.enumed({ notNull }),

  // Optional enum column with default
  priority: Priority.enumed({}).default("medium"),

  // Unique enum column
  uniqueStatus: Status.enumed({ unique }),
});
```

**Available Options:**

- `notNull` - Makes the column required
- `unique` - Adds a UNIQUE constraint
- `default` - Sets a default value (must be one of the enum values)

## Type Safety

Durcno provides full TypeScript type safety for enum columns:

### Insert Type Safety

```typescript
export const UserRole = enumtype("public", "userRole", [
  "admin",
  "moderator",
  "user",
]);

export const Users = table("public", "users", {
  id: pk(),
  role: UserRole.enumed({ notNull }),
});

// ✅ Valid - "admin" is in the enum values
await db.insertInto(Users).values({
  role: "admin",
});

// ❌ Type Error - "superadmin" is not in the enum values
await db.insertInto(Users).values({
  role: "superadmin", // TypeScript error!
});
```

### Select Type Safety

```typescript
const users = await db.from(Users).select("*");
// users[0].role has type: "admin" | "moderator" | "user"
```

### Update Type Safety

```typescript
// ✅ Valid
await db.update(Users).set({ role: "moderator" }).where(eq(Users.id, 1n));

// ❌ Type Error
await db.update(Users).set({ role: "invalid" }); // TypeScript error!
```

### Default Value Type Safety

```typescript
export const Status = enumtype("public", "status", ["active", "inactive"]);

// ✅ Valid - default value is in enum
export const Users = table("public", "users", {
  status: Status.enumed({}).default("active"),
});

// ❌ Type Error - default value not in enum
export const Users = table("public", "users", {
  status: Status.enumed({}).default("pending"), // TypeScript error!
});
```

## Practical Examples

### User Management System

```typescript
import {
  enumtype,
  notNull,
  now,
  pk,
  table,
  timestamptz,
  varchar,
} from "durcno";

export const UserRole = enumtype("public", "userRole", [
  "admin",
  "moderator",
  "user",
  "guest",
]);
export const AccountStatus = enumtype("public", "accountStatus", [
  "active",
  "suspended",
  "deleted",
]);

export const Users = table("public", "users", {
  id: pk(),
  email: varchar({ length: 255, notNull }),
  role: UserRole.enumed({ notNull }).default("user"),
  status: AccountStatus.enumed({ notNull }).default("active"),
  createdAt: timestamptz({ notNull }).default(now()),
});
```

### Task Tracking System

```typescript
import { enumtype, notNull, pk, table, text, varchar } from "durcno";

export const TaskStatus = enumtype("public", "taskStatus", [
  "todo",
  "in_progress",
  "review",
  "done",
]);
export const Priority = enumtype("public", "priority", [
  "low",
  "medium",
  "high",
  "critical",
]);

export const Tasks = table("public", "tasks", {
  id: pk(),
  title: varchar({ length: 255, notNull }),
  description: text({}),
  status: TaskStatus.enumed({ notNull }).default("todo"),
  priority: Priority.enumed({ notNull }).default("medium"),
});
```

### Order Processing

```typescript
import { bigint, enumtype, notNull, now, pk, table, timestamptz } from "durcno";

export const OrderStatus = enumtype("public", "orderStatus", [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
]);

export const PaymentStatus = enumtype("public", "paymentStatus", [
  "pending",
  "paid",
  "failed",
  "refunded",
]);

export const Orders = table("public", "orders", {
  id: pk(),
  customerId: bigint({ notNull }),
  status: OrderStatus.enumed({ notNull }).default("pending"),
  paymentStatus: PaymentStatus.enumed({ notNull }).default("pending"),
  createdAt: timestamptz({ notNull }).default(now()),
});
```

## Related

- [Columns](./columns.md) - Learn about all available column types
- [Tables](./overview.md) - Learn about table definitions
- [Migrations](../Migrations/overview.md) - Learn about migration management
- [Enum vs Check Constraint](../Guides/enum-vs-check.md) - Compare enums with CHECK constraints
