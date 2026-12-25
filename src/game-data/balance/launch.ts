import { materializeArtifact } from './patch';
import { activateBalance } from './runtime';
import { bundledBalance } from './source';

/** Validate before any session/save change. Activation itself is synchronous and atomic. */
export async function prepareBalanceLaunch(raw: unknown) {
  const prepared = raw ? await materializeArtifact(raw) : undefined;
  return () => activateBalance(prepared?.data ?? bundledBalance, prepared?.artifact);
}
