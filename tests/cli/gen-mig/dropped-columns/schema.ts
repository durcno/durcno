import { gt, integer, Migrations, notNull, table, varchar } from "durcno";

export { Migrations };

// Scenarios:
// - Stage 1: a primary key, a unique and a check constraint over two columns each
// - Stage 2: one column of each constraint dropped, together with the constraint

const stage = Number(process.env.STAGE ?? 1);

const kept = {
  tenantId: integer({ notNull }),
  name: varchar({ length: 100, notNull }),
  price: integer({ notNull }),
};

export const Items =
  stage === 1
    ? table(
        "public",
        "items",
        {
          ...kept,
          itemId: integer({ notNull }),
          sku: varchar({ length: 50, notNull }),
          minPrice: integer({ notNull }),
        },
        {
          primaryKeyConstraint: (t, primaryKey) =>
            primaryKey("pk_items", [t.tenantId, t.itemId]),
          uniqueConstraints: (t, unique) => [
            unique("unique_items_name_and_sku", [t.name, t.sku]),
          ],
          checkConstraints: (t, check) => [
            check("check_items_min_price", gt(t.price, t.minPrice)),
          ],
        },
      )
    : table("public", "items", kept);
