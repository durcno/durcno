#!/usr/bin/env node
/**
 * Same-process A/B of `parseZoneless`, across two builds. The `postgres` and
 * PGlite connectors call it for every zoneless `date` and `timestamp` value,
 * so it runs once per cell before `handleRows` sees the row.
 *
 * It calls the function directly, with no driver or row around it, so the time
 * is only the parsing and the `Date` it creates. Values differ from each other,
 * because repeating one string would let the engine cache its hash and digits.
 *
 * Usage (from the repo root):
 *
 *   pnpm build && cp -r dist .ab-old
 *   # ...change the code...
 *   pnpm build && node perf/parse-zoneless.ab.ts .ab-old dist
 *
 * Delete the snapshot when you are done. Reading the numbers: AGENTS.md
 * (Performance).
 */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

type Parse = (raw: unknown) => Date | string;

const [oldDir, newDir] = process.argv.slice(2);
if (!oldDir || !newDir) {
  console.error("usage: parse-zoneless.ab.ts <oldDistDir> <newDistDir>");
  process.exit(1);
}

async function load(dir: string): Promise<Parse> {
  const file = resolve(dir, "src/connectors/common.mjs");
  const module = (await import(pathToFileURL(file).href)) as {
    parseZoneless: Parse;
  };
  return module.parseZoneless;
}

const VALUES = 20_000;
const WARMUP = 20;
const SAMPLES = 60;

const pad = (value: number) => String(value).padStart(2, "0");
const dates = Array.from(
  { length: VALUES },
  (_, i) => `${1990 + (i % 40)}-${pad(1 + (i % 12))}-${pad(1 + (i % 28))}`,
);
const cases: Record<string, string[]> = {
  date: dates,
  timestamp: dates.map(
    (day, i) => `${day} ${pad(i % 24)}:${pad(i % 60)}:59.${100 + (i % 900)}`,
  ),
};

/** Keeps the parsed values alive, so the calls are not optimized away. */
let sink: Date | string = "";

async function main(): Promise<void> {
  const [oldParse, newParse] = await Promise.all([load(oldDir), load(newDir)]);

  for (const [name, values] of Object.entries(cases)) {
    const best = new Map<Parse, number>();
    for (let i = 0; i < WARMUP + SAMPLES; i++) {
      // Flip the order, so neither side always runs last
      const order = i % 2 === 0 ? [oldParse, newParse] : [newParse, oldParse];
      for (const parse of order) {
        const start = performance.now();
        for (const value of values) sink = parse(value);
        const perValue = ((performance.now() - start) / VALUES) * 1e6;
        if (i >= WARMUP) {
          best.set(parse, Math.min(best.get(parse) ?? Infinity, perValue));
        }
      }
    }
    const before = best.get(oldParse) as number;
    const after = best.get(newParse) as number;
    console.log(
      `${name.padEnd(10)} old min=${before.toFixed(0)}ns | new min=${after.toFixed(0)}ns | ` +
        `${(((after - before) / before) * 100).toFixed(1)}%`,
    );
  }
  if (sink === "") throw new Error("nothing was parsed");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
