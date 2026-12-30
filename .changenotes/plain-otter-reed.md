---
bump: patch
---

# impr(migrations): throw an error for conflicting primary keys

`snapshot()` from `durcno/migration` now throws an `Error` when a table has both a column-level and a table-level primary key, instead of printing a message and exiting the process. The library no longer bundles `chalk`.

`durcno migrate` now shows a warning for this mistake in the schema and still applies pending migrations. `durcno generate` still stops with an error.
