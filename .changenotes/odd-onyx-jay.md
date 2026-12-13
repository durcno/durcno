---
bump: patch
---

# deps: replace vendored wkx with geobyte

PostGIS geography columns previously serialized coordinates with a vendored port of `wkx` kept in `src/wkx/`. That codec is removed, and durcno now depends on `geobyte` directly — the maintained fork of the same code, with stricter parsing. `geobyte` is kept external in the build, so it installs as a regular runtime dependency.

The geography columns keep the same value shapes and SQL output. The only internal addition is a small adapter that accepts readonly coordinate tuples (durcno's `SelfOrReadonly` values) before delegating to geobyte:

```ts
// src/columns/postgis/geography/parse.ts
export function parseGeoJSON(value: ReadonlyGeometry): Geometry {
  return Geometry.parseGeoJSON(value as unknown as GeoJSON.Geometry);
}
```

One upstream fix rides along: empty points encoded as NaN doubles now decode to `[]` (`POINT EMPTY`) instead of `[NaN, NaN]`.
