---
bump: minor
---

# feat(cli): add skills command

`durcno skills` installs the official Durcno agent skill for the version you have installed. The skill and its bundled docs come from that version's release tag, so coding agents no longer read instructions for APIs you do not have yet.

It runs the [`skills`](https://www.npmjs.com/package/skills) CLI through your package manager and installs into the project by default, or for your user with `--global`. Use `--agent` to pick agents and `--yes` to skip prompts. Run it again after upgrading Durcno.

```sh
npm exec durcno skills
npm exec -- durcno skills --global
npm exec -- durcno skills -a claude-code codex -y
```

`durcno init` now lists the command in its next steps.
