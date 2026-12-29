import { col, ddl } from "durcno/migration";

// References: object form
ddl.createTable("public", "posts").column("user_id", "bigint", {
  references: { schema: "public", table: "users", column: "id" },
});

ddl.createTable("public", "posts").column("user_id", "bigint", {
  references: {
    schema: "public",
    table: "users",
    column: "id",
    onDelete: "CASCADE",
  },
});

ddl.createTable("public", "posts").column("user_id", "bigint", {
  references: {
    schema: "public",
    table: "users",
    column: "id",
    // @ts-expect-error: unsupported ON DELETE action
    onDelete: "INVALID",
  },
});

// References: col()
ddl.createTable("public", "posts").column("user_id", "bigint", {
  references: col("public", "users", "id"),
});

ddl
  .alterTable("public", "posts")
  .addForeignKey(
    "posts_user_id_fkey",
    "user_id",
    col("public", "users", "id").onDelete("CASCADE"),
  );

ddl
  .alterTable("public", "posts")
  .renameColumn("name", "title")
  .renameConstraint("posts_name_key", "posts_title_key");

// @ts-expect-error: unsupported ON DELETE action
col("public", "users", "id").onDelete("INVALID");

// @ts-expect-error: the column name is required
col("public", "users");
