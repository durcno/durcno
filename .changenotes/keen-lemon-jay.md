---
bump: major
---

# feat(functions)!: add date and time functions

Adds a typed date/time expression family to `durcno`:

- Clock expressions: `now()`, `transactionTimestamp()`, `statementTimestamp()`, `clockTimestamp()`, `currentTimestamp()`, `currentDate()`, `currentTime()`, `localTime()`, `localTimestamp()`, and `timeOfDay()`.
- Date arithmetic: `dateTrunc()`, `extract()`, `datePart()`, `atTimeZone()`, `timezone()`, and `age()`.

Timestamp and date expressions return `Date`; extracted fields return `number`; time and interval text return `string`. `dateTrunc` and `extract`/`datePart` validate field names against literal unions, and every function infers nullability from its operands. The field unions are exported as `DateTruncField` and `ExtractField`.

`now()` now returns a typed `SqlFn` expression instead of `Sql<Date>`. Generated SQL is unchanged, and `.default(now())`, projections, writes, filters, and `sql` interpolation keep working. Code that explicitly requires `Sql<Date>` — type annotations, helper signatures, or `instanceof Sql` checks — must use `SqlFn` or raw SQL instead. This is a breaking TypeScript API change.

`Column.default()` now accepts any non-aggregate `SqlFn`, so database-generated clock defaults stay typed:

```ts
export const Reports = table("public", "reports", {
  createdAt: timestamptz({ notNull }).default(now()),
  reportDate: date({ notNull }).default(currentDate()),
});
```

`currentDate()` normalizes driver date values to UTC midnight, matching the `date` column type. `age()` returns PostgreSQL interval text until a dedicated interval value type exists.

```ts
await db.from(Users).select(() => ({
  month: dateTrunc("month", Users.createdAt),
  year: extract("year", Users.createdAt),
  local: atTimeZone(Users.createdAt, "America/New_York"),
  accountAge: age(Users.createdAt),
}));
```
