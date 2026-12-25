import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { bundledBalance, type BalanceData } from '../../../src/game-data/balance/source';
import { balanceBaseHash, diffBalance, makeArtifact, materializeArtifact } from '../../../src/game-data/balance/patch';
import { canonical, sha256 } from '../../../src/game-data/balance/canonical';
import { type MutationMetadata, maxMutationSources } from '../../../src/game-data/balance/contracts';
import { normalizeMutationSource } from './source.mjs';

interface Result { metadata: (MutationMetadata & { sourceHash: string })[]; intermediate: BalanceData[] }
let helper: Promise<string> | undefined;
function amountHelper() {
  return helper ??= build({ entryPoints: [fileURLToPath(new URL('../../../src/game-data/balance/amount.ts', import.meta.url))],
    bundle: true, write: false, format: 'iife', globalName: 'MutationAmounts', platform: 'neutral', target: 'es2022', minify: true,
  }).then(result => result.outputFiles![0].text);
}
let active = 0;
async function run(sources: string[], baseHash: string): Promise<Result> {
  const amount = await amountHelper();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.mjs', import.meta.url), { env: {}, execArgv: [],
      workerData: { sources, base: bundledBalance, baseRevisionHash: baseHash, amountHelper: amount },
      resourceLimits: { maxOldGenerationSizeMb: 192, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 } });
    let done = false;
    const timer = setTimeout(() => finish(Error('Mutation compilation exceeded its deadline.')), 10000);
    function finish(error?: Error, result?: Result) {
      if (done) return;
      done = true; clearTimeout(timer); void worker.terminate();
      if (error) reject(error); else resolve(result!);
    }
    worker.on('message', message => {
      if (message.ready) return;
      if (message.ok) finish(undefined, message.result);
      else finish(Error(message.error || 'Mutation compiler failed.'));
    });
    worker.on('error', finish);
    worker.on('exit', code => { if (!done) finish(Error('Mutation compiler exited: ' + code)); });
  });
}

/** Two fresh sandboxes and validation of every intermediate result, not just the final diff. */
export async function compileMutations(input: string[]) {
  if (!input.length || input.length > maxMutationSources) throw Error('Choose one to eight mutation scripts.');
  if (active >= 2) throw Error('Mutation compiler is busy. Retry shortly.');
  active++;
  try {
    const sources = input.map(normalizeMutationSource);
    if (new Set(sources.map(s => s.sourceHash)).size !== sources.length) throw Error('Duplicate mutation source.');
    const baseHash = await balanceBaseHash();
    const first = await run(sources.map(s => s.source), baseHash);
    const second = await run(sources.map(s => s.source), baseHash);
    if (canonical(first) !== canonical(second)) throw Error('Mutation must be deterministic across fresh sandboxes.');
    if (first.intermediate.length !== sources.length || first.metadata.length !== sources.length) throw Error('Incomplete compiler output.');
    let previous = bundledBalance;
    for (const next of first.intermediate) {
      if (!diffBalance(previous, next).length) throw Error('Each mutation must make an effective change.');
      diffBalance(bundledBalance, next);
      previous = next;
    }
    const versions = await Promise.all(sources.map(s => sha256({ baseHash, sourceHash: s.sourceHash, compiler: 1 })));
    const artifact = await makeArtifact(diffBalance(bundledBalance, previous), versions);
    if (!artifact.changes.length) throw Error('The mutation sequence has no final effect.');
    await materializeArtifact(artifact);
    return { artifact, sources, metadata: first.metadata, versions };
  } finally { active--; }
}
