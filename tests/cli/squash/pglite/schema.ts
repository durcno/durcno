import { Migrations, notNull, pk, table, varchar } from "durcno";

export { Migrations };

export const Users = table("public", "users", {
  id: pk(),
  name: varchar({ length: 100, notNull }),
});

export const Posts =
  process.env.STAGE === "2"
    ? table("public", "posts", {
        id: pk(),
        title: varchar({ length: 100, notNull }),
      })
    : undefined;
