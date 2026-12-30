---
bump: patch
---

# feat(migrations): ignore formatting when comparing SQL expressions

`durcno generate` no longer creates a migration when only the formatting of a SQL expression changes. Before, adding a space to a check constraint dropped and re-created it, which made PostgreSQL check every row again.

This applies to check constraints, column defaults, index expressions and index `where` conditions. Whitespace, comments, letter case outside strings and quoted names, optional quotes, `!=` versus `<>`, and redundant parentheses are ignored:

```ts
// Before
check("score_check", sql`"score" > 10 AND "name" <> 'A'`);

// After, no migration needed
check("score_check", sql`(score > 10 and name != 'A')`);
```

Any other difference still creates a migration, including a change inside a string.
