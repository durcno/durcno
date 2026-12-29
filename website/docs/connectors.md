---
sidebar_position: 3
---

# Connectors

Durcno supports multiple PostgreSQL drivers through connector modules. Each connector provides the same interface but uses a different underlying database driver.

## Available Connectors

| Connector    | Import Path                  | Driver                                              | Required version                      | Best For                                |
| ------------ | ---------------------------- | --------------------------------------------------- | ------------------------------------- | --------------------------------------- |
| **postgres** | `durcno/connectors/postgres` | [postgres.js](https://github.com/porsager/postgres) | `postgres@^4`                         | High-performance Node.js and Bun apps   |
| **pg**       | `durcno/connectors/pg`       | [node-postgres](https://node-postgres.com/)         | `pg@^8`                               | Node.js applications                    |
| **bun**      | `durcno/connectors/bun`      | [Bun SQL](https://bun.sh/docs/api/sql)              | Bun 1.4+ (built-in)                   | Bun runtime applications                |
| **pglite**   | `durcno/connectors/pglite`   | [@electric-sql/pglite](https://pglite.dev/)         | `@electric-sql/pglite@^0.6` or `^0.5` | Embedded PostgreSQL, testing, local dev |

Each driver is an optional peer dependency of `durcno`, so install only the one your connector uses — package managers warn if your installed version is below the required one. The `bun` connector uses Bun's built-in SQL client, so it needs no package.

## postgres Connector

The `postgres` connector uses [postgres.js](https://github.com/porsager/postgres), a high-performance PostgreSQL client with a focus on speed and modern JavaScript features.

```bash npm2yarn
npm install postgres@^4
```

```typescript
// durcno.config.ts
import { defineConfig } from "durcno";
import { postgres } from "durcno/connectors/postgres";

export default defineConfig({
  schema: "db/schema.ts",
  out: "migrations",
  connector: postgres({
    dbCredentials: {
      url: process.env.DATABASE_URL!,
    },
  }),
});
```

## pg Connector

The `pg` connector uses the popular [node-postgres](https://node-postgres.com/) (`pg`) package. This is the most widely used PostgreSQL driver for Node.js.

```bash npm2yarn
npm install pg@^8
```

```typescript
// durcno.config.ts
import { defineConfig } from "durcno";
import { pg } from "durcno/connectors/pg";

export default defineConfig({
  schema: "db/schema.ts",
  out: "migrations",
  connector: pg({
    dbCredentials: {
      url: process.env.DATABASE_URL!,
    },
  }),
});
```

## bun Connector

The `bun` connector uses Bun's native [SQL API](https://bun.sh/docs/api/sql) for PostgreSQL connections. Use this connector when running your application with the Bun runtime. Requires Bun 1.4 or later.

```typescript
// durcno.config.ts
import { defineConfig } from "durcno";
import { bun } from "durcno/connectors/bun";

export default defineConfig({
  schema: "db/schema.ts",
  out: "migrations",
  connector: bun({
    dbCredentials: {
      url: process.env.DATABASE_URL!,
    },
  }),
});
```

## pglite Connector

The `pglite` connector uses [PGlite](https://pglite.dev/) from ElectricSQL, an embedded PostgreSQL implementation that runs entirely in-process. PGlite is perfect for local development, testing, and applications that need a serverless PostgreSQL experience without requiring a separate database server.

```bash npm2yarn
npm install @electric-sql/pglite@^0.6
```

### In-Memory Database

For testing or temporary data, use an in-memory database:

```typescript
// durcno.config.ts
import { defineConfig } from "durcno";
import { pglite } from "durcno/connectors/pglite";

export default defineConfig({
  schema: "db/schema.ts",
  out: "migrations",
  connector: pglite({
    dbCredentials: {
      url: "memory://",
    },
  }),
});
```

### File-Based Database

For persistent local storage, specify a file path:

```typescript
// durcno.config.ts
import { defineConfig } from "durcno";
import { pglite } from "durcno/connectors/pglite";

export default defineConfig({
  schema: "db/schema.ts",
  out: "migrations",
  connector: pglite({
    dbCredentials: {
      url: "./data/myapp.db",
    },
  }),
});
```

## Connector Options

All connectors accept the same options object (`ConnectorOptions`):

```typescript
import { defineConfig } from "durcno";
import { pg } from "durcno/connectors/pg";

export default defineConfig({
  // Required: Path to your schema file
  schema: "db/schema.ts",

  // Optional: Output directory for migrations (default: "./migrations")
  out: "migrations",

  connector: pg({
    // Required: Database connection credentials
    dbCredentials: {
      url: process.env.DATABASE_URL!,
    },

    // Optional: Connection pool settings
    pool: {
      max: 10, // Maximum connections (default: 5)
    },
  }),
});
```

### Using Individual Credentials

Instead of a connection URL, you can pass individual credentials:

```typescript
import { defineConfig } from "durcno";
import { pg } from "durcno/connectors/pg";

export default defineConfig({
  schema: "db/schema.ts",
  out: "migrations",
  connector: pg({
    dbCredentials: {
      host: "localhost",
      port: 5432, // Optional, defaults to 5432
      user: "postgres",
      password: "password",
      database: "myapp",
    },
  }),
});
```

### SSL Configuration

For secure connections, set `ssl` alongside individual credentials:

```typescript
import { defineConfig } from "durcno";
import { pg } from "durcno/connectors/pg";

export default defineConfig({
  schema: "db/schema.ts",
  out: "migrations",
  connector: pg({
    dbCredentials: {
      host: "your-db-host.com",
      port: 5432,
      user: "postgres",
      password: "password",
      database: "myapp",
      ssl: "require", // or "verify-full" for strict verification
    },
  }),
});
```

SSL options:

- `true` - Enable SSL
- `"require"` - Require SSL connection
- `"allow"` - Allow SSL if available
- `"prefer"` - Prefer SSL if available
- `"verify-full"` - Require SSL with full certificate verification
- `ConnectionOptions` - Node.js TLS options object for advanced configuration

### Environment Variables

For production, keep the connection URL in an environment variable:

```bash
# .env
DATABASE_URL="postgresql://postgres:password@localhost:5432/myapp"
```

```typescript
import "dotenv/config"; // Loads .env on Node.js; not needed on Bun
import { defineConfig } from "durcno";
import { pg } from "durcno/connectors/pg";

export default defineConfig({
  schema: "db/schema.ts",
  out: "migrations",
  connector: pg({
    dbCredentials: {
      url: process.env.DATABASE_URL!,
    },
  }),
});
```

## Using the Config

After creating your configuration, use it with the `database` function:

```typescript
// db/index.ts
import { database } from "durcno";
import config from "../durcno.config.ts";
import * as schema from "./schema.ts";

export const db = database(schema, config);
```

The `db` instance is now ready for type-safe queries:

```typescript
import { db } from "./db/index.ts";
import { Users } from "./db/schema.ts";

// Execute queries
const users = await db.from(Users).select("*");
```
