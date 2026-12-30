import { identity, integer, pk, table } from "durcno";
import { type Equal, Expect } from "./utils";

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
