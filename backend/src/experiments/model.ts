import {
  REMOTE_CONFIG_GROUP,
  REMOTE_CONFIG_MAX_GROUPS,
  remoteConfigBucket,
  remoteConfigProblem,
  type RemoteConfigValue,
} from '../../../src/lte/contract/remoteConfig';
import { meetsMinimumVersion } from '../platform/clientVersion';
import { AdminError } from '../admin/occurrences';
import { documentedValueProblem, type ConfigRow } from '../admin/remoteConfig';
import { mutationKey } from '../../../src/game-data/balance/contracts';

export type Values = Record<string, RemoteConfigValue>;
export type Group = { name: string; percent: number; overrides: Values };
export type Experiment = {
  id: number;
  name: string;
  new_players_only: boolean;
  min_client_version: string | null;
  groups: Group[];
  baseline: Values;
  started_at: Date | null;
  paused_at: Date | null;
  stopped_at: Date | null;
  learning_note: string;
  revision: number;
};
export function keysFor(groups: Group[]) {
  return [...new Set(groups.flatMap((group) => Object.keys(group.overrides)))].sort();
}
export function validateGroups(raw: unknown, catalog: ConfigRow[]): Group[] {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > REMOTE_CONFIG_MAX_GROUPS)
    throw new AdminError('Choose between two and eight groups.');
  const names = new Set<string>();
  let points = 0;
  for (const group of raw) {
    if (typeof group?.name !== 'string' || !REMOTE_CONFIG_GROUP.test(group.name) || names.has(group.name))
      throw new AdminError('Give each group a unique name of 1–24 letters, digits, dashes or underscores.');
    names.add(group.name);
    const share = group.percent;
    if (
      typeof share !== 'number' ||
      !Number.isFinite(share) ||
      share <= 0 ||
      share > 100 ||
      Math.abs(share * 100 - Math.round(share * 100)) > 1e-6
    )
      throw new AdminError('Enter a positive share with up to two decimal places.');
    points += Math.round(share * 100);
    if (!group.overrides || typeof group.overrides !== 'object' || Array.isArray(group.overrides))
      throw new AdminError('Each group needs a set of config changes.');
    for (const [key, value] of Object.entries(group.overrides)) {
      const row = catalog.find((entry) => entry.key === key);
      if (!row) throw new AdminError('Unknown config key: ' + key);
      const problem =
        remoteConfigProblem({ ...row, groups: [], value: value as RemoteConfigValue }) ??
        documentedValueProblem(row, value);
      if (problem) throw new AdminError(key + ' · ' + problem);
    }
  }
  if (points > 10000) throw new AdminError('Group shares exceed 100%.');
  if (!keysFor(raw).length) throw new AdminError('Choose at least one config change across the groups.');
  if (keysFor(raw).includes(mutationKey) && keysFor(raw).some(key => key !== mutationKey))
    throw new AdminError('A mutation experiment contains only balance mutations. Run unrelated feature settings in a separate experiment.');
  return raw.map(({ name, percent, overrides }) => ({ name, percent, overrides }));
}
export type Allocation = Pick<Experiment, 'id' | 'groups' | 'started_at' | 'new_players_only' | 'min_client_version'>;
export function groupFor(experiment: Allocation, playerId: string, createdAt: Date, clientVersion: string) {
  if (!meetsMinimumVersion(clientVersion, experiment.min_client_version)) return;
  if (experiment.new_players_only && createdAt < experiment.started_at!) return;
  const bucket = remoteConfigBucket('experiment', experiment.id, playerId);
  let end = 0;
  for (const group of experiment.groups) {
    end += Math.round(group.percent * 100);
    if (bucket < end) return group;
  }
}
