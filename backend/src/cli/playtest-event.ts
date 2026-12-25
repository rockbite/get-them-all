import { currentMonsterPin } from '../../../src/lte/content/currentMonsterSkin';
import { exclusiveRotation } from '../../../src/lte/content/exclusiveRotation';
import { setTimeout as delay } from 'node:timers/promises';
import { createDraft, mutateOccurrence, phase, type Occurrence } from '../admin/occurrences';
import { readConfig } from '../config';
import { createContext } from '../context';

const [action = 'start', argument, ...extra] = process.argv.slice(2);
const minutes = Number(argument ?? 3 * 24 * 60);
const requestedEvent = process.env.LTE_PLAYTEST_EVENT;
const exclusive = exclusiveRotation.find(entry => entry.skin === requestedEvent);
if (requestedEvent && !exclusive) throw Error('Unknown local event. Choose ' + exclusiveRotation.map(e => e.skin).join(', '));
if (extra.length || !['start', 'status', 'end'].includes(action)
    || (action === 'start' && (!Number.isInteger(minutes) || minutes < 1 || minutes > 43200))
    || (action !== 'start' && argument !== undefined)) {
  throw Error('Usage: npm run lte:event -- start [minutes] | end | status');
}
const config = readConfig(process.env);
if (config.env !== 'local' || new URL(config.databaseUrl).hostname !== '127.0.0.1') {
  throw Error('Playtest commands require the local PostgreSQL database.');
}
const ctx = await createContext(config);
try {
  // Serialize two terminals starting or ending the local playtest together.
  const connection = await ctx.db.connect();
  try {
    await connection.query("SELECT pg_advisory_lock(hashtext('lte-playtest-cli'))");
    const current = (await connection.query<Occurrence>(
      "SELECT * FROM occurrences WHERE state IN ('scheduled','active') AND ends_at > $1 ORDER BY starts_at LIMIT 1",
      [ctx.clock.now()]
    )).rows[0];
    if (action === 'end') {
      if (current && phase(current, ctx.clock.now()) === 'active') {
        await mutateOccurrence(ctx, current.id, 'stop', { revision: String(current.revision), confirm: current.id }, 'playtest');
        console.log('Ended', current.id, '— the server will finalize its leaderboard and prizes.');
      } else console.log('No active local event to end.');
    } else if (current && (action === 'status' || phase(current, ctx.clock.now()) === 'active')) {
      const skin = current.skin_id + '@' + current.skin_version;
      const balance = current.balance_id + '@' + current.balance_version;
      console.log(current.id, phase(current, ctx.clock.now()), skin, balance,
        current.starts_at.toISOString(), 'to', current.ends_at.toISOString());
    } else if (action === 'status') {
      console.log('No active or upcoming local event.');
    } else {
      const starts = ctx.clock.now().getTime() + config.minLeadS * 1000 + 2000;
      const end = Math.min(starts + minutes * 60000, current?.starts_at.getTime() ?? Infinity);
      if (end - starts < config.minDurationS * 1000) {
        throw Error('The next event starts too soon to fit another local occurrence: ' + current?.starts_at.toISOString());
      }
      const endsAt = new Date(end).toISOString();
      const pins = exclusive
        ? { skin: exclusive.skin + '@' + exclusive.skinVersion, balance: exclusive.balance, rewardPack: exclusive.pack + '@' + exclusive.packVersion }
        : { skin: currentMonsterPin, balance: 'tpb-b2@2', rewardPack: 'main-managers-a@1' };
      const id = await createDraft(ctx, {
        ...pins,
        startsAt: new Date(starts).toISOString(), endsAt, note: 'Local playtest',
      }, 'playtest');
      await mutateOccurrence(ctx, id, 'schedule', { revision: '1' }, 'playtest');
      await delay(Math.max(0, starts - ctx.clock.now().getTime()));
      console.log('Local event is live:', id, pins.skin, pins.rewardPack, 'until', endsAt);
    }
  } finally {
    // Closing the connection also releases the session-level advisory lock.
    connection.release(true);
  }
} finally {
  await ctx.close();
}
