import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Docker from "dockerode";
import { Client } from "pg";
import { v4 as uuid } from "uuid";
import { type DatabaseMatrixEntry, databaseMatrix } from "./db-matrix";
import { waitForPostgres } from "./docker-utils";
import { runDurcno } from "./helpers";
import type { Image } from "./images";

const TESTS_DIR = __dirname;
const REPO_HASH = crypto
  .createHash("sha1")
  .update(TESTS_DIR)
  .digest("hex")
  .slice(0, 8);
const SERVER_LABEL = "durcno.test.shared";
const ROOT_LABEL = `durcno.test.root=${REPO_HASH}`;
const SERVERS_FILE = path.join(
  os.tmpdir(),
  `durcno-test-servers-${REPO_HASH}.json`,
);

export const SHARED_USER = "testuser";
export const SHARED_PASSWORD = "testpassword";

export type SharedServerInfo = {
  port: number;
  user: string;
  password: string;
};

export interface TestDatabaseInfo {
  port: number;
  dbName: string;
  connectionString: string;
  drop(): Promise<void>;
}

type ServerMap = Record<string, SharedServerInfo>;

function readServers(): ServerMap {
  try {
    return JSON.parse(fs.readFileSync(SERVERS_FILE, "utf-8")) as ServerMap;
  } catch {
    return {};
  }
}

function writeServers(servers: ServerMap): void {
  fs.mkdirSync(path.dirname(SERVERS_FILE), { recursive: true });
  fs.writeFileSync(SERVERS_FILE, JSON.stringify(servers));
}

function quoteIdent(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function slug(value: string): string {
  return value
    .replace(/[^a-z0-9]+/gi, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

function imageSlug(image: string): string {
  return image.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
}

export function sharedServerName(image: Image): string {
  return `durcno-shared-${REPO_HASH}-${imageSlug(image)}`;
}

function postgresVersion(image: Image): string {
  return image.match(/postgres:(\d+)/)?.[1] ?? imageSlug(image);
}

export function qbTemplateName(image: Image): string {
  return `qb_template_${postgresVersion(image)}`;
}

async function adminClient(server: SharedServerInfo): Promise<Client> {
  const client = new Client({
    host: "localhost",
    port: server.port,
    user: server.user,
    password: server.password,
    database: "postgres",
  });
  client.on("error", () => {});
  await client.connect();
  return client;
}

async function createServer(image: Image): Promise<SharedServerInfo> {
  const docker = new Docker();
  const name = sharedServerName(image);

  try {
    await docker.getContainer(name).remove({ force: true });
  } catch {
    // No stale container with this name.
  }

  const container = await docker.createContainer({
    Image: image,
    Env: [
      `POSTGRES_USER=${SHARED_USER}`,
      `POSTGRES_PASSWORD=${SHARED_PASSWORD}`,
      "POSTGRES_DB=postgres",
    ],
    name,
    Labels: {
      [SERVER_LABEL]: "true",
      "durcno.test.root": REPO_HASH,
    },
    HostConfig: {
      PortBindings: {
        "5432/tcp": [{ HostPort: "0" }],
      },
      AutoRemove: true,
    },
  });

  await container.start();
  const info = await container.inspect();
  const binding = info.NetworkSettings.Ports["5432/tcp"]?.[0];
  if (!binding) {
    throw new Error(`Shared PostgreSQL server ${image} has no mapped port`);
  }
  const port = Number(binding.HostPort);
  await waitForPostgres(
    `postgres://${SHARED_USER}:${SHARED_PASSWORD}@localhost:${port}/postgres`,
  );
  return { port, user: SHARED_USER, password: SHARED_PASSWORD };
}

export async function startSharedServers(images: Image[]): Promise<ServerMap> {
  const unique = [...new Set(images)];
  const existing = readServers();
  const started = await Promise.all(
    unique
      .filter((image) => !existing[image])
      .map(async (image) => [image, await createServer(image)] as const),
  );
  const servers = { ...existing, ...Object.fromEntries(started) };
  writeServers(servers);
  return servers;
}

async function removeSharedContainers(): Promise<void> {
  const docker = new Docker();
  const containers = await docker.listContainers({
    all: true,
    filters: { label: [ROOT_LABEL] },
  });
  await Promise.all(
    containers.map(async ({ Id }) => {
      const container = docker.getContainer(Id);
      await container.stop().catch(() => {});
      await container.remove({ force: true }).catch(() => {});
    }),
  );
  fs.rmSync(SERVERS_FILE, { force: true });
}

export async function cleanupStaleSharedServers(): Promise<void> {
  await removeSharedContainers();
}

export async function stopSharedServers(): Promise<void> {
  if (!fs.existsSync(SERVERS_FILE)) return;
  await removeSharedContainers();
}

async function createDatabase(
  server: SharedServerInfo,
  dbName: string,
  template?: string,
): Promise<void> {
  const client = await adminClient(server);
  try {
    const templateClause = template ? ` TEMPLATE ${quoteIdent(template)}` : "";
    await client.query(
      `CREATE DATABASE ${quoteIdent(dbName)}${templateClause}`,
    );
  } finally {
    await client.end();
  }
}

export async function dropTestDatabase(
  server: SharedServerInfo,
  dbName: string,
): Promise<void> {
  const client = await adminClient(server);
  try {
    await client.query(
      `DROP DATABASE IF EXISTS ${quoteIdent(dbName)} WITH (FORCE)`,
    );
  } finally {
    await client.end();
  }
}

export async function createQbTemplate(
  image: Image,
  server: SharedServerInfo,
): Promise<void> {
  const template = qbTemplateName(image);
  await createDatabase(server, template);

  const migrationsDir = path.join(
    TESTS_DIR,
    "qb/migrations.test",
    `.template-${postgresVersion(image)}-${uuid()}`,
  );
  try {
    for (const command of ["generate", "migrate"]) {
      runDurcno(
        [command, "--config", path.join(TESTS_DIR, "qb/durcno.config.ts")],
        {
          ...process.env,
          DB_HOST: "localhost",
          DB_PORT: String(server.port),
          DB_USER: server.user,
          DB_PASSWORD: server.password,
          DB_NAME: template,
          MIGRATIONS_DIR: migrationsDir,
        },
      );
    }
  } finally {
    fs.rmSync(migrationsDir, { recursive: true, force: true });
  }
}

export async function createTestDatabase(
  file: string,
): Promise<TestDatabaseInfo> {
  const relative = path.isAbsolute(file)
    ? path.relative(TESTS_DIR, file)
    : file;
  const key = relative.split(path.sep).join("/");
  const entry: DatabaseMatrixEntry | undefined = databaseMatrix[key];
  if (!entry) {
    throw new Error(`No database matrix entry for ${key}`);
  }

  const server = readServers()[entry.image];
  if (!server) {
    throw new Error(
      `Shared PostgreSQL server ${entry.image} is not running for ${key}`,
    );
  }

  const dbName = `test_${slug(key)}_${uuid().replace(/-/g, "").slice(0, 10)}`;
  const template =
    entry.template === "qb" ? qbTemplateName(entry.image) : undefined;
  await createDatabase(server, dbName, template);

  return {
    port: server.port,
    dbName,
    connectionString: `postgres://${server.user}:${server.password}@localhost:${server.port}/${dbName}`,
    drop: () => dropTestDatabase(server, dbName),
  };
}
