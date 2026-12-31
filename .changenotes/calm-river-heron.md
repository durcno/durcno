---
bump: patch
---

# fix(migrations): order foreign key changes so that migrations can run

`durcno generate` now drops foreign keys before the changes they would block, and adds them once the tables they point to are ready. These changes no longer produce a migration that fails:

- Adding or dropping tables that reference each other.
- Removing a table or column together with the foreign key that points to it.
- Adding a column that references another new column in the same table.
- Changing a generated column that is part of a foreign key cycle.

Existing migrations are not affected.
