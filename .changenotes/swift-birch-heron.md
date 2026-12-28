---
bump: patch
---

# fix(migrations): keep constraints when renaming their columns

Renaming a column used by a table-level unique or primary key constraint dropped the constraint and added it again. That rebuilt its index while the table was locked.

PostgreSQL updates these constraints itself when a column is renamed, so `durcno generate` now writes only the rename. A constraint is still re-created when its columns change in another way.

Check constraints and indexes on a renamed column are still re-created.
