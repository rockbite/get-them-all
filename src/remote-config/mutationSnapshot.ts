import type { RemoteConfigDocument } from '../lte/contract/remoteConfig';
import { mutationKey, readMutationSelection } from '../game-data/balance/contracts';
import { balanceBaseHash, materializeArtifact } from '../game-data/balance/patch';

/** Incompatible cached build snapshots are never reused as treatment assignments. Invalid fresh data is an error. */
export async function verifyMutationSnapshot(document: RemoteConfigDocument, cached = false) {
  const entry = document.entries.find(e => e.key === mutationKey);
  if (!entry) return document;
  if (cached && entry.artifact && entry.artifact.baseHash !== await balanceBaseHash()) {
    console.warn('Cached mutation belongs to a previous balance build; a fresh compatible assignment is required.');
    return { entries: document.entries.filter(e => e.key !== mutationKey) };
  }
  const selection = readMutationSelection(entry.groups[0]?.value ?? entry.value);
  if (entry.groups.length && (!entry.experiment || entry.groups.length !== 1 || entry.groups[0].percent !== 100 || !entry.artifact))
    throw Error('Mutation assignment requires a server-resolved artifact.');
  if (!entry.artifact && selection.versions.length) throw Error('Missing mutation artifact.');
  if (entry.artifact) {
    if (!entry.experiment || !entry.groups.length) throw Error('Unassigned mutation artifact.');
    await materializeArtifact(entry.artifact);
    if (entry.artifact.versions.join() !== selection.versions.join()) throw Error('Mutation assignment and artifact disagree.');
  }
  return document;
}
