import "dotenv/config";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    dir: "..",
    maxWorkers: process.env.VITEST_MAX_WORKERS ?? undefined,
    globalSetup: "./global-setup.ts",
    // CLI tests start several processes, which is slow under load
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
