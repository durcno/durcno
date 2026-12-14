import {
  type $Client,
  asc,
  type ConnectorOptions,
  count,
  database,
  defineConfig,
  desc,
  eq,
  gte,
} from "durcno";
import { pg } from "durcno/connectors/pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Connector } from "../../../src/connectors/common";
import * as schema from "../schema";
import {
  cleanTables,
  createTestDatabase,
  createTestPost,
  createTestUser,
  type TestDatabaseInfo,
} from "../setup";

export function runCompatSuite(
  file: string,
  version: string,
  makeConnector: (options: ConnectorOptions) => Connector = pg,
): void {
  describe(`PostgreSQL ${version} core compatibility`, () => {
    let containerInfo: TestDatabaseInfo;
    let db: ReturnType<typeof database<typeof schema>>;
    let client: $Client;

    beforeAll(async () => {
      containerInfo = await createTestDatabase(file);
      db = database(
        schema,
        defineConfig({
          schema: "./schema.ts",
          connector: makeConnector({
            pool: { max: 2 },
            dbCredentials: {
              host: "localhost",
              port: containerInfo.port,
              user: "testuser",
              password: "testpassword",
              database: containerInfo.dbName,
            },
          }),
        }),
      );
      client = db._.config.connector.getClient();
      await client.connect();
    }, 120000);

    beforeEach(async () => {
      await cleanTables(client);
    });

    afterAll(async () => {
      if (client) await client.close();
      if (db) await db.close();
      await containerInfo?.drop();
    });

    it("inserts, returns generated ids, and selects rows", async () => {
      const [user] = await db
        .insertInto(schema.Users)
        .values(createTestUser({ username: "compat-select" }))
        .returning({ id: true, username: true });

      expect(user.id).toBe(1n);
      expect(user.username).toBe("compat-select");

      const rows = await db
        .from(schema.Users)
        .select(() => ({
          id: schema.Users.id,
          username: schema.Users.username,
        }))
        .where(() => eq(schema.Users.id, user.id));

      expect(rows).toEqual([{ id: 1n, username: "compat-select" }]);
    });

    it("updates and deletes rows", async () => {
      const [inserted] = await db
        .insertInto(schema.Users)
        .values(createTestUser({ username: "compat-update" }))
        .returning({ id: true });

      const [updated] = await db
        .update(schema.Users)
        .set({ score: 42 })
        .where(eq(schema.Users.id, inserted.id))
        .returning({ id: true, score: true });

      expect(updated).toEqual({ id: 1n, score: 42 });

      const [deleted] = await db
        .deleteFrom(schema.Users)
        .where(eq(schema.Users.id, inserted.id))
        .returning({ id: true });

      expect(deleted.id).toBe(1n);
      expect(await db.from(schema.Users).select("*")).toHaveLength(0);
    });

    it("joins related rows and aggregates them", async () => {
      const [user] = await db
        .insertInto(schema.Users)
        .values(createTestUser({ username: "compat-join" }))
        .returning({ id: true });

      await db
        .insertInto(schema.Posts)
        .values([
          createTestPost(user.id, { title: "first" }),
          createTestPost(user.id, { title: "second" }),
        ]);

      const rows = await db
        .from(schema.Users)
        .innerJoin(schema.Posts)
        .on(() => eq(schema.Posts.userId, schema.Users.id))
        .select(() => ({ username: schema.Users.username, total: count("*") }))
        .groupBy(() => [schema.Users.username]);

      expect(rows).toEqual([{ username: "compat-join", total: 2 }]);
    });

    it("filters, orders, and paginates", async () => {
      await db
        .insertInto(schema.Users)
        .values([
          createTestUser({ username: "compat-a", score: 10 }),
          createTestUser({ username: "compat-b", score: 20 }),
          createTestUser({ username: "compat-c", score: 30 }),
        ]);

      const rows = await db
        .from(schema.Users)
        .select(() => ({ username: schema.Users.username }))
        .where(() => gte(schema.Users.score, 20))
        .orderBy(() => desc(schema.Users.score))
        .limit(1);

      expect(rows).toEqual([{ username: "compat-c" }]);
    });

    it("round-trips JSON values", async () => {
      await db.insertInto(schema.Users).values(
        createTestUser({
          username: "compat-json",
          meta: { version, nested: { ok: true } },
        }),
      );

      const [row] = await db
        .from(schema.Users)
        .select(() => ({ meta: schema.Users.meta }))
        .where(() => eq(schema.Users.username, "compat-json"));

      expect(row.meta).toEqual({ version, nested: { ok: true } });
    });

    it("commits and rolls back transactions", async () => {
      await db.transaction(async (tx) => {
        await tx
          .insertInto(schema.Users)
          .values(createTestUser({ username: "compat-commit" }));
      });

      expect(await db.from(schema.Users).select("*")).toHaveLength(1);

      await expect(
        db.transaction(async (tx) => {
          await tx
            .insertInto(schema.Users)
            .values(createTestUser({ username: "compat-rollback" }));
          throw new Error("rollback");
        }),
      ).rejects.toThrow("rollback");

      expect(await db.from(schema.Users).select("*")).toHaveLength(1);
    });

    it("returns rows in ascending order", async () => {
      await db
        .insertInto(schema.Users)
        .values([
          createTestUser({ username: "compat-order-b" }),
          createTestUser({ username: "compat-order-a" }),
        ]);

      const rows = await db
        .from(schema.Users)
        .select(() => ({ username: schema.Users.username }))
        .orderBy(() => asc(schema.Users.username));

      expect(rows.map((row) => row.username)).toEqual([
        "compat-order-a",
        "compat-order-b",
      ]);
    });
  });
}
