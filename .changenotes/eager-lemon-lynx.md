---
bump: minor
---

# feat(cli): add non-destructive migration squashing

`durcno squash` now combines a range of migrations into a new migration while keeping the original folders intact. The new migration is named one second after the last replaced migration, and replaced folders are marked as pointing to it. Squashing only changes files; it does not connect to the database.

`durcno migrate` resolves squashed ranges from each database's history. Fresh databases run the squashed SQL, databases that already applied the range record the squash without re-running SQL, and partially applied databases finish the remaining original migrations when their folders still exist. Replaced rows are marked with the new `squashedInto` pointer on `durcno.migrations` instead of being deleted. Migrations stop before writing when required replaced files were purged, when unknown applied rows conflict with pending work, or when the tracking table needs its `squashedInto` column added first.

`durcno purge [squash] [--dry-run]` removes migration folders already replaced by active squashes without touching the database. `durcno generate --check` provides a database-free schema consistency check, while `generate` and `migrate` ignore replaced folders and `status` shows squashed and purged migrations with `--all`. `migrate` and `down` now acquire a database lock to serialize concurrent runs.

**Upgrading:** before creating or deploying a squash in an existing project, run `durcno generate`, then run `durcno migrate` on every database. This adds the `squashedInto` column to the tracking table; `migrate` refuses to adopt a squash without it.

`durcno status` has a new layout: one aligned line per migration with its status (`applied`, `pending`, `adoptable`, `partial`, or `blocked`), followed by a summary and any warnings.

**Breaking:** the text printed by `durcno status` changed, so update any scripts that parse it.

**Breaking:** `durcno squash --skip-db` was removed. Squashing never connects to the database now, so drop the flag from any scripts.

```sh
durcno squash <start> <end>
durcno migrate
durcno purge --dry-run
```
