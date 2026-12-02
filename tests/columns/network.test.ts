import { eq } from "durcno";
import { createInsertSchema } from "durcno/validators/zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { destroyTestContext, getDb, initTestContext, schema } from "./setup";

describe("Network Column Types", () => {
  beforeAll(async () => {
    await initTestContext();
  }, 120000);

  afterAll(async () => {
    await destroyTestContext();
  });

  // ==========================================================================
  // INET
  // ==========================================================================

  describe("inet", () => {
    let insertedId: bigint;
    const zodSchema = createInsertSchema(schema.InetTests);

    it("zod insert schema", () => {
      expect(() => zodSchema.parse({ ip: 123 })).toThrow();
      expect(() => zodSchema.parse({ ip: true })).toThrow();
    });

    it("insert", async () => {
      const db = getDb();
      const [row] = await db
        .insertInto(schema.InetTests)
        .values(zodSchema.parse({ ip: "192.168.1.1" }))
        .returning({ id: true });
      insertedId = row.id;
      expect(insertedId).toBeDefined();
    });

    it("select", async () => {
      const db = getDb();
      const [row] = await db
        .from(schema.InetTests)
        .select("*")
        .where(() => eq(schema.InetTests.id, insertedId));
      expect(row.ip).toBe("192.168.1.1");
      expect(row.ipWithDefault).toBe("127.0.0.1");
    });

    it("update", async () => {
      const db = getDb();
      await db
        .update(schema.InetTests)
        .set({ ip: "10.0.0.1" })
        .where(eq(schema.InetTests.id, insertedId));
      const [row] = await db
        .from(schema.InetTests)
        .select("*")
        .where(() => eq(schema.InetTests.id, insertedId));
      expect(row.ip).toBe("10.0.0.1");
    });
  });

  // ==========================================================================
  // CIDR
  // ==========================================================================

  describe("cidr", () => {
    let insertedId: bigint;
    const zodSchema = createInsertSchema(schema.CidrTests);

    it("zod insert schema", () => {
      expect(() => zodSchema.parse({ network: 123 })).toThrow();
      expect(() => zodSchema.parse({ network: [] })).toThrow();
    });

    it("insert", async () => {
      const db = getDb();
      const [row] = await db
        .insertInto(schema.CidrTests)
        .values(zodSchema.parse({ network: "10.0.0.0/8" }))
        .returning({ id: true });
      insertedId = row.id;
      expect(insertedId).toBeDefined();
    });

    it("select", async () => {
      const db = getDb();
      const [row] = await db
        .from(schema.CidrTests)
        .select("*")
        .where(() => eq(schema.CidrTests.id, insertedId));
      expect(row.network).toBe("10.0.0.0/8");
      expect(row.networkWithDefault).toBe("0.0.0.0/0");
    });

    it("update", async () => {
      const db = getDb();
      await db
        .update(schema.CidrTests)
        .set({ network: "192.168.0.0/16" })
        .where(eq(schema.CidrTests.id, insertedId));
      const [row] = await db
        .from(schema.CidrTests)
        .select("*")
        .where(() => eq(schema.CidrTests.id, insertedId));
      expect(row.network).toBe("192.168.0.0/16");
    });
  });

  // ==========================================================================
  // MACADDR
  // ==========================================================================

  describe("macaddr", () => {
    let insertedId: bigint;
    const zodSchema = createInsertSchema(schema.MacaddrTests);

    it("zod insert schema", () => {
      expect(() => zodSchema.parse({ mac: 123 })).toThrow();
      expect(() => zodSchema.parse({ mac: false })).toThrow();
    });

    it("insert", async () => {
      const db = getDb();
      const [row] = await db
        .insertInto(schema.MacaddrTests)
        .values(zodSchema.parse({ mac: "00:11:22:33:44:55" }))
        .returning({ id: true });
      insertedId = row.id;
      expect(insertedId).toBeDefined();
    });

    it("select", async () => {
      const db = getDb();
      const [row] = await db
        .from(schema.MacaddrTests)
        .select("*")
        .where(() => eq(schema.MacaddrTests.id, insertedId));
      expect(row.mac).toBe("00:11:22:33:44:55");
      expect(row.macWithDefault).toBe("00:00:00:00:00:00");
    });

    it("update", async () => {
      const db = getDb();
      await db
        .update(schema.MacaddrTests)
        .set({ mac: "aa:bb:cc:dd:ee:ff" })
        .where(eq(schema.MacaddrTests.id, insertedId));
      const [row] = await db
        .from(schema.MacaddrTests)
        .select("*")
        .where(() => eq(schema.MacaddrTests.id, insertedId));
      expect(row.mac).toBe("aa:bb:cc:dd:ee:ff");
    });
  });

  // ==========================================================================
  // MACADDR8
  // ==========================================================================

  describe("macaddr8", () => {
    let insertedId: bigint;
    const zodSchema = createInsertSchema(schema.Macaddr8Tests);

    it("zod insert schema", () => {
      expect(() => zodSchema.parse({ mac: 123 })).toThrow();
      expect(() => zodSchema.parse({ mac: "08:00:2b:01:02:03" })).not.toThrow();
      expect(() =>
        zodSchema.parse({ mac: "08:00:2b:01:02:03:04:05" }),
      ).not.toThrow();
      expect(() => zodSchema.parse({ mac: "08:00:2b:01:02:03:04" })).toThrow();
    });

    it("insert", async () => {
      const db = getDb();
      const [row] = await db
        .insertInto(schema.Macaddr8Tests)
        .values(zodSchema.parse({ mac: "08:00:2b:01:02:03:04:05" }))
        .returning({ id: true });
      insertedId = row.id;
      expect(insertedId).toBeDefined();
    });

    it("select", async () => {
      const db = getDb();
      const [row] = await db
        .from(schema.Macaddr8Tests)
        .select("*")
        .where(() => eq(schema.Macaddr8Tests.id, insertedId));
      expect(row.mac).toBe("08:00:2b:01:02:03:04:05");
      expect(row.macWithDefault).toBe("00:00:00:00:00:00:00:00");
    });

    it("pads six-byte input", async () => {
      const db = getDb();
      const [row] = await db
        .insertInto(schema.Macaddr8Tests)
        .values(zodSchema.parse({ mac: "08:00:2b:01:02:03" }))
        .returning({ id: true });
      const [stored] = await db
        .from(schema.Macaddr8Tests)
        .select("*")
        .where(() => eq(schema.Macaddr8Tests.id, row.id));
      expect(stored.mac).toBe("08:00:2b:ff:fe:01:02:03");
    });

    it("update", async () => {
      const db = getDb();
      await db
        .update(schema.Macaddr8Tests)
        .set({ mac: "aa:bb:cc:dd:ee:ff:00:11" })
        .where(eq(schema.Macaddr8Tests.id, insertedId));
      const [row] = await db
        .from(schema.Macaddr8Tests)
        .select("*")
        .where(() => eq(schema.Macaddr8Tests.id, insertedId));
      expect(row.mac).toBe("aa:bb:cc:dd:ee:ff:00:11");
    });
  });
});
