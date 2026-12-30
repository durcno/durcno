---
bump: patch
---

# impr(validators): make Zod an optional peer dependency

Zod is no longer installed with `durcno`, and loads only when you import `durcno/validators/zod`. Applications that do not use validation start faster and use less memory.

**Breaking:**

- If you use `durcno/validators/zod`, add Zod to your project: `npm install zod@^4.3.6`.
- `zodType` of a column is a method: `Users.email.zodType` becomes `Users.email.zodType(z)`.
- Custom columns implement the method `zodTypeScalar(z)` instead of the getter `zodTypeScaler`:

```ts
// Before
get zodTypeScaler() {
  return z.string();
}

// After, with `import type * as zod from "zod"`
zodTypeScalar(z: typeof zod) {
  return z.string();
}
```

`createInsertSchema()`, `createUpdateSchema()` and `defineMode()` work as before.
