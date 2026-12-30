import path from "node:path";
import { snapshot } from "durcno/migration";
import { afterAll, describe, expect, it } from "vitest";
import { rmSync, runDurcnoRaw } from "../../../helpers";
import { Items } from "./schema";

const message =
  'Table "public"."items" has both a column-level primaryKey and a table-level primaryKeyConstraint. Remove one of them.';

describe("durcno generate - primary key conflict", () => {
  afterAll(() => rmSync(path.resolve(__dirname, "migrations.test")));

  it("throws from snapshot()", () => {
    expect(() => snapshot([Items])).toThrow(message);
  });

  it.each([{ args: ["generate"] }, { args: ["generate", "--check"] }])(
    "prints only the message for durcno $args",
    ({ args }) => {
      const result = runDurcnoRaw(
        [...args, "--config", path.resolve(__dirname, "durcno.config.ts")],
        { ...process.env, NO_COLOR: "1" } as Record<string, string>,
      );
      expect(result.status).toBe(1);
      expect(result.stderr.trim()).toBe(`Error: ${message}`);
    },
  );
});
