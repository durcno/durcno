import { postgres } from "durcno/connectors/postgres";
import { runCompatSuite } from "./suite";

runCompatSuite(__filename, "18 (postgres.js v4)", postgres);
