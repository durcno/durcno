import { resolve } from "node:path";

import type { Config } from "..";
import type { Connector } from "../connectors/common";
import type { MigrationOptions } from "../migration";
import { DURCNO_CONFIG_NAME } from "./consts";

export function resolveConfigPath(argPath?: string): string {
  // Accepts an absolute path, a relative path (with or without "./" prefix),
  // or undefined. Always returns an absolute path pointing at the config file.
  if (argPath) {
    // Node's path.resolve handles both absolute and relative paths gracefully.
    return resolve(process.cwd(), argPath);
  }
  // default location when nothing is provided
  return resolve(process.cwd(), DURCNO_CONFIG_NAME);
}

export async function loadConfig(absPath: string): Promise<Config> {
  const mod = (await import(absPath)) as { default: Config<Connector> };
  return mod.default;
}

/** Migration option defaults declared by the configured connector class, if any. */
export function getConnectorMigrationOptions(
  config: Config,
): MigrationOptions | undefined {
  return (config.connector.constructor as typeof Connector).migrationOptions;
}

export type PackageManager = "npm" | "yarn" | "pnpm" | "bun";

/** Package manager that launched the CLI, falling back to npm. */
export const pm: PackageManager = (() => {
  const userAgent = process.env.npm_config_user_agent ?? "";
  if (userAgent.startsWith("pnpm")) return "pnpm";
  if (userAgent.startsWith("yarn")) return "yarn";
  if (userAgent.startsWith("bun")) return "bun";
  return "npm";
})();
