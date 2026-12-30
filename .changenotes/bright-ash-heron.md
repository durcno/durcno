---
bump: patch
---

# fix(types): add types missing from the published package

Some types were used in the published declarations but not included. `and()` and `or()` therefore accepted any value, and `getClient()` and `getPool()` of a connector returned `any`. They are now checked, and projects with `skipLibCheck: false` no longer get errors from `durcno`.
