import Bun from "bun";
import type { RawRow } from "../types";
import {
  Connector,
  ConnectorClient,
  type ConnectorOptions,
  ConnectorPool,
  DEFAULT_POOL_MAX,
  getUrlFromDbCredentials,
} from "./common";

/**
 * Connector implementation for the Bun built-in SQL client.
 *
 * Bun provides a native, high-performance PostgreSQL client as part of
 * its runtime. This connector leverages Bun's built-in SQL API for
 * optimal performance in Bun environments.
 *
 * @see https://bun.sh/docs/api/sql
 */
export class BunConnector extends Connector {
  getClient(): ConnectorClient {
    return new BunClient(this.options);
  }
  getPool(): ConnectorPool {
    return new BunPool(this.options);
  }
}

/** Creates a Bun SQL connector instance. */
export function bun(options: ConnectorOptions): BunConnector {
  return new BunConnector(options);
}

/**
 * Single-connection client wrapper for Bun's SQL API.
 *
 * Configures Bun's SQL client with `max: 1` to simulate single-connection
 * behavior. Uses Bun's native PostgreSQL protocol implementation.
 *
 * @internal
 */
class BunClient extends ConnectorClient {
  #client: Bun.SQL;
  constructor(options: ConnectorOptions) {
    super(options);
    this.#client = new Bun.SQL(getUrlFromDbCredentials(options.dbCredentials), {
      max: 1,
    });
  }

  async query(
    query: string,
    args?: (string | number | null)[],
  ): Promise<unknown> {
    return this.#client.unsafe(query, args);
  }
  async connect(): Promise<void> {
    await this.#client.connect();
  }
  getRows(response: unknown): RawRow[] {
    return response as RawRow[];
  }
  async close(): Promise<void> {
    await this.#client.end();
  }
}

/**
 * Connection pool wrapper for Bun's SQL API.
 *
 * Bun's SQL client has built-in connection pooling. This wrapper configures
 * the pool size via the `max` option for optimal concurrent query handling.
 *
 * @internal
 */
class BunPool extends ConnectorPool {
  #pool: Bun.SQL;
  constructor(options: ConnectorOptions) {
    super(options);
    this.#pool = new Bun.SQL(getUrlFromDbCredentials(options.dbCredentials), {
      max: options.pool?.max ?? DEFAULT_POOL_MAX,
    });
  }

  async query(
    query: string,
    args?: (string | number | null)[],
  ): Promise<unknown> {
    return this.#pool.unsafe(query, args);
  }
  async connect(): Promise<void> {
    await this.#pool.connect();
  }
  getRows(response: unknown): RawRow[] {
    return response as RawRow[];
  }
  async close(): Promise<void> {
    await this.#pool.end();
  }
  async acquireClient(): Promise<ConnectorClient> {
    const reserved = await this.#pool.reserve();
    return new BunPoolClient(reserved, this.options);
  }
}

/**
 * Client wrapper for a reserved connection from a Bun SQL pool.
 *
 * This client uses a reserved connection that's exclusive until released.
 *
 * @internal
 */
class BunPoolClient extends ConnectorClient {
  #sql: Bun.ReservedSQL;
  constructor(sql: Bun.ReservedSQL, options: ConnectorOptions) {
    super(options);
    this.#sql = sql;
  }

  async query(
    query: string,
    args?: (string | number | null)[],
  ): Promise<unknown> {
    return this.#sql.unsafe(query, args);
  }
  async connect(): Promise<void> {}
  getRows(response: unknown): RawRow[] {
    return response as RawRow[];
  }
  async close(): Promise<void> {
    this.#sql.release();
  }
}
