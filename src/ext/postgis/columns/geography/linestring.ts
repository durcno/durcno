import { LineString } from "geobyte";
import type * as zod from "zod";
import { Column, type ColumnConfig } from "../../../../columns/common";
import type { SelfOrReadonly } from "../../../../types";
import { parseGeoJSON } from "./parse";

type As = "xy" | "xyz" | "xym" | "xyzm";

export type LineStringConfig = ColumnConfig & {
  /** Spatial reference ID. @default 4326 */
  srid?: number;
  /** Coordinate format. @default "xy" */
  format?: "xy";
};

type GetPointType<T extends As | undefined> = T extends "xy"
  ? SelfOrReadonly<[number, number]>
  : T extends "xyz" | "xym"
    ? SelfOrReadonly<[number, number, number]>
    : T extends "xyzm"
      ? SelfOrReadonly<[number, number, number, number]>
      : SelfOrReadonly<[number, number]>;

type GetValType<T extends As | undefined> = SelfOrReadonly<GetPointType<T>[]>;

type GetPointZodType<T extends As | undefined> = T extends "xy"
  ? zod.ZodTuple<[zod.ZodNumber, zod.ZodNumber], null>
  : T extends "xyz" | "xym"
    ? zod.ZodTuple<[zod.ZodNumber, zod.ZodNumber, zod.ZodNumber], null>
    : T extends "xyzm"
      ? zod.ZodTuple<
          [zod.ZodNumber, zod.ZodNumber, zod.ZodNumber, zod.ZodNumber],
          null
        >
      : zod.ZodTuple<[zod.ZodNumber, zod.ZodNumber], null>;

type GetZodType<T extends As | undefined> = zod.ZodArray<GetPointZodType<T>>;

/** PostGIS `geography(LINESTRING)` column. */
export class LineStringColumn<TConfig extends LineStringConfig> extends Column<
  TConfig,
  GetValType<TConfig["format"]>,
  "geography"
> {
  readonly #srid: number;
  readonly #as: TConfig["format"];
  readonly #hasZ: boolean;
  readonly #hasM: boolean;

  constructor(config: TConfig) {
    super(config);
    this.#srid = config.srid ?? 4326;
    this.#as = config.format ?? "xy";
    this.#hasZ = config.format ? config.format.includes("z") : false;
    this.#hasM = config.format ? config.format.includes("m") : false;
  }

  get sqlTypeScalar() {
    return `geography(LINESTRING, ${this.#srid})`;
  }

  get sqlCastScalar() {
    return "geography";
  }

  zodTypeScalar(z: typeof zod): GetZodType<TConfig["format"]> {
    const pointTuple = z.tuple(
      this.#as
        ? (this.#as.split("").map(() => z.number()) as [zod.ZodNumber])
        : [z.number(), z.number()],
    );
    return z.array(pointTuple) as GetZodType<TConfig["format"]>;
  }

  toDriverScalar(value: GetValType<TConfig["format"]>) {
    const lineString = parseGeoJSON({
      type: "LineString",
      coordinates: value,
    });
    return `SRID=${this.#srid};${lineString.toWkt()}`;
  }

  toSQLScalar(value: GetValType<TConfig["format"]>): string {
    const lineString = parseGeoJSON({
      type: "LineString",
      coordinates: value,
    });
    return `'SRID=${this.#srid};${lineString.toWkt()}'`;
  }

  fromDriverScalar(value: string): GetValType<TConfig["format"]> | null {
    const buffer = Buffer.from(value, "hex");
    const geom = LineString.parse(buffer, {
      srid: this.#srid,
      hasZ: this.#hasZ,
      hasM: this.#hasM,
    }) as LineString;
    const geoJSON = geom.toGeoJSON();

    return geoJSON.coordinates as GetValType<TConfig["format"]>;
  }
}

/**
 * Creates a PostGIS `geography(LINESTRING)` column. Maps to an array of `[lon, lat]` tuples.
 *
 * @example
 * ```ts
 * geography.linestring({ srid: 4326 })
 * ```
 */
export function linestring<TConfig extends LineStringConfig>(
  config: TConfig,
): LineStringColumn<TConfig> {
  return new LineStringColumn(config);
}
