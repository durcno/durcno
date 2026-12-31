import postgresLib, { type ReservedSql } from "postgres";
import type { RawRow } from "../types";
import {
  Connector,
  ConnectorClient,
  type ConnectorOptions,
  ConnectorPool,
  DEFAULT_POOL_MAX,
  getUrlFromDbCredentials,
  parseZoneless,
} from "./common";

const zonelessTypes = {
  timestamp: { from: [1114], parse: parseZoneless },
  date: { from: [1082], parse: parseZoneless },
};

/**
 * Connector implementation for the `postgres` (postgres.js) library.
 *
 * Postgres.js - The Fastest full featured PostgreSQL client for Node.js and
 * Bun.
 *
 * @see https://github.com/porsager/postgres
 * @see https://www.npmjs.com/package/postgres
 */
export class PostgresConnector extends Connector {
  getClient(): ConnectorClient {
    return new PostgresClient(this.options);
  }
  getPool(): ConnectorPool {
    return new PostgresPool(this.options);
  }
}

/** Creates a postgres.js connector instance. */
export function postgres(options: ConnectorOptions): PostgresConnector {
  return new PostgresConnector(options);
}

/**
 * Single-connection client wrapper for postgres.js.
 *
 * Configures postgres.js with `max: 1` to simulate single-connection behavior.
 * Connection is established lazily on first query.
 *
 * @internal
 */
class PostgresClient extends ConnectorClient {
  #sql: ReturnType<typeof postgresLib>;
  constructor(options: ConnectorOptions) {
    super(options);
    this.#sql = postgresLib(getUrlFromDbCredentials(options.dbCredentials), {
      max: 1,
      types: zonelessTypes,
    });
  }

  async query(
    query: string,
    args?: (string | number | null)[],
    prepare?: boolean,
  ): Promise<unknown> {
    return this.#sql.unsafe(
      query,
      args,
      prepare ? { prepare: true } : undefined,
    );
  }
  async connect(): Promise<void> {}
  getRows(response: unknown): RawRow[] {
    return response as RawRow[];
  }
  async close(): Promise<void> {
    await this.#sql.end();
  }
}

/**
 * Connection pool wrapper for postgres.js.
 *
 * postgres.js has built-in connection pooling, so this wrapper configures
 * the pool size via the `max` option. Connections are managed automatically.
 *
 * @internal
 */
class PostgresPool extends ConnectorPool {
  #sql: ReturnType<typeof postgresLib>;
  constructor(options: ConnectorOptions) {
    super(options);
    this.#sql = postgresLib(getUrlFromDbCredentials(options.dbCredentials), {
      max: options.pool?.max ?? DEFAULT_POOL_MAX,
      types: zonelessTypes,
    });
  }

  async query(
    query: string,
    args?: (string | number | null)[],
    prepare?: boolean,
  ): Promise<unknown> {
    return this.#sql.unsafe(
      query,
      args,
      prepare ? { prepare: true } : undefined,
    );
  }
  async connect(): Promise<void> {}
  getRows(response: unknown): RawRow[] {
    return response as RawRow[];
  }
  async close(): Promise<void> {
    await this.#sql.end();
  }
  async acquireClient(): Promise<ConnectorClient> {
    const reserved = await this.#sql.reserve();
    return new PostgresPoolClient(reserved, this.options);
  }
}

/**
 * Client wrapper for a reserved connection from a postgres.js pool.
 *
 * This client uses a reserved connection that's exclusive until released.
 *
 * @internal
 */
class PostgresPoolClient extends ConnectorClient {
  #sql: ReservedSql;
  constructor(sql: ReservedSql, options: ConnectorOptions) {
    super(options);
    this.#sql = sql;
  }

  async query(
    query: string,
    args?: (string | number | null)[],
    prepare?: boolean,
  ): Promise<unknown> {
    return this.#sql.unsafe(
      query,
      args,
      prepare ? { prepare: true } : undefined,
    );
  }
  async connect(): Promise<void> {}
  getRows(response: unknown): RawRow[] {
    return response as RawRow[];
  }
  async close(): Promise<void> {
    this.#sql.release();
  }
}
