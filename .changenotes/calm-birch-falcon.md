---
bump: patch
---

# fix(migrations): recompute generated columns when their type changes

PostgreSQL converts the stored values of a generated column to the new type, and does not compute them again. Changing `numeric(10, 1)` to `numeric(10, 4)` therefore left rounded values, and a change such as `text` to `integer` failed. `durcno generate` now drops the column and adds it again.
