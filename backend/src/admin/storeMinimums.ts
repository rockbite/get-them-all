import type { ServiceContext } from '../module';
import { clientVersionPattern } from '../platform/clientVersion';
import { storeMinimums } from '../storeMinimums';
import { AdminError, type Form } from './occurrences';
import { badge, hidden, html } from './views/html';

export async function storeMinimumsForm(ctx: ServiceContext, csrf: string) {
  const current = await storeMinimums(ctx);
  return html`<section>
    <div class="panel-head"><h2>Force update</h2>
      ${current.android || current.ios ? badge('scheduled', 'Enabled') : badge('muted', 'Disabled')}
    </div>
    <form method="post" action="/admin/remote-config/store-minimums">
      ${hidden('csrf', csrf)}${hidden('revision', current.revision)}
      <p class="hint">Players below the minimum must update from the store before playing.
        Use a published version such as 0.1.21. Leave a field blank to disable it.</p>
      <div class="form-grid">
        ${(['android', 'ios'] as const).map(platform => html`
          <label>${platform === 'android' ? 'Android' : 'iOS'} minimum version
            <input name="${platform}" pattern="${clientVersionPattern.source}" placeholder="Disabled"
              value="${current[platform]}" autocomplete="off" />
          </label>`)}
      </div>
      <div class="form-actions"><button class="primary">Save minimum versions</button></div>
    </form>
  </section>`;
}

export async function saveStoreMinimums(ctx: ServiceContext, form: Form, actor: string) {
  function minimum(key: string) {
    const value = form[key]?.trim();
    if (value === undefined || (value && !clientVersionPattern.test(value)))
      throw new AdminError('Enter a version such as 0.1.21 or leave the field blank.');
    return value || null;
  }
  // Two simultaneous edits of the same revision cannot both create its successor.
  const result = await ctx.db.query(
    `INSERT INTO store_minimums (revision, android, ios, actor)
     SELECT revision + 1, $2, $3, $4 FROM store_minimums WHERE revision::text = $1
     ON CONFLICT DO NOTHING`,
    [form.revision, minimum('android'), minimum('ios'), actor],
  );
  if (!result.rowCount) throw new AdminError('Minimum versions changed. Reload before editing.', 409);
}
