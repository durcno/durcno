import { bigint, notNull, pk, table } from "durcno";

/** Invalid: defines a primary key on both the column and the table. */
export const Items = table(
  "public",
  "items",
  { id: pk(), tenantId: bigint({ notNull }) },
  {
    primaryKeyConstraint: (t, primaryKey) =>
      primaryKey("items_pk", [t.id, t.tenantId]),
  },
);
