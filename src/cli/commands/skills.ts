import { spawnSync } from "node:child_process";
import chalk from "chalk";
import { REPO_URL } from "../consts";
import { type PackageManager, pm } from "../helpers";

const { cyan, dim, green, red } = chalk;

// `latest` rather than a range: runners can reuse a cached older release, and
// those skip the symlinked docs.
const SKILLS_PACKAGE = "skills@latest";

/** Commands that run a package without installing it. Yarn 1 has no `dlx`, so yarn uses npx. */
const PACKAGE_RUNNERS: Record<
  PackageManager,
  readonly [command: string, ...args: string[]]
> = {
  npm: ["npx", "-y"],
  yarn: ["npx", "-y"],
  pnpm: ["pnpm", "dlx"],
  bun: ["bunx"],
};

export interface SkillsOptions {
  /** Install for the user instead of the project */
  global?: boolean;
  /** Agents to install for */
  agent?: string[];
  /** Skip all prompts */
  yes?: boolean;
}

/** Whether the project has the skill committed or staged in Git. */
function isTrackedByGit(): boolean {
  // Matches the folder of any agent, or a symlink to it
  const { stdout } = spawnSync(
    "git",
    [
      "ls-files",
      "--",
      ":(glob)**/skills/durcno",
      ":(glob).*/**/skills/durcno/**",
    ],
    { encoding: "utf8" },
  );
  return Boolean(stdout);
}

/** Installs the skill from the release tag of the running version. */
export function skills(options: SkillsOptions): void {
  const agents = options.agent ?? [];
  // Agent names reach a shell on Windows.
  const invalidAgent = agents.find((agent) => !/^(\*|[a-z0-9-]+)$/.test(agent));
  if (invalidAgent !== undefined) {
    console.error(red(`Error: Invalid agent name: ${invalidAgent}`));
    process.exitCode = 1;
    return;
  }

  const version = process.env.VERSION;
  // The tag contains "@", which `skills` misreads in its `owner/repo#ref` form.
  const source = `${REPO_URL}/tree/durcno@${version}/skills/durcno`;

  const [command, ...runnerArgs] = PACKAGE_RUNNERS[pm];
  const args = [...runnerArgs, SKILLS_PACKAGE, "add", source];
  if (options.global) args.push("--global");
  if (agents.length > 0) args.push("--agent", ...agents);
  if (options.yes) args.push("--yes");
  // Ignoring a committed skill would hide the files that an upgrade adds
  if (!options.global && !isTrackedByGit()) args.push("--gitignore");

  console.log(
    `${green.bold("\n🤖 Installing the Durcno skill")} ${cyan(`v${version}`)}`,
  );
  console.log(
    dim("From durcno/durcno on GitHub. Run again after upgrading Durcno.\n"),
  );

  // Package runners are .cmd files on Windows, which only a shell can start.
  const result = spawnSync(command, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (result.error) {
    console.error(red(`Error: Could not run ${command}.`));
    console.error(dim(result.error.message));
    process.exitCode = 1;
    return;
  }
  if (result.status !== 0) {
    console.error(red("\nError: The Durcno skill was not installed."));
  }
  // A null status means the installer was killed by a signal.
  process.exitCode = result.status ?? 1;
}
