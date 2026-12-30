import {
  gt,
  index,
  integer,
  lt,
  Migrations,
  notNull,
  pk,
  sql,
  table,
  text,
} from "durcno";

export { Migrations };

// Scenarios:
// - Stage 1: checks, indexes and a generated column that use `amount`
// - Stage 2: `amount` renamed to `total`
// - Stage 3: `total` renamed to `sum`, and the table-level check changed
// - Stage 4: the table renamed to `bills`

const stage = Number(process.env.STAGE ?? 1);
const name = stage < 4 ? "orders" : "bills";

const id = pk();
const region = text({ notNull });
const twice = (column: string) =>
  integer({}).generatedAlways().as(`("${column}" * 2) STORED`);
const amount = integer({ notNull }).check((c) => gt(c, 0));

export const Orders =
  stage === 1
    ? table(
        "public",
        name,
        { id, region, amount, twice: twice("amount") },
        {
          checkConstraints: (t, check) => [
            check("amount_limit", lt(t.amount, 1000)),
            check("amount_region", sql`amount > 5 OR region <> 'amount'`),
          ],
          indexes: (t) => [
            index([t.amount, t.region]),
            index("amount_expression", [sql`(amount + 1)`]).where(
              sql`"amount" > 10`,
            ),
          ],
        },
      )
    : stage === 2
      ? table(
          "public",
          name,
          { id, region, total: amount, twice: twice("total") },
          {
            checkConstraints: (t, check) => [
              check("amount_limit", lt(t.total, 1000)),
              check("amount_region", sql`total > 5 OR region <> 'amount'`),
            ],
            indexes: (t) => [
              index([t.total, t.region]),
              index("amount_expression", [sql`(total + 1)`]).where(
                sql`"total" > 10`,
              ),
            ],
          },
        )
      : table(
          "public",
          name,
          { id, region, sum: amount, twice: twice("sum") },
          {
            checkConstraints: (t, check) => [
              check("amount_limit", lt(t.sum, 2000)),
              check("amount_region", sql`sum > 5 OR region <> 'amount'`),
            ],
            indexes: (t) => [
              index([t.sum, t.region]),
              index("amount_expression", [sql`(sum + 1)`]).where(
                sql`"sum" > 10`,
              ),
            ],
          },
        );
