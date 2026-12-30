import { bigint, notNull, pk, table } from "durcno";
import { col, createEmptySnapshot, ddl, snapshot } from "durcno/migration";
import { describe, expect, it } from "vitest";

const Users = table("public", "users", { id: pk() });

const Posts = table("public", "posts", {
  id: pk(),
  plain: bigint({ notNull }).references(() => Users.id),
  cascade: bigint({ notNull })
    .references(() => Users.id)
    .onDeleteCascade(),
  setNull: bigint({})
    .references(() => Users.id)
    .onDeleteSetNull(),
  setDefault: bigint({})
    .references(() => Users.id)
    .onDeleteSetDefault(),
  restrict: bigint({ notNull })
    .references(() => Users.id)
    .onDeleteRestrict(),
  noAction: bigint({ notNull })
    .references(() => Users.id)
    .onDeleteNoAction(),
  generic: bigint({ notNull })
    .references(() => Users.id)
    .onDelete("RESTRICT"),
  actionBeforeReference: bigint({ notNull })
    .onDeleteCascade()
    .references(() => Users.id),
});

const Comments = table(
  "public",
  "comments",
  {
    id: pk(),
    parentId: bigint({}),
    mergedIntoId: bigint({}),
  },
  {
    foreignKeys: (t, foreignKey) => [
      foreignKey(t.parentId).references(t.id),
      foreignKey(t.mergedIntoId).references(t.id).onDeleteSetNull(),
    ],
  },
);

const schemaSnapshot = snapshot([Users, Posts]);
const { foreignKeys } = schemaSnapshot.tables["public.posts"];
const commentForeignKeys = snapshot([Comments]).tables["public.comments"]
  .foreignKeys;

describe("column references", () => {
  it("omits onDelete when no action is set", () => {
    expect(foreignKeys.posts_plain_fkey).toEqual({
      name: "posts_plain_fkey",
      column: "plain",
      references: { schema: "public", table: "users", column: "id" },
    });
  });

  it.each([
    ["cascade", "CASCADE"],
    ["set_null", "SET NULL"],
    ["set_default", "SET DEFAULT"],
    ["restrict", "RESTRICT"],
    ["no_action", "NO ACTION"],
    ["generic", "RESTRICT"],
    ["action_before_reference", "CASCADE"],
  ] as const)("records the onDelete action for %s", (column, action) => {
    expect(foreignKeys[`posts_${column}_fkey`].references.onDelete).toBe(
      action,
    );
  });

  it("omits onDelete for the foreignKey() builder by default", () => {
    expect(commentForeignKeys.comments_parent_id_fkey.references).toEqual({
      schema: "public",
      table: "comments",
      column: "id",
    });
  });

  it("records an explicit table-level onDelete action", () => {
    expect(
      commentForeignKeys.comments_merged_into_id_fkey.references.onDelete,
    ).toBe("SET NULL");
  });
});

describe("foreign key DDL", () => {
  const target = { schema: "public", table: "users", column: "id" } as const;

  it.each([
    { form: "object", action: undefined, references: target },
    {
      form: "object",
      action: "SET NULL",
      references: { ...target, onDelete: "SET NULL" },
    },
    {
      form: "col()",
      action: undefined,
      references: col("public", "users", "id"),
    },
    {
      form: "col()",
      action: "SET NULL",
      references: col("public", "users", "id").onDelete("SET NULL"),
    },
  ] as const)(
    "accepts the $form form with ON DELETE $action",
    ({ action, references }) => {
      const suffix = action ? ` ON DELETE ${action}` : "";
      const expected = action ? { ...target, onDelete: action } : target;

      const create = ddl
        .createTable("public", "posts")
        .column("user_id", "bigint", { references });
      const add = ddl
        .alterTable("public", "posts")
        .addColumn("editor_id", "bigint", { references })
        .addColumn("owner_id", "bigint")
        .addForeignKey("posts_owner_id_fkey", "owner_id", references);

      expect(create.toSQL()).toContain(
        `"user_id" bigint REFERENCES "public"."users"("id")${suffix}\n`,
      );
      expect(add.toSQL()).toContain(
        `"editor_id" bigint REFERENCES "public"."users"("id")${suffix};`,
      );
      expect(add.toSQL()).toContain(
        `FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id")${suffix};`,
      );

      const result = createEmptySnapshot();
      create.applyToSnapshot(result);
      add.applyToSnapshot(result);
      const { foreignKeys } = result.tables["public.posts"];
      for (const column of ["user_id", "editor_id", "owner_id"]) {
        const name = `posts_${column}_fkey`;
        expect(foreignKeys[name]).toEqual({
          name,
          column,
          references: expected,
        });
      }
    },
  );

  it("converts schema and table names in col() to snake_case", () => {
    expect(col("appData", "userProfiles", "id").toReference()).toEqual({
      schema: "app_data",
      table: "user_profiles",
      column: "id",
    });
  });
});
