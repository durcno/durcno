import { Geometry } from "geobyte";
import type { GeoJSON } from "geojson";

type ReadonlyPosition = readonly number[];

type ReadonlyGeometry =
  | { type: "Point"; coordinates: ReadonlyPosition }
  | { type: "LineString"; coordinates: readonly ReadonlyPosition[] }
  | { type: "Polygon"; coordinates: readonly (readonly ReadonlyPosition[])[] }
  | { type: "MultiPoint"; coordinates: readonly ReadonlyPosition[] }
  | {
      type: "MultiLineString";
      coordinates: readonly (readonly ReadonlyPosition[])[];
    }
  | {
      type: "MultiPolygon";
      coordinates: readonly (readonly (readonly ReadonlyPosition[])[])[];
    };

/** Parses GeoJSON whose coordinate arrays may be readonly. */
export function parseGeoJSON(value: ReadonlyGeometry): Geometry {
  return Geometry.parseGeoJSON(value as unknown as GeoJSON.Geometry);
}
