---
bump: patch
---

# fix(connectors/pglite): read date values as the correct day

With the `pglite` connector, `date` columns came back one day early when the process ran in a time zone west of UTC. In New York, `2026-01-02` was read as `2026-01-01`. Dates are now read the same way as with the other connectors, including in `date` arrays and with `mode: "string"`.

Stored values were not affected, only how they were read.

Reading `infinity` or `-infinity` from a `date` column with `mode: "string"` now returns that text instead of throwing an error.
