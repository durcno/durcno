import {
  bigint,
  integer,
  Migrations,
  pk,
  type StdTableColumn,
  table,
  unique,
  varchar,
} from "durcno";

export { Migrations };

// Scenarios (foreign key on Posts.editorId; Posts.authorId is constant):
// - Stage 1: no foreign key (authorId covers the create path)
// - Stage 2: added without an action
// - Stage 3: action changed to SET NULL
// - Stage 4: dropped

const stage = Number(process.env.STAGE ?? 1);

export const Users = table("public", "users", { id: pk() });

function editorId() {
  const column = bigint({});
  if (stage === 2) return column.references(() => Users.id);
  if (stage === 3) return column.references(() => Users.id).onDeleteSetNull();
  return column;
}

export const Posts = table("public", "posts", {
  id: pk(),
  authorId: bigint({})
    .references(() => Users.id)
    .onDeleteCascade(),
  editorId: editorId(),
});

// The tables below have two versions each. SCENARIO=<name> selects the second
// version of one group, and leaves the others as they are.
const changed = (name: string) => process.env.SCENARIO === name;

// A column belongs to one table, so each needs its own
const id = () => pk();
const code = () => varchar({ length: 20, unique });

/** Two tables that reference each other are added. */
const Teams = table(
  "public",
  "teams",
  { id: id(), leaderId: bigint({}) },
  {
    foreignKeys: (t, foreignKey) => [
      foreignKey(t.leaderId).references(Players.id),
    ],
  },
);
const Players = table("public", "players", {
  id: id(),
  teamId: bigint({}).references((): StdTableColumn => Teams.id),
});
export const cycle = changed("cycle") ? [Teams, Players] : [];
export const CycleTeams = cycle[0];
export const CyclePlayers = cycle[1];

/** A column is removed together with the one that references it. */
export const Countries = table(
  "public",
  "countries",
  changed("column") ? { id: id() } : { id: id(), code: code() },
);
export const Towns = table(
  "public",
  "towns",
  changed("column")
    ? { id: id() }
    : {
        id: id(),
        countryCode: varchar({ length: 20 }).references(() => Countries.code),
      },
);

/** A table is removed together with the column that references it. */
const Authors = table("public", "authors", { id: id() });
export const RemovedAuthors = changed("table") ? undefined : Authors;
export const Books = table(
  "public",
  "books",
  changed("table")
    ? { id: id() }
    : { id: id(), authorId: bigint({}).references(() => Authors.id) },
);

/** A column that references a new one in the same table is added. */
export const Folders = changed("self")
  ? table(
      "public",
      "folders",
      { id: id(), parentCode: varchar({ length: 20 }), code: code() },
      {
        foreignKeys: (t, foreignKey) => [
          foreignKey(t.parentCode).references(t.code),
        ],
      },
    )
  : table("public", "folders", { id: id() });

/** A generated column in a cycle of foreign keys changes. */
export const Orders = table(
  "public",
  "orders",
  {
    id: id(),
    base: integer({}),
    number: integer({ unique })
      .generatedAlways()
      .as(changed("generated") ? '"base" * 3' : '"base" * 2')
      .stored(),
    invoiceId: bigint({}),
  },
  {
    foreignKeys: (t, foreignKey) => [
      foreignKey(t.invoiceId).references(Invoices.id),
    ],
  },
);
export const Invoices = table("public", "invoices", {
  id: id(),
  orderNumber: integer({}).references((): StdTableColumn => Orders.number),
});
