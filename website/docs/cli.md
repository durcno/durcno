---
sidebar_position: 4.5
---

# CLI

Durcno ships a command-line interface for project scaffolding, database interaction, and migration management.

```bash npm2yarn
npm exec durcno <command> [options]
```

## Commands

| Command                | Description                                  |
| ---------------------- | -------------------------------------------- |
| `init`                 | Initialize a new Durcno project              |
| `skills`               | Install the agent skill for this version     |
| `repl`                 | Open an interactive SQL REPL                 |
| `exec`                 | Execute SQL non-interactively                |
| `generate`             | Generate a new migration from schema changes |
| `migrate`              | Apply pending migrations                     |
| `push`                 | Generate and apply a migration in one step   |
| `down <migration>`     | Rollback a specific migration                |
| `squash <start> <end>` | Squash a range of migrations into one        |
| `status`               | Show migration status                        |
| `purge [squash]`       | Delete folders already replaced by squashes  |

Migration commands (`generate`, `migrate`, `push`, `down`, `squash`, `status`, `purge`) are covered in the [Migrations](./Migrations/overview) section.

---

## init

Initialize a new Durcno project with an interactive setup wizard.

```bash npm2yarn
npm exec durcno init [--force]
```

### Options

- `--force` — Overwrite existing files without prompting.

### What it does

The `init` command walks you through an interactive prompt to configure your project:

1. **Select a database connector** — Choose from:
   - `pg` (node-postgres)
   - `postgres` (postgres.js)
   - `bun` (Bun SQL)
   - `pglite` (WASM)
2. **Enter a connection URL** — Your PostgreSQL connection string, or leave empty to use `process.env.DATABASE_URL!`
3. **Schema file path** — Where to create your schema file (default: `db/schema.ts`)
4. **Migrations directory** — Where to store migration files (default: `migrations`)

### Generated files

After completion, the following files are created:

- **`durcno.config.ts`** — Database configuration file
- **`db/schema.ts`** — Starter schema with an example `Users` table
- **`db/index.ts`** — Database query API

### Example

```bash npm2yarn
npm exec durcno init
```

```
🚀 Durcno Project Setup

? Select a database connector: pg (node-postgres)
? Connection URL (leave empty to use process.env.DATABASE_URL!):
? Schema file: db/schema.ts
? Migrations directory: migrations

📄 Creating files ...

✔ Created durcno.config.ts
✔ Created db/schema.ts
✔ Created db/index.ts

✨ Project initialized successfully!
```

After initialization, follow the next steps printed in the terminal to generate and apply your first migration.

:::tip
In non-interactive environments (CI, piped input), `init` uses default values automatically.
:::

---

## skills

Install the official Durcno [agent skill](https://agentskills.io), which teaches coding agents such as Claude Code, Codex, and Cursor how to use Durcno.

```bash npm2yarn
npm exec durcno skills
```

The skill and its bundled docs come from the release tag of your installed Durcno version, so they match the API you are using. No config file or database connection is needed, but the command needs network access: it runs the [`skills`](https://www.npmjs.com/package/skills) CLI, which prompts for the agents and scope.

### Options

- `-g, --global` — Install for your user instead of the current project.
- `-a, --agent <agents...>` — Install for specific agents, e.g. `claude-code codex`. Use `'*'` for all agents.
- `-y, --yes` — Skip all prompts. Installs into the project unless `--global` is set.

A skill installed in the project is added to your `.gitignore`. To commit it instead, remove those lines. Once committed, the skill is not added again.

With npm, put `--` before `durcno` when passing options, or npm reads them as its own.

### Example

```bash
# Install into the project for two agents, without prompts
npm exec -- durcno skills -a claude-code codex -y

# Install for your user
npm exec -- durcno skills --global
```

:::tip
The skill is pinned to one version, so `skills update` does not move it to a newer release. Run `durcno skills` again after upgrading Durcno.
:::

---

## repl

Open an interactive SQL REPL connected to your database.

```bash npm2yarn
npm exec durcno repl [--config path/to/durcno.config.ts]
```

### Options

- `--config <path>` — Path to the config file (defaults to `durcno.config.ts`).

### Features

- Execute any SQL query directly against your database
- Multi-line input — queries are executed when they end with `;`
- Query results displayed in a formatted table
- Execution time reported for each query
- Command history (up to 100 entries)

### Meta commands

The REPL supports psql-style meta commands:

| Command       | Description                  |
| ------------- | ---------------------------- |
| `\dt`, `\d`   | List all tables              |
| `\dn`         | List all schemas             |
| `\du`         | List all roles               |
| `\clear`      | Clear the screen             |
| `\?`, `\help` | Show available meta commands |

### Example

```bash npm2yarn
npm exec durcno repl
```

```
✔ Connected to database

 DURCNO REPL
Type SQL queries and press Enter to execute.
Enter "exit" or "quit" to close the REPL.

durcno> SELECT * FROM "public"."users";

id | name     | email
---+----------+-----------------
1  | John Doe | john@example.com

(1 row) (12.34ms)

durcno> \dt

Tables:
  • public.users

durcno> exit
✔ Connection closed.
```

:::tip
Press `Ctrl+C` during multi-line input to cancel the current query. Press `Ctrl+C` at the prompt to close the REPL.
:::

---

## exec

Execute SQL without opening a REPL, using the connector and credentials from `durcno.config.ts`. Intended for scripts, CI, and AI agents.

```bash npm2yarn
npm exec durcno exec --command 'select * from "public"."users"' --json
```

### Options

- `-c, --command <sql>` — SQL to execute.
- `-f, --file <path>` — Read SQL from a file.
- `--json` — Print returned rows as a single JSON array.
- `-q, --quiet` — Suppress timings and row counts.
- `--config <path>` — Path to the config file (defaults to `durcno.config.ts`).

`--command` and `--file` cannot be combined. When neither is provided, SQL is read from piped stdin; `exec` never opens a REPL.

### Behavior

- Statements run sequentially and execution stops at the first error.
- The command exits `0` on success and `1` on failure.
- Query data is written to stdout; errors are written to stderr.
- `--json` prints one valid JSON array for the whole run (`[]` for DDL-only input), with 64-bit integers serialized as strings.
- Meta commands are supported when they make up the entire input, for example `durcno exec -c '\dt'`.

### Examples

```bash npm2yarn
# One-shot query
npm exec durcno exec -c 'select * from "public"."users" limit 5'

# Machine-readable output
npm exec durcno exec -c 'select * from "public"."users" limit 5' --json

# Run a file
npm exec durcno exec -f db/seed.sql

# Pipe a script
cat db/seed.sql | npm exec durcno exec --json
```
