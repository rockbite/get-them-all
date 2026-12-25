import test from 'node:test';
import assert from 'node:assert/strict';
import type { Renderer } from 'pixi.js';
import { EventPresentationContent } from '../../src/lte/EventPresentationContent';
import type { EventContentLoader } from '../../src/lte/content/EventContentLoader';
import { ContentLoadError, type ContentFailure } from '../../src/lte/content/PackageFiles';
import type { OccurrenceDescriptor } from '../../src/lte/contract/calendar';

const ref = { id: 'flash-freeze', version: 2, sha256: 'a'.repeat(64), bytes: 1 };
const occurrence: OccurrenceDescriptor = {
  id: 'occ-0019', revision: 1, startsAt: '2026-11-29T18:55:00.000Z', endsAt: '2026-12-02T18:55:00.000Z',
  skin: ref, balance: ref, rewardPack: ref, minClientVersion: null,
};

function failedIcon(reason: ContentFailure) {
  let reads = 0;
  const loader = { async loadCard() { reads++; throw new ContentLoadError(reason, reason); } };
  const cards = new EventPresentationContent(loader as unknown as EventContentLoader, { canvas: new EventTarget() } as Renderer);
  cards.remember(occurrence);
  return { cards, reads: () => reads, draw: () => cards.details(occurrence.id, Date.now(), 0) };
}

test('visible icon retries without calendar traffic, coalesces frames and backs off to 30 seconds', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const { cards, draw, reads } = failedIcon('network');
  t.after(() => cards.destroy());
  draw();
  draw();
  assert.equal(reads(), 1);
  for (const [i, delay] of [1000, 2000, 4000, 8000, 16000, 30000, 30000].entries()) {
    await Promise.resolve();
    now += delay - 1;
    draw();
    assert.equal(reads(), i + 1);
    now++;
    draw();
    assert.equal(reads(), i + 2);
  }
});

test('an incompatible icon pin waits for a new revision', async t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const { cards, draw, reads } = failedIcon('update-required');
  t.after(() => cards.destroy());
  draw();
  await Promise.resolve();
  now = 120000;
  cards.reconcile([occurrence], []);
  draw();
  assert.equal(reads(), 1);
  assert.ok(cards.needsUpdate(occurrence.id));
  cards.reconcile([{ ...occurrence, revision: 2 }], []);
  draw();
  assert.equal(reads(), 2);
});
