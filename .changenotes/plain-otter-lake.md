---
bump: patch
---

# change(cli)!: remove `durcno push`

Use `durcno generate` and `durcno migrate` instead, so that you can review a migration before it is applied.

**Migration:** to keep running both in one step, add a script to `package.json`:

```json
"scripts": {
  "db:push": "durcno generate && durcno migrate"
}
```

This also applies migrations that are already pending, which `push` skipped when the schema had not changed.
