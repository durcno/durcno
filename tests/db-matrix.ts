import type { Image } from "./images";

export type DatabaseMatrixEntry = {
  image: Image;
  /** Schema template prepared once in global setup. */
  template?: "qb";
};

/**
 * PostgreSQL coverage for every database-backed test file.
 * Keys are paths relative to tests/.
 */
export const databaseMatrix: Record<string, DatabaseMatrixEntry> = {
  "qb/cte.test.ts": { image: "postgres:15-alpine", template: "qb" },
  "qb/delete.test.ts": { image: "postgres:18-alpine", template: "qb" },
  "qb/filters.test.ts": { image: "postgres:16-alpine", template: "qb" },
  "qb/fn-filters.test.ts": { image: "postgres:16-alpine", template: "qb" },
  "qb/functions.test.ts": { image: "postgres:16-alpine", template: "qb" },
  "qb/insert.test.ts": { image: "postgres:17-alpine", template: "qb" },
  "qb/locking.test.ts": { image: "postgres:15-alpine", template: "qb" },
  "qb/pgtrgm.test.ts": { image: "postgres:16-alpine", template: "qb" },
  "qb/prepared.test.ts": { image: "postgres:15-alpine", template: "qb" },
  "qb/raw.test.ts": { image: "postgres:15-alpine", template: "qb" },
  "qb/relational.test.ts": { image: "postgres:15-alpine", template: "qb" },
  "qb/select.aggregate.test.ts": {
    image: "postgres:15-alpine",
    template: "qb",
  },
  "qb/select.group-by.test.ts": {
    image: "postgres:15-alpine",
    template: "qb",
  },
  "qb/select.join.test.ts": { image: "postgres:16-alpine", template: "qb" },
  "qb/select.json.test.ts": { image: "postgres:16-alpine", template: "qb" },
  "qb/select.test.ts": { image: "postgres:15-alpine", template: "qb" },
  "qb/select.window.test.ts": { image: "postgres:15-alpine", template: "qb" },
  "qb/shortcuts.test.ts": { image: "postgres:16-alpine", template: "qb" },
  "qb/subquery.test.ts": { image: "postgres:16-alpine", template: "qb" },
  "qb/textsearch.test.ts": { image: "postgres:16-alpine", template: "qb" },
  "qb/transactions.test.ts": { image: "postgres:18-alpine", template: "qb" },
  "qb/union.test.ts": { image: "postgres:16-alpine", template: "qb" },
  "qb/update.test.ts": { image: "postgres:17-alpine", template: "qb" },

  "qb/compat/pg15.test.ts": { image: "postgres:15-alpine", template: "qb" },
  "qb/compat/pg16.test.ts": { image: "postgres:16-alpine", template: "qb" },
  "qb/compat/pg17.test.ts": { image: "postgres:17-alpine", template: "qb" },
  "qb/compat/pg18.test.ts": { image: "postgres:18-alpine", template: "qb" },
  "qb/compat/postgres18.test.ts": {
    image: "postgres:18-alpine",
    template: "qb",
  },
  "connectors/postgres.test.ts": { image: "postgres:18-alpine" },

  "constraints/check/check.test.ts": { image: "postgres:17-alpine" },
  "pgvector/pgvector.test.ts": { image: "pgvector/pgvector:pg16" },

  "cli/down/all.test.ts": { image: "postgres:15-alpine" },
  "cli/squash/all.test.ts": { image: "postgres:16-alpine" },
  "cli/gen-mig/initial/all.test.ts": { image: "postgres:15-alpine" },
  "cli/gen-mig/column-changes/all.test.ts": { image: "postgres:15-alpine" },
  "cli/gen-mig/table-changes/all.test.ts": { image: "postgres:15-alpine" },
  "cli/gen-mig/renames/all.test.ts": { image: "postgres:15-alpine" },
  "cli/gen-mig/enum-changes/all.test.ts": { image: "postgres:16-alpine" },
  "cli/gen-mig/constraint-changes/all.test.ts": {
    image: "postgres:17-alpine",
  },
  "cli/gen-mig/constraint-names/all.test.ts": { image: "postgres:15-alpine" },
  "cli/gen-mig/dropped-columns/all.test.ts": { image: "postgres:15-alpine" },
  "cli/gen-mig/renamed-columns/all.test.ts": { image: "postgres:18-alpine" },
  "cli/gen-mig/renamed-expressions/all.test.ts": {
    image: "postgres:15-alpine",
  },
  "cli/gen-mig/computed-columns/all.test.ts": {
    image: "postgres:18-alpine",
  },
  "cli/gen-mig/generated-columns/all.test.ts": {
    image: "postgres:18-alpine",
  },
  "cli/gen-mig/sequence-changes/all.test.ts": { image: "postgres:17-alpine" },
  "cli/gen-mig/expression-changes/all.test.ts": {
    image: "postgres:15-alpine",
  },
  "cli/gen-mig/renamed-references/all.test.ts": {
    image: "postgres:16-alpine",
  },
  "cli/gen-mig/check-changes/all.test.ts": { image: "postgres:17-alpine" },
  "cli/gen-mig/index-changes/all.test.ts": { image: "postgres:18-alpine" },
  "cli/gen-mig/escaping/all.test.ts": { image: "postgres:18-alpine" },
  "cli/gen-mig/foreign-key-changes/all.test.ts": {
    image: "postgres:15-alpine",
  },
  "cli/gen-mig/expression-index/all.test.ts": {
    image: "postgres:18-alpine",
  },
};

export const postgresMajorVersions = [
  "postgres:15-alpine",
  "postgres:16-alpine",
  "postgres:17-alpine",
  "postgres:18-alpine",
] as const;
