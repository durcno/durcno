import { integer, Migrations, notNull, pk, sql, table, text } from "durcno";

export { Migrations };

export const Computed = table("public", "computed", {
  id: pk(),
  base: integer({ notNull }),
  // The operators would not parse without the added parentheses
  stored: text({}).generatedAlways().as(sql`base || '-' || base`).stored(),
  virtual: integer({}).generatedAlways().as("base * 2").virtual(),
});
