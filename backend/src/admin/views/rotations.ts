import { badge, hidden, html, icon, link, page, phaseBadge, shortTime, time } from './html';
import { phase, type Occurrence } from '../occurrences';
import { pins, type Version } from './calendar';
import {
  defaultDurationSeconds,
  rotationHorizonDays,
  type EventRotation,
  type ProjectedRun,
  type RotationEntry,
} from '../rotations';

const sep = html`<span class="sep">·</span>`;

export function formatSpan(seconds: number) {
  if (seconds === 0) return 'No gap';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rem = seconds % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (rem && !days) parts.push(`${rem}s`);
  return parts.join(' ') || '0s';
}

function hoursValue(seconds: number) {
  return Number((seconds / 3600).toFixed(4));
}

function skinThumb(pin: string) {
  const [id, version] = pin.split('@');
  if (!id || !version) return '';
  return html`<img src="/admin/content/skin/${encodeURIComponent(id)}/${encodeURIComponent(version)}/assets/icon.webp" width="24" height="24" loading="lazy" alt="" />`;
}

function rotationLink(r: Pick<EventRotation, 'id' | 'name'>) {
  return html`<a href="/admin/rotations/${encodeURIComponent(r.id)}">${r.name}</a> <small class="mono">${r.id}</small>`;
}

function toggleForm(r: EventRotation, csrf: string, returnTo: string) {
  return html`<form method="post" action="/admin/rotations/${encodeURIComponent(r.id)}/toggle">
    ${hidden('csrf', csrf)}${hidden('revision', r.revision)}${hidden('returnTo', returnTo)}
    <button class="small" name="action" value="${r.paused ? 'resume' : 'pause'}">
      ${r.paused ? 'Resume' : 'Pause'}
    </button>
  </form>`;
}

export function rotationsPanel(rotations: EventRotation[], csrf: string, returnTo = '/admin') {
  if (!rotations.length) return '';
  return html`<section>
    <div class="panel-head">
      <h2>Event rotations <span class="count">${rotations.length}</span></h2>
      <a class="btn small" href="/admin/rotations/new">${icon('plus')}Create rotation</a>
    </div>
    <p class="hint">
      Rotations schedule one event at a time up to ${rotationHorizonDays} days ahead, wrapping automatically from the last event back to the first. Pausing keeps already-scheduled runs on the calendar.
    </p>
    <div class="table-wrap"><table>
      <thead><tr><th>Rotation</th><th>Status</th><th>Next event</th><th>Next start</th><th>Issue</th><th></th></tr></thead>
      <tbody>
        ${rotations.map((r) => {
          const idx = r.entries.length ? r.next_index % r.entries.length : 0;
          const next = r.entries[idx];
          return html`<tr>
            <td>${rotationLink(r)}</td>
            <td>${r.paused ? badge('warn', 'Paused') : badge('live', 'Looping')}</td>
            <td>${next ? html`${skinThumb(next.skin)} <span class="mono">${next.skin}</span> <small>(${idx + 1}/${r.entries.length})</small>` : html`<small>Empty</small>`}</td>
            <td>${time(r.next_start)}</td>
            <td>${r.issue ? html`<small class="issue">${r.issue}</small>` : html`<small>None</small>`}</td>
            <td class="num">${toggleForm(r, csrf, returnTo)}</td>
          </tr>`;
        })}
      </tbody>
    </table></div>
  </section>`;
}

function versionOptions(versions: Version[], kind: string, selected: string) {
  return versions
    .filter((v) => v.kind === kind)
    .map((v) => {
      const value = v.id + '@' + v.version;
      return html`<option value="${value}" ${selected === value ? 'selected' : ''}>${value}</option>`;
    });
}

function entryRow(versions: Version[], entry: RotationEntry, index: number, minHours: number) {
  return html`<fieldset class="rotation-entry" data-rotation-entry>
    <legend><span data-step-label>Step ${index + 1}</span></legend>
    <div class="rotation-entry-bar">
      <div class="rotation-order">
        <button type="button" class="small ghost" data-move-up aria-label="Move step up">↑ Up</button>
        <button type="button" class="small ghost" data-move-down aria-label="Move step down">↓ Down</button>
        <button type="button" class="small ghost" data-remove-entry aria-label="Remove step">${icon('x')}Remove</button>
      </div>
    </div>
    <div class="form-grid">
      ${pins.map(([key, kind]) => {
        const label = kind === 'skin' ? 'Skin' : kind === 'balance' ? 'Balance' : 'Reward pack';
        const val = key === 'skin' ? entry.skin : key === 'balance' ? entry.balance : entry.rewardPack;
        return html`<label>${label}<select required data-field="${key}">
          <option value="">Choose a version</option>
          ${versionOptions(versions, kind, val)}
        </select></label>`;
      })}
      <label>Duration (hours)<input type="number" required min="${minHours}" max="720" step="any" data-field="durationHours" value="${hoursValue(entry.durationSeconds)}" /></label>
      <label>Gap after (hours)<input type="number" required min="0" max="720" step="any" data-field="gapHours" value="${hoursValue(entry.gapSeconds)}" /></label>
      <label>Min client version<input data-field="minClientVersion" placeholder="optional, e.g. 0.1.20" value="${entry.minClientVersion}" /></label>
      <label class="wide">Note<input data-field="note" maxlength="1000" placeholder="Optional operator note" value="${entry.note}" /></label>
    </div>
  </fieldset>`;
}

function emptyEntry(): RotationEntry {
  return {
    skin: '',
    balance: '',
    rewardPack: '',
    durationSeconds: defaultDurationSeconds,
    gapSeconds: 0,
    minClientVersion: '',
    note: '',
  };
}

function rotationForm(opts: {
  action: string;
  submitLabel: string;
  csrf: string;
  versions: Version[];
  minDurationS: number;
  name: string;
  nextStart: string;
  nextIndex: number;
  entries: RotationEntry[];
  revision?: number;
  allowPausedOption?: boolean;
}) {
  const minHours = Number((opts.minDurationS / 3600).toFixed(4));
  const list = opts.entries.length ? opts.entries : [emptyEntry()];
  return html`<form data-rotation method="post" action="${opts.action}">
    ${hidden('csrf', opts.csrf)}
    ${opts.revision !== undefined ? hidden('revision', opts.revision) : ''}
    ${hidden('entries', '')}
    <p class="hint" data-zone></p>
    <div class="form-grid">
      <label>Rotation name<input name="name" required maxlength="120" placeholder="e.g. Main LTE 9-event loop" value="${opts.name}" /></label>
      <label>Next start<input type="datetime-local" required step="any" data-date="nextStart" />${hidden('nextStart', opts.nextStart)}<small data-utc></small></label>
      <label>Next step to schedule (1-based)<input type="number" name="nextIndex" required min="1" max="${list.length}" data-next-index value="${Math.min(Math.max(1, opts.nextIndex + 1), list.length)}" /></label>
    </div>
    ${opts.allowPausedOption
      ? html`<label class="option"><input type="checkbox" name="paused" value="1" /> Start paused <small>Save the rotation without scheduling occurrences until you resume it.</small></label>`
      : ''}
    <h3>Events in rotation order</h3>
    <p class="hint">Events run sequentially in this order and wrap back to Step 1 indefinitely. Gap defaults to 0 hours (back-to-back handoff).</p>
    <div data-rotation-entries>
      ${list.map((entry, idx) => entryRow(opts.versions, entry, idx, minHours))}
    </div>
    <template data-rotation-entry-template>${entryRow(opts.versions, emptyEntry(), 0, minHours)}</template>
    <div class="form-actions">
      <button type="button" data-add-entry>${icon('plus')}Add event</button>
      <button class="primary">${opts.submitLabel}</button>
    </div>
    <p role="alert" data-error></p>
  </form>`;
}

export function rotationsListPage(rotations: EventRotation[], csrf: string, now: Date) {
  return page(
    'Event rotations',
    html`${rotations.length
      ? rotationsPanel(rotations, csrf, '/admin/rotations')
      : html`<section><p class="empty">No event rotations yet. Create one from scratch or seed it from existing calendar occurrences.</p></section>`}
    <small class="server-time">Server time · ${time(now)}</small>`,
    csrf,
    {
      actions: html`<a class="btn primary" href="/admin/rotations/new">${icon('plus')}Create rotation</a>`,
    },
  );
}

export function rotationNewPage(opts: {
  versions: Version[];
  csrf: string;
  now: Date;
  minDurationS: number;
  existingOccurrences: Occurrence[];
  selectedOccurrenceIds: string[];
  initialEntries: RotationEntry[];
  initialNextStart: string;
}) {
  const selected = new Set(opts.selectedOccurrenceIds);
  const seedPanel = opts.existingOccurrences.length
    ? html`<section>
        <h2>Seed from existing occurrences</h2>
        <p class="hint">Import non-cancelled occurrences in their exact calendar order, preserving skin, balance, reward pack, duration, and gaps. Uncheck any run you want to exclude.</p>
        <form method="get" action="/admin/rotations/new">
          ${hidden('seed', 'selected')}
          <div class="table-wrap"><table>
            <thead><tr><th>Include</th><th>ID</th><th>Skin</th><th>Balance</th><th>Reward pack</th><th>Window</th><th>Duration</th></tr></thead>
            <tbody>
              ${opts.existingOccurrences.map((occ) => {
                const dur = Math.round((+occ.ends_at - +occ.starts_at) / 1000);
                return html`<tr>
                  <td><input type="checkbox" name="occ" value="${occ.id}" ${selected.has(occ.id) ? 'checked' : ''} /></td>
                  <td>${link(occ)}</td>
                  <td class="mono">${skinThumb(occ.skin_id + '@' + occ.skin_version)} ${occ.skin_id}@${occ.skin_version}</td>
                  <td class="mono">${occ.balance_id}@${occ.balance_version}</td>
                  <td class="mono">${occ.reward_pack_id}@${occ.reward_pack_version}</td>
                  <td>${shortTime(occ.starts_at)} – ${shortTime(occ.ends_at)}</td>
                  <td>${formatSpan(dur)}</td>
                </tr>`;
              })}
            </tbody>
          </table></div>
          <div class="form-actions">
            <button type="submit">Load selected occurrences</button>
          </div>
        </form>
      </section>`
    : '';

  return page(
    'Create event rotation',
    html`${seedPanel}
    <section>
      <h2>Rotation configuration</h2>
      ${rotationForm({
        action: '/admin/rotations',
        submitLabel: 'Create rotation',
        csrf: opts.csrf,
        versions: opts.versions,
        minDurationS: opts.minDurationS,
        name: opts.initialEntries.length ? `LTE ${opts.initialEntries.length}-event rotation` : '',
        nextStart: opts.initialNextStart,
        nextIndex: 0,
        entries: opts.initialEntries,
        allowPausedOption: true,
      })}
    </section>`,
    opts.csrf,
    {
      actions: html`<a class="btn ghost" href="/admin/rotations">All rotations</a>`,
    },
  );
}

export function rotationDetailPage(opts: {
  rotation: EventRotation;
  versions: Version[];
  projected: ProjectedRun[];
  occurrences: Occurrence[];
  csrf: string;
  now: Date;
  minDurationS: number;
}) {
  const { rotation: r, projected, occurrences, csrf, now } = opts;
  const activeStep = r.entries.length ? r.next_index % r.entries.length : 0;
  return page(
    r.name,
    html`${r.issue
      ? html`<div class="callout danger"><p><b>Paused automatically due to a scheduling issue:</b></p><pre>${r.issue}</pre></div>`
      : ''}
    <section>
      <div class="panel-head">
        <h2>Lineup <span class="count">${r.entries.length}</span></h2>
        ${toggleForm(r, csrf, '/admin/rotations/' + r.id)}
      </div>
      <p class="hint">Rolling ${rotationHorizonDays}-day horizon. Next unmaterialized slot starts ${time(r.next_start)} at Step ${activeStep + 1}.</p>
      <div class="table-wrap"><table>
        <thead><tr><th>#</th><th>Skin</th><th>Balance</th><th>Reward pack</th><th>Duration</th><th>Gap after</th><th>Min client</th></tr></thead>
        <tbody>
          ${r.entries.map(
            (entry, idx) => html`<tr class="${idx === activeStep ? 'rotation-next-row' : ''}">
              <td class="num">${idx + 1} ${idx === activeStep ? badge('scheduled', 'Next') : ''}</td>
              <td class="mono">${skinThumb(entry.skin)} ${entry.skin}</td>
              <td class="mono">${entry.balance}</td>
              <td class="mono">${entry.rewardPack}</td>
              <td>${formatSpan(entry.durationSeconds)}</td>
              <td>${formatSpan(entry.gapSeconds)}</td>
              <td class="mono">${entry.minClientVersion || 'Any'}</td>
            </tr>`,
          )}
        </tbody>
      </table></div>
    </section>
    <section>
      <h2>Projected next runs <span class="count">${projected.length}</span></h2>
      <p class="hint">Preview of upcoming unmaterialized slots showing the automatic restart after the final event.</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Cycle</th><th>Step</th><th>Skin</th><th>Starts</th><th>Ends</th><th>Duration</th><th>Gap after</th></tr></thead>
        <tbody>
          ${projected.map(
            (run) => html`<tr>
              <td class="num">${run.cycle}</td>
              <td class="num">${run.step + 1}/${r.entries.length}</td>
              <td class="mono">${skinThumb(run.entry.skin)} ${run.entry.skin}</td>
              <td>${time(run.startsAt)}</td>
              <td>${time(run.endsAt)}</td>
              <td>${formatSpan(run.entry.durationSeconds)}</td>
              <td>${formatSpan(run.entry.gapSeconds)}</td>
            </tr>`,
          )}
        </tbody>
      </table></div>
    </section>
    <section>
      <h2>Edit rotation</h2>
      <p class="hint">Changes apply to future unmaterialized runs. Already-scheduled occurrences keep their content pins unless cancelled on the calendar.</p>
      ${rotationForm({
        action: `/admin/rotations/${encodeURIComponent(r.id)}/save`,
        submitLabel: 'Save rotation',
        csrf,
        versions: opts.versions,
        minDurationS: opts.minDurationS,
        name: r.name,
        nextStart: r.next_start.toISOString(),
        nextIndex: activeStep,
        entries: r.entries,
        revision: r.revision,
      })}
    </section>
    <section>
      <h2>Scheduled occurrences <span class="count">${occurrences.length}</span></h2>
      ${occurrences.length
        ? html`<div class="table-wrap"><table>
            <thead><tr><th>ID</th><th>Phase</th><th>Skin</th><th>Window</th></tr></thead>
            <tbody>
              ${occurrences.map(
                (occ) => html`<tr>
                  <td>${link(occ)}</td>
                  <td>${phaseBadge(phase(occ, now))}</td>
                  <td class="mono">${skinThumb(occ.skin_id + '@' + occ.skin_version)} ${occ.skin_id}@${occ.skin_version}</td>
                  <td>${shortTime(occ.starts_at)} – ${shortTime(occ.ends_at)}</td>
                </tr>`,
              )}
            </tbody>
          </table></div>`
        : html`<p class="empty">No occurrences have been scheduled by this rotation yet.</p>`}
    </section>`,
    csrf,
    {
      meta: html`${r.paused ? badge('warn', 'Paused') : badge('live', 'Looping')}<span class="mono">${r.id}</span>${sep}Revision ${r.revision}${sep}${r.entries.length} events`,
      actions: html`<a class="btn ghost" href="/admin/rotations">All rotations</a>`,
    },
  );
}
