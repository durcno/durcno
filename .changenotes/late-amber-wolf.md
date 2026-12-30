---
bump: patch
---

# fix(connectors): read zoneless timestamps at the correct hour

The `postgres` and PGlite connectors could read a `timestamp` one hour late, if clocks moved forward on the same day and hour in the year 2000. For example, `2026-04-02 02:30:00` was read as `03:30:00` in New York.

Parsing `timestamp` and `date` values is also more than twice as fast.
