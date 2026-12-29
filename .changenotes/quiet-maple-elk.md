---
bump: major
---

# change!: drop PostgreSQL 14 support

Durcno now requires PostgreSQL 15 or later. PostgreSQL 14 reached its end of life on November 12, 2026 and [no longer receives fixes](https://www.postgresql.org/support/versioning/).

Nothing in this release stops working on PostgreSQL 14, but it is no longer tested, and later releases may use features that need 15.

**Upgrading:** move your databases to PostgreSQL 15 or later, for example with `pg_upgrade`.
