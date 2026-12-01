import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { databaseMatrix, postgresMajorVersions } from "../db-matrix";

const TESTS_DIR = path.resolve(__dirname, "..");

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name.endsWith(".test")) {
        return [];
      }
      return walk(full);
    }
    return entry.name.endsWith(".test.ts") ? [full] : [];
  });
}

function relative(file: string): string {
  return path.relative(TESTS_DIR, file).split(path.sep).join("/");
}

describe("database version matrix", () => {
  it("covers every supported PostgreSQL major version", () => {
    const versions = new Set(
      Object.entries(databaseMatrix)
        .filter(([key]) => key.startsWith("qb/"))
        .map(([, entry]) => entry.image),
    );

    for (const image of postgresMajorVersions) {
      expect(versions.has(image)).toBe(true);
    }
  });

  it("covers all five versions in migration/CLI tests", () => {
    const versions = new Set(
      Object.entries(databaseMatrix)
        .filter(([key]) => key.startsWith("cli/"))
        .map(([, entry]) => entry.image),
    );

    for (const image of postgresMajorVersions) {
      expect(versions.has(image)).toBe(true);
    }
  });

  it("has a matrix entry and a file for every database test", () => {
    const marker = "createTest" + "Database(";
    for (const file of walk(TESTS_DIR)) {
      const key = relative(file);
      if (key === "unit/db-matrix.test.ts") continue;
      if (!fs.readFileSync(file, "utf8").includes(marker)) continue;
      expect(databaseMatrix[key], key).toBeDefined();
    }
  });

  it("points every matrix entry at an existing test file", () => {
    for (const key of Object.keys(databaseMatrix)) {
      expect(fs.existsSync(path.join(TESTS_DIR, key)), key).toBe(true);
    }
  });

  it("has a compatibility suite for every supported version", () => {
    for (const image of postgresMajorVersions) {
      const version = image.match(/postgres:(\d+)/)?.[1];
      expect(version).toBeDefined();
      expect(databaseMatrix[`qb/compat/pg${version}.test.ts`]?.image).toBe(
        image,
      );
    }
  });
});
