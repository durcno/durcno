---
bump: patch
---

# fix(migrations): detect changed sequence options

`durcno generate` now creates a migration when the options of a `sequence()` change. Previously, the change was ignored and the database kept the old options.

The migration uses the new `ddl.alterSequence()`, which alters the sequence in place and keeps its current value. An option you remove goes back to its PostgreSQL default:

```ts
ddl.alterSequence("public", "order_seq", { increment: 2, maxValue: 5000 });
```

A new `startWith` only applies the next time the sequence is restarted.

**Upgrading:** if you changed sequence options before, the next `durcno generate` includes those changes. Review it before running `durcno migrate`: PostgreSQL rejects new limits that exclude the sequence's current value.
