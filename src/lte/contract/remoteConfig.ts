import { difficultyKey, isDifficultyVariant } from './difficultyVariant';
import { premiumStarterPackKey, premiumStarterPackSchema } from './premiumStarterPack';
import { mutationKey, readMutationSelection, type BalanceArtifact } from '../../game-data/balance/contracts';

export const REMOTE_CONFIG_MAX_ENTRIES = 200;
export const REMOTE_CONFIG_MAX_GROUPS = 8;
export const REMOTE_CONFIG_KEY = /^[a-z][a-z0-9_]{1,62}$/;
export const REMOTE_CONFIG_GROUP = /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/;

export type RemoteConfigKind = 'flag' | 'number' | 'object' | 'string';
export type RemoteConfigValue = boolean | number | string | Record<string, unknown>;

export interface RemoteConfigGroup {
  name: string;
  /** Share of all players: above 0, at most 100, at most two decimals. */
  percent: number;
  value: RemoteConfigValue;
}

export interface RemoteConfigEntry {
  key: string;
  kind: RemoteConfigKind;
  /** What every player outside the groups gets. */
  value: RemoteConfigValue;
  /** A test. The listed order decides which slice of players each group takes. */
  groups: RemoteConfigGroup[];
  /** Unique experiment generation. Zero until the first test. */
  test: number;
  /** Server-resolved multi-key experiment, when present. */
  experiment?: number;
  /** Only server-resolved mutation groups carry a compiled, immutable data artifact. */
  artifact?: BalanceArtifact;
}

/** GET `/remote-config`. */
export interface RemoteConfigDocument {
  entries: RemoteConfigEntry[];
}

/** One named group a player is in. Players on the base value of a key are in no group. */
export interface RemoteConfigMembership {
  key: string;
  test: number;
  group: string;
}

const BUCKETS = 10_000;
const points = (percent: number) => Math.round(percent * 100);

/** The player's place among 10,000 slots for this key and test. The same player always gets the same slot. */
export function remoteConfigBucket(key: string, test: number, playerId: string): number {
  return murmur3(new TextEncoder().encode(`${key}:${test}:${playerId}`)) % BUCKETS;
}

/** The value this player gets, and the group it came from (null: the base value). */
export function assignRemoteConfig(
  entry: RemoteConfigEntry,
  playerId: string,
): { value: RemoteConfigValue; group: string | null } {
  if (entry.groups.length) {
    const bucket = remoteConfigBucket(entry.key, entry.test, playerId);
    let end = 0;
    for (const group of entry.groups) {
      end += points(group.percent);
      if (bucket < end) return { value: group.value, group: group.name };
    }
  }
  return { value: entry.value, group: null };
}

/** Why an entry cannot be saved or used, or null when it is sound. The server and the game share this check. */
export function remoteConfigProblem(entry: RemoteConfigEntry): string | null {
  if (!REMOTE_CONFIG_KEY.test(entry.key))
    return 'A name is lowercase letters, digits and underscores, starts with a letter and has 2 to 63 characters.';
  if (entry.kind !== 'flag' && entry.kind !== 'number' && entry.kind !== 'object' && entry.kind !== 'string') return 'Unknown config type.';
  if (entry.key === mutationKey) {
    try {
      if (entry.kind !== 'object') throw Error('Balance mutations must be an object.');
      readMutationSelection(entry.value);
      for (const group of entry.groups ?? []) readMutationSelection(group.value);
    } catch (error) { return error instanceof Error ? error.message : 'Invalid mutation selection.'; }
  }
  const fits = (value: unknown) =>
    entry.kind === 'string' ? typeof value === 'string' :
    entry.kind === 'object' ? value !== null && typeof value === 'object' && !Array.isArray(value) :
    entry.kind === 'flag' ? typeof value === 'boolean' : typeof value === 'number' && Number.isFinite(value);
  const wanted = entry.kind === 'string' ? 'text' : entry.kind === 'object' ? 'a JSON object' : entry.kind === 'flag' ? 'on or off' : 'a number';
  if (entry.key === difficultyKey && (entry.kind !== 'object' || !isDifficultyVariant(entry.value) ||
      (Array.isArray(entry.groups) && entry.groups.some((group) => !isDifficultyVariant(group?.value))))) {
    return 'Difficulty needs a positive priceMultiplier and a boolean smoothEarlyRanks in every value.';
  }
  if (entry.key === premiumStarterPackKey && (entry.kind !== 'object' || !premiumStarterPackSchema.safeParse(entry.value).success ||
      (Array.isArray(entry.groups) && entry.groups.some((group) => !premiumStarterPackSchema.safeParse(group?.value).success)))) {
    return 'Premium starter pack needs a boolean enabled and a list of valid uppercase country codes in every value.';
  }
  if (!fits(entry.value)) return `The value must be ${wanted}.`;
  if (!Number.isInteger(entry.test) || entry.test < 0) return 'The test number is invalid.';
  if (!Array.isArray(entry.groups)) return 'Groups must be a list.';
  if (entry.groups.length > REMOTE_CONFIG_MAX_GROUPS)
    return `A value has at most ${REMOTE_CONFIG_MAX_GROUPS} groups.`;
  if (entry.groups.length && entry.test < 1) return 'Groups need a test number.';
  const names = new Set<string>();
  let total = 0;
  for (const group of entry.groups) {
    if (typeof group?.name !== 'string' || !REMOTE_CONFIG_GROUP.test(group.name))
      return 'A group name is 1 to 24 letters, digits, dashes or underscores.';
    if (names.has(group.name)) return `Two groups are named "${group.name}".`;
    names.add(group.name);
    if (!fits(group.value)) return `The value of group "${group.name}" must be ${wanted}.`;
    const share = group.percent;
    if (
      typeof share !== 'number' ||
      !(share > 0 && share <= 100) ||
      Math.abs(share * 100 - points(share)) > 1e-6
    )
      return `The share of group "${group.name}" must be above 0, at most 100, with at most two decimals.`;
    total += points(share);
  }
  if (total > BUCKETS) return 'The group shares add up to more than 100%.';
  return null;
}

/** Strict reader of the public document: the game refuses a document it does not fully understand. */
export function parseRemoteConfigDocument(value: unknown): RemoteConfigDocument {
  const raw = (value as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(raw) || raw.length > REMOTE_CONFIG_MAX_ENTRIES)
    throw new Error('Remote config: entries are missing or too many.');
  const keys = new Set<string>();
  const entries: RemoteConfigEntry[] = [];
  for (const item of raw) {
    const source = (item ?? {}) as Record<string, unknown>;
    const groups: unknown = source.groups;
    const entry = {
      key: source.key,
      kind: source.kind,
      value: source.value,
      test: source.test,
      ...(source.key === mutationKey && source.artifact ? { artifact: source.artifact } : {}),
      ...(source.experiment && source.experiment === source.test ? { experiment: source.test } : {}),
      groups: Array.isArray(groups)
        ? groups.map((group: Record<string, unknown> | null) => ({
            name: group?.name,
            percent: group?.percent,
            value: group?.value,
          }))
        : groups,
    } as RemoteConfigEntry;
    if (typeof entry.key !== 'string') throw new Error('Remote config: an entry has no name.');
    const problem = remoteConfigProblem(entry);
    if (problem && (entry.key === difficultyKey || entry.key === premiumStarterPackKey)) continue;
    if (problem) throw new Error(`Remote config "${entry.key}": ${problem}`);
    if (keys.has(entry.key)) throw new Error(`Remote config "${entry.key}" is listed twice.`);
    keys.add(entry.key);
    entries.push(entry);
  }
  return { entries };
}

/** MurmurHash3 x86_32, seed 0: a standard hash, so a player's slot can be recomputed outside the game. */
function murmur3(bytes: Uint8Array): number {
  const c1 = 0xcc9e2d51;
  const c2 = 0x1b873593;
  const tail = bytes.length & ~3;
  let hash = 0;
  for (let i = 0; i < tail; i += 4) {
    let block = bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24);
    block = Math.imul(block, c1);
    block = (block << 15) | (block >>> 17);
    hash ^= Math.imul(block, c2);
    hash = (hash << 13) | (hash >>> 19);
    hash = (Math.imul(hash, 5) + 0xe6546b64) | 0;
  }
  let rest = 0;
  const left = bytes.length & 3;
  if (left > 2) rest ^= bytes[tail + 2] << 16;
  if (left > 1) rest ^= bytes[tail + 1] << 8;
  if (left > 0) {
    rest ^= bytes[tail];
    rest = Math.imul(rest, c1);
    rest = (rest << 15) | (rest >>> 17);
    hash ^= Math.imul(rest, c2);
  }
  hash ^= bytes.length;
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}
