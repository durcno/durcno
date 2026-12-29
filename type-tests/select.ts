import {
  and,
  asc,
  desc,
  eq,
  type InferSelect,
  type InferSelectModel,
  type identity,
  lower,
  type PgKeyword,
  sql,
} from "durcno";
import {
  type AutoIncrementColumns,
  db,
  type Events,
  type GeneratedColumns,
  NetworkDevices,
  Posts,
  UserProfiles,
  Users,
  XmlDocuments,
} from "./schema";
import { type Equal, Expect } from "./utils";

// -----------------------------------------------------------------------------
// Select model inference
// -----------------------------------------------------------------------------

type UsersModel = InferSelect<typeof Users>;
Expect<Equal<InferSelectModel<typeof Users>, UsersModel>>();

// PostgreSQL keyword constants are branded
Expect<Equal<typeof identity, PgKeyword<"IDENTITY">>>();
// @ts-expect-error - plain strings are not branded keywords
const _plainIdentity: PgKeyword<"IDENTITY"> = "IDENTITY";

const allUsersQuery = db.from(Users).select("*");
type AllUsers = Awaited<typeof allUsersQuery>;
Expect<
  Equal<
    AllUsers,
    {
      id: bigint;
      username: string;
      email: string | null;
      type: "admin" | "user";
      createdAt: Date;
      externalId: string;
      trackingId: string | null;
    }[]
  >
>();
Expect<Equal<UsersModel, AllUsers[number]>>();

// -----------------------------------------------------------------------------
// Projections
// -----------------------------------------------------------------------------

const userProjectionQuery = db
  .from(Users)
  .select(() => ({ id: Users.id, email: Users.email }));
type UserProjection = Awaited<typeof userProjectionQuery>;
Expect<Equal<UserProjection, { id: bigint; email: string | null }[]>>();

// An empty projection is an empty object
const noneQuery = db.from(Users).select(() => ({}));
type None = Awaited<typeof noneQuery>;
Expect<Equal<None, Record<never, never>[]>>();

// A table with array, JSON, and nullable columns keeps every type
const allPostsQuery = db.from(Posts).select("*");
type AllPosts = Awaited<typeof allPostsQuery>;
Expect<
  Equal<
    AllPosts,
    {
      id: bigint;
      userId: bigint;
      title: string | null;
      content: string | null;
      createdAt: Date;
      tags: string[] | null;
      metrics: { views: number; likes: number } | null;
    }[]
  >
>();

db.from(Users).select(
  // @ts-expect-error - non-existent column in the projection
  ({ users }) => ({ postId: users.nonExistent }),
);

// -----------------------------------------------------------------------------
// Chaining
// -----------------------------------------------------------------------------

// where + and + multi-column orderBy + limit + offset preserve the projection
const chainedQuery = db
  .from(Users)
  .select(() => ({ username: Users.username, createdAt: Users.createdAt }))
  .where(() =>
    and(eq(Users.username, "ghost"), eq(Users.email, "email@example.com")),
  )
  .orderBy(() => [asc(Users.username), desc(Users.createdAt)])
  .limit(10)
  .offset(10);
type ChainedResult = Awaited<typeof chainedQuery>;
Expect<Equal<ChainedResult, { username: string; createdAt: Date }[]>>();

// -----------------------------------------------------------------------------
// Null and literal projections
// -----------------------------------------------------------------------------

const nullAndLiteralSelectQuery = db.from(Users).select(() => ({
  directNull: null,
  sqlNull: sql.null,
  rawStr: "hello",
  rawNum: 100,
  rawBool: true,
  lowerNull: lower(null),
  lowerUsername: lower(Users.username),
  lowerEmail: lower(Users.email),
}));
type NullAndLiteralSelect = Awaited<typeof nullAndLiteralSelectQuery>;
Expect<
  Equal<
    NullAndLiteralSelect,
    {
      directNull: null;
      sqlNull: null;
      rawStr: string;
      rawNum: number;
      rawBool: boolean;
      lowerNull: null;
      lowerUsername: string;
      lowerEmail: string | null;
    }[]
  >
>();

// -----------------------------------------------------------------------------
// Column value constraints
// -----------------------------------------------------------------------------

db.from(UserProfiles)
  .select("*")
  // @ts-expect-error - bytea expects a Buffer, not a string
  .where(() => eq(UserProfiles.avatarData, "not-a-buffer"));

db.from(NetworkDevices)
  .select("*")
  // @ts-expect-error - network columns expect a string, not a number
  .where(() => eq(NetworkDevices.ipAddress, 123));

Expect<Equal<(typeof NetworkDevices.macAddress8)["$"]["PgType"], "text">>();
Expect<Equal<(typeof XmlDocuments.content)["$"]["PgType"], "xml">>();
Expect<Equal<(typeof XmlDocuments.content)["ValTypeSelect"], string>>();
Expect<
  Equal<(typeof XmlDocuments.optionalContent)["ValTypeSelect"], string | null>
>();

// Identity columns are implicitly NOT NULL; computed generated columns follow notNull
Expect<
  Equal<typeof Users.id extends { isIdentity: true } ? true : false, true>
>();
Expect<
  Equal<
    typeof GeneratedColumns.doubled extends { isIdentity: true } ? true : false,
    false
  >
>();
Expect<Equal<(typeof GeneratedColumns.code)["ValTypeSelect"], bigint>>();
Expect<Equal<(typeof GeneratedColumns.codeLiteral)["ValTypeSelect"], bigint>>();
Expect<Equal<(typeof GeneratedColumns.counter)["ValTypeSelect"], number>>();
Expect<
  Equal<(typeof GeneratedColumns.doubled)["ValTypeSelect"], number | null>
>();
Expect<Equal<(typeof GeneratedColumns.tripled)["ValTypeSelect"], number>>();
Expect<Equal<(typeof Events.autoId)["ValTypeSelect"], bigint>>();

// Auto-increment columns are implicitly NOT NULL
Expect<Equal<(typeof AutoIncrementColumns.small)["ValTypeSelect"], number>>();
Expect<Equal<(typeof AutoIncrementColumns.normal)["ValTypeSelect"], number>>();
Expect<Equal<(typeof AutoIncrementColumns.big)["ValTypeSelect"], bigint>>();

db.from(XmlDocuments)
  .select("*")
  // @ts-expect-error - xml columns expect a string, not a number
  .where(() => eq(XmlDocuments.content, 123));

// -----------------------------------------------------------------------------
// DISTINCT ON
// -----------------------------------------------------------------------------

const _distinctOnSingle = db
  .from(Users)
  .distinctOn(() => Users.username)
  .select("*");
type DistinctOnSingle = Awaited<typeof _distinctOnSingle>;
Expect<
  Equal<
    DistinctOnSingle,
    {
      id: bigint;
      username: string;
      email: string | null;
      type: "admin" | "user";
      createdAt: Date;
      externalId: string;
      trackingId: string | null;
    }[]
  >
>();

const _distinctOnMulti = db
  .from(Users)
  .distinctOn(() => [Users.type, Users.username])
  .select(() => ({ username: Users.username, type: Users.type }));
type DistinctOnMulti = Awaited<typeof _distinctOnMulti>;
Expect<
  Equal<DistinctOnMulti, { username: string; type: "admin" | "user" }[]>
>();

const _distinctOnOnce = db.from(Users).distinctOn(() => Users.username);
// @ts-expect-error - distinctOn is removed after the first call
_distinctOnOnce.distinctOn(() => Users.email);

const _distinctOnNoJoin = db.from(Users).distinctOn(() => Users.username);
// @ts-expect-error - innerJoin is removed after distinctOn
_distinctOnNoJoin.innerJoin(Posts).on(() => eq(Users.id, Posts.userId));

db.from(Users)
  // @ts-expect-error - columns from another table
  .distinctOn(() => Posts.title)
  .select("*");

// -----------------------------------------------------------------------------
// limit() / offset()
// -----------------------------------------------------------------------------

const _idsQuery = db.from(Users).select(() => ({ id: Users.id }));

const _pagedQuery = _idsQuery.limit(1).offset(1);
Expect<Equal<Awaited<typeof _pagedQuery>, { id: bigint }[]>>();
// @ts-expect-error - limit is already set
_pagedQuery.limit(2);
// @ts-expect-error - offset is already set
_pagedQuery.offset(2);

// The restriction holds across every later clause
const _limitThenClauses = _idsQuery
  .limit(1)
  .where(() => eq(Users.id, 1n))
  .orderBy(() => asc(Users.id));
// @ts-expect-error - limit is already set
_limitThenClauses.limit(2);
_limitThenClauses.offset(1);

const _limitThenGroupBy = _idsQuery.limit(1).groupBy(() => [Users.id]);
// @ts-expect-error - limit is already set
_limitThenGroupBy.limit(2);

const _limitThenLock = _idsQuery.limit(1).forUpdate();
// @ts-expect-error - limit is already set
_limitThenLock.limit(2);

// A limited query is still a `SelectQuery`, so it can be reassigned
let _reassigned = _idsQuery;
_reassigned = _idsQuery.limit(1);
