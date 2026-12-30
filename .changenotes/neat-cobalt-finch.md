---
bump: patch
---

# fix(cli): run statements with inner semicolons in `durcno exec`

`durcno exec` split two kinds of valid statement at the semicolons inside them, so they failed with a syntax error:

- functions and procedures with a `BEGIN ATOMIC ... END` body
- rules with several commands, such as `CREATE RULE ... DO ALSO (...; ...)`

Both now run as one statement. Functions with a `$$ ... $$` body already worked.
