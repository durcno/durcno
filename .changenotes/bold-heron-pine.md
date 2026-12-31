---
bump: patch
---

# change(connectors)!: rename `$Client` and `$Pool`

The base classes that connectors extend are now named like the other connector exports.

**Migration:** update your imports from `durcno`:

- `$Client` → `ConnectorClient`
- `$Pool` → `ConnectorPool`
