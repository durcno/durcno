import {
  bigint,
  Migrations,
  notNull,
  pk,
  table,
  unique,
  varchar,
} from "durcno";

export { Migrations };

const stage = Number(process.env.STAGE ?? 1);

// Scenarios:
// - Stage 1: users with unique columns and a foreign key
// - Stage 2: email renamed to mail, author_id renamed to writer_id
// - Stage 3: a new unique email column
// - Stage 4: users renamed to members
// - Stage 5: mail renamed to contact
// - Stage 6: unique dropped from every column, foreign key action changed

const constraint = stage < 6 ? { unique } : {};
const email = varchar({ length: 100, notNull, ...constraint });

export const Authors = table("public", "authors", { id: pk() });

const authorRef = bigint({}).references(() => Authors.id);
const author =
  stage < 6 ? authorRef.onDeleteCascade() : authorRef.onDeleteSetNull();

export const Users = table("public", stage < 4 ? "users" : "members", {
  id: pk(),
  api_key_id: varchar({ length: 50, ...constraint }),
  // Its constraint gets a custom name in the first migration
  code: varchar({ length: 50, ...constraint }),
  // Its constraint name needs quotes
  "backup-code": varchar({ length: 50, ...constraint }),
  // Longer than a PostgreSQL identifier once `users_` and `_key` are added
  identifier_assigned_by_the_external_identity_provider_name: varchar({
    length: 50,
    ...constraint,
  }),
  ...(stage === 1 ? { email, author_id: author } : { writer_id: author }),
  ...(stage >= 2 && stage <= 4 ? { mail: email } : {}),
  ...(stage >= 5 ? { contact: email } : {}),
  ...(stage >= 3 ? { email: varchar({ length: 100, ...constraint }) } : {}),
});
