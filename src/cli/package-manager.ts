export type PackageManager = "npm" | "yarn" | "pnpm" | "bun";

/** Package manager that launched the CLI, falling back to npm. */
export const pm: PackageManager = (() => {
  const userAgent = process.env.npm_config_user_agent ?? "";
  if (userAgent.startsWith("pnpm")) return "pnpm";
  if (userAgent.startsWith("yarn")) return "yarn";
  if (userAgent.startsWith("bun")) return "bun";
  return "npm";
})();

/** Commands that run a package without installing it. Yarn 1 has no `dlx`, so yarn uses npx. */
export const PACKAGE_RUNNERS: Record<
  PackageManager,
  readonly [command: string, ...args: string[]]
> = {
  npm: ["npx", "-y"],
  yarn: ["npx", "-y"],
  pnpm: ["pnpm", "dlx"],
  bun: ["bunx"],
};
