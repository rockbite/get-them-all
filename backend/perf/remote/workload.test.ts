import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../../src/game-data/BigNumber';
import { Workload } from './workload';
import { options } from './guard';
import type { Client } from './client';
import type { Fixture } from './fixture';

test('score replay increments the full saved milestone value', async () => {
  let submitted: unknown;
  const client = {
    request: async (...args: Parameters<Client['request']>) => {
      submitted = args[4];
    },
  };
  const fixture: Fixture = {
    runId: 'test',
    secret: '',
    players: 200,
    occurrenceId: 'occ-0001',
    threshold: '10000',
    assetPath: '',
  };
  const work = new Workload(client, fixture, options([]));
  work.scores.set(0, new BigNumber('10000'));
  await work.step(0, 0, 'scores');
  assert.deepEqual(submitted, { score: '10001' });
  assert.equal(work.scores.get(0)?.toIntegerString(), '10001');
});
