import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createEmptySnapshot, type Snapshot } from "durcno/migration";
import { getMigrationFolderNames } from "./checks";

export interface MigrationMeta {
  squashedInto?: string;
  squashedFrom?: string[];
  [key: string]: unknown;
}

export interface MigrationNode {
  name: string;
  dirPath: string;
  meta: MigrationMeta;
  /** Effective child folders pointing to this migration. */
  children: string[];
  /** Direct logical replacements from this squash's manifest, including purged ones. */
  replacements: string[];
  /** Top-level active migration that owns this node. */
  root: string;
  /** Earliest folder position across this node and its replacements. */
  position: number;
}

export interface ActiveMigration {
  name: string;
  node: MigrationNode;
  /** All migrations replaced by this active migration, excluding itself. */
  replaced: string[];
}

export interface MigrationGraph {
  nodes: Map<string, MigrationNode>;
  active: ActiveMigration[];
  /** Replacement names whose migration folders no longer exist. */
  purgedNames: Set<string>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMigrationMeta(filePath: string): MigrationMeta {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid migration metadata at ${filePath}: ${message}`);
  }
  if (!isRecord(parsed)) {
    throw new Error(
      `Invalid migration metadata at ${filePath}: expected a JSON object.`,
    );
  }
  if (
    parsed.squashedInto !== undefined &&
    (typeof parsed.squashedInto !== "string" || !parsed.squashedInto.trim())
  ) {
    throw new Error(
      `Invalid migration metadata at ${filePath}: "squashedInto" must be a non-empty string.`,
    );
  }
  if (parsed.squashedFrom !== undefined) {
    if (
      !Array.isArray(parsed.squashedFrom) ||
      parsed.squashedFrom.length === 0
    ) {
      throw new Error(
        `Invalid migration metadata at ${filePath}: "squashedFrom" must be a non-empty array.`,
      );
    }
    const seen = new Set<string>();
    for (const entry of parsed.squashedFrom) {
      if (typeof entry !== "string" || !entry.trim()) {
        throw new Error(
          `Invalid migration metadata at ${filePath}: each "squashedFrom" entry must be a non-empty migration name.`,
        );
      }
      if (seen.has(entry)) {
        throw new Error(
          `Invalid migration metadata at ${filePath}: duplicate "squashedFrom" entry "${entry}".`,
        );
      }
      seen.add(entry);
    }
  }
  return parsed as MigrationMeta;
}

export function readMigrationMeta(dirPath: string): MigrationMeta {
  const metaPath = join(dirPath, "meta.json");
  if (!existsSync(metaPath)) return {};
  return parseMigrationMeta(metaPath);
}

function serializeMetaValue(value: unknown, level: number): string {
  const indent = "  ".repeat(level);
  const childIndent = "  ".repeat(level + 1);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (value.every((item) => typeof item === "string")) {
      const inline = `[${value.map((item) => JSON.stringify(item)).join(", ")}]`;
      if (indent.length + inline.length <= 80) return inline;
      return `[\n${value
        .map((item) => `${childIndent}${JSON.stringify(item)}`)
        .join(",\n")}\n${indent}]`;
    }
    return `[\n${value
      .map((item) => `${childIndent}${serializeMetaValue(item, level + 1)}`)
      .join(",\n")}\n${indent}]`;
  }
  if (isRecord(value)) {
    const entries = Object.entries(value).filter(
      ([, entryValue]) => entryValue !== undefined,
    );
    if (entries.length === 0) return "{}";
    return `{\n${entries
      .map(
        ([key, entryValue]) =>
          `${childIndent}${JSON.stringify(key)}: ${serializeMetaValue(entryValue, level + 1)}`,
      )
      .join(",\n")}\n${indent}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function stringifyMigrationMeta(meta: MigrationMeta): string {
  return `${serializeMetaValue(meta, 0)}\n`;
}

export function writeMigrationMeta(dirPath: string, meta: MigrationMeta) {
  const metaPath = join(dirPath, "meta.json");
  const tempPath = `${metaPath}.tmp-${process.pid}`;
  writeFileSync(tempPath, stringifyMigrationMeta(meta));
  renameSync(tempPath, metaPath);
}

export function formatMigrationName(date: Date): string {
  return date.toISOString().replaceAll(":", "-");
}

export function parseMigrationName(name: string): Date {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})(\.\d{3}Z)$/.exec(
    name,
  );
  if (!match) {
    throw new Error(`Invalid migration name "${name}".`);
  }
  const date = new Date(
    `${match[1]}T${match[2]}:${match[3]}:${match[4]}${match[5]}`,
  );
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid migration name "${name}".`);
  }
  return date;
}

function nextFreeMigrationName(
  migrationsDir: string,
  startTime: number,
  taken: Set<string>,
): string {
  let time = startTime;
  while (true) {
    const name = formatMigrationName(new Date(time));
    if (!taken.has(name) && !existsSync(join(migrationsDir, name))) {
      return name;
    }
    time += 1;
  }
}

export function nextMigrationName(
  migrationsDir: string,
  existingNames?: Iterable<string>,
): string {
  const taken = new Set(
    existingNames ?? getMigrationFolderNames(migrationsDir),
  );
  return nextFreeMigrationName(migrationsDir, Date.now(), taken);
}

export function squashMigrationName(
  migrationsDir: string,
  lastSquashedMigration: string,
  existingNames?: Iterable<string>,
): string {
  const taken = new Set(
    existingNames ?? getMigrationFolderNames(migrationsDir),
  );
  const startTime = parseMigrationName(lastSquashedMigration).getTime() + 1000;
  return nextFreeMigrationName(migrationsDir, startTime, taken);
}

interface MigrationMetas {
  names: string[];
  rawMetas: Map<string, MigrationMeta>;
}

function readMigrationMetas(migrationsDir: string): MigrationMetas {
  const names = getMigrationFolderNames(migrationsDir).sort();
  const rawMetas = new Map<string, MigrationMeta>();
  for (const name of names) {
    rawMetas.set(name, readMigrationMeta(join(migrationsDir, name)));
  }
  return { names, rawMetas };
}

function createOrderIndex(
  names: string[],
  rawMetas: Map<string, MigrationMeta>,
): Map<string, number> {
  const allKnownNames = new Set<string>(names);
  for (const meta of rawMetas.values()) {
    if (meta.squashedInto) allKnownNames.add(meta.squashedInto);
    for (const replacement of meta.squashedFrom ?? []) {
      allKnownNames.add(replacement);
    }
  }
  return new Map(
    [...allKnownNames].sort().map((name, index) => [name, index] as const),
  );
}

function createNodes(
  migrationsDir: string,
  names: string[],
  rawMetas: Map<string, MigrationMeta>,
  orderIndex: Map<string, number>,
): Map<string, MigrationNode> {
  const nodes = new Map<string, MigrationNode>();
  for (const name of names) {
    const meta = rawMetas.get(name) ?? {};
    nodes.set(name, {
      name,
      dirPath: join(migrationsDir, name),
      meta,
      children: [],
      replacements: meta.squashedFrom ?? [],
      root: name,
      position: orderIndex.get(name) ?? 0,
    });
  }
  return nodes;
}

function linkChildren(
  nodes: Map<string, MigrationNode>,
  names: string[],
): void {
  for (const name of names) {
    const node = nodes.get(name);
    if (!node) continue;
    const target = node.meta.squashedInto;
    if (!target) continue;
    const targetNode = nodes.get(target);
    if (!targetNode) {
      throw new Error(
        `Migration "${name}" is marked squashed into "${target}", but that migration folder does not exist.`,
      );
    }
    targetNode.children.push(name);
  }
}

function resolveRoots(
  nodes: Map<string, MigrationNode>,
  names: string[],
  orderIndex: Map<string, number>,
): void {
  const resolveRoot = (name: string): string => {
    const seen = new Set<string>();
    let current = name;
    while (true) {
      if (seen.has(current)) {
        throw new Error(
          `Circular migration squashing detected involving "${current}".`,
        );
      }
      seen.add(current);
      const node = nodes.get(current);
      if (!node) {
        throw new Error(`Migration folder "${current}" does not exist.`);
      }
      const next = node.meta.squashedInto;
      if (!next) return current;
      if (!nodes.has(next)) {
        throw new Error(
          `Migration "${current}" is marked squashed into "${next}", but that migration folder does not exist.`,
        );
      }
      current = next;
    }
  };

  for (const name of names) {
    const node = nodes.get(name);
    if (node) node.root = resolveRoot(name);
  }

  for (const node of nodes.values()) {
    node.children.sort(
      (a, b) => (orderIndex.get(a) ?? 0) - (orderIndex.get(b) ?? 0),
    );
  }
}

function validateSquashManifests(
  nodes: Map<string, MigrationNode>,
  names: string[],
): void {
  const claimedBy = new Map<string, string>();
  for (const name of names) {
    const node = nodes.get(name);
    if (!node) continue;
    if (node.children.length > 0 && node.replacements.length === 0) {
      throw new Error(
        `Migration "${name}" is referenced by other migrations (${node.children.join(", ")}) but has no "squashedFrom" manifest.`,
      );
    }
    if (node.replacements.length === 0) continue;
    const replacements = node.replacements;
    const listed = new Set(replacements);
    for (const child of node.children) {
      if (!listed.has(child)) {
        throw new Error(
          `Migration "${child}" points to squash "${name}", but is not listed in its "squashedFrom" manifest.`,
        );
      }
    }
    for (const replacedName of replacements) {
      if (replacedName === name) {
        throw new Error(`Squash migration "${name}" cannot replace itself.`);
      }
      const existingClaim = claimedBy.get(replacedName);
      if (existingClaim) {
        throw new Error(
          `Migration "${replacedName}" is listed as replaced by both squash "${existingClaim}" and squash "${name}". Overlapping squashes must be regenerated after merging.`,
        );
      }
      claimedBy.set(replacedName, name);
      const replacedNode = nodes.get(replacedName);
      if (!replacedNode) continue;
      if (replacedNode.meta.squashedInto !== name) {
        throw new Error(
          `Squash "${name}" expects "${replacedName}" to point to it via "squashedInto", but "${replacedName}" points to ${
            replacedNode.meta.squashedInto
              ? `"${replacedNode.meta.squashedInto}"`
              : "no migration"
          }. Regenerate the squash instead of hand-merging metadata.`,
        );
      }
    }
  }
}

function computeNodePositions(
  nodes: Map<string, MigrationNode>,
  names: string[],
  orderIndex: Map<string, number>,
): void {
  const positions = new Map<string, number>();
  const computePosition = (name: string, visiting: Set<string>): number => {
    const cached = positions.get(name);
    if (cached !== undefined) return cached;
    if (visiting.has(name)) return orderIndex.get(name) ?? 0;
    visiting.add(name);
    const node = nodes.get(name);
    let position = orderIndex.get(name) ?? 0;
    if (node) {
      for (const replacement of node.replacements) {
        const childPosition = nodes.has(replacement)
          ? computePosition(replacement, visiting)
          : (orderIndex.get(replacement) ?? position);
        position = Math.min(position, childPosition);
      }
      positions.set(name, position);
      node.position = position;
    }
    visiting.delete(name);
    return position;
  };
  for (const name of names) computePosition(name, new Set());
}

function buildActiveMigrations(
  nodes: Map<string, MigrationNode>,
  names: string[],
): ActiveMigration[] {
  const groups = new Map<string, string[]>();
  for (const name of names) {
    const root = nodes.get(name)?.root ?? name;
    const group = groups.get(root);
    if (group) group.push(name);
    else groups.set(root, [name]);
  }

  const active: ActiveMigration[] = [];
  for (const rootName of groups.keys()) {
    const node = nodes.get(rootName);
    if (!node) continue;
    const replaced = new Set<string>();
    const collect = (currentName: string) => {
      const currentNode = nodes.get(currentName);
      if (!currentNode) return;
      for (const replacement of currentNode.replacements) {
        if (replaced.has(replacement)) continue;
        replaced.add(replacement);
        collect(replacement);
      }
    };
    collect(rootName);
    active.push({ name: rootName, node, replaced: [...replaced] });
  }
  active.sort((a, b) => a.node.position - b.node.position);
  return active;
}

function getLeafNames(
  nodes: Map<string, MigrationNode>,
  name: string,
  cache: Map<string, string[]>,
): string[] {
  const cached = cache.get(name);
  if (cached) return cached;
  const node = nodes.get(name);
  const leaves =
    !node || node.replacements.length === 0
      ? [name]
      : node.replacements.flatMap((replacement) =>
          getLeafNames(nodes, replacement, cache),
        );
  cache.set(name, leaves);
  return leaves;
}

function validateInterleavedMigrations(
  active: ActiveMigration[],
  nodes: Map<string, MigrationNode>,
  orderIndex: Map<string, number>,
): void {
  const leafCache = new Map<string, string[]>();
  for (const migration of active) {
    if (migration.node.replacements.length === 0) continue;
    const replacedLeafNames = migration.node.replacements.flatMap(
      (replacement) => getLeafNames(nodes, replacement, leafCache),
    );
    const replacedIndices = replacedLeafNames
      .map((name) => orderIndex.get(name))
      .filter((index): index is number => index !== undefined);
    if (replacedIndices.length === 0) continue;
    const minIndex = Math.min(...replacedIndices);
    const maxIndex = Math.max(...replacedIndices);
    for (const other of active) {
      if (other.name === migration.name) continue;
      for (const otherLeafName of getLeafNames(nodes, other.name, leafCache)) {
        const otherIndex = orderIndex.get(otherLeafName);
        if (otherIndex === undefined) continue;
        if (otherIndex > minIndex && otherIndex < maxIndex) {
          throw new Error(
            `Migration "${otherLeafName}" sorts inside the range replaced by squash "${migration.name}". Re-create the squash so it includes or excludes "${otherLeafName}" explicitly.`,
          );
        }
      }
    }
  }
}

function collectPurgedNames(nodes: Map<string, MigrationNode>): Set<string> {
  const purgedNames = new Set<string>();
  for (const node of nodes.values()) {
    for (const replacement of node.replacements) {
      if (!nodes.has(replacement)) purgedNames.add(replacement);
    }
  }
  return purgedNames;
}

export function loadMigrationGraph(migrationsDir: string): MigrationGraph {
  const { names, rawMetas } = readMigrationMetas(migrationsDir);
  const orderIndex = createOrderIndex(names, rawMetas);
  const nodes = createNodes(migrationsDir, names, rawMetas, orderIndex);
  linkChildren(nodes, names);
  resolveRoots(nodes, names, orderIndex);
  validateSquashManifests(nodes, names);
  computeNodePositions(nodes, names, orderIndex);
  const active = buildActiveMigrations(nodes, names);
  validateInterleavedMigrations(active, nodes, orderIndex);
  return {
    nodes,
    active,
    purgedNames: collectPurgedNames(nodes),
  };
}

export function createEmptyMigrationGraph(): MigrationGraph {
  return { nodes: new Map(), active: [], purgedNames: new Set() };
}

export function getKnownReplacementNames(graph: MigrationGraph): Set<string> {
  const names = new Set<string>();
  for (const node of graph.nodes.values()) {
    for (const replacement of node.replacements) {
      names.add(replacement);
    }
  }
  return names;
}

function hasAnyAppliedInSubtree(
  graph: MigrationGraph,
  name: string,
  applied: Set<string>,
): boolean {
  if (applied.has(name)) return true;
  const node = graph.nodes.get(name);
  if (!node) return false;
  for (const child of node.replacements) {
    if (hasAnyAppliedInSubtree(graph, child, applied)) return true;
  }
  return false;
}

/** Purged migrations a partially applied squash still needs before it can be adopted. */
export function getPurgedBlockers(
  graph: MigrationGraph,
  name: string,
  applied: Set<string>,
): string[] {
  if (applied.has(name) || !hasAnyAppliedInSubtree(graph, name, applied)) {
    return [];
  }
  const blockers: string[] = [];
  for (const child of graph.nodes.get(name)?.replacements ?? []) {
    if (applied.has(child)) continue;
    if (graph.nodes.has(child)) {
      blockers.push(...getPurgedBlockers(graph, child, applied));
    } else {
      blockers.push(child);
    }
  }
  return blockers;
}

export function formatPurgedBlockers(blockers: string[]): string {
  return `Purged migrations still needed by this database: ${blockers.join(", ")}. Restore their folders from version control, then run durcno migrate.`;
}

export type MigrationAction =
  { type: "apply"; name: string } | { type: "adopt"; name: string };

function planNode(
  graph: MigrationGraph,
  name: string,
  applied: Set<string>,
): MigrationAction[] {
  if (applied.has(name)) return [];
  const node = graph.nodes.get(name);
  if (!node) return [];
  if (node.replacements.length === 0) return [{ type: "apply", name }];
  if (!hasAnyAppliedInSubtree(graph, name, applied)) {
    return [{ type: "apply", name }];
  }
  const actions: MigrationAction[] = [];
  for (const child of node.replacements) {
    actions.push(...planNode(graph, child, applied));
  }
  actions.push({ type: "adopt", name });
  return actions;
}

export function planMigrations(
  graph: MigrationGraph,
  applied: Set<string>,
): MigrationAction[] {
  const blockers = graph.active.flatMap((migration) =>
    getPurgedBlockers(graph, migration.name, applied),
  );
  if (blockers.length > 0) throw new Error(formatPurgedBlockers(blockers));

  const actions: MigrationAction[] = [];
  for (const migration of graph.active) {
    actions.push(...planNode(graph, migration.name, applied));
  }
  return actions;
}

export interface OriginalsCount {
  applied: number;
  total: number;
}

/** Counts the original migrations behind a squash; an applied squash covers all of its own. */
export function countOriginals(
  graph: MigrationGraph,
  name: string,
  applied: Set<string>,
  covered = false,
): OriginalsCount {
  const isApplied = covered || applied.has(name);
  const replacements = graph.nodes.get(name)?.replacements ?? [];
  if (replacements.length === 0) {
    return { applied: isApplied ? 1 : 0, total: 1 };
  }
  const count: OriginalsCount = { applied: 0, total: 0 };
  for (const child of replacements) {
    const childCount = countOriginals(graph, child, applied, isApplied);
    count.applied += childCount.applied;
    count.total += childCount.total;
  }
  return count;
}

export type MigrationState =
  "applied" | "adoptable" | "partial" | "blocked" | "pending";

export function evaluateMigration(
  graph: MigrationGraph,
  name: string,
  applied: Set<string>,
): MigrationState {
  if (applied.has(name)) return "applied";
  const originals = countOriginals(graph, name, applied);
  if (originals.applied === 0) return "pending";
  if (getPurgedBlockers(graph, name, applied).length > 0) return "blocked";
  return originals.applied === originals.total ? "adoptable" : "partial";
}

export function getRealizedMigrationOrder(
  graph: MigrationGraph,
  applied: Set<string>,
): string[] {
  const order: string[] = [];
  const visit = (name: string) => {
    if (applied.has(name)) {
      order.push(name);
      return;
    }
    const node = graph.nodes.get(name);
    if (!node) return;
    for (const child of node.replacements) visit(child);
  };
  for (const migration of graph.active) visit(migration.name);
  return order;
}

export async function replayActiveMigrations(
  migrationsDir: string,
  graph: MigrationGraph,
): Promise<Snapshot> {
  const migrationState = createEmptySnapshot();
  for (const migration of graph.active) {
    const upPath = join(migrationsDir, migration.name, "up.ts");
    const module = await import(upPath);
    const statements = module.statements ?? [];
    for (const statement of statements) {
      statement.applyToSnapshot(migrationState);
    }
  }
  return migrationState;
}
