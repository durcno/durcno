import {
  index,
  integer,
  Migrations,
  notNull,
  pk,
  type Sql,
  sql,
  table,
  text,
} from "durcno";

export { Migrations };

const stage = Number(process.env.STAGE ?? 1);

/** Stage 2 only changes how each expression is written, stage 3 its meaning. */
const byStage = (...stages: [Sql, Sql, Sql]) => stages[stage - 1];

export const Items = table(
  "public",
  "items",
  {
    id: pk(),
    name: text({ notNull }).default(
      byStage(sql`lower('New')`, sql`( LOWER( 'New' ) )`, sql`lower('NEW ')`),
    ),
    score: integer({ notNull }),
  },
  {
    checkConstraints: (_t, check) => [
      check(
        "items_name_check",
        byStage(
          sql`"name" <> 'A' and ("score" > -1)`,
          sql`(NAME != 'A' /* reserved */ AND ((score>-1)))`,
          sql`"name" <> 'a' and ("score" > -1)`,
        ),
      ),
    ],
    indexes: (t) => [
      index("items_score_idx", [t.score]).where(
        byStage(sql`"score" > 10`, sql`(score>10)`, sql`"score" >= 10`),
      ),
      index("items_name_idx", [
        byStage(
          sql`lower("name")`,
          sql`LOWER( name ) -- search`,
          sql`upper("name")`,
        ),
      ]),
    ],
  },
);
