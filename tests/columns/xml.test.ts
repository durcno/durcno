import { eq } from "durcno";
import { createInsertSchema } from "durcno/validators/zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { destroyTestContext, getDb, initTestContext, schema } from "./setup";

describe("xml Column Type", () => {
  beforeAll(async () => {
    await initTestContext();
  }, 120000);

  afterAll(async () => {
    await destroyTestContext();
  });

  describe("xml", () => {
    let insertedId: bigint;
    const zodSchema = createInsertSchema(schema.XmlTests);
    const content = "<article><title>Hello</title></article>";

    it("zod insert schema", () => {
      expect(() =>
        zodSchema.parse({ content: 123, requiredContent: content }),
      ).toThrow();
      expect(() => zodSchema.parse({ content })).toThrow();
    });

    it("insert", async () => {
      const db = getDb();
      const [row] = await db
        .insertInto(schema.XmlTests)
        .values(zodSchema.parse({ content, requiredContent: content }))
        .returning({ id: true });
      insertedId = row.id;
      expect(insertedId).toBeDefined();
    });

    it("rejects malformed xml", async () => {
      const db = getDb();
      await expect(
        db
          .insertInto(schema.XmlTests)
          .values({ content: "<article>", requiredContent: "<ok/>" }),
      ).rejects.toThrow();
    });

    it("select", async () => {
      const db = getDb();
      const [row] = await db
        .from(schema.XmlTests)
        .select("*")
        .where(() => eq(schema.XmlTests.id, insertedId));
      expect(row.content).toBe(content);
      expect(row.requiredContent).toBe(content);
    });

    it("update with null", async () => {
      const db = getDb();
      await db
        .update(schema.XmlTests)
        .set({ content: null })
        .where(eq(schema.XmlTests.id, insertedId));
      const [row] = await db
        .from(schema.XmlTests)
        .select("*")
        .where(() => eq(schema.XmlTests.id, insertedId));
      expect(row.content).toBeNull();
      expect(row.requiredContent).toBe(content);
    });

    it("update", async () => {
      const db = getDb();
      await db
        .update(schema.XmlTests)
        .set({ content: "<article><title>Bye</title></article>" })
        .where(eq(schema.XmlTests.id, insertedId));
      const [row] = await db
        .from(schema.XmlTests)
        .select("*")
        .where(() => eq(schema.XmlTests.id, insertedId));
      expect(row.content).toBe("<article><title>Bye</title></article>");
    });
  });
});
