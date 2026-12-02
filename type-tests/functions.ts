import type { now, Sql, uuidv4, uuidv7 } from "durcno";
import {
  Arg,
  abs,
  add,
  ceil,
  coalesce,
  concat,
  concatWs,
  count,
  desc,
  div,
  floor,
  geography,
  greatest,
  least,
  left,
  length,
  lower,
  max,
  min,
  mod,
  mul,
  notNull,
  nullif,
  numNonNulls,
  numNulls,
  numnode,
  phrasetoTsquery,
  pk,
  plaintoTsquery,
  position,
  power,
  querytree,
  right,
  round,
  setweight,
  showTrgm,
  similarity,
  sql,
  stDistance,
  strictWordSimilarity,
  strip,
  sub,
  sum,
  table,
  text,
  toTsquery,
  toTsvector,
  trim,
  trunc,
  tsHeadline,
  tsMatch,
  tsquery,
  tsRank,
  tsRankCd,
  tsvector,
  upper,
  websearchToTsquery,
  wordSimilarity,
} from "durcno";
import { db, Events, Users, XmlDocuments } from "./schema";
import { type Equal, Expect } from "./utils";

// Reads the inferred TypeScript result of a SQL expression
type TsType<T> = T extends { $: { TsType: infer R } } ? R : never;

// -----------------------------------------------------------------------------
// SQL utility functions
// -----------------------------------------------------------------------------

Expect<Equal<ReturnType<typeof now>, Sql<Date>>>();
Expect<Equal<ReturnType<typeof uuidv4>, Sql<string>>>();
Expect<Equal<ReturnType<typeof uuidv7>, Sql<string>>>();

// -----------------------------------------------------------------------------
// String functions
// -----------------------------------------------------------------------------

const lenName = length(Users.username);
const lenEmail = length(Users.email);
const lowName = lower(Users.username);
const lowEmail = lower(Users.email);
const lowNull = lower(null);
const upName = upper(Users.username);
const trimName = trim(Users.username);
const leftName = left(Users.username, 4);
const rightName = right(Users.username, 4);
const posAt = position(Users.username, "@");

Expect<Equal<TsType<typeof lenName>, number>>();
Expect<Equal<TsType<typeof lenEmail>, number | null>>();
Expect<Equal<TsType<typeof lowName>, string>>();
Expect<Equal<TsType<typeof lowEmail>, string | null>>();
Expect<Equal<TsType<typeof lowNull>, null>>();
Expect<Equal<TsType<typeof upName>, string>>();
Expect<Equal<TsType<typeof trimName>, string>>();
Expect<Equal<TsType<typeof leftName>, string>>();
Expect<Equal<TsType<typeof rightName>, string>>();
Expect<Equal<TsType<typeof posAt>, number>>();

// Literal and prepared inputs
const lowLiteral = lower("HELLO");
Expect<Equal<TsType<typeof lowLiteral>, string>>();

const strArg = new Arg<string>((val) => val);
const lowArg = lower(strArg);
Expect<Equal<TsType<typeof lowArg>, string>>();

// @ts-expect-error - length expects a string input
length(Users.id);

// @ts-expect-error - lower expects a string input
lower(Users.id);

// @ts-expect-error - xml has its own category, not text
lower(XmlDocuments.content);

// -----------------------------------------------------------------------------
// Numeric functions
// -----------------------------------------------------------------------------

const absId = abs(Users.id);
const modId = mod(Users.id, 2);
const roundId = round(Users.id);
const roundId2 = round(Users.id, 2);
const ceilId = ceil(Users.id);
const floorId = floor(Users.id);
const truncId = trunc(Users.id, 2);
const powerId = power(Users.id, 2);
const addId = add(Users.id, 5);
const subId = sub(Users.id, 5);
const mulId = mul(Users.id, 5);
const divId = div(Users.id, 5);

Expect<Equal<TsType<typeof absId>, number>>();
Expect<Equal<TsType<typeof modId>, number>>();
Expect<Equal<TsType<typeof roundId>, number>>();
Expect<Equal<TsType<typeof roundId2>, number>>();
Expect<Equal<TsType<typeof ceilId>, number>>();
Expect<Equal<TsType<typeof floorId>, number>>();
Expect<Equal<TsType<typeof truncId>, number>>();
Expect<Equal<TsType<typeof powerId>, number>>();
Expect<Equal<TsType<typeof addId>, number>>();
Expect<Equal<TsType<typeof subId>, number>>();
Expect<Equal<TsType<typeof mulId>, number>>();
Expect<Equal<TsType<typeof divId>, number>>();

// Nulls propagate
const absNull = abs(null);
const modNull = mod(Users.id, null);
const addNull = add(null, 5);
const upNull = upper(null);
const trimNull = trim(null);
const leftNull = left(null, 2);
const posNull = position(null, "@");

Expect<Equal<TsType<typeof absNull>, null>>();
Expect<Equal<TsType<typeof modNull>, null>>();
Expect<Equal<TsType<typeof addNull>, null>>();
Expect<Equal<TsType<typeof upNull>, null>>();
Expect<Equal<TsType<typeof trimNull>, null>>();
Expect<Equal<TsType<typeof leftNull>, null>>();
Expect<Equal<TsType<typeof posNull>, null>>();

// float columns are numeric
Expect<Equal<(typeof Events.rating)["$"]["PgType"], "float">>();

const absFloat = abs(Events.rating);
const roundFloat = round(Events.exactScore);
const sumFloat = sum(Events.rating);
Expect<Equal<TsType<typeof absFloat>, number | null>>();
Expect<Equal<TsType<typeof roundFloat>, number | null>>();
Expect<Equal<TsType<typeof sumFloat>, number | null>>();

// @ts-expect-error - abs expects a numeric input
abs(Users.username);

// @ts-expect-error - round expects a numeric input
round(Users.username);

// -----------------------------------------------------------------------------
// Nested expressions
// -----------------------------------------------------------------------------

const lowTrim = lower(trim(Users.username));
const lenTrim = length(trim(Users.username));
const roundAbs = round(abs(Users.id));
const ceilAbs = ceil(abs(Users.id));
const sumAbs = sum(abs(Users.id));
const minLower = min(lower(Users.username));
const maxAbs = max(abs(Users.id));

Expect<Equal<TsType<typeof lowTrim>, string>>();
Expect<Equal<TsType<typeof lenTrim>, number>>();
Expect<Equal<TsType<typeof roundAbs>, number>>();
Expect<Equal<TsType<typeof ceilAbs>, number>>();
Expect<Equal<TsType<typeof sumAbs>, number | null>>();
Expect<Equal<TsType<typeof minLower>, string | null>>();
Expect<Equal<TsType<typeof maxAbs>, number | null>>();

// Nullability is preserved through nesting
const nestedLenLowEmail = length(lower(Users.email));
const nestedLenLowNull = length(lower(null));
const nestedAbsModNull = abs(mod(Users.id, null));
const nestedAbsModCol = abs(mod(Users.id, 2));

Expect<Equal<TsType<typeof nestedLenLowEmail>, number | null>>();
Expect<Equal<TsType<typeof nestedLenLowNull>, null>>();
Expect<Equal<TsType<typeof nestedAbsModNull>, null>>();
Expect<Equal<TsType<typeof nestedAbsModCol>, number>>();

// @ts-expect-error - lower expects a string expression
lower(abs(Users.id));

// @ts-expect-error - abs expects a numeric expression
abs(lower(Users.username));

// -----------------------------------------------------------------------------
// Aggregates over scalar expressions
// -----------------------------------------------------------------------------

// count only accepts table columns
// @ts-expect-error - count does not accept scalar SqlFn expressions
count(lower(Users.username));

// @ts-expect-error - aggregates cannot nest
count(sum(Users.id));

// -----------------------------------------------------------------------------
// Coalesce and nullIf
// -----------------------------------------------------------------------------

const coalNotNull = coalesce(Users.email, "fallback@example.com");
const coalNullable = coalesce(Users.email, null);
const nullIfUser = nullif(Users.username, "admin");
const nullIfNum = nullif(10, 10);

Expect<Equal<TsType<typeof coalNotNull>, string>>();
Expect<Equal<TsType<typeof coalNullable>, string | null>>();
Expect<Equal<TsType<typeof nullIfUser>, string | null>>();
Expect<Equal<TsType<typeof nullIfNum>, number | null>>();

// -----------------------------------------------------------------------------
// Concat
// -----------------------------------------------------------------------------

const concatBasic = concat(Users.username, " - ", "suffix");
const concatWithId = concat(Users.username, "#", Users.id);
const concatWsBasic = concatWs(" ", Users.username, Users.email);
const concatWsNullSep = concatWs(null, Users.username);

Expect<Equal<TsType<typeof concatBasic>, string>>();
Expect<Equal<TsType<typeof concatWithId>, string>>();
Expect<Equal<TsType<typeof concatWsBasic>, string>>();
Expect<Equal<TsType<typeof concatWsNullSep>, null>>();

// -----------------------------------------------------------------------------
// Sql and bigint operands
// -----------------------------------------------------------------------------

const lowSql = lower(sql<string>`'HELLO'`);
const addSql = add(Users.id, sql<number>`5`);
const addBigInt = add(Users.id, 10n);
const modBigInt = mod(Users.id, 2n);

Expect<Equal<TsType<typeof lowSql>, string>>();
Expect<Equal<TsType<typeof addSql>, number>>();
Expect<Equal<TsType<typeof addBigInt>, number>>();
Expect<Equal<TsType<typeof modBigInt>, number>>();

// -----------------------------------------------------------------------------
// Greatest and least
// -----------------------------------------------------------------------------

const greatestDate = greatest(Users.createdAt, Users.createdAt);
const leastBigInt = least(Users.id, 0n);
const greatestNull = greatest(null, null);

Expect<Equal<TsType<typeof greatestDate>, Date>>();
Expect<Equal<TsType<typeof leastBigInt>, bigint>>();
Expect<Equal<TsType<typeof greatestNull>, null>>();

// -----------------------------------------------------------------------------
// numNonNulls and numNulls
// -----------------------------------------------------------------------------

const numMixed = numNonNulls(
  Users.username,
  Users.email,
  null,
  42,
  sql<number>`1`,
);
Expect<Equal<TsType<typeof numMixed>, number>>();
Expect<
  Equal<
    (typeof numMixed)["$"]["Columns"],
    typeof Users.username | typeof Users.email
  >
>();

const numArg = numNulls(Arg.number(), null);
Expect<Equal<TsType<typeof numArg>, number>>();
Expect<Equal<(typeof numArg)["$"]["HasArg"], true>>();

// @ts-expect-error - PostgreSQL requires at least one argument
numNonNulls();

// @ts-expect-error - a table is not a value expression
numNulls(Users);

// -----------------------------------------------------------------------------
// Raw SQL and PostGIS
// -----------------------------------------------------------------------------

const sqlWithFn = sql`SELECT ${lower(Users.username)} FROM users`;
Expect<Equal<typeof sqlWithFn, Sql>>();

const GeoTestTable = table("public", "geo_test", {
  id: pk(),
  loc: geography.point({ notNull }),
});
const stDistNull = stDistance(GeoTestTable.loc, null);
Expect<Equal<TsType<typeof stDistNull>, null>>();

// -----------------------------------------------------------------------------
// Full-text search
// -----------------------------------------------------------------------------

const SearchDocs = table("public", "search_docs", {
  id: pk(),
  body: text({ notNull }),
  optionalBody: text({}),
  vector: tsvector({ notNull }),
  optionalVector: tsvector({}),
  query: tsquery({ notNull }),
  optionalQuery: tsquery({}),
});

Expect<Equal<(typeof SearchDocs.vector)["ValTypeSelect"], string>>();
Expect<
  Equal<(typeof SearchDocs.optionalVector)["ValTypeSelect"], string | null>
>();
Expect<Equal<(typeof SearchDocs.query)["ValTypeSelect"], string>>();
Expect<
  Equal<(typeof SearchDocs.optionalQuery)["ValTypeSelect"], string | null>
>();

const searchVector = toTsvector(SearchDocs.body);
const optionalSearchVector = toTsvector(SearchDocs.optionalBody);
const nullSearchVector = toTsvector(null);
const configuredSearchVector = toTsvector(SearchDocs.body, "english");
const argSearchVector = toTsvector(SearchDocs.body.arg());

Expect<Equal<TsType<typeof searchVector>, string>>();
Expect<Equal<TsType<typeof optionalSearchVector>, string | null>>();
Expect<Equal<TsType<typeof nullSearchVector>, null>>();
Expect<Equal<TsType<typeof configuredSearchVector>, string>>();
Expect<Equal<(typeof argSearchVector)["$"]["HasArg"], true>>();

const searchQuery = toTsquery("fat & rat");
const plainQuery = plaintoTsquery("fat rat");
const phraseQuery = phrasetoTsquery("fat rat");
const webQuery = websearchToTsquery("fat rat");
const argQuery = toTsquery(Users.username.arg());

Expect<Equal<TsType<typeof searchQuery>, string>>();
Expect<Equal<TsType<typeof plainQuery>, string>>();
Expect<Equal<TsType<typeof phraseQuery>, string>>();
Expect<Equal<TsType<typeof webQuery>, string>>();
Expect<Equal<(typeof argQuery)["$"]["HasArg"], true>>();

const headline = tsHeadline(SearchDocs.body, searchQuery);
const optionalHeadline = tsHeadline(SearchDocs.optionalBody, searchQuery);
const configuredHeadline = tsHeadline(SearchDocs.body, searchQuery, {
  config: "simple",
  options: "StartSel=<mark>, StopSel=</mark>",
});

Expect<Equal<TsType<typeof headline>, string>>();
Expect<Equal<TsType<typeof optionalHeadline>, string | null>>();
Expect<Equal<TsType<typeof configuredHeadline>, string>>();

const rank = tsRank(SearchDocs.vector, searchQuery);
const storedRank = tsRank(SearchDocs.vector, SearchDocs.query);
const optionalRank = tsRank(SearchDocs.optionalVector, searchQuery);
const normalizedRank = tsRank(SearchDocs.vector, searchQuery, 32);
const rankCd = tsRankCd(SearchDocs.vector, searchQuery);

Expect<Equal<TsType<typeof rank>, number>>();
Expect<Equal<TsType<typeof storedRank>, number>>();
Expect<Equal<TsType<typeof optionalRank>, number | null>>();
Expect<Equal<TsType<typeof normalizedRank>, number>>();
Expect<Equal<TsType<typeof rankCd>, number>>();

const weightedVector = setweight(SearchDocs.vector, "A");
const strippedVector = strip(SearchDocs.vector);
const queryTree = querytree(searchQuery);
const storedQueryTree = querytree(SearchDocs.query);
const nodeCount = numnode(searchQuery);

Expect<Equal<TsType<typeof weightedVector>, string>>();
Expect<Equal<TsType<typeof strippedVector>, string>>();
Expect<Equal<TsType<typeof queryTree>, string>>();
Expect<Equal<TsType<typeof storedQueryTree>, string>>();
Expect<Equal<TsType<typeof nodeCount>, number>>();

const match = tsMatch(SearchDocs.vector, searchQuery);
const storedMatch = tsMatch(SearchDocs.vector, SearchDocs.query);
const matchArg = tsMatch(SearchDocs.vector, argQuery);
const matchVectorArg = tsMatch(new Arg<string>((value) => value), searchQuery);
const matchQueryArg = tsMatch(
  SearchDocs.vector,
  new Arg<string>((value) => value),
);

Expect<Equal<(typeof match)["$"]["HasArg"], false>>();
Expect<Equal<(typeof storedMatch)["$"]["HasArg"], false>>();
Expect<Equal<(typeof matchArg)["$"]["HasArg"], true>>();
Expect<Equal<(typeof matchVectorArg)["$"]["HasArg"], true>>();
Expect<Equal<(typeof matchQueryArg)["$"]["HasArg"], true>>();

db.from(SearchDocs)
  .select("*")
  // @ts-expect-error - a direct Arg requires a prepared query
  .where(() => tsMatch(SearchDocs.vector, new Arg<string>((value) => value)));

db.from(SearchDocs)
  .select("*")
  // @ts-expect-error - a direct Arg requires a prepared query
  .where(() => tsMatch(new Arg<string>((value) => value), searchQuery));

db.prepare()
  .from(SearchDocs)
  .select("*")
  .where(() => tsMatch(SearchDocs.vector, new Arg<string>((value) => value)));

db.from(Users)
  .select("*")
  .where(() =>
    tsMatch(toTsvector(Users.email), websearchToTsquery("postgres")),
  );

// @ts-expect-error - a tsvector is not text
toTsvector(SearchDocs.vector);

// @ts-expect-error - a text expression is not a tsvector
tsMatch(SearchDocs.body, searchQuery);

// @ts-expect-error - a text expression is not a tsquery
tsMatch(SearchDocs.vector, SearchDocs.body);

// @ts-expect-error - a tsquery is not a tsvector
tsMatch(SearchDocs.query, searchQuery);

// @ts-expect-error - only A-D are valid weights
setweight(SearchDocs.vector, "E");

// @ts-expect-error - setweight requires a tsvector
setweight(SearchDocs.query, "A");

// @ts-expect-error - querytree requires a tsquery
querytree(SearchDocs.vector);

// @ts-expect-error - tsHeadline requires a tsquery
tsHeadline(SearchDocs.body, SearchDocs.vector);

// @ts-expect-error - tsRank requires a tsvector
tsRank(SearchDocs.body, searchQuery);

// @ts-expect-error - tsHeadline requires a tsquery
tsHeadline(SearchDocs.body, SearchDocs.body);

// -----------------------------------------------------------------------------
// Trigram similarity (pg_trgm)
// -----------------------------------------------------------------------------

const score = similarity(SearchDocs.body, "cat");
const optionalScore = similarity(SearchDocs.optionalBody, "cat");
const nullScore = similarity(null, "cat");
const wordScore = wordSimilarity(SearchDocs.body, "cat");
const strictWordScore = strictWordSimilarity(SearchDocs.body, "cat");

Expect<Equal<TsType<typeof score>, number>>();
Expect<Equal<TsType<typeof optionalScore>, number | null>>();
Expect<Equal<TsType<typeof nullScore>, null>>();
Expect<Equal<TsType<typeof wordScore>, number>>();
Expect<Equal<TsType<typeof strictWordScore>, number>>();

const argScore = similarity(SearchDocs.body.arg(), "cat");
const argTermScore = similarity(
  SearchDocs.body,
  new Arg<string>((value) => value),
);
Expect<Equal<(typeof argScore)["$"]["HasArg"], true>>();
Expect<Equal<(typeof argTermScore)["$"]["HasArg"], true>>();

const trigrams = showTrgm(SearchDocs.body);
const optionalTrigrams = showTrgm(SearchDocs.optionalBody);
const nullTrigrams = showTrgm(null);
Expect<Equal<TsType<typeof trigrams>, string[]>>();
Expect<Equal<TsType<typeof optionalTrigrams>, string[] | null>>();
Expect<Equal<TsType<typeof nullTrigrams>, null>>();

db.from(SearchDocs)
  .select(() => ({ score: similarity(SearchDocs.body, "cat") }))
  .orderBy(() => [desc(similarity(SearchDocs.body, "cat"))]);

const ranked = greatest(
  tsRankCd(toTsvector(SearchDocs.body), toTsquery("cat")),
  similarity(SearchDocs.body, "cat"),
);
Expect<Equal<TsType<typeof ranked>, number>>();

// @ts-expect-error - a tsvector is not text
similarity(SearchDocs.vector, "cat");

// @ts-expect-error - showTrgm requires a text expression
showTrgm(SearchDocs.vector);
