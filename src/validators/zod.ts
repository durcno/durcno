import * as z from "zod";
import type { ColumnZodType } from "../columns/common";
import type { AnyColumn, TableAnyColumn, TableWithColumns } from "../table";

export type BuildZodRefine<TColumns extends Record<string, AnyColumn>> = {
  [K in keyof TColumns]?: (...args: [ColumnZodType<TColumns[K]>]) => z.ZodType;
};

type InferColInsertZodType<
  TColumn extends AnyColumn,
  ZType extends z.ZodType,
> = TColumn["isGeneratedAlways"] extends true
  ? never
  : TColumn["isGeneratedByDefault"] extends true
    ? z.ZodOptional<ZType>
    : TColumn["isNotNull"] extends true
      ? TColumn["hasInsertFn"] | TColumn["hasDefault"] extends true
        ? z.ZodOptional<ZType>
        : ZType
      : z.ZodOptional<z.ZodNullable<ZType>>;
// biome-ignore-start lint/suspicious/noExplicitAny: contravariant params need any[] to infer refine fns
type InferInsertZodShape<
  TColumns extends Record<string, AnyColumn>,
  TRefine extends BuildZodRefine<TColumns> | undefined,
> = {
  [K in keyof TColumns]: TRefine extends Record<string, unknown>
    ? TRefine[K] extends (...args: any[]) => infer U
      ? U extends z.ZodType
        ? InferColInsertZodType<TColumns[K], U>
        : never
      : InferColInsertZodType<TColumns[K], ColumnZodType<TColumns[K]>>
    : InferColInsertZodType<TColumns[K], ColumnZodType<TColumns[K]>>;
  // biome-ignore-end lint/suspicious/noExplicitAny: contravariant params need any[] to infer refine fns
} extends infer U
  ? { [K in keyof U as U[K] extends never ? never : K]: U[K] }
  : never;

export function createInsertSchema<
  TTSchema extends string,
  TTName extends string,
  TColumns extends Record<string, AnyColumn>,
  TRefine extends BuildZodRefine<TColumns>,
>(
  table: TableWithColumns<TTSchema, TTName, TColumns>,
  refine?: TRefine,
): z.ZodObject<InferInsertZodShape<TColumns, TRefine>> {
  const shape: Record<string, z.ZodType> = {};

  Object.entries(table._.columns).forEach((entry) => {
    const [columnName, column] = entry as [string, TableAnyColumn];
    if (column.isGeneratedAlways) return;

    let zodSchema: z.ZodType = column.zodType(z);

    if (refine?.[columnName]) {
      zodSchema = refine[columnName](
        zodSchema as ColumnZodType<TColumns[string]>,
      );
    }

    if (column.isGeneratedByDefault) {
      zodSchema = zodSchema.optional();
    } else {
      if (column.isNotNull) {
        if (column.hasInsertFn || column.hasDefault) {
          zodSchema = zodSchema.optional();
        }
      } else {
        zodSchema = zodSchema.nullable().optional();
      }
    }

    shape[columnName] = zodSchema;
  });

  return z.object(shape) as z.ZodObject<InferInsertZodShape<TColumns, TRefine>>;
}

type InferColUpdateZodType<
  TColumn extends AnyColumn,
  ZType extends z.ZodType,
> = TColumn["isPrimaryKey"] extends true
  ? never
  : TColumn["isGeneratedAlways"] extends true
    ? never
    : TColumn["isNotNull"] extends true
      ? z.ZodOptional<ZType>
      : TColumn["isIdentity"] extends true
        ? z.ZodOptional<ZType>
        : z.ZodOptional<z.ZodNullable<ZType>>;

// biome-ignore-start lint/suspicious/noExplicitAny: contravariant params need any[] to infer refine fns
type InferUpdateZodShape<
  TColumns extends Record<string, AnyColumn>,
  TRefine extends BuildZodRefine<TColumns> | undefined,
> = {
  [K in keyof TColumns]: TRefine extends Record<string, unknown>
    ? TRefine[K] extends (...args: any[]) => infer U
      ? U extends z.ZodType
        ? InferColUpdateZodType<TColumns[K], U>
        : never
      : InferColUpdateZodType<TColumns[K], ColumnZodType<TColumns[K]>>
    : InferColUpdateZodType<TColumns[K], ColumnZodType<TColumns[K]>>;
  // biome-ignore-end lint/suspicious/noExplicitAny: contravariant params need any[] to infer refine fns
} extends infer U
  ? { [K in keyof U as U[K] extends never ? never : K]: U[K] }
  : never;

export function createUpdateSchema<
  TTSchema extends string,
  TTName extends string,
  TColumns extends Record<string, AnyColumn>,
  TRefine extends BuildZodRefine<TColumns>,
>(
  table: TableWithColumns<TTSchema, TTName, TColumns>,
  refine?: TRefine,
): z.ZodObject<InferUpdateZodShape<TColumns, TRefine>> {
  const shape: Record<string, z.ZodType> = {};

  Object.entries(table._.columns).forEach((entry) => {
    const [columnName, column] = entry as [string, TableAnyColumn];

    if (column.isPrimaryKey || column.isGeneratedAlways) return;

    let zodSchema: z.ZodType = column.zodType(z);

    if (refine?.[columnName]) {
      zodSchema = refine[columnName](
        zodSchema as ColumnZodType<TColumns[string]>,
      );
    }

    if (column.isNotNull || column.isIdentity) {
      zodSchema = zodSchema.optional();
    } else {
      zodSchema = zodSchema.nullable().optional();
    }

    shape[columnName] = zodSchema;
  });

  return z.object(shape) as z.ZodObject<InferUpdateZodShape<TColumns, TRefine>>;
}
