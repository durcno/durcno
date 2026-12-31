import { spawnSync } from "node:child_process";
import { beforeEach, expect, it, vi } from "vitest";
import { skills } from "../../../src/cli/commands/skills";

/** The files that `git ls-files` finds. */
let trackedFiles = "";

vi.mock("node:child_process", () => ({
  spawnSync: vi.fn((command: string) => ({
    status: 0,
    stdout: command === "git" ? trackedFiles : null,
  })),
}));

beforeEach(() => {
  vi.mocked(spawnSync).mockClear();
});

/** The arguments the installer got. */
function installerArgs(): string {
  const [, args] = vi.mocked(spawnSync).mock.lastCall ?? [];
  return args?.join(" ") ?? "";
}

it("should install the skill from the release tag of the running version", () => {
  vi.stubEnv("VERSION", "1.2.3");

  skills({ global: true, agent: ["claude-code", "codex"], yes: true });

  expect(installerArgs()).toMatch(
    / https:\/\/github\.com\/durcno\/durcno\/tree\/durcno@1\.2\.3\/skills\/durcno --global --agent claude-code codex --yes$/,
  );
});

it("should add the skill to .gitignore unless it is committed", () => {
  skills({});
  expect(installerArgs()).toMatch(/ --gitignore$/);

  trackedFiles = ".agents/skills/durcno/SKILL.md\n";
  skills({});
  expect(installerArgs()).not.toContain("--gitignore");
});
