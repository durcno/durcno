---
bump: major
---

# change(connectors)!: drop postgres.js v3 support

The `postgres` connector now requires postgres.js v4. Install `postgres@^4` instead of v3; `postgres` is declared as an optional peer dependency, so package managers warn when a v3 install is present. `durcno init` also installs `postgres@^4` when scaffolding the postgres connector.

```bash
npm install postgres@^4
```

Parameter types follow the v4 default: the server decides each parameter's type from the query, as with the `pg` connector. Column values are unaffected, since durcno stringifies them and emits casts; the change only surfaces for bare raw parameters whose type the query does not determine, which now fail or come back as text instead of being typed from the JavaScript value.

Zoneless `timestamp` and `date` values keep the same shapes as with the other connectors. postgres.js v4 parses these types as UTC, so the connector now parses them with local-time parsers and row values stay identical across connectors in every time zone:

```ts
const sql = postgres(url, {
  types: {
    timestamp: { from: [1114], parse: parseZoneless },
    date: { from: [1082], parse: parseZoneless },
  },
});
```

The compatibility suite now also runs against the postgres connector, covering round-trips, prepared statements, and transactions under v4.
