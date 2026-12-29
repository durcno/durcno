import { integer, Migrations, notNull, table, varchar } from "durcno";

export { Migrations };

// Scenarios:
// - Stage 1: a primary key and a unique constraint over two columns each
// - Stage 2: item_id renamed to product_id, sku renamed to code
// - Stage 3: code renamed to reference, and tenant_id added to the unique constraint
// - Stage 4: the unique constraint renamed

const stage = Number(process.env.STAGE ?? 1);

const itemId = integer({ notNull });
const sku = varchar({ length: 50, notNull });
const shared = {
  tenantId: integer({ notNull }),
  name: varchar({ length: 100, notNull }),
};

const UNIQUE_NAME =
  stage < 4 ? "unique_items_name_and_sku" : "unique_items_reference";

export const Items =
  stage === 1
    ? table(
        "public",
        "items",
        { ...shared, itemId, sku },
        {
          primaryKeyConstraint: (t, primaryKey) =>
            primaryKey("pk_items", [t.tenantId, t.itemId]),
          uniqueConstraints: (t, unique) => [
            unique(UNIQUE_NAME, [t.name, t.sku]),
          ],
        },
      )
    : stage === 2
      ? table(
          "public",
          "items",
          { ...shared, productId: itemId, code: sku },
          {
            primaryKeyConstraint: (t, primaryKey) =>
              primaryKey("pk_items", [t.tenantId, t.productId]),
            uniqueConstraints: (t, unique) => [
              unique(UNIQUE_NAME, [t.name, t.code]),
            ],
          },
        )
      : table(
          "public",
          "items",
          { ...shared, productId: itemId, reference: sku },
          {
            primaryKeyConstraint: (t, primaryKey) =>
              primaryKey("pk_items", [t.tenantId, t.productId]),
            uniqueConstraints: (t, unique) => [
              unique(UNIQUE_NAME, [t.name, t.reference, t.tenantId]),
            ],
          },
        );
