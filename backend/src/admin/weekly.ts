import type { ServiceContext } from '../module';
import {
  weeklyIntervalMs,
  calendarTransaction,
  checklist,
  insertDraft,
  publishDraft,
  type Form,
} from './occurrences';
import { badge, hidden, html, link, time } from './views/html';

export interface WeeklySeries {
  source_id: string;
  template: Form;
  next_start: Date;
  paused: boolean;
  issue: string;
  revision: number;
}
export async function materializeWeekly(ctx: ServiceContext) {
  const now = ctx.clock.now(),
    earliest = +now + ctx.config.minLeadS * 1000;
  const horizon = new Date(earliest + 2 * weeklyIntervalMs);
  const due = await ctx.db.query(
    'SELECT source_id FROM weekly_series WHERE NOT paused AND next_start <= $1 ORDER BY next_start,source_id',
    [horizon],
  );
  for (const { source_id } of due.rows) {
    await calendarTransaction(ctx, async (db) => {
      const series: WeeklySeries = (
        await db.query('SELECT * FROM weekly_series WHERE source_id=$1 FOR UPDATE', [source_id])
      ).rows[0];
      if (series.paused || series.next_start > horizon) return;
      const template = series.template;
      const duration = Date.parse(template.endsAt) - Date.parse(template.startsAt);
      let start = +series.next_start;
      // After downtime skip missed starts, keeping the original UTC weekday and time.
      start += Math.max(0, Math.ceil((earliest - start) / weeklyIntervalMs)) * weeklyIntervalMs;
      let issue = '';
      while (start <= +horizon) {
        const form = {
          ...template,
          startsAt: new Date(start).toISOString(),
          endsAt: new Date(start + duration).toISOString(),
        };
        const checks = await checklist(ctx, db, form, '', now);
        issue = checks.flatMap((check) => check.errors).join('\n');
        if (issue) break;
        const actor = 'weekly:' + source_id;
        const id = await insertDraft(ctx, db, form, actor, now);
        await publishDraft(db, id, actor, now, source_id);
        start += weeklyIntervalMs;
      }
      await db.query(
        'UPDATE weekly_series SET next_start=$2,paused=$3,issue=$4,revision=revision+1 WHERE source_id=$1',
        [source_id, new Date(start), Boolean(issue), issue],
      );
    });
  }
}
export function weeklyPanel(series: WeeklySeries[], csrf: string) {
  if (!series.length) return '';
  return html`<section>
    <h2>Weekly schedules <span class="count">${series.length}</span></h2>
    <p class="hint">
      Runs are scheduled two weeks ahead at the same UTC time. Pausing keeps scheduled runs on the calendar.
    </p>
    <table>
      <thead><tr><th>Source</th><th>Status</th><th>Next slot</th><th>Issue</th><th></th></tr></thead>
      <tbody>
        ${series.map(
          (s) =>
            html`<tr>
              <td>${link({ id: s.source_id })}</td>
              <td>${s.paused ? badge('warn', 'Paused') : badge('live', 'Repeating weekly')}</td>
              <td>${time(s.next_start)}</td>
              <td>${s.issue ? html`<small class="issue">${s.issue}</small>` : html`<small>None</small>`}</td>
              <td class="num">
                <form method="post" action="/admin/weekly/${s.source_id}">
                  ${hidden('csrf', csrf)}${hidden('revision', s.revision)}
                  <button class="small" name="action" value="${s.paused ? 'resume' : 'pause'}">
                    ${s.paused ? 'Resume' : 'Pause'}
                  </button>
                </form>
              </td>
            </tr>`,
        )}
      </tbody>
    </table>
  </section>`;
}
