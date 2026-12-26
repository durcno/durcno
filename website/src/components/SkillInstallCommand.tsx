import clsx from "clsx";
import { Check, Copy } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import styles from "./SkillInstallCommand.module.css";

type PackageManager = "npm" | "pnpm" | "bun";

const packageManagers: { id: PackageManager; name: string }[] = [
  { id: "npm", name: "npm" },
  { id: "pnpm", name: "pnpm" },
  { id: "bun", name: "Bun" },
];

// Ids are the `--agent` values of the `skills` CLI.
const agents = [
  { id: "opencode", name: "OpenCode" },
  { id: "claude-code", name: "Claude Code" },
  { id: "codex", name: "Codex" },
  { id: "gemini-cli", name: "Gemini CLI" },
  { id: "cursor", name: "Cursor" },
  { id: "github-copilot", name: "GitHub Copilot" },
];

function buildCommand(manager: PackageManager, agentIds: string[]): string {
  const options = agentIds.length > 0 ? ` -a ${agentIds.join(" ")}` : "";
  const runners: Record<PackageManager, string> = {
    // Without `--`, npm reads the options as its own.
    npm: options ? "npm exec --" : "npm exec",
    pnpm: "pnpm exec",
    bun: "bunx",
  };
  return `${runners[manager]} durcno skills${options}`;
}

/** Skill install command, built from the chosen package manager and agents. */
export default function SkillInstallCommand() {
  const id = useId();
  const [manager, setManager] = useState<PackageManager>("npm");
  const [selectedAgents, setSelectedAgents] = useState<string[]>([]);
  // Holds the command rather than a flag, so a changed command is not "copied".
  const [copiedCommand, setCopiedCommand] = useState<string | null>(null);
  const resetTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(resetTimer.current), []);

  const command = buildCommand(
    manager,
    agents.map((agent) => agent.id).filter((a) => selectedAgents.includes(a)),
  );
  const copied = copiedCommand === command;

  const toggleAgent = (agentId: string) => {
    setSelectedAgents((current) =>
      current.includes(agentId)
        ? current.filter((a) => a !== agentId)
        : [...current, agentId],
    );
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(command).then(() => {
      window.clearTimeout(resetTimer.current);
      setCopiedCommand(command);
      resetTimer.current = window.setTimeout(
        () => setCopiedCommand(null),
        2000,
      );
    });
  };

  return (
    <div className={styles.card}>
      <fieldset className={styles.managers}>
        <legend className={styles.visuallyHidden}>Package manager</legend>
        {packageManagers.map(({ id: managerId, name }) => (
          <label key={managerId} className={styles.manager}>
            <input
              type="radio"
              className={styles.visuallyHidden}
              name={`${id}-manager`}
              value={managerId}
              checked={manager === managerId}
              onChange={() => setManager(managerId)}
            />
            <span className={styles.managerName}>{name}</span>
          </label>
        ))}
      </fieldset>

      <div className={styles.commandRow}>
        <span className={styles.commandPrompt} aria-hidden="true">
          $
        </span>
        <code className={styles.command}>{command}</code>
        <button
          type="button"
          className={styles.copyButton}
          onClick={handleCopy}
          aria-label="Copy command"
          title="Copy command"
        >
          {copied ? (
            <Check className={clsx(styles.copyIcon, styles.copySuccessIcon)} />
          ) : (
            <Copy className={styles.copyIcon} />
          )}
        </button>
        <span className={styles.visuallyHidden} aria-live="polite">
          {copied ? "Copied" : ""}
        </span>
      </div>

      <fieldset className={styles.agents} aria-describedby={`${id}-hint`}>
        <legend className={styles.agentsLabel}>Install for</legend>
        <div className={styles.agentList}>
          {agents.map(({ id: agentId, name }) => {
            const selected = selectedAgents.includes(agentId);
            return (
              <button
                key={agentId}
                type="button"
                className={styles.agent}
                aria-pressed={selected}
                onClick={() => toggleAgent(agentId)}
              >
                {selected && (
                  <Check className={styles.agentIcon} aria-hidden="true" />
                )}
                {name}
              </button>
            );
          })}
        </div>
        <p id={`${id}-hint`} className={styles.hint}>
          Select none to choose during install.
        </p>
      </fieldset>
    </div>
  );
}
