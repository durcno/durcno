import { spawnSync } from "node:child_process";
import { expect, it, vi } from "vitest";
import { skills } from "../../../src/cli/commands/skills";

vi.mock("node:child_process", () => ({
  spawnSync: vi.fn(() => ({ status: 0 })),
}));

it("should install the skill from the release tag of the running version", () => {
  vi.stubEnv("VERSION", "1.2.3");

  skills({ global: true, agent: ["claude-code", "codex"], yes: true });

  const args = vi.mocked(spawnSync).mock.calls[0][1];
  expect(args?.slice(-6).join(" ")).toBe(
    "https://github.com/durcno/durcno/tree/durcno@1.2.3/skills/durcno --global --agent claude-code codex --yes",
  );
});
