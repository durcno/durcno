import type { ConnectionOptions } from "node:tls";
import type { DurcnoLogger } from "../logger";
import type { MigrationOptions } from "../migration/index";
import type { Query } from "../query-builders/query";
import type { RawRow, SqlArgType } from "../types";

/** Default maximum number of connections in the pool. */
export const DEFAULT_POOL_MAX = 5;

/**
 * Options passed to connector constructors containing database connection
 * credentials, pool settings, and an optional logger.
 *
 * These options were previously part of the top-level `Config` type and are
 * now scoped to the connector so that `Config` only contains schema/migration
 * settings.
 */
export type ConnectorOptions = {
  /**
   * Database connection credentials — either a connection URL or individual
   * host/user/password/database fields.
   */
  dbCredentials:
    | ({
        host: string;
        port?: number;
        user: string;
        password?: string;
        database: string;
        ssl?:
          | boolean
          | "require"
          | "allow"
          | "prefer"
          | "verify-full"
          | ConnectionOptions;
      } & {})
    | {
        url: string;
      };
  /**
   * Connection pool configuration.
   */
  pool?: {
    /**
     * Maximum number of connections in the pool.
     * @default 5
     */
    max?: number;
  };
  /** Optional logger instance for query and lifecycle logging. */
  logger?: DurcnoLogger;
};

/**
 * Derives a PostgreSQL connection URL string from `ConnectorOptions.dbCredentials`.
 *
 * Accepts either a plain `{ url }` object or an expanded
 * `{ host, port, user, password, database, ssl }` object and builds a
 * properly-encoded `postgresql://` URL.
 */
export function getUrlFromDbCredentials(
  dbCredentials: ConnectorOptions["dbCredentials"],
): string {
  if ("url" in dbCredentials) {
    return dbCredentials.url;
  }

  const { host, port, user, password, database, ssl } = dbCredentials;
  const auth =
    encodeURIComponent(user) +
    (password ? `:${encodeURIComponent(password)}` : "");
  const hostPort = port !== undefined ? `${host}:${port}` : host;
  const url = `postgresql://${auth}@${hostPort}/${encodeURIComponent(database)}`;

  const params: Record<string, string> = {};
  if (ssl !== undefined) {
    if (typeof ssl === "boolean") {
      if (ssl) params.ssl = "true";
    } else if (typeof ssl === "string") {
      params.sslmode = ssl;
    } else if (typeof ssl === "object") {
      throw new Error(
        "Cannot convert 'ssl' ConnectionOptions object into a URL. Provide dbCredentials.url or use a boolean/string ssl value (e.g. 'require').",
      );
    }
  }

  const qs = Object.keys(params).length
    ? `?${Object.entries(params)
        .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
        .join("&")}`
    : "";

  return `${url}${qs}`;
}

const zonelessPattern =
  /^(\d+)-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?)?/;

/** Reads the digit of `text` at `index`, or 0 past its end. */
function digitAt(text: string, index: number): number {
  return index < text.length ? text.charCodeAt(index) - 48 : 0;
}

/** Reads the two-digit number of `text` at `index`, or 0 past its end. */
function twoDigitsAt(text: string, index: number): number {
  return digitAt(text, index) * 10 + digitAt(text, index + 1);
}

/** Parses a zoneless `timestamp`/`date` text value as local time. */
export function parseZoneless(raw: unknown): Date | string {
  const text = String(raw);
  // `YYYY-MM-DD[ HH:MM:SS[.ffffff]]` is read by position, which is faster than
  // the pattern. Other values start with a longer or shorter part.
  if (text[4] === "-" && text[7] === "-" && !text.endsWith("BC")) {
    const year = twoDigitsAt(text, 0) * 100 + twoDigitsAt(text, 2);
    // The `Date` constructor reads years below 100 as 19xx
    if (year >= 100) {
      return new Date(
        year,
        twoDigitsAt(text, 5) - 1,
        twoDigitsAt(text, 8),
        twoDigitsAt(text, 11),
        twoDigitsAt(text, 14),
        twoDigitsAt(text, 17),
        twoDigitsAt(text, 20) * 10 + digitAt(text, 22),
      );
    }
  }
  const match = zonelessPattern.exec(text);
  if (match === null) return text;
  const year = text.endsWith(" BC") ? 1 - Number(match[1]) : Number(match[1]);
  const date = new Date(
    2000,
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4] ?? 0),
    Number(match[5] ?? 0),
    Number(match[6] ?? 0),
    Number((match[7] ?? "").padEnd(3, "0").slice(0, 3) || 0),
  );
  date.setFullYear(year);
  return date;
}

/**
 * Abstract base class for all database connectors.
 *
 * Connectors provide a unified interface for creating database clients
 * and connection pools across different PostgreSQL client libraries.
 * Each connector implementation wraps a specific library (pg, postgres.js,
 * PGlite, Bun SQL) while exposing a consistent API.
 *
 * @abstract
 */
export abstract class Connector {
  /**
   * Default migration options applied to generated migration files for this
   * connector. When set, the `generate` CLI command will use these values as
   * the `options` export in the produced `up.ts` / `down.ts` files instead of
   * the built-in defaults.
   *
   * @example
   * ```typescript
   * class MyConnector extends Connector {
   *   static override migrationOptions: MigrationOptions = {
   *     transaction: false,
   *     execution: "sequential",
   *   };
   * }
   * ```
   */
  static migrationOptions?: MigrationOptions;
  /**
   * The original options passed to the connector constructor.
   * Provides full access to `dbCredentials`, `pool`, and `logger`.
   * Note: `pool` and `logger` may be mutated on the connector instance after
   * construction (e.g. by CLI commands); use the instance fields for current values.
   */
  options: ConnectorOptions;

  constructor(options: ConnectorOptions) {
    this.options = options;
  }

  /**
   * Creates a single-connection client.
   *
   * Used by the Transaction class and CLI commands where connection
   * pooling is not required.
   *
   * @returns A client instance for executing queries.
   */
  abstract getClient(): ConnectorClient;

  /**
   * Creates a connection pool.
   *
   * Used by the Database class which handles multiple concurrent
   * database requests.
   *
   * @returns A pool instance for executing queries with connection reuse.
   */
  abstract getPool(): ConnectorPool;
}

/**
 * Abstract base class shared by {@link ConnectorClient} and {@link ConnectorPool}.
 *
 * Holds the common `options`, `logger`, `query`, and `execQuery` members so
 * they only need to be defined once.
 *
 * @abstract
 */
abstract class ConnectorExecutor {
  /** The connector options used to create this executor. */
  options: ConnectorOptions;
  /** Optional logger instance for query and lifecycle logging. */
  logger?: DurcnoLogger;

  constructor(options: ConnectorOptions) {
    this.options = options;
    this.logger = options.logger;
  }

  /**
   * Executes a SQL query with optional parameterized arguments.
   *
   * @param query - The SQL query string to execute.
   * @param args - Optional array of parameter values for parameterized queries.
   * @param prepare - Optional flag indicating whether to execute as a prepared statement.
   * @returns A promise that resolves with the query result.
   */
  abstract query(
    query: string,
    args?: SqlArgType[],
    prepare?: boolean,
  ): Promise<unknown>;

  /**
   * Executes a SQL query string and arguments by forwarding to {@link query}.
   * When a logger is configured, logs the SQL, arguments, and query duration after execution.
   *
   * @param str - The SQL query string to execute.
   * @param args - Optional array of parameter values for parameterized queries.
   * @param prepare - Optional flag indicating whether to execute as a prepared statement.
   * @returns A promise that resolves with the raw query result.
   */
  execStrArgs(
    str: string,
    args?: SqlArgType[],
    prepare?: boolean,
  ): Promise<unknown> {
    const logger = this.logger;
    if (!logger) return this.query(str, args, prepare);
    const start = performance.now();
    return this.query(str, args, prepare).then(
      (result) => {
        logger.info("Query executed", {
          query: {
            sql: str,
            arguments: args,
            durationMs: performance.now() - start,
          },
        });
        return result;
      },
      (error) => {
        logger.error("Query failed", {
          query: {
            sql: str,
            arguments: args,
            durationMs: performance.now() - start,
          },
          error,
        });
        throw error;
      },
    );
  }

  /**
   * Executes a {@link Query} object by forwarding its sql and arguments to {@link execStrArgs}.
   *
   * @param q - The {@link Query} object to execute.
   * @param prepare - Optional flag indicating whether to execute as a prepared statement.
   * @returns A promise that resolves with the raw query result.
   */
  execQuery(q: Query<unknown>, prepare?: boolean): Promise<unknown> {
    return this.execStrArgs(q.sql, q.arguments, prepare);
  }
}

/**
 * Abstract base class for single-connection database clients.
 *
 * Implementations wrap specific PostgreSQL client libraries to provide
 * a unified interface for query execution, connection management, and
 * result parsing.
 *
 * @abstract
 */
export abstract class ConnectorClient extends ConnectorExecutor {
  /**
   * Establishes a connection to the database.
   *
   * @returns A promise that resolves when the connection is established.
   */
  abstract connect(): Promise<void>;

  /**
   * Extracts the rows array from a query response.
   *
   * Different client libraries return results in different formats.
   * This method normalizes the response to a standard array of rows.
   *
   * @param response - The raw query response from the underlying client.
   * @returns An array of row objects.
   */
  abstract getRows(response: unknown): RawRow[];

  /**
   * Closes the database connection and releases resources.
   *
   * @returns A promise that resolves when the connection is closed.
   */
  abstract close(): Promise<void>;
}

/**
 * Abstract base class for database connection pools.
 *
 * Connection pools manage multiple reusable connections to improve
 * performance for applications with concurrent database access.
 * Implementations wrap specific PostgreSQL client libraries.
 *
 * @abstract
 */
export abstract class ConnectorPool extends ConnectorExecutor {
  /**
   * Initializes the connection pool.
   *
   * Some pool implementations establish connections lazily, so this
   * method may be a no-op in certain cases.
   *
   * @returns A promise that resolves when the pool is ready.
   */
  abstract connect(): Promise<void>;

  /**
   * Extracts the rows array from a query response.
   *
   * Different client libraries return results in different formats.
   * This method normalizes the response to a standard array of rows.
   *
   * @param response - The raw query response from the underlying client.
   * @returns An array of row objects.
   */
  abstract getRows(response: unknown): RawRow[];

  /**
   * Closes all connections in the pool and releases resources.
   *
   * @returns A promise that resolves when all connections are closed.
   */
  abstract close(): Promise<void>;

  /**
   * Acquires a client connection from the pool.
   *
   * The returned client has exclusive use of a connection from the pool
   * until it is released by calling `close()`. This is useful for
   * transactions or operations that require connection affinity.
   *
   * **Important:** Always call `close()` on the returned client when done
   * to return the connection to the pool.
   *
   * @returns A promise that resolves with a client instance.
   */
  abstract acquireClient(): Promise<ConnectorClient>;
}

/**
 * Union type representing any query executor (client or pool).
 *
 * This type is used in contexts where either a single client or a
 * connection pool can be used interchangeably for query execution.
 */
export type QueryExecutor = ConnectorClient | ConnectorPool;
