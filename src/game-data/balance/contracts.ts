import type { CampaignMutationUpgrade } from './campaignUpgrades';
import type { CampaignLevelBalance } from './campaignLevels';

export const mutationKey = 'balance_mutations';
export const mutationProtocol = 1;
export const maxMutationSources = 8;
export const maxReplacements = 4096;
export const maxArtifactBytes = 512 * 1024;
export type Scalar = string | number | boolean | null;
export type BalanceValue = Scalar | CampaignMutationUpgrade[] | CampaignLevelBalance[];
export interface Replacement { path: (string | number)[]; before: BalanceValue; after: BalanceValue }
export interface MutationMetadata { apiVersion: 1; key: string; name: string; description: string }
export interface BalanceArtifact {
  protocol: 1;
  baseHash: string;
  hash: string;
  versions: string[];
  changes: Replacement[];
}
export interface MutationSelection { versions: string[] }
export function readMutationSelection(value: unknown): MutationSelection {
  const v = value as MutationSelection | null;
  if (!v || Object.keys(v).length !== 1 || !Array.isArray(v.versions) || v.versions.length > maxMutationSources ||
    v.versions.some(id => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) || new Set(v.versions).size !== v.versions.length)
    throw Error('Balance mutations require an ordered list of up to eight unique published version hashes.');
  return { versions: [...v.versions] };
}
