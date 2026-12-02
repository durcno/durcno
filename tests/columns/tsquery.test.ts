import { eq } from "durcno";
import { createInsertSchema } from "durcno/validators/zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { destroyTestContext, getDb, initTestContext, schema } from "./setup";

describe("tsquery Column Type", () => {
  beforeAll(async () => {
    await initTestContext();
  }, 120000);

  afterAll(async () => {
    await destroyTestContext();
  });

  describe("tsquery", () => {
    let insertedId: bigint;
    const zodSchema = createInsertSchema(schema.TsqueryTests);
    const query = "'fat' & 'rat'";

    it("zod insert schema", () => {
      expect(() =>
        zodSchema.parse({ query: 123, requiredQuery: query }),
      ).toThrow();
      expect(() => zodSchema.parse({ query })).toThrow();
    });

    it("insert", async () => {
      const db = getDb();
      const [row] = await db
        .insertInto(schema.TsqueryTests)
        .values(zodSchema.parse({ query, requiredQuery: query }))
        .returning({ id: true });
      insertedId = row.id;
      expect(insertedId).toBeDefined();
    });

    it("select", async () => {
      const db = getDb();
      const [row] = await db
        .from(schema.TsqueryTests)
        .select("*")
        .where(() => eq(schema.TsqueryTests.id, insertedId));
      expect(row.query).toBe(query);
      expect(row.requiredQuery).toBe(query);
    });

    it("update with null", async () => {
      const db = getDb();
      await db
        .update(schema.TsqueryTests)
        .set({ query: null })
        .where(eq(schema.TsqueryTests.id, insertedId));
      const [row] = await db
        .from(schema.TsqueryTests)
        .select("*")
        .where(() => eq(schema.TsqueryTests.id, insertedId));
      expect(row.query).toBeNull();
      expect(row.requiredQuery).toBe(query);
    });

    it("update", async () => {
      const db = getDb();
      await db
        .update(schema.TsqueryTests)
        .set({ query: "'cat' | 'dog'" })
        .where(eq(schema.TsqueryTests.id, insertedId));
      const [row] = await db
        .from(schema.TsqueryTests)
        .select("*")
        .where(() => eq(schema.TsqueryTests.id, insertedId));
      expect(row.query).toBe("'cat' | 'dog'");
    });
  });
});
