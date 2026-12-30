import { Point } from "geobyte";
import type * as zod from "zod";
import { Column, type ColumnConfig } from "../../../../columns/common";
import type { SelfOrReadonly } from "../../../../types";
import { parseGeoJSON } from "./parse";

type As = "xy" | "xyz" | "xym" | "xyzm";

export type PointConfig = ColumnConfig & {
  /** Spatial reference ID. @default 4326 */
  srid?: number;
  /** Coordinate format. @default "xy" */
  format?: "xy";
};

type GetValType<T extends As | undefined> = T extends "xy"
  ? SelfOrReadonly<[number, number]>
  : T extends "xyz" | "xym"
    ? SelfOrReadonly<[number, number, number]>
    : T extends "xyzm"
      ? SelfOrReadonly<[number, number, number, number]>
      : SelfOrReadonly<[number, number]>;

type GetZodType<T extends As | undefined> = T extends "xy"
  ? zod.ZodTuple<[zod.ZodNumber, zod.ZodNumber], null>
  : T extends "xyz" | "xym"
    ? zod.ZodTuple<[zod.ZodNumber, zod.ZodNumber, zod.ZodNumber], null>
    : T extends "xyzm"
      ? zod.ZodTuple<
          [zod.ZodNumber, zod.ZodNumber, zod.ZodNumber, zod.ZodNumber],
          null
        >
      : zod.ZodTuple<[zod.ZodNumber, zod.ZodNumber], null>;

/** PostGIS `geography(POINT)` column. */
export class PointColumn<TConfig extends PointConfig> extends Column<
  TConfig,
  GetValType<TConfig["format"]>,
  "geography"
> {
  readonly #srid: number;
  readonly #format: TConfig["format"];
  readonly #hasZ: boolean;
  readonly #hasM: boolean;

  constructor(config: TConfig) {
    super(config);
    this.#srid = config.srid ?? 4326;
    this.#format = config.format ?? "xy";
    this.#hasZ = config.format ? config.format.includes("z") : false;
    this.#hasM = config.format ? config.format.includes("m") : false;
  }

  get sqlTypeScalar() {
    return `geography(POINT, ${this.#srid})`;
  }

  get sqlCastScalar() {
    return "geography";
  }

  zodTypeScalar(z: typeof zod): GetZodType<TConfig["format"]> {
    return z.tuple(
      this.#format
        ? (this.#format.split("").map(() => z.number()) as [zod.ZodNumber])
        : [z.number(), z.number()],
    ) as GetZodType<TConfig["format"]>;
  }

  toDriverScalar(value: GetValType<TConfig["format"]>) {
    const point = parseGeoJSON({ type: "Point", coordinates: value });
    return `SRID=${this.#srid};${point.toWkt()}`;
  }

  toSQLScalar(value: GetValType<TConfig["format"]>): string {
    const point = parseGeoJSON({ type: "Point", coordinates: value });
    return `'SRID=${this.#srid};${point.toWkt()}'`;
  }

  fromDriverScalar(value: string): GetValType<TConfig["format"]> | null {
    const buffer = Buffer.from(value, "hex");
    const geom = Point.parse(buffer, {
      srid: this.#srid,
      hasZ: this.#hasZ,
      hasM: this.#hasM,
    }) as Point;
    const geoJSON = geom.toGeoJSON();

    return geoJSON.coordinates as GetValType<TConfig["format"]>;
  }
}

/**
 * Creates a PostGIS `geography(POINT)` column. Maps to a `[lon, lat]` tuple.
 *
 * @example
 * ```ts
 * geography.point({ srid: 4326 })
 * ```
 */
export function point<TConfig extends PointConfig>(
  config: TConfig,
): PointColumn<TConfig> {
  return new PointColumn(config);
}
