import { Migrations, sequence } from "durcno";

export { Migrations };

// - Stage 1: bounded, cycling sequence
// - Stage 2: new increment and maximum; every other option removed
// - Stage 3: descending
const stage = Number(process.env.STAGE ?? 1);

const orderSeqOptions = [
  {
    startWith: 100,
    increment: 5,
    minValue: 10,
    maxValue: 1000,
    cycle: true,
    cache: 10,
  },
  { increment: 2, maxValue: 5000 },
  { increment: -1, maxValue: 500 },
];

export const OrderSeq = sequence(
  "public",
  "orderSeq",
  orderSeqOptions[stage - 1],
);

/** Spelling out a default is not a change. */
export const PlainSeq = sequence(
  "public",
  "plainSeq",
  stage === 1 ? {} : { increment: 1, cycle: false, cache: 1 },
);
