import { identity, integer, pk, table } from "durcno";
import type { ArrayTest, Events, Posts } from "./schema";
import { type Equal, Expect } from "./utils";

// -----------------------------------------------------------------------------
// .$type() overrides the value type
// -----------------------------------------------------------------------------

// Numeric column with $type override (Events.capacity)
Expect<Equal<(typeof Events.capacity)["ValType"], { seats: number }>>();

// JSON column with $type override to typed object (Events.eventMetadata)
Expect<Equal<(typeof Events.eventMetadata)["ValType"], { tags: string[] }>>();

// JSON column with $type override to typed object (Posts.metrics)
Expect<
  Equal<(typeof Posts.metrics)["ValType"], { views: number; likes: number }>
>();

// Integer column with $type override to enum union (ArrayTest.priority)
Expect<
  Equal<(typeof ArrayTest.priority)["ValType"], "high" | "medium" | "low">
>();

// -----------------------------------------------------------------------------
// Generated columns: .as(expression) needs .stored() or .virtual()
// -----------------------------------------------------------------------------

const Generated = table("public", "generated", {
  id: pk(),
  stored: integer({}).generatedAlways().as("1").stored(),
  virtual: integer({}).generatedAlways().as("1").virtual(),
});

Expect<Equal<(typeof Generated.stored)["ValTypeSelect"], number | null>>();
Expect<Equal<(typeof Generated.stored)["ValTypeInsert"], never>>();
Expect<Equal<(typeof Generated.virtual)["ValTypeSelect"], number | null>>();
Expect<Equal<(typeof Generated.virtual)["ValTypeInsert"], never>>();

table("public", "incomplete", {
  id: pk(),
  // @ts-expect-error - an expression needs .stored() or .virtual()
  generated: integer({}).generatedAlways().as("1"),
});

// @ts-expect-error - identity columns have no storage
integer({}).generatedAlways().as(identity).stored();
