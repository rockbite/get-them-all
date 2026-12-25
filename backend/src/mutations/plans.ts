import type { Queryable } from '../module';
import { AdminError } from '../admin/occurrences';
import type { Group, Values } from '../experiments/model';
import { mutationKey, readMutationSelection, type BalanceArtifact } from '../../../src/game-data/balance/contracts';
import { balanceBaseHash, makeArtifact, materializeArtifact } from '../../../src/game-data/balance/patch';
import { compileMutations } from './compiler';
import { isDifficultyVariant } from '../../../src/lte/contract/difficultyVariant';

/** Existing controls over the same campaign rules cannot race mutation publication or overlap enrollment. */
export const mutationConflicts = ['difficulty_variant', 'interstitial_policy', 'balloon_reward_multiplier', 'balloon_formula', 'x2_boost_config',
  'campaign_x2_boost_rewarded_ad_duration'];
export function experimentOwnedKeys(keys: string[]) {
  return keys.includes(mutationKey) ? [...new Set([...keys, ...mutationConflicts])] : keys;
}
export async function compileGroupPlans(db: Queryable, groups: Group[], baseline: Values) {
  if (!Object.hasOwn(baseline, mutationKey)) return {};
  for (const group of groups) {
    if (mutationConflicts.some(key => Object.hasOwn(group.overrides, key)))
      throw new AdminError('Use mutations for difficulty, balloon rewards and interstitial timing in a balance experiment.');
  }
  const { rows: conflicts } = await db.query<{ key: string; value: unknown }>(
    'SELECT key,value FROM remote_config WHERE key=ANY($1)', [mutationConflicts]);
  for (const row of conflicts) {
    const neutral = row.key === 'difficulty_variant' ? isDifficultyVariant(row.value) && row.value.priceMultiplier === 1 && !row.value.smoothEarlyRanks :
      row.key === 'balloon_reward_multiplier' ? row.value === 1 : row.key === 'campaign_x2_boost_rewarded_ad_duration' ? row.value === 5 :
      row.value === '' || row.value === 'default';
    if (!neutral) throw new AdminError(`Restore ${row.key} to its game default before starting a mutation experiment.`);
  }
  const baseHash = await balanceBaseHash();
  const plans: Record<string, string> = {};
  const compiled = new Map<string, BalanceArtifact>();
  for (const group of groups) {
    const selection = readMutationSelection(group.overrides[mutationKey] ?? baseline[mutationKey]);
    const key = selection.versions.join(',');
    let artifact = compiled.get(key);
    if (!artifact) {
      if (!selection.versions.length) artifact = await makeArtifact([], []);
      else {
        const { rows } = await db.query<{ id: string; source: string; base_hash: string }>(
          'SELECT id,source,base_hash FROM balance_mutation_versions WHERE id=ANY($1)', [selection.versions]);
        const sources = selection.versions.map(id => {
          const row = rows.find(r => r.id === id);
          if (!row || row.base_hash !== baseHash) throw new AdminError('A mutation version is unpublished or belongs to another game balance build.');
          return row.source;
        });
        try { artifact = (await compileMutations(sources)).artifact; }
        catch (error) { throw new AdminError(error instanceof Error ? error.message : 'Invalid mutation sequence.'); }
        if (artifact.versions.join() !== selection.versions.join()) throw Error('Published mutation identity mismatch.');
      }
      await materializeArtifact(artifact);
      await db.query('INSERT INTO balance_mutation_artifacts(hash,base_hash,artifact) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
        [artifact.hash, baseHash, JSON.stringify(artifact)]);
      compiled.set(key, artifact);
    }
    plans[group.name] = artifact.hash;
  }
  return plans;
}
