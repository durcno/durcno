---
bump: patch
---

# perf: skip columns that need no conversion when reading rows

Values of `varchar`, `text`, `uuid`, `boolean`, enum and similar columns are the same in JavaScript as the driver returns them, but each one still went through a conversion. They are now skipped, which makes converting the rows of `select("*")` and relational queries about 30–50% faster.

Custom columns can leave out `fromDriverScalar()` for the same effect.
