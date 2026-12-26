# Agent Instructions for this Codebase

**Durcno** is a PostgreSQL query builder and migration manager for TypeScript. It is not built on Drizzle; it has its own patterns and conventions.

TypeScript · pnpm · PostgreSQL >=14 · Node >=26.13 · Apache-2.0
Repository: `github.com/durcno/durcno` · Docs: https://durcno.dev

## Core Principles

- **Intuitive** — clean definitions and queries that map to PostgreSQL.
- **Type-safe** — full TypeScript inference across all operations.
- **Runtime-safe** — built-in validators for runtime data safety.
- **Robust** — auto-generated, reversible, and squashable migrations.

## Commands

| Command                                          | Does                                                                            |
| ------------------------------------------------ | ------------------------------------------------------------------------------- |
| `pnpm i`                                         | Install dependencies                                                            |
| `pnpm tsclint`                                   | All type checks (src, cli, type-tests, tests, perf)                             |
| `pnpm tsclint-src` · `-cli` · `-tests` · `-perf` | Scoped type checks                                                              |
| `pnpm test-types`                                | Type tests only                                                                 |
| `pnpm test [path]`                               | Build, then integration tests (Docker); `pnpm test tests/qb/my.test.ts` narrows |
| `pnpm bench`                                     | Build, then benchmarks in `perf/` (no Docker)                                   |
| `pnpm lint` · `pnpm fix`                         | Biome lint · Biome auto fixes                                                   |
| `pnpm format` · `pnpm format-dry`                | Format and write · check formatting only                                        |
| `pnpm build`                                     | Build `src/` (tsdown) and `src/cli` (esbuild) into `dist/`                      |
| `pnpm web` · `pnpm build-web`                    | Serve or build the docs site                                                    |

`test` and `bench` build first; no separate build step needed.

## Layout

```
src/
├── index.ts              # Public exports
├── db.ts                 # Query builder creator classes
├── table.ts              # Table and column types
├── entity.ts             # Entity brands and is() helper
├── models.ts             # Migration tracking table
├── columns/              # Column types (common.ts = base class)
├── ext/                  # Postgres extensions (postgis, pgvector, pgtrgm)
├── query-builders/       # SELECT, INSERT, UPDATE, DELETE builders
├── filters/              # Filter builders
├── functions/            # SQL function builders
├── constraints/          # Constraint builders
├── connectors/           # Database connectors (common.ts = base class)
├── migration/            # Migration handling
└── cli/                  # CLI entry and commands

type-tests/               # Compile-time inferred-type checks
tests/                    # Runtime integration tests (Vitest + Docker)
├── cli/                  # CLI tests
├── columns/              # Column read/write tests
├── qb/                   # Query builder tests
└── unit/                 # Pure internal helpers only
perf/                     # Hot-path benchmarks and A/B harnesses
website/                  # Docusaurus site
scripts/                  # Build tooling
dist/                     # Build output, do not edit
```

Other shared modules: `src/types.ts` (utility types), `src/indexes.ts` (index definitions), `src/sql.ts` (raw SQL).

## Usage

### Configuration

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

### Schema

```typescript
// db/schema.ts
import { enumtype, notNull, pk, table, unique, varchar } from "durcno";

export { Migrations } from "durcno"; // Required for migration tracking

export const UserTypeEnm = enumtype("public", "userType", ["admin", "user"]);

export const Users = table("public", "users", {
  id: pk(),
  name: varchar({ length: 255, notNull }),
  email: varchar({ length: 255, notNull, unique }),
  type: UserTypeEnm.enumed({ notNull }),
});
```

### Database

```typescript
// db/index.ts
import { database } from "durcno";
import config from "../durcno.config.ts";
import * as schema from "./schema.ts";

export const db = database(schema, config);
```

### Queries

```typescript
import { asc, eq } from "durcno";

// All columns
const users = await db.from(Users).select("*");

// Specific columns, filtered and ordered
const admins = await db
  .from(Users)
  .select(() => ({ id: Users.id, name: Users.name }))
  .where(() => eq(Users.type, "admin"))
  .orderBy(() => asc(Users.name));

// Insert
await db.insertInto(Users).values({
  name: "John Doe",
  email: "john@example.com",
  type: "user",
});

// Update
await db.update(Users).set({ name: "Jane Doe" }).where(eq(Users.id, 1n));
```

**Arity:** SELECT takes callbacks (`() => eq(...)`); UPDATE and DELETE take the filter directly (`eq(...)`).

### Concepts

- **Tables**: `table(schema, name, columns, extra?)` returns a typed schema object; inference flows from it.
- **Columns**: `src/columns/` — strings (`char`, `varchar`, `text`), numerics (`integer`, `bigint`, …), `boolean`, `timestamp`, `uuid`, `jsonb`, `xml`, enums, plus extensions under `src/ext/` (`postgis`, `pgvector`, `pgtrgm`), exported as `durcno/ext/*`.
- **Value modes**: the `mode` option on numeric, datetime, and JSON columns; also `.$mode()`, `defineMode`, and `pk({ mode })`.
- **Relations**: `relations()` with `many(Table, Table.fkCol)` for one-to-many, `fk(Table.fkCol, Table)` for many-to-one, and `one(Table, Table.fkCol)` for one-to-one.
- **Queries**: every query is a `QueryPromise<T>` — thenable, so `await` or `.then()` works. Fluent methods: `.select`, `.where`, `.orderBy`, `.groupBy`, `.having`, `.limit`, `.offset`; the `(_, { alias })` callback form reaches joined columns.
- **Builders**: one class per query type in `src/query-builders/`, with matching patterns and full type safety.

### Migrations

- `durcno generate` — create a migration from schema changes
- `durcno generate --check` — fail when migrations do not match the schema (no database)
- `durcno migrate` — apply pending migrations
- `durcno down <migration>` — roll back one migration
- `durcno squash <start> <end>` — squash a range into one
- `durcno purge [squash]` — delete folders already replaced by a squash
- `durcno status` — show migration status

Each migration is a folder with `up.ts` (forward) and `down.ts` (rollback).

## Testing

Two separate suites; the split is not optional.

### Type tests (`type-tests/`)

Compile-time assertions for TypeScript behavior: return types, input types, overloads, constraints.

- Add or update for any change to exported types or the public API in `src/` (excluding `src/cli`).
- Assert exact shapes, not runtime behavior.
- Place `// @ts-expect-error` directly above the offending line, not above the statement.
- Prefix unused variables with `_`.

Utilities: `type-tests/utils.ts`.

```typescript
// Positive
const q = db.from(Users).select("*");
type R = Awaited<typeof q>;
Expect<Equal<R, User[]>>();

// Negative
db.from(Users)
  .select("*")
  // @ts-expect-error: eq expects a column, not a string
  .where(() => eq("invalid", 123));
```

### Integration tests (`tests/`)

Runtime behavior for schema, columns, queries, migrations, and CLI, run with Vitest and Docker.

- Add or update for any runtime behavior change.
- Keep tests deterministic and fast; prefer small focused cases.
- Use the `dockerode` helpers instead of managing containers by hand.
- Use `runDurcno` for CLI interactions.

Utilities: `tests/helpers.ts`, `tests/docker-utils.ts`.

### Test rules

- Cover a family of entities with one parameterized test (`it.each`), not one `it` per member.
- `tests/unit/` is for pure internal helpers only; do not unit-test what integration tests already cover.
- Import from `durcno`; use relative imports only for APIs that are not exported.

## Performance

`perf/` holds benchmarks and A/B harnesses for hot paths, with no database involved. Use it to measure a hot-path change before shipping and keep the claim checkable.

Add or update when touching SQL generation, query construction, row conversion, or column encode/decode.

- One case per changed path, grouped by the kind of optimization it holds.
- `*.bench.ts` guards a hot path; `*.ab.ts` builds two `dist` snapshots and alternates them in one process; `*.paths.ts` does the same for two bodies inside one build.
- Before shipping a micro-optimization with no measured gain, A/B both bodies in one process; revert what does not pay and keep the harness.
- Every harness opens with a 10–15-line header: what it measures, why the number isolates it, the fixture constraint that would make a run wrong, and how to run it.

Utilities: `perf/schema.ts`, `perf/stub-connector.ts`.

### Reading the numbers

- Throughput on a shared machine varies up to ~2× run to run: compare `min` across several runs, never a single one.
- Never A/B by rebuilding and swapping `dist` between separate runs — too noisy, and it reports a real 20% regression as noise. Use the `.ab.ts` harnesses.
- Flip the order each round: always finishing the second side last biases cases under ~2 µs by 5–10%, and those already sit at a ±5% noise floor.

## Conventions

### Code

- **Type Safety**: Try not to use `any`, `never`, etc.; prefer proper type guards or `unknown`.
- **Imports**: relative paths (`./common`, `../table`) inside `src/`; `type` modifier for type-only imports; `node:` prefix for builtins.
- **Public API Exports**: Ensure new user-intended types, builders, functions, operators, and schemas are exported from `src/index.ts`.
- **Parity**: keep parallel query builders, column types, and filter builders consistent with each other.
- **Placement**: colocate closely related entities in one file or folder; do not append code at the end of a file.
- **Comments**: brief and scannable; state intent and constraints. Builder classes get a one-line description of the SQL construct, with no `@example`. Builder functions start with "Creates …" and get `@example` only when the call or chaining is not obvious. Document options on config type properties, not with `@param`.

### Naming

- **Tables**: PascalCase plural nouns — `Users`, not `User`.
- **Relations**: `Relations` suffix — `UsersRelations`.

### Hot paths

Hot: `toSQL()`, `build()`, SQL generation, column encode/decode, `handleRows`. Cold: CLI, migrations, DDL. Optimize hot paths only.

- **Memoization**: cache fixed per-entity work in a `WeakMap` on the entity — tables and columns are per-schema singletons, so the cache is bounded and needs no invalidation. Never cache user-mutable state without documenting the staleness boundary.
- **SQL building**: append directly (`query.sql += ...`); avoid template literals and `.map(...).join()` in compilation loops.
- **Hoisting**: move repeated computations, and options that are identical for every operand, outside loops.
- **Loop form**: `for...of` when the index is unused; index only when load-bearing (separator, two arrays in lockstep, `converts[i]`, reverse iteration, a foreign bound). `forEach` over a captured accumulator measured ~2× the indexed loop (`perf/sql-loops.paths.ts`).
- **Separators**: emit `", "`, `",\n"`, or `"), "` at the top of the loop body, guarded by `if (i !== 0)`.
- **Allocations**: no spreads, `.filter().map()` chains, or defensive copies on hot paths.

## Documentation

Docusaurus 3.10 site. Home: `website/src/pages/index.tsx`, docs: `website/docs`, blog: `website/blog`.

Do not touch `website/versioned_docs/` unless explicitly told to; "docs" means `website/docs/`.

Update docs when the public API, behavior, or usage changes — after the related tests pass.

## Checklist

- Database operations stay type-safe.
- New public API is exported from `src/index.ts`; no unintended breaking changes.
- Type tests added or updated; `pnpm run test-types` passes.
- Integration tests added or updated; `pnpm test` passes.
- Docs updated after tests pass.
- When a test fails, validate the test before the implementation.
- Update this file whenever a rule, path, or command here changes.
