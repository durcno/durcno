/** biome-ignore-all lint/suspicious/noTemplateCurlyInString: values under test */
import {
  enumtype,
  jsonb,
  Migrations,
  notNull,
  pk,
  sql,
  table,
  text,
  unique,
} from "durcno";

export { Migrations };

// Scenarios (values that need escaping in the migration file or its SQL):
// - Stage 1: create path (enum labels, defaults, checks, generated columns,
//            foreign key to a column named with a reserved word)
// - Stage 2: alter path (added enum label, changed defaults and check, new
//            column, unique added to a column named with a reserved word)

const stage = Number(process.env.STAGE ?? 1);

export const LabelEnm = enumtype(
  "public",
  "label",
  stage === 1
    ? ["it's", 'say "hi"', "back\\slash"]
    : ["it's", "o'clock", 'say "hi"', "back\\slash"],
);

export const Parents = table("public", "parents", {
  id: pk(),
  user: text({ notNull, unique }),
});

export const Items = table(
  "public",
  "items",
  {
    id: pk(),
    label: LabelEnm.enumed({ notNull }).default("it's"),
    code: text({ notNull }),
    order: stage === 1 ? text({}) : text({ unique }),
    owner: text({}).references(() => Parents.user),
    data: jsonb({ notNull }).default(
      stage === 1 ? { a: 1 } : { a: 'q"\\d', b: "it's `x` ${y}" },
    ),
    note: text({ notNull }).default(
      stage === 1 ? "a\\b `c` ${d}\r\ne" : 'x\\y "z" `c` ${d}\r\ne',
    ),
    digits: text({})
      .generatedAlways()
      .as(sql`regexp_replace("code", '\\D', '', 'g')`)
      .stored(),
    ...(stage === 2 && { extra: text({}).default("\\d `e` ${f}") }),
  },
  {
    checkConstraints: (t, check) => [
      check(
        "items_code_check",
        stage === 1
          ? sql`${t.code} ~ '^\\d+$'`
          : sql`${t.code} ~ '^\\d+-\\d+$'`,
      ),
    ],
  },
);
