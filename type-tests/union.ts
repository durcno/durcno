import { Arg, asc, desc, eq, exists, type InferSelect, isIn } from "durcno";
import { CheckTest, db, Users } from "./schema";
import { type Equal, Expect } from "./utils";

const active = db
  .from(Users)
  .select(() => ({ id: Users.id, username: Users.username }))
  .where(() => eq(Users.type, "admin"));

const everyone = db
  .from(Users)
  .select(() => ({ id: Users.id, username: Users.username }));

// -----------------------------------------------------------------------------
// Result inference
// -----------------------------------------------------------------------------

const combined = active.union(everyone);
type Combined = Awaited<typeof combined>;
Expect<Equal<Combined, { id: bigint; username: string }[]>>();

const combinedAll = active.unionAll(everyone);
Expect<
  Equal<Awaited<typeof combinedAll>, { id: bigint; username: string }[]>
>();

const starUnion = db.from(Users).select("*").union(db.from(Users).select("*"));
Expect<Equal<Awaited<typeof starUnion>, InferSelect<typeof Users>[]>>();

// -----------------------------------------------------------------------------
// Chaining
// -----------------------------------------------------------------------------

const chained = active
  .union(everyone)
  .unionAll(
    db.from(Users).select(() => ({ id: Users.id, username: Users.username })),
  );
Expect<Equal<Awaited<typeof chained>, { id: bigint; username: string }[]>>();

// A union is itself a valid operand
const nested = chained.union(active.union(everyone));
Expect<Equal<Awaited<typeof nested>, { id: bigint; username: string }[]>>();

// Clauses that belong to an operand stay before `.union()`
const beforeUnion = db
  .from(Users)
  .select(() => ({ id: Users.id, username: Users.username }))
  .where(() => eq(Users.type, "admin"))
  .orderBy(() => asc(Users.username))
  .limit(5)
  .union(everyone);
Expect<
  Equal<Awaited<typeof beforeUnion>, { id: bigint; username: string }[]>
>();

// -----------------------------------------------------------------------------
// ORDER BY over output aliases
// -----------------------------------------------------------------------------

active
  .union(everyone)
  .orderBy((aliases) => [asc(aliases.id), desc(aliases.username)]);

active.union(everyone).orderBy(({ username }) => asc(username));

// @ts-expect-error - table columns are not output aliases after a union
active.union(everyone).orderBy(() => asc(Users.id));

// @ts-expect-error - alias is not part of the union output
active.union(everyone).orderBy((aliases) => asc(aliases.email));

// -----------------------------------------------------------------------------
// Set-operation surface
// -----------------------------------------------------------------------------

active
  .union(everyone)
  // @ts-expect-error - WHERE belongs to an operand, before `.union()`
  .where(() => eq(Users.id, 1n));

active
  .union(everyone)
  // @ts-expect-error - selection happens in the operands
  .select("*");

active
  .union(everyone)
  // @ts-expect-error - grouping happens in the operands
  .groupBy(() => [Users.username]);

// LIMIT / OFFSET apply to the combined result
const paginated = combined.limit(10).offset(5);
Expect<Equal<Awaited<typeof paginated>, { id: bigint; username: string }[]>>();

// @ts-expect-error - LIMIT is applied once
combined.limit(10).limit(5);

// The restriction holds across every later clause
const _limitedUnion = paginated.orderBy(({ id }) => asc(id)).unionAll(everyone);
// @ts-expect-error - LIMIT is already set
_limitedUnion.limit(5);
// @ts-expect-error - OFFSET is already set
_limitedUnion.offset(5);

// -----------------------------------------------------------------------------
// Operand shape
// -----------------------------------------------------------------------------

const withoutName = db.from(Users).select(() => ({ id: Users.id }));
// @ts-expect-error - operand omits the username column
active.union(withoutName);

const extraColumn = db.from(Users).select(() => ({
  id: Users.id,
  username: Users.username,
  email: Users.email,
}));
// @ts-expect-error - operand selects an extra column
active.union(extraColumn);

const wrongType = db.from(Users).select(() => ({
  id: Users.username,
  username: Users.username,
}));
// @ts-expect-error - id is text, not bigint
active.union(wrongType);

// -----------------------------------------------------------------------------
// Prepared unions
// -----------------------------------------------------------------------------

const preparedActive = db
  .prepare()
  .from(Users)
  .select(() => ({ id: Users.id, username: Users.username }));
const preparedEveryone = db
  .prepare()
  .from(Users)
  .select(() => ({ id: Users.id, username: Users.username }));

const preparedUnion = preparedActive
  .union(preparedEveryone)
  .orderBy(({ id }) => asc(id))
  .limit(Arg.number());

active
  // @ts-expect-error - prepared and unprepared operands cannot mix
  .union(preparedEveryone);

preparedActive
  // @ts-expect-error - unprepared operand cannot join a prepared union
  .union(everyone);

combined
  // @ts-expect-error - unprepared unions reject Arg limits
  .limit(Arg.number());

// -----------------------------------------------------------------------------
// Select-like reuse
// -----------------------------------------------------------------------------

// As a CTE source
const combinedCte = db.with("combinedUsers").as(combined);
const fromCte = db.with(combinedCte).from(combinedCte).select("*");
Expect<Equal<Awaited<typeof fromCte>, { id: bigint; username: string }[]>>();

// As a scalar subquery
const scalarSelect = db.from(Users).select(() => ({
  id: db
    .from(Users)
    .select(() => ({ id: Users.id }))
    .union(db.from(Users).select(() => ({ id: Users.id }))),
}));
Expect<Equal<Awaited<typeof scalarSelect>, { id: bigint | null }[]>>();

db.from(Users).select(() => ({
  // @ts-expect-error - a scalar subquery selects exactly one column
  bad: combined,
}));

// As an IN / EXISTS subquery
db.from(Users)
  .select("*")
  .where(() =>
    isIn(
      Users.id,
      db
        .from(Users)
        .select(() => ({ id: Users.id }))
        .union(db.from(Users).select(() => ({ id: Users.id }))),
    ),
  );

db.from(Users)
  .select("*")
  .where(() => exists(combined));

db.prepare()
  .from(Users)
  .select("*")
  .where(() => exists(preparedUnion));

// As a scalar value in UPDATE and INSERT
const emailUnion = db
  .from(Users)
  .select(() => ({ email: Users.email }))
  .union(db.from(Users).select(() => ({ email: Users.email })));

db.update(Users).set({ email: emailUnion });

db.insertInto(CheckTest).values({
  price: 1n,
  quantity: 1,
  name: "union-scalar",
  email: emailUnion,
});

const preparedEmailUnion = db
  .prepare()
  .from(Users)
  .select(() => ({ email: Users.email }))
  .union(
    db
      .prepare()
      .from(Users)
      .select(() => ({ email: Users.email })),
  );

db.update(Users).set({
  // @ts-expect-error - prepared union requires a prepared update
  email: preparedEmailUnion,
});
