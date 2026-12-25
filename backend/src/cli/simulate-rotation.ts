/** Staging/local-only date simulation proving the 9-event rotation restarts indefinitely. */
import { randomUUID } from 'node:crypto';
import { createHarness } from '../../test/harness';
import { createDraft, mutateOccurrence } from '../admin/occurrences';
import { createRotation, entriesFromOccurrences, materializeRotations } from '../admin/rotations';
import { sweep } from '../calendar/sweep';
import { parseCalendar } from '../../../src/lte/contract/calendar';

function assertStagingOnly() {
  if (process.env.LTE_ENV === 'production') {
    throw Error('Refusing to run date simulation when LTE_ENV=production.');
  }
  for (const key of ['RAILWAY_ENVIRONMENT', 'RAILWAY_PROJECT_ID', 'RAILWAY_SERVICE_ID', 'RAILWAY_PUBLIC_DOMAIN']) {
    if (process.env[key]) {
      throw Error(`Refusing to run date simulation inside Railway (${key} is set).`);
    }
  }
}

const nineEventLineup = [
  { label: 'Flash Freeze', skin: 'flash-freeze@2', balance: 'tpb-b2@2', rewardPack: 'flash-freeze-managers@2' },
  { label: 'Monster Evacuation', skin: 'godzilla-evacuation@23', balance: 'tpb-genericparty@1', rewardPack: 'main-managers-a@3' },
  { label: 'Zombie Outbreak', skin: 'zombie-outbreak@2', balance: 'tpb-mini-leftbehind@1', rewardPack: 'zombie-outbreak-managers@3' },
  { label: 'The Great Flood', skin: 'the-great-flood@2', balance: 'tpb-wobble@1', rewardPack: 'the-great-flood-managers@3' },
  { label: 'Dinosaur Breakout', skin: 'dinosaur-breakout@2', balance: 'tpb-double-trouble@1', rewardPack: 'dinosaur-breakout-managers@3' },
  { label: 'Alien Pickup', skin: 'alien-pickup@2', balance: 'tpb-genericparty@1', rewardPack: 'alien-pickup-managers@2' },
  { label: 'Volcano Evacuation', skin: 'volcano-evacuation@2', balance: 'tpb-mini-firesale@1', rewardPack: 'volcano-evacuation-managers@3' },
  { label: 'Pandemic Evacuation', skin: 'pandemic-evacuation@2', balance: 'tpb-b1@2', rewardPack: 'pandemic-evacuation-managers@3' },
  { label: 'Robot Uprising', skin: 'robot-uprising@2', balance: 'tpb-ladder@1', rewardPack: 'robot-uprising-managers@3' },
] as const;

assertStagingOnly();

const h = await createHarness();
try {
  const baseStart = Date.parse('2026-11-29T18:55:00.000Z');
  const threeDays = 72 * 3600 * 1000;
  h.clock.set(new Date('2026-11-28T00:00:00.000Z'));

  for (const [i, item] of nineEventLineup.entries()) {
    const id = await createDraft(
      h.ctx,
      {
        skin: item.skin,
        balance: item.balance,
        rewardPack: item.rewardPack,
        startsAt: new Date(baseStart + i * threeDays).toISOString(),
        endsAt: new Date(baseStart + (i + 1) * threeDays).toISOString(),
      },
      'sim',
    );
    await mutateOccurrence(h.ctx, id, 'schedule', { revision: '1' }, 'sim');
  }

  const seeded = await entriesFromOccurrences(h.ctx.db);
  const rotId = await createRotation(h.ctx, {
    name: 'Staging 9-event rotation',
    nextStart: seeded.nextStart!.toISOString(),
    nextIndex: 0,
    entries: seeded.entries,
  });

  const headers = {
    'x-game-client-id': h.ctx.config.gameClientId,
    'x-client-version': '1.0.0',
    'x-client-platform': 'web',
  };
  const guest = (
    await h.app.inject({ method: 'POST', url: '/v1/players', headers, payload: { installationId: randomUUID() } })
  ).json();
  const auth = { ...headers, authorization: 'Bearer ' + guest.playerId + '.' + guest.secret };

  console.log(`Created ${rotId} from ${seeded.entries.length} occurrences (next_start=${seeded.nextStart!.toISOString()}).\n`);
  console.log('Cycle | Step | Active event          | Starts (UTC)             | Next event');
  console.log('------+------+-----------------------+--------------------------+----------------------');

  const totalSlots = nineEventLineup.length * 2 + 1; // Initial 9 + full Cycle 2 + start of Cycle 3
  for (let slot = 0; slot < totalSlots; slot++) {
    const t = new Date(baseStart + slot * threeDays + 60_000);
    h.clock.set(t);
    await sweep(h.ctx, h.ctx.calendar);
    await materializeRotations(h.ctx);
    const cal = parseCalendar((await h.app.inject({ url: '/v1/calendar', headers: auth })).json());
    const cycle = Math.floor(slot / nineEventLineup.length) + 1;
    const step = (slot % nineEventLineup.length) + 1;
    const expected = nineEventLineup[slot % nineEventLineup.length]!;
    const activeSkin = cal.active?.occurrence.skin.id ?? 'NONE';
    const nextSkin = cal.next?.occurrence.skin.id ?? 'NONE';
    if (activeSkin !== expected.skin.split('@')[0]) {
      throw Error(`Expected ${expected.skin.split('@')[0]} at slot ${slot}, got ${activeSkin}`);
    }
    console.log(
      `${String(cycle).padStart(5)} | ${String(step).padStart(4)} | ${activeSkin.padEnd(21)} | ${cal.active!.occurrence.startsAt} | ${nextSkin}`,
    );
  }
  console.log('\nVerified: rotation restarted automatically on flash-freeze after robot-uprising across multiple cycles.');
} finally {
  await h.close();
}
