import { bigint, Migrations, pk, table } from "durcno";

export { Migrations };

// Scenarios (Posts and the table itself reference Users):
// - Stage 1: users(id)
// - Stage 2: users renamed to accounts
// - Stage 3: id renamed to account_id
// - Stage 4: accounts(account_id) renamed to members(member_id), and the action
//   of posts_user_id_fkey changed

const stage = Number(process.env.STAGE ?? 1);

function usersTable(name: string) {
  return table(
    "public",
    name,
    { id: pk(), parentId: bigint({}) },
    {
      foreignKeys: (t, foreignKey) => [foreignKey(t.parentId).references(t.id)],
    },
  );
}

const Accounts = table(
  "public",
  "accounts",
  { accountId: pk(), parentId: bigint({}) },
  {
    foreignKeys: (t, foreignKey) => [
      foreignKey(t.parentId).references(t.accountId),
    ],
  },
);

const Members = table(
  "public",
  "members",
  { memberId: pk(), parentId: bigint({}) },
  {
    foreignKeys: (t, foreignKey) => [
      foreignKey(t.parentId).references(t.memberId),
    ],
  },
);

const UsersById = usersTable(stage === 1 ? "users" : "accounts");

export const Users = stage <= 2 ? UsersById : stage === 3 ? Accounts : Members;

const usersId = () =>
  stage <= 2
    ? UsersById.id
    : stage === 3
      ? Accounts.accountId
      : Members.memberId;

export const Posts = table("public", "posts", {
  id: pk(),
  userId:
    stage < 4
      ? bigint({}).references(usersId).onDeleteCascade()
      : bigint({}).references(usersId).onDeleteSetNull(),
  editorId: bigint({}).references(usersId),
});
