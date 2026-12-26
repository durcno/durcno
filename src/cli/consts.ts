import { repository } from "../../package.json";

export const DEFAULT_MIGRATIONS_DIR = "migrations";
export const POSTGRES_DEFAULT_SCHEMA = "public";

export const DURCNO_CONFIG_NAME = "durcno.config.ts";

// npm stores the URL as "git+https://….git".
export const REPO_URL = repository.url.replace(/^git\+|\.git$/g, "");
