import type { Experiment } from '../../experiments/model';
import { hidden, html } from './html';

const base = (e: Experiment) => '/admin/experiments/' + e.id;
const tokens = (e: Experiment, csrf: string) => html`${hidden('csrf', csrf)}${hidden('revision', e.revision)}`;
const post = (e: Experiment, csrf: string, action: string, label: string, style = '') =>
  html`<form method="post" action="${base(e)}/${action}">${tokens(e, csrf)}<button class="${style}">${label}</button></form>`;

function lifecycle(e: Experiment, csrf: string) {
  if (e.stopped_at) return '';
  if (!e.started_at) return post(e, csrf, 'start', 'Start experiment', 'primary');
  return html`${e.paused_at ? post(e, csrf, 'resume', 'Resume enrollment', 'primary') : post(e, csrf, 'pause', 'Pause enrollment')}
    <a class="btn danger" href="${base(e)}/stop">End experiment</a>`;
}

export function experimentActions(e: Experiment, csrf: string) {
  return html`<div class="actions"><a class="btn" href="${base(e)}/edit">${e.started_at ? 'Rename' : 'Edit draft'}</a>
    ${lifecycle(e, csrf)}</div>`;
}

export function experimentRowMenu(e: Experiment, csrf: string) {
  return html`<details class="experiment-menu" name="experiment-actions">
    <summary class="btn small" aria-label="Actions for ${e.name}">•••</summary>
    <div class="experiment-menu-items">
      <a class="btn" href="${base(e)}/edit">${e.started_at ? 'Rename' : 'Edit draft'}</a>
      ${post(e, csrf, 'duplicate', 'Duplicate')}${lifecycle(e, csrf)}
      <a class="btn danger" href="${base(e)}/delete">Delete…</a>
    </div></details>`;
}

export function renameForm(e: Experiment, csrf: string) {
  return html`<section><form method="post" action="${base(e)}/rename">${tokens(e, csrf)}
    <label>Experiment name<input required maxlength="100" name="name" value="${e.name}"></label>
    <div class="form-actions"><a class="btn" href="${base(e)}">Cancel</a><button class="primary">Save name</button></div>
  </form></section>`;
}

const noteField = (value: string) => html`<label>Learning note (optional)
  <textarea name="note" rows="4" maxlength="12000" placeholder="What did you learn from this experiment?">${value}</textarea></label>`;

export function learningNote(e: Experiment, csrf: string, returnTo = 'overview') {
  if (e.id < 1 || !e.stopped_at) return '';
  return html`<section id="learning"><h2>Experiment learning</h2>
    <form method="post" action="${base(e)}/note">${tokens(e, csrf)}${hidden('returnTo', returnTo)}
      ${noteField(e.learning_note)}<div class="form-actions"><button>Save note</button></div>
    </form></section>`;
}

export function confirmAction(e: Experiment, csrf: string, action: 'delete' | 'stop') {
  const deleting = action === 'delete';
  return html`<section><form method="post" action="${base(e)}/${action}">${tokens(e, csrf)}
    <p>${deleting
      ? 'Permanently delete this experiment, its participant list, results, and learning note?'
      : 'End enrollment and restore the default config on each participant’s next fetch? You can edit your learning note later.'}</p>
    ${deleting ? hidden('confirm', 'delete') : noteField(e.learning_note)}
    <div class="form-actions"><a class="btn" href="${deleting ? '/admin/experiments' : base(e)}">Cancel</a>
      <button class="danger-solid">${deleting ? 'Delete experiment' : 'End experiment'}</button></div>
  </form></section>`;
}
