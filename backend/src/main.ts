import { maintainDeletionRollout } from './players/deletionRollout';
import { sweepBans } from './players/bans';
import { purgeExpired } from './players/data/actions';
import { sendDueSwordPushes } from './notifications/swordPush';
import { createContext } from './context';
import { readConfig } from './config';
import { buildApp } from './app';
import { sendDueReminders } from './notifications/reminders';
import { materializeWeekly } from './admin/weekly';
import { materializeRotations } from './admin/rotations';
import { sweep } from './calendar/sweep';
import { maintainWeeklyLeagues } from './players/weeklyLeagueMaintenance';
import { maintainWeeklyRankIndexes } from './players/weeklyRankIndex';
import { maintainNicknameRollout } from './players/nicknameRollout';
const ctx = await createContext(readConfig(process.env)),
  app = buildApp(ctx);
let timer: ReturnType<typeof setTimeout> | undefined,
  stopping = false;
let pending: Promise<void> = Promise.resolve();
async function tick() {
  const started = ctx.metrics ? performance.now() : 0;
  try {
    await sweep(ctx, ctx.calendar);
    await materializeWeekly(ctx);
    await materializeRotations(ctx);
    ctx.metrics?.job('calendar_sweep', 'success', started);
  } catch (err) {
    ctx.metrics?.job('calendar_sweep', 'failure', started);
    ctx.log.error({ err }, 'Calendar sweep failed');
  }
  try {
    await purgeExpired(ctx.db, ctx.clock.now());
  } catch (err) {
    ctx.log.error({ err }, 'Player backup cleanup failed');
  }
  if (!stopping)
    timer = setTimeout(() => {
      pending = tick();
    }, ctx.config.sweepMs);
}
function startLeagueWorker(name: string, run: () => Promise<unknown>) {
  let work: Promise<void> | undefined;
  const tick = () => {
    if (!work && !stopping) work = run().then(() => {}).catch(err => ctx.log.error({ err }, name)).finally(() => { work = undefined; });
  };
  const interval = setInterval(tick, 1000);
  tick();
  return () => { clearInterval(interval); return work; };
}
const stopSnapshots = startLeagueWorker('League snapshot maintenance failed', () => maintainWeeklyLeagues(ctx));
const stopIndexes = startLeagueWorker('League index maintenance failed', () => maintainWeeklyRankIndexes(ctx));
let delivery: Promise<void> | undefined;
const reminderTimer = setInterval(() => {
  if (delivery || stopping) return;
  const started = ctx.metrics ? performance.now() : 0;
  delivery = Promise.all([sendDueReminders(ctx),sendDueSwordPushes(ctx)])
    .then(() => { ctx.metrics?.job('reminder_sweep', 'success', started); })
    .catch(err => {
      ctx.metrics?.job('reminder_sweep', 'failure', started);
      ctx.log.error({ err }, 'Reminder sweep failed');
    })
    .finally(() => { delivery = undefined; });
}, ctx.config.sweepMs);
try {
  await app.ready();
  await tick();
  await app.listen({ port: ctx.config.port, host: ctx.config.host });
  ctx.log.info({ dbPoolMax: ctx.db.options.max }, 'API listening');
} catch (error) {
  stopping = true;
  clearTimeout(timer);
  clearInterval(reminderTimer);
  await app.close();
  await Promise.all([stopSnapshots(),stopIndexes(),delivery]);
  await ctx.close();
  throw error;
}
const stopBans = startLeagueWorker('Ban maintenance failed', () => sweepBans(ctx));
const rollout = new AbortController();
const lookup = maintainNicknameRollout(ctx, rollout.signal);
const deletions = maintainDeletionRollout(ctx, rollout.signal);
async function stop() {
  if (stopping) return;
  stopping = true;
  rollout.abort();
  clearTimeout(timer);
  clearInterval(reminderTimer);
  await app.close();
  await Promise.all([lookup, deletions, pending, delivery, stopBans(), stopSnapshots(), stopIndexes()]);
  await ctx.close();
}
process.once('SIGTERM', () => void stop());
process.once('SIGINT', () => void stop());
