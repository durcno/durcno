import { bigint, Migrations, pk, table } from "durcno";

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
