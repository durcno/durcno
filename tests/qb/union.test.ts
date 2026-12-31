import {
  Arg,
  asc,
  type ConnectorClient,
  database,
  defineConfig,
  desc,
  eq,
  isIn,
  lte,
  prepare,
} from "durcno";
import { pg } from "durcno/connectors/pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "./schema";
import {
  cleanTables,
  createTestDatabase,
  createTestPost,
  createTestUser,
  type TestDatabaseInfo,
} from "./setup";

describe("UNION queries", () => {
  let containerInfo: TestDatabaseInfo;
  let db: ReturnType<typeof database<typeof schema>>;
  let client: ConnectorClient;

  beforeAll(async () => {
    containerInfo = await createTestDatabase(__filename);

    db = database(
      schema,
      defineConfig({
        schema: "./schema.ts",
        connector: pg({
          pool: { max: 1 },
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

  async function seedUsers() {
    return db
      .insertInto(schema.Users)
      .values([
        createTestUser({ username: "alice", type: "admin" }),
        createTestUser({ username: "bob", type: "user" }),
        createTestUser({ username: "charlie", type: "admin" }),
      ]);
  }

  const adminNames = () =>
    db
      .from(schema.Users)
      .select(() => ({ username: schema.Users.username }))
      .where(() => eq(schema.Users.type, "admin"));

  const allNames = () =>
    db.from(schema.Users).select(() => ({ username: schema.Users.username }));

  it("UNION removes duplicate rows across operands", async () => {
    await seedUsers();

    const rows = await adminNames()
      .union(allNames())
      .orderBy(({ username }) => asc(username));

    expect(rows).toEqual([
      { username: "alice" },
      { username: "bob" },
      { username: "charlie" },
    ]);
  });

  it("UNION ALL keeps duplicate rows", async () => {
    await seedUsers();

    const admins = adminNames();
    const rows = await admins
      .unionAll(admins)
      .orderBy(({ username }) => asc(username));

    expect(rows.map((row) => row.username)).toEqual([
      "alice",
      "alice",
      "charlie",
      "charlie",
    ]);
  });

  it("mixes UNION and UNION ALL across a chain", async () => {
    await seedUsers();

    const admins = adminNames();
    const rows = await admins
      .union(allNames())
      .unionAll(admins)
      .orderBy(({ username }) => asc(username));

    expect(rows.map((row) => row.username)).toEqual([
      "alice",
      "alice",
      "bob",
      "charlie",
      "charlie",
    ]);
  });

  it("accepts a union as an operand", async () => {
    await seedUsers();

    const admins = adminNames();
    const rows = await admins
      .union(allNames())
      .union(admins.union(allNames()))
      .orderBy(({ username }) => asc(username));

    expect(rows.map((row) => row.username)).toEqual([
      "alice",
      "bob",
      "charlie",
    ]);
  });

  it("applies ORDER BY, LIMIT and OFFSET to the combined result", async () => {
    await seedUsers();

    const names = allNames();
    const rows = await names
      .unionAll(names)
      .orderBy(({ username }) => asc(username))
      .limit(2)
      .offset(1);

    expect(rows.map((row) => row.username)).toEqual(["alice", "bob"]);
  });

  it("keeps ORDER BY and LIMIT local to an operand", async () => {
    await seedUsers();

    const firstTwo = db
      .from(schema.Users)
      .select(() => ({ username: schema.Users.username }))
      .orderBy(() => asc(schema.Users.username))
      .limit(2);
    const lastOne = db
      .from(schema.Users)
      .select(() => ({ username: schema.Users.username }))
      .orderBy(() => desc(schema.Users.username))
      .limit(1);

    const rows = await firstTwo
      .unionAll(lastOne)
      .orderBy(({ username }) => asc(username));

    expect(rows.map((row) => row.username)).toEqual([
      "alice",
      "bob",
      "charlie",
    ]);
  });

  it("combines projections from different tables", async () => {
    const [author] = await db
      .insertInto(schema.Users)
      .values(createTestUser({ username: "author" }))
      .returning({ id: true });
    await db.insertInto(schema.Articles).values({
      authorId: author.id,
      title: "Article A",
    });

    const userLabels = db
      .from(schema.Users)
      .select(() => ({ id: schema.Users.id, label: schema.Users.username }));
    const articleLabels = db
      .from(schema.Articles)
      .select(() => ({ id: schema.Articles.id, label: schema.Articles.title }));

    const rows = await userLabels
      .union(articleLabels)
      .orderBy(({ label }) => asc(label));

    expect(rows.map((row) => row.label)).toEqual(["Article A", "author"]);
  });

  it("uses a union as a CTE", async () => {
    await seedUsers();

    const combinedCte = db
      .with("combinedNames")
      .as(adminNames().union(allNames()));

    const rows = await db
      .with(combinedCte)
      .from(combinedCte)
      .select("*")
      .orderBy(() => asc(combinedCte.username));

    expect(rows).toEqual([
      { username: "alice" },
      { username: "bob" },
      { username: "charlie" },
    ]);
  });

  it("renders an operand that carries its own CTE", async () => {
    await seedUsers();

    const activeUsers = db.with("activeUsers").as(
      db
        .from(schema.Users)
        .select(() => ({ username: schema.Users.username }))
        .where(() => eq(schema.Users.type, "admin")),
    );

    const cteOperand = db
      .with(activeUsers)
      .from(activeUsers)
      .select(() => ({ username: activeUsers.username }));

    const rows = await cteOperand
      .union(allNames())
      .orderBy(({ username }) => asc(username));

    expect(rows.map((row) => row.username)).toEqual([
      "alice",
      "bob",
      "charlie",
    ]);
  });

  it("runs a prepared union with arguments in an operand and the limit", async () => {
    await seedUsers();
    const seeded = await db
      .from(schema.Users)
      .select(() => ({
        id: schema.Users.id,
        username: schema.Users.username,
      }))
      .orderBy(() => asc(schema.Users.id));
    const third = seeded[2];

    const statement = prepare(
      { maxId: schema.Users.id.arg(), limit: Arg.number() },
      ({ maxId, limit }) =>
        db
          .prepare()
          .from(schema.Users)
          .select(() => ({
            id: schema.Users.id,
            username: schema.Users.username,
          }))
          .where(() => lte(schema.Users.id, maxId))
          .unionAll(
            db
              .prepare()
              .from(schema.Users)
              .select(() => ({
                id: schema.Users.id,
                username: schema.Users.username,
              }))
              .where(() => eq(schema.Users.username, "bob")),
          )
          .orderBy(({ id }) => asc(id))
          .limit(limit),
    );

    const rows = await statement.run(db, { maxId: third.id, limit: 4 });

    expect(rows.map((row) => row.username)).toEqual([
      "alice",
      "bob",
      "bob",
      "charlie",
    ]);
  });

  it("uses a union as an IN subquery", async () => {
    const [alice, bob] = await db
      .insertInto(schema.Users)
      .values([
        createTestUser({ username: "alice" }),
        createTestUser({ username: "bob" }),
      ])
      .returning({ id: true });
    await db
      .insertInto(schema.Posts)
      .values([
        createTestPost(alice.id, { title: "Alice post" }),
        createTestPost(bob.id, { title: "Bob post" }),
      ]);

    const userIds = db
      .from(schema.Users)
      .select(() => ({ id: schema.Users.id }))
      .where(() => eq(schema.Users.username, "alice"))
      .union(
        db
          .from(schema.Users)
          .select(() => ({ id: schema.Users.id }))
          .where(() => eq(schema.Users.username, "bob")),
      );

    const rows = await db
      .from(schema.Posts)
      .select(() => ({ title: schema.Posts.title }))
      .where(() => isIn(schema.Posts.userId, userIds))
      .orderBy(() => asc(schema.Posts.title));

    expect(rows.map((row) => row.title)).toEqual(["Alice post", "Bob post"]);
  });

  it("uses a union as a scalar subquery", async () => {
    await seedUsers();

    const rows = await db
      .from(schema.Users)
      .select(() => ({
        username: schema.Users.username,
        adminName: db
          .from(schema.Users)
          .select(() => ({ username: schema.Users.username }))
          .where(() => eq(schema.Users.type, "admin"))
          .union(
            db
              .from(schema.Users)
              .select(() => ({ username: schema.Users.username }))
              .where(() => eq(schema.Users.username, "nobody")),
          )
          .limit(1),
      }))
      .where(() => eq(schema.Users.username, "bob"));

    expect(rows).toEqual([{ username: "bob", adminName: "alice" }]);
  });

  it("rejects operands with a different column count at build time", () => {
    const oneColumn = db
      .from(schema.Users)
      .select(() => ({ username: schema.Users.username }));
    const twoColumns = db.from(schema.Users).select(() => ({
      username: schema.Users.username,
      email: schema.Users.email,
    }));

    expect(() =>
      // @ts-expect-error - runtime guard still protects untyped callers
      oneColumn.union(twoColumns),
    ).toThrow(/same columns in the same order/);
  });

  it("rejects operands with a different column order at build time", () => {
    const idThenName = db
      .from(schema.Users)
      .select(() => ({ id: schema.Users.id, username: schema.Users.username }));
    const nameThenId = db
      .from(schema.Users)
      .select(() => ({ username: schema.Users.username, id: schema.Users.id }));

    expect(() => idThenName.union(nameThenId)).toThrow(
      /same columns in the same order/,
    );
  });
});
