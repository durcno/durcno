import type { Sql, uuidv4, uuidv7 } from "durcno";
import {
  Arg,
  abs,
  add,
  age,
  arrayToString,
  atTimeZone,
  ceil,
  clockTimestamp,
  coalesce,
  concat,
  concatWs,
  count,
  currentDate,
  currentTime,
  currentTimestamp,
  datePart,
  dateTrunc,
  desc,
  div,
  extract,
  floor,
  greatest,
  gt,
  least,
  left,
  length,
  localTime,
  localTimestamp,
  lower,
  max,
  min,
  mod,
  mul,
  notNull,
  now,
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
  regexpSplitToArray,
  replace,
  right,
  round,
  setweight,
  splitPart,
  sql,
  statementTimestamp,
  stringToArray,
  strip,
  sub,
  substr,
  sum,
  table,
  text,
  timeOfDay,
  timestamptz,
  timezone,
  toTsquery,
  toTsvector,
  transactionTimestamp,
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
} from "durcno";
import {
  showTrgm,
  similarity,
  strictWordSimilarity,
  wordSimilarity,
} from "durcno/ext/pgtrgm";
import { geography, stDistance } from "durcno/ext/postgis";
import { db, Events, Posts, Users, XmlDocuments } from "./schema";
import { type Equal, Expect } from "./utils";

// Reads the inferred TypeScript result of a SQL expression
type TsType<T> = T extends { $: { TsType: infer R } } ? R : never;

// -----------------------------------------------------------------------------
// SQL utility and date/time functions
// -----------------------------------------------------------------------------

Expect<Equal<ReturnType<typeof uuidv4>, Sql<string>>>();
Expect<Equal<ReturnType<typeof uuidv7>, Sql<string>>>();

const nowExpr = now();
const transactionAt = transactionTimestamp();
const statementAt = statementTimestamp();
const clockAt = clockTimestamp();
const currentAt = currentTimestamp();
const currentDay = currentDate();
const currentClock = currentTime();
const localClock = localTime();
const localAt = localTimestamp();
const dayText = timeOfDay();

Expect<Equal<TsType<typeof nowExpr>, Date>>();
Expect<Equal<TsType<typeof transactionAt>, Date>>();
Expect<Equal<TsType<typeof statementAt>, Date>>();
Expect<Equal<TsType<typeof clockAt>, Date>>();
Expect<Equal<TsType<typeof currentAt>, Date>>();
Expect<Equal<TsType<typeof currentDay>, Date>>();
Expect<Equal<TsType<typeof currentClock>, string>>();
Expect<Equal<TsType<typeof localClock>, string>>();
Expect<Equal<TsType<typeof localAt>, Date>>();
Expect<Equal<TsType<typeof dayText>, string>>();

Expect<Equal<(typeof nowExpr)["$"]["Columns"], never>>();
Expect<Equal<(typeof nowExpr)["$"]["HasArg"], false>>();

const latestEvent = greatest(Users.createdAt, now());
Expect<Equal<TsType<typeof latestEvent>, Date>>();

db.from(Users)
  .select(() => ({ createdAt: Users.createdAt, fetchedAt: now() }))
  .where(() => gt(Users.createdAt, now()));

// @ts-expect-error - a timestamp expression is not text
lower(now());

const TemporalRows = table("public", "temporalRows", {
  id: pk(),
  startedAt: timestamptz({}),
  finishedAt: timestamptz({}),
});

const truncated = dateTrunc("month", Users.createdAt);
const truncatedNullable = dateTrunc("year", TemporalRows.startedAt);
const truncatedLiteral = dateTrunc("day", new Date());
const extracted = extract("year", Users.createdAt);
const extractedNullable = extract("epoch", TemporalRows.startedAt);
const extractedPart = datePart("month", Users.createdAt);
const extractedPartNullable = datePart("dow", TemporalRows.startedAt);
const newYork = atTimeZone(Users.createdAt, "America/New_York");
const newYorkNullable = atTimeZone(TemporalRows.startedAt, "UTC");
const newYorkZoneNull = atTimeZone(Users.createdAt, null);
const newYorkFn = timezone("UTC", Users.createdAt);
const elapsed = age(Users.createdAt);
const elapsedBetween = age(TemporalRows.startedAt, TemporalRows.finishedAt);
const elapsedNull = age(Users.createdAt, null);
const dateArg = new Arg<Date>((value) => value.toISOString());
const truncatedArg = dateTrunc("month", dateArg);

Expect<Equal<TsType<typeof truncated>, Date>>();
Expect<Equal<TsType<typeof truncatedNullable>, Date | null>>();
Expect<Equal<TsType<typeof truncatedLiteral>, Date>>();
Expect<Equal<TsType<typeof extracted>, number>>();
Expect<Equal<TsType<typeof extractedNullable>, number | null>>();
Expect<Equal<TsType<typeof extractedPart>, number>>();
Expect<Equal<TsType<typeof extractedPartNullable>, number | null>>();
Expect<Equal<TsType<typeof newYork>, Date>>();
Expect<Equal<TsType<typeof newYorkNullable>, Date | null>>();
Expect<Equal<TsType<typeof newYorkZoneNull>, null>>();
Expect<Equal<TsType<typeof newYorkFn>, Date>>();
Expect<Equal<TsType<typeof elapsed>, string>>();
Expect<Equal<TsType<typeof elapsedBetween>, string | null>>();
Expect<Equal<TsType<typeof elapsedNull>, null>>();
Expect<Equal<TsType<typeof truncatedArg>, Date>>();
Expect<Equal<(typeof truncatedArg)["$"]["HasArg"], true>>();

// @ts-expect-error - dateTrunc requires a date or timestamp expression
dateTrunc("month", Users.username);

// @ts-expect-error - epoch is not a date_trunc field
dateTrunc("epoch", Users.createdAt);

// @ts-expect-error - extract requires a date or timestamp expression
extract("year", Users.username);

// @ts-expect-error - datePart only accepts known date fields
datePart("fortnight", Users.createdAt);

// @ts-expect-error - the time zone must be a text expression
atTimeZone(Users.createdAt, Users.id);

// @ts-expect-error - the time zone must be a text expression
timezone(Users.id, Users.createdAt);

// @ts-expect-error - age requires date or timestamp expressions
age(Users.username);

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
// Split and extract family
// -----------------------------------------------------------------------------

const splitEmail = splitPart(Users.email, "@", 1);
const splitUsername = splitPart(Users.username, "_", 2);
const splitNegative = splitPart(Users.username, "_", -1);
const splitDelimiterColumn = splitPart(Users.email, Users.username, 1);
const splitNullDelimiter = splitPart(Users.username, null, 1);
const splitNullIndex = splitPart(Users.username, "_", null);
const splitArgIndex = splitPart(Users.username, "_", Arg.number());

Expect<Equal<TsType<typeof splitEmail>, string | null>>();
Expect<Equal<TsType<typeof splitUsername>, string>>();
Expect<Equal<TsType<typeof splitNegative>, string>>();
Expect<Equal<TsType<typeof splitDelimiterColumn>, string | null>>();
Expect<Equal<TsType<typeof splitNullDelimiter>, null>>();
Expect<Equal<TsType<typeof splitNullIndex>, null>>();
Expect<Equal<TsType<typeof splitArgIndex>, string>>();
Expect<Equal<(typeof splitEmail)["$"]["Columns"], typeof Users.email>>();

const splitParts = stringToArray(Users.username, ",");
const splitNullableParts = stringToArray(Users.email, ",");
const splitPartsWithNullString = stringToArray(Users.username, ",", "N/A");
const splitPartsWithNullLiteral = stringToArray(Users.username, ",", null);
const splitCharacterParts = stringToArray(Users.username, null);
const splitWithNullableDelimiter = stringToArray(Users.username, Users.email);
const splitWithNullStringColumn = stringToArray(
  Users.username,
  ",",
  Users.email,
);
const splitWithNullStringSql = stringToArray(
  Users.username,
  ",",
  sql<string>`'N/A'`,
);
const splitArgParts = stringToArray(Users.username, ",", strArg);

Expect<Equal<TsType<typeof splitParts>, string[]>>();
Expect<Equal<TsType<typeof splitNullableParts>, string[] | null>>();
Expect<Equal<TsType<typeof splitPartsWithNullString>, (string | null)[]>>();
Expect<Equal<TsType<typeof splitPartsWithNullLiteral>, string[]>>();
Expect<Equal<TsType<typeof splitCharacterParts>, string[]>>();
Expect<Equal<TsType<typeof splitWithNullableDelimiter>, string[]>>();
Expect<Equal<TsType<typeof splitWithNullStringColumn>, (string | null)[]>>();
Expect<Equal<TsType<typeof splitWithNullStringSql>, (string | null)[]>>();
Expect<Equal<TsType<typeof splitArgParts>, (string | null)[]>>();
Expect<Equal<(typeof splitPartsWithNullString)["$"]["HasArg"], false>>();
Expect<Equal<(typeof splitArgParts)["$"]["HasArg"], true>>();
Expect<
  Equal<
    (typeof splitWithNullStringColumn)["$"]["Columns"],
    typeof Users.username | typeof Users.email
  >
>();

const joinedTags = arrayToString(Posts.tags, ",");
const joinedLiteral = arrayToString(["a", "b"], "-");
const joinedLiteralNullString = arrayToString(["a", "b"], "-", null);
const joinedWithNullStringColumn = arrayToString(Posts.tags, ",", Users.email);
const joinedFromSplit = arrayToString(stringToArray(Users.username, ","), "-");
const joinedNullOrEmpty = arrayToString(
  stringToArray(Users.username, ",", ""),
  "-",
);
const joinedTrigrams = arrayToString(showTrgm(Users.username), " ");
const joinedNullArray = arrayToString(null, ",");
const joinedNullDelimiter = arrayToString(Posts.tags, null);
const joinedNullNullString = arrayToString(Posts.tags, ",", null);
const joinedTextArrayArg = arrayToString(Arg.textArray(), "-");
const joinedGenericTextArrayArg = arrayToString(
  Arg.array<string>("text[]"),
  "-",
);

Expect<Equal<TsType<typeof joinedTags>, string | null>>();
Expect<Equal<TsType<typeof joinedLiteral>, string>>();
Expect<Equal<TsType<typeof joinedLiteralNullString>, string>>();
Expect<Equal<TsType<typeof joinedWithNullStringColumn>, string | null>>();
Expect<Equal<TsType<typeof joinedFromSplit>, string>>();
Expect<Equal<TsType<typeof joinedNullOrEmpty>, string>>();
Expect<Equal<TsType<typeof joinedTrigrams>, string>>();
Expect<Equal<TsType<typeof joinedNullArray>, null>>();
Expect<Equal<TsType<typeof joinedNullDelimiter>, null>>();
Expect<Equal<TsType<typeof joinedNullNullString>, string | null>>();
Expect<Equal<TsType<typeof joinedTextArrayArg>, string>>();
Expect<Equal<TsType<typeof joinedGenericTextArrayArg>, string>>();
Expect<Equal<(typeof joinedTags)["$"]["Columns"], typeof Posts.tags>>();
Expect<Equal<(typeof joinedTextArrayArg)["$"]["HasArg"], true>>();

const regexpParts = regexpSplitToArray(Users.username, "[_\\s]+");
const regexpNullableParts = regexpSplitToArray(Users.email, "[_\\s]+");
const regexpPartsWithFlags = regexpSplitToArray(Users.username, "_", "i");
const regexpNullFlags = regexpSplitToArray(Users.username, "_", null);
const regexpWithFlagsColumn = regexpSplitToArray(
  Users.username,
  "_",
  Users.email,
);
const regexpArgFlags = regexpSplitToArray(Users.username, "_", strArg);

Expect<Equal<TsType<typeof regexpParts>, string[]>>();
Expect<Equal<TsType<typeof regexpNullableParts>, string[] | null>>();
Expect<Equal<TsType<typeof regexpPartsWithFlags>, string[]>>();
Expect<Equal<TsType<typeof regexpNullFlags>, null>>();
Expect<Equal<TsType<typeof regexpWithFlagsColumn>, string[] | null>>();
Expect<Equal<TsType<typeof regexpArgFlags>, string[]>>();
Expect<Equal<(typeof regexpArgFlags)["$"]["HasArg"], true>>();

const substrTail = substr(Users.username, 3);
const substrSlice = substr(Users.username, 2, 4);
const substrNullable = substr(Users.email, 2, 4);
const substrNullStart = substr(Users.username, null);
const substrNullCount = substr(Users.username, 2, null);
const substrArgStart = substr(Users.username, Arg.number());
const substrArgCount = substr(Users.username, 1, Arg.number());

Expect<Equal<TsType<typeof substrTail>, string>>();
Expect<Equal<TsType<typeof substrSlice>, string>>();
Expect<Equal<TsType<typeof substrNullable>, string | null>>();
Expect<Equal<TsType<typeof substrNullStart>, null>>();
Expect<Equal<TsType<typeof substrNullCount>, null>>();
Expect<Equal<TsType<typeof substrArgStart>, string>>();
Expect<Equal<TsType<typeof substrArgCount>, string>>();

const replacedUsername = replace(Users.username, "_", " ");
const replacedEmail = replace(Users.email, "@", " at ");
const replacedFromColumn = replace(Users.username, Users.username, Users.email);
const replacedNullFrom = replace(Users.username, null, "x");
const replacedNullTo = replace(Users.username, "_", null);

Expect<Equal<TsType<typeof replacedUsername>, string>>();
Expect<Equal<TsType<typeof replacedEmail>, string | null>>();
Expect<Equal<TsType<typeof replacedFromColumn>, string | null>>();
Expect<Equal<TsType<typeof replacedNullFrom>, null>>();
Expect<Equal<TsType<typeof replacedNullTo>, null>>();

// @ts-expect-error - a text array column is not a scalar text expression
splitPart(Posts.tags, ",", 1);

// @ts-expect-error - string_to_array expects a scalar text expression
stringToArray(Posts.tags, ",");

// @ts-expect-error - array_to_string expects a text array
arrayToString(Users.username, ",");

// @ts-expect-error - splitPart index must be a number
splitPart(Users.username, "_", "1");

// @ts-expect-error - substr start must be a number
substr(Users.username, "1");

// @ts-expect-error - replace expects text operands
replace(Users.username, 1, "x");

// @ts-expect-error - regexpSplitToArray pattern must be text
regexpSplitToArray(Users.username, 1);

// @ts-expect-error - optional nullString must be text
stringToArray(Users.username, ",", Users.id);

// @ts-expect-error - optional nullString must be text
arrayToString(Posts.tags, ",", Users.id);

// @ts-expect-error - optional flags must be text
regexpSplitToArray(Users.username, "_", Users.id);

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
