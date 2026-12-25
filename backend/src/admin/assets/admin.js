// Skip the rejected request in Back history, especially after a form submission.
const accessHome = document.querySelector('[data-access-home]');
if (accessHome) location.replace(accessHome.href);

const accessNotice = document.querySelector('[data-access-notice]');
if (accessNotice) {
  // The server only renders this on a dashboard home with a denial flag.
  history.replaceState(history.state, '', location.pathname);
  const dismiss = () => accessNotice.remove();
  accessNotice.querySelector('button').addEventListener('click', dismiss);
  let timeout;
  function scheduleDismissal() {
    clearTimeout(timeout);
    if (!accessNotice.matches(':hover, :focus-within')) timeout = setTimeout(dismiss, 8000);
  }
  for (const event of ['mouseenter', 'mouseleave', 'focusin', 'focusout'])
    accessNotice.addEventListener(event, scheduleDismissal);
  scheduleDismissal();
}

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const formatter = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
  timeZoneName: 'shortOffset', timeZone: zone,
});
const scheduleTime = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: zone,
});
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
/** "Just now", "12 minutes ago", "yesterday", then the date. */
function ago(date) {
  const s = (date.getTime() - Date.now()) / 1000;
  if (s > -60) return 'Just now';
  for (const [unit, size] of [['minute', 60], ['hour', 3600], ['day', 86400]])
    if (-s < size * (unit === 'minute' ? 60 : unit === 'hour' ? 24 : 7)) return relative.format(Math.round(s / size), unit);
  return scheduleTime.format(date);
}
// Keep invitation proof in this tab across the Google redirect. Neither the
// dashboard request URL nor the Google authorization URL should include it.
const proofKey = 'admin-invite-proof';
if (location.pathname === '/admin/login') {
  const proof = new URLSearchParams(location.hash.slice(1)).get('invite');
  if (proof) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
      if (/^[A-Za-z0-9_-]{43}$/.test(proof)) sessionStorage.setItem(proofKey, proof);
    } catch { /* The server will require proof when the mailbox isn't hosted by Google. */ }
  }
}
// Google sends the sign-in token in the URL fragment. Post it to the server and clear it from the address bar.
const googleCallback = document.querySelector('[data-google-callback]');
if (googleCallback) {
  const reply = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
  for (const name of ['id_token', 'state', 'error']) googleCallback.elements.namedItem(name).value = reply.get(name) ?? '';
  try {
    googleCallback.elements.namedItem('invite_proof').value = sessionStorage.getItem(proofKey) ?? '';
    sessionStorage.removeItem(proofKey);
  } catch { /* Storage may be blocked. Google-hosted accounts can still sign in. */ }
  if (!reply.get('id_token') && !reply.get('error')) googleCallback.elements.namedItem('error').value = 'no_token';
  googleCallback.submit();
}
// Mark the sidebar link for the current section. The longest matching prefix wins.
const here = location.pathname.replace(/\/+$/, '');
const current = [...document.querySelectorAll('.sidebar nav a')]
  .filter((a) => here === a.pathname || here.startsWith(a.pathname + '/'))
  .sort((a, b) => b.pathname.length - a.pathname.length)[0];
current?.setAttribute('aria-current', 'page');
for (const node of document.querySelectorAll('[data-calendar-zone]')) node.textContent = zone;
for (const node of document.querySelectorAll('time[datetime]')) {
  const date = new Date(node.dateTime);
  if (node.hasAttribute('data-ago')) {
    node.textContent = ago(date);
    node.title = scheduleTime.format(date);
    continue;
  }
  if (node.hasAttribute('data-schedule-time')) {
    node.textContent = scheduleTime.format(date);
    continue;
  }
  // Local time first, then the stored UTC instant for copying into tools and logs.
  const utc = document.createElement('span');
  utc.className = 'utc';
  utc.textContent = ' · ' + date.toISOString();
  node.replaceChildren(formatter.format(date), utc);
}
const offsetName = new Intl.DateTimeFormat('en', { timeZoneName: 'longOffset' })
  .formatToParts(new Date())
  .find((p) => p.type === 'timeZoneName').value;
for (const label of document.querySelectorAll('[data-zone]'))
  label.textContent = 'Your timezone: ' + zone + ', ' + offsetName.replace('GMT', 'UTC');
for (const local of document.querySelectorAll('[data-date]')) {
  const stored = local.form.elements.namedItem(local.dataset.date);
  const preview = local.parentNode.querySelector('[data-utc]');
  if (stored.value) {
    const date = new Date(stored.value);
    local.value = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, -1);
    preview.textContent = stored.value;
  }
  local.addEventListener('input', () => {
    const date = new Date(local.value);
    stored.value = Number.isNaN(date.getTime()) ? '' : date.toISOString();
    preview.textContent = stored.value;
  });
}
const experiment = document.querySelector('[data-experiment]');
if (experiment) {
  const arms = experiment.querySelector('[data-arms]');
  const clone = selector => experiment.querySelector(selector).content.cloneNode(true);
  function syncMutations(section) {
    const rows = section.querySelectorAll('[data-mutation-row]');
    rows.forEach((row, index) => {
      row.querySelector('[data-mutation-label]').textContent = 'Mutation ' + (index + 1);
      const remove = row.querySelector('[data-remove-mutation]');
      remove.setAttribute('aria-label', 'Remove mutation ' + (index + 1));
    });
    section.querySelector('[data-add-mutation]').disabled = rows.length >= Number(section.dataset.maxMutations);
  }
  experiment.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-add-arm') && arms.children.length < 8)
      arms.append(clone('[data-arm-template]'));
    if (button.hasAttribute('data-add-change'))
      button.closest('[data-arm]').querySelector('[data-changes]').append(clone('[data-change-template]'));
    if (button.hasAttribute('data-add-mutation')) {
      const section = button.closest('[data-mutations]');
      const rows = section.querySelector('[data-mutation-rows]');
      if (rows.children.length < Number(section.dataset.maxMutations)) {
        rows.append(clone('[data-mutation-template]'));
        syncMutations(section);
        rows.lastElementChild.querySelector('select').focus();
      }
    }
    if (button.hasAttribute('data-remove-mutation')) {
      const section = button.closest('[data-mutations]');
      const rows = section.querySelector('[data-mutation-rows]');
      const row = button.closest('[data-mutation-row]');
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      if (!rows.children.length) rows.append(clone('[data-mutation-template]'));
      syncMutations(section);
      (next || rows.firstElementChild).querySelector('select').focus();
    }
    if (button.hasAttribute('data-remove')) (button.closest('[data-change]') || button.closest('[data-arm]')).remove();
  });
  experiment.addEventListener('submit', event => {
    try {
      const groups = Array.from(arms.children, arm => {
        const overrides = Object.create(null);
        for (const change of arm.querySelectorAll('[data-change]')) {
          const option = change.querySelector('select').selectedOptions[0];
          const raw = change.querySelector('[data-value]').value;
          if (Object.hasOwn(overrides, option.value)) throw Error('Choose each key once per group.');
          try { overrides[option.value] = option.dataset.kind === 'string' ? raw : JSON.parse(raw); }
          catch { throw Error('Enter a valid ' + option.dataset.kind + ' for ' + option.value + '.'); }
        }
        const versions = Array.from(arm.querySelectorAll('[data-mutation-version]'), select => select.value).filter(Boolean);
        if (versions.length) overrides.balance_mutations = { versions };
        return { name: arm.querySelector('[data-name]').value.trim(),
          percent: Number(arm.querySelector('[data-share]').value), overrides };
      });
      if (groups.some(g => g.overrides.balance_mutations))
        for (const group of groups) group.overrides.balance_mutations ??= { versions: [] };
      experiment.elements.groups.value = JSON.stringify(groups);
    } catch (error) {
      event.preventDefault();
      experiment.querySelector('[data-error]').textContent = error.message;
    }
  });
}

document.querySelector('[data-mutation-upload]')?.addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (file && file.size <= 65536) document.querySelector('[data-mutation-source]').value = await file.text();
});

// Close the row actions when the operator moves outside them or dismisses them with Escape.
document.addEventListener('click', event => {
  const menu = document.querySelector('.experiment-menu[open]');
  if (menu && !menu.contains(event.target)) menu.open = false;
});
document.addEventListener('keydown', event => {
  const menu = document.querySelector('.experiment-menu[open]');
  if (event.key === 'Escape' && menu) {
    menu.open = false;
    menu.querySelector('summary').focus();
  }
});

// Dialogs rendered by the server, such as remote config details.
document.addEventListener('click', event => {
  const opener = event.target.closest('[data-open-dialog]');
  if (opener) document.getElementById(opener.dataset.openDialog)?.showModal();
  if (event.target.closest('[data-close-dialog]')) event.target.closest('dialog')?.close();
});

// JSON values: the Edit button opens the CodeMirror dialog, loaded on first use.
const parseSchema = text => { try { return text ? JSON.parse(text) : undefined; } catch { return undefined; } };
function jsonMeta(field) {
  const option = field.closest('[data-change]')?.querySelector('select').selectedOptions[0];
  if (option?.value) return { title: option.value, kind: option.dataset.kindLabel, description: option.dataset.description,
    schema: option.dataset.schema, allowEmpty: option.dataset.kind === 'string' };
  const d = field.dataset;
  const type = field.closest('form')?.querySelector('[data-config-type]')?.value;
  return { title: d.title, kind: type ? type.replace(':json', ' · JSON') : d.kind, description: d.description,
    schema: d.schemaFrom ? field.closest('form').elements[d.schemaFrom].value : d.schema,
    allowEmpty: type ? type !== 'object' : d.allowEmpty !== undefined };
}
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-json-edit]');
  if (!button) return;
  const field = button.closest('[data-json-field]');
  const input = field.querySelector('[data-json-input]');
  const meta = jsonMeta(field);
  button.disabled = true;
  try {
    const { openJsonEditor } = await import('/admin/assets/editor.js');
    openJsonEditor({
      ...meta, schema: parseSchema(meta.schema), value: input.value,
      submitLabel: field.hasAttribute('data-json-submit') ? 'Save' : 'Apply',
      onApply(text) {
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        if (field.hasAttribute('data-json-submit')) input.form.requestSubmit();
      },
    });
  } finally { button.disabled = false; }
});
// Only JSON keys get the Edit button: experiment changes follow their chosen key, the add form its type.
function syncJsonButtons() {
  for (const change of document.querySelectorAll('[data-change]')) {
    const option = change.querySelector('select').selectedOptions[0];
    change.querySelector('[data-json-edit]').hidden = !option?.dataset.json;
    change.querySelector('[data-key-description]').textContent = option?.dataset.description ?? '';
  }
  for (const form of document.querySelectorAll('[data-config-add]')) {
    const type = form.elements.kind.value;
    const json = type === 'object' || type === 'string:json';
    form.querySelector('[name=value]').closest('[data-json-field]').querySelector('[data-json-edit]').hidden = !json;
    form.querySelector('[data-json-only]').hidden = !(json || type === 'string');
  }
}
syncJsonButtons();
document.addEventListener('change', event => {
  if (event.target.matches('[data-change] select, [data-config-type]')) syncJsonButtons();
});
document.addEventListener('click', event => {
  if (event.target.closest('[data-add-change], [data-add-arm]')) syncJsonButtons();
});

// Refresh only the live counts, including when an operator is editing goals.
async function refreshLiveProgress() {
  const panel = document.querySelector('[data-live-progress]');
  if (!panel) return;
  try {
    if (!document.hidden) {
      const response = await fetch(panel.dataset.liveProgress, { cache: 'no-store', redirect: 'error' });
      if (response.ok) {
        const page = new DOMParser().parseFromString(await response.text(), 'text/html');
        const fresh = page.querySelector('[data-live-progress]');
        if (!fresh) {
          panel.remove();
          return;
        }
        const stamp = fresh.querySelector('time');
        if (stamp) stamp.textContent = scheduleTime.format(new Date(stamp.dateTime));
        panel.replaceWith(fresh);
      }
    }
  } catch {
    // Keep the last timestamped counts during a disconnect.
  }
  setTimeout(refreshLiveProgress, 60000);
}
if (document.querySelector('[data-live-progress]')) setTimeout(refreshLiveProgress, 60000);

// Refresh completed snapshots when a new look is due. Preserve an operator's open or edited form.
const resultTimes = [...document.querySelectorAll('[data-results-due]')]
  .map(section => Number(section.dataset.resultsDue)).filter(Boolean);
if (resultTimes.length) {
  let edited = false;
  for (const type of ['input', 'change'])
    document.querySelector('[data-goal-picker]')?.addEventListener(type, () => { edited = true; });
  // An open editor, an expanded goal or a half-typed level all mean the operator is busy.
  const refresh = () => {
    if (document.visibilityState === 'visible' && !edited
        && !Array.from(document.querySelectorAll('details[open], [aria-expanded="true"]')).some(el => el.getClientRects().length))
      location.reload();
    else setTimeout(refresh, 60000);
  };
  setTimeout(refresh, Math.min(2147483647, Math.max(60000, Math.min(...resultTimes) - Date.now() + 60000)));
}

// The picker owns goal selection. Planning adds fields only for explicitly targeted goals.
function samplePlanner(form) {
  const section = form.querySelector('[data-sample-planner]');
  const rows = section.querySelector('[data-target-rows]');
  const select = section.querySelector('[data-add-target]');
  const total = section.querySelector('[data-total-wrap]');
  const template = section.querySelector('[data-target-template]');
  let options = new Map();
  let timer, request, signature, windowKey;

  function refresh() {
    const fields = new URLSearchParams(new FormData(form));
    const serialized = fields.toString();
    if (signature === serialized) return;
    signature = serialized;
    clearTimeout(timer);
    request?.abort();
    total.hidden = true;
    const valid = form.checkValidity();
    const key = fields.get('hours') + '/' + fields.get('retentionAnchor');
    for (const row of rows.children) {
      if (key !== windowKey) {
        row.querySelector('[data-baseline]').textContent = '…';
        row.querySelector('[data-baseline-source]').textContent = '';
      }
      row.querySelector('[data-row-estimate]').textContent = valid ? 'Checking baseline…' : 'Check the target value.';
    }
    windowKey = key;
    if (options.size > 32) {
      for (const row of rows.children) row.querySelector('[data-row-estimate]').textContent = 'Select at most 32 measured goals.';
      return;
    }
    if (!rows.childElementCount || !valid) return;
    const controller = new AbortController();
    request = controller;
    timer = setTimeout(async () => {
      try {
        const response = await fetch(location.pathname + '/sample-plan', { method: 'POST', body: fields, signal: controller.signal });
        if (!response.ok) throw Error();
        const plan = await response.json();
        if (controller.signal.aborted) return;
        for (const item of plan.items) {
          const row = rows.querySelector('[data-target-row="' + CSS.escape(item.key) + '"]');
          if (!row) continue;
          row.querySelector('[data-baseline]').textContent = item.baseline;
          row.querySelector('[data-baseline-source]').textContent = item.source;
          row.querySelector('[data-row-estimate]').textContent = item.estimate;
        }
        total.hidden = !plan.summary;
        total.querySelector('strong').textContent = plan.summary;
        if (plan.pending) timer = setTimeout(() => {
          signature = undefined;
          if (section.open && section.getClientRects().length) refresh();
        }, 15000);
      } catch {
        if (!controller.signal.aborted) {
          signature = undefined;
          for (const row of rows.children) row.querySelector('[data-row-estimate]').textContent = 'Estimate unavailable. Reopen to retry.';
        }
      }
    }, 180);
  }

  function sync() {
    options = new Map();
    const install = form.elements.retentionAnchor.value === 'install';
    for (const box of form.querySelectorAll('.chip input:checked')) {
      const key = install && box.name.startsWith('retention_') ? 'install_' + box.name : box.name;
      options.set(key, { label: box.closest('label').title, unit: box.dataset.metricUnit });
    }
    for (const field of form.querySelectorAll('[data-tokens]')) {
      const basis = field.dataset.tokens;
      for (const token of field.querySelectorAll('[data-token]')) {
        const level = Number(token.dataset.token);
        const label = basis === 'previous' ? 'Level ' + (level - 1) + ' → ' + level : 'Reach level ' + level + ' from enrollment';
        options.set('level_' + level + '_' + basis, { label, unit: 'rate' });
      }
    }
    const available = new Map(options);
    for (const row of [...rows.children]) {
      if (!available.delete(row.dataset.targetRow)) row.remove();
    }
    const placeholder = !options.size ? 'Select goals above first' : available.size ? 'Add a goal to size for…' : 'All selected goals added';
    select.replaceChildren(new Option(placeholder, ''));
    for (const [key, goal] of available) select.add(new Option(goal.label, key));
    select.disabled = !available.size;
    select.hidden = !available.size && options.size > 0;
    section.querySelector('[data-plan-method]').hidden = !rows.childElementCount;
    if (section.open) refresh();
  }

  select.addEventListener('change', () => {
    const key = select.value, goal = options.get(key);
    if (!goal) return;
    const row = template.content.firstElementChild.cloneNode(true);
    row.dataset.targetRow = key;
    row.querySelector('[data-target-label]').textContent = goal.label;
    const input = row.querySelector('input');
    input.name = 'target_' + key;
    input.setAttribute('aria-label', 'Target for ' + goal.label);
    if (goal.unit === 'rate') input.max = '100';
    row.querySelector('[data-unit]').textContent = goal.unit === 'rate' ? '%' : goal.unit === 'usd' ? 'USD' : '';
    row.querySelector('button').setAttribute('aria-label', 'Remove target for ' + goal.label);
    rows.append(row);
    input.focus();
    sync();
  });
  rows.addEventListener('click', event => {
    const button = event.target.closest('[data-drop-target]');
    if (!button) return;
    button.closest('[data-target-row]').remove();
    sync();
    select.focus();
    form.dispatchEvent(new Event('input', { bubbles: true }));
  });
  rows.addEventListener('input', refresh);
  section.addEventListener('toggle', () => { if (section.open) refresh(); });
  return sync;
}

// Results goal picker: family switches, live totals and level tokens over plain form fields.
const picker = document.querySelector('[data-goal-picker]');
if (picker) {
  const syncTargets = samplePlanner(picker);
  const variants = Number(picker.dataset.variants) || 1;
  const summary = picker.querySelector('[data-goal-summary]');
  const save = picker.querySelector('[data-goal-save]');
  const plural = (n, one) => n.toLocaleString('en-US') + ' ' + one + (n === 1 ? '' : 's');
  const levels = field => field.querySelector('input[type=hidden]').value.split(/[,\s]+/).filter(Boolean).map(Number);
  // Level names come from the grid the server renders once: one row per itinerary city.
  const grid = picker.querySelector('[data-level-grid]');
  const cities = [...grid.content.querySelectorAll('.city-name')].map(name => name.firstChild.textContent.trim());
  const perCity = grid.content.querySelector('.level-cells').children.length;
  const place = level => {
    const location = Math.floor((level - 1) / perCity), pass = Math.floor(location / cities.length) + 1;
    return cities[location % cities.length] + (pass > 1 ? ' (visit ' + pass + ')' : '');
  };
  const tokenText = (basis, level) => (basis === 'previous' ? (level - 1) + ' → ' + level : 'Level ' + level) + ' · ' + place(level);
  const sync = () => {
    for (const family of picker.querySelectorAll('[data-family]')) {
      const boxes = [...family.querySelectorAll('.chip input')];
      const on = boxes.filter(box => box.checked).length;
      family.querySelector('[data-family-count]').textContent = on + '/' + boxes.length;
      const toggle = family.querySelector('[data-family-toggle]');
      toggle.checked = on === boxes.length;
      toggle.indeterminate = on > 0 && on < boxes.length;
    }
    const funnels = [...picker.querySelectorAll('[data-tokens]')].reduce((n, field) => n + levels(field).length, 0);
    picker.querySelector('[data-funnel-count]').textContent = funnels;
    const goals = picker.querySelectorAll('.chip input:checked').length + funnels;
    summary.textContent = !goals ? 'Choose at least one goal'
      : plural(goals, 'goal') + ' · ' + plural(goals * variants, 'comparison') + (goals > 32 ? ' · choose 32 or fewer' : '');
    summary.classList.toggle('over', goals > 32);
    summary.classList.toggle('none', !goals);
    save.disabled = !goals || goals > 32;
    syncTargets();
  };
  const render = (field, list) => {
    field.querySelector('input[type=hidden]').value = list.join(', ');
    for (const token of field.querySelectorAll('.token')) token.remove();
    const add = field.querySelector('[data-level-open]');
    for (const level of list) {
      const token = document.createElement('span');
      token.className = 'token';
      token.dataset.token = level;
      token.title = grid.content.querySelector('[data-level="' + level + '"]')?.title.split(' · ')[1] ?? '';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.dataset.removeToken = '';
      remove.setAttribute('aria-label', 'Remove ' + tokenText(field.dataset.tokens, level));
      remove.textContent = '×';
      token.append(tokenText(field.dataset.tokens, level), remove);
      add.before(token);
    }
    for (const cell of field.querySelectorAll('.level-cell'))
      cell.setAttribute('aria-pressed', String(list.includes(Number(cell.dataset.level))));
    sync();
  };
  const note = (field, message) => {
    const small = field.querySelector('[data-token-note]');
    field.classList.toggle('invalid', Boolean(message));
    small.textContent = message || small.dataset.note;
  };
  const toggleLevel = (field, level) => {
    const list = levels(field);
    render(field, list.includes(level) ? list.filter(l => l !== level) : [...list, level].sort((a, b) => a - b));
  };
  const open = (field, show) => {
    const panel = field.querySelector('[data-level-picker]');
    const button = field.querySelector('[data-level-open]');
    if (show && !panel.querySelector('.city-row')) {
      panel.querySelector('[data-level-list]').append(grid.content.cloneNode(true));
      for (const cell of panel.querySelectorAll('.level-cell'))
        if (Number(cell.dataset.level) < Number(field.dataset.min)) cell.disabled = true;
      render(field, levels(field));
    }
    panel.hidden = !show;
    button.setAttribute('aria-expanded', String(show));
    button.textContent = show ? 'Done' : 'Add levels';
    if (show) panel.querySelector('[data-level-search]').focus();
    else note(field, '');
  };
  // A number shows the city holding that level; text matches the start of a city or stop word.
  const filter = (field, query) => {
    const q = query.trim().toLowerCase(), number = /^\d+$/.test(q) ? Number(q) : 0;
    let shown = 0;
    for (const row of field.querySelectorAll('.city-row')) {
      row.hidden = Boolean(q) && !(number ? row.querySelector('[data-level="' + number + '"]') : (' ' + row.dataset.search).includes(' ' + q));
      if (!row.hidden) shown++;
    }
    const min = Number(field.dataset.min);
    note(field, number && !shown
      ? (number >= min && number < 1e6 ? 'Press Enter to add level ' + number + ', ' + place(number) + '.' : 'Levels here start at ' + min + '.')
      : q && !shown ? 'No city or stop matches.' : '');
    field.classList.remove('invalid');
  };
  picker.addEventListener('change', event => {
    if (event.target.matches('[data-family-toggle]'))
      for (const box of event.target.closest('[data-family]').querySelectorAll('.chip input')) box.checked = event.target.checked;
    sync();
  });
  picker.addEventListener('input', event => {
    if (event.target.matches('[data-level-search]')) filter(event.target.closest('[data-tokens]'), event.target.value);
  });
  picker.addEventListener('keydown', event => {
    const search = event.target.closest('[data-level-search]');
    const field = event.target.closest('[data-tokens]');
    if (!field) return;
    if (event.key === 'Escape' && !field.querySelector('[data-level-picker]').hidden) {
      event.preventDefault();
      open(field, false);
      field.querySelector('[data-level-open]').focus();
    } else if (search && event.key === 'Enter') {
      // Enter never submits from here; a level number toggles that level.
      event.preventDefault();
      const level = Number(search.value.trim());
      if (Number.isInteger(level) && level >= Number(field.dataset.min) && level < 1e6) {
        toggleLevel(field, level);
        search.value = '';
        filter(field, '');
      }
    }
  });
  picker.addEventListener('click', event => {
    const field = event.target.closest('[data-tokens]');
    if (!field) return;
    const remove = event.target.closest('[data-remove-token]');
    const cell = event.target.closest('.level-cell');
    if (remove) {
      render(field, levels(field).filter(l => l !== Number(remove.closest('.token').dataset.token)));
      field.querySelector('[data-level-open]').focus();
    } else if (cell) {
      toggleLevel(field, Number(cell.dataset.level));
    } else if (event.target.closest('[data-level-open]')) {
      open(field, field.querySelector('[data-level-picker]').hidden);
    } else if (event.target.matches('.token-box')) {
      open(field, true);
    }
  });
  sync();
}

// "Edit goals" opens the goal editor in place.
const openGoals = (targets = false) => {
  const editor = document.getElementById('goals');
  if (editor?.tagName !== 'DETAILS') return;
  editor.open = true;
  const section = targets ? editor.querySelector('[data-sample-planner]') : editor;
  section.open = true;
  section.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
};
if (['#goals', '#sample-plan'].includes(location.hash)) openGoals(location.hash === '#sample-plan');
document.addEventListener('click', event => {
  const link = event.target.closest('[data-open-goals], [data-open-targets]');
  if (!link) return;
  event.preventDefault();
  history.replaceState(null, '', link.hash);
  openGoals(link.hash === '#sample-plan');
});

// Scorecard rows expand into their full statistics.
const setRow = (toggle, open) => {
  toggle.setAttribute('aria-expanded', String(open));
  document.getElementById(toggle.getAttribute('aria-controls')).hidden = !open;
};
document.addEventListener('click', event => {
  const all = event.target.closest('[data-expand-all]');
  if (all) {
    const open = all.getAttribute('aria-pressed') !== 'true';
    all.setAttribute('aria-pressed', String(open));
    all.textContent = open ? 'Collapse all' : 'Expand all';
    for (const toggle of document.querySelectorAll('.row-toggle')) setRow(toggle, open);
    return;
  }
  const row = event.target.closest('.goal-row');
  if (!row || (event.target.closest('a, button') && !event.target.closest('.row-toggle'))) return;
  const toggle = row.querySelector('.row-toggle');
  setRow(toggle, toggle.getAttribute('aria-expanded') !== 'true');
});

const versionForm = document.querySelector('.statistics-versions');
if (versionForm) {
  const countrySelect = versionForm.querySelector('#statistics-countries');
  const countries = versionForm.elements.countries;
  const initialCountries = countries.value;
  versionForm.addEventListener('change', () => {
    countries.value = Array.from(countrySelect.selectedOptions, option => option.value).sort().join(',');
    const versionsChanged = [...versionForm.querySelectorAll('input[type=checkbox]')].some(v => v.checked !== v.defaultChecked);
    versionForm.classList.toggle('edited', versionsChanged || countries.value !== initialCountries);
  });
  document.addEventListener('DOMContentLoaded', () => {
    if (!window.TomSelect) return;
    new TomSelect(countrySelect, {
      plugins: ['remove_button'], placeholder: 'All countries', hidePlaceholder: true,
      searchField: ['text', 'value'], closeAfterSelect: false, maxOptions: 250,
    });
  });
}

const pendingStatistics = document.querySelector('[data-statistics-pending]');
if (pendingStatistics || document.querySelector('[data-refresh-event]')) {
  const form = document.querySelector('.statistics-versions');
  setInterval(() => {
    const edited = form?.classList.contains('edited') || form?.contains(document.activeElement);
    if (!document.hidden && !edited) location.reload();
  }, pendingStatistics ? 4000 : 60000);
}

// Inspect the rendered observations locally, including days without a defined ARPU.
for (const plot of document.querySelectorAll('.statistics-plot')) {
  const svg = plot.querySelector('svg');
  const guide = plot.querySelector('.stats-guide');
  const tooltip = plot.querySelector('.stats-tooltip');
  const days = [...svg.querySelectorAll('[data-stats-day]')];
  const estimate = tooltip.querySelector('[data-estimate-row]');
  const last = days.length - 1;
  const firstX = Number(days[0].dataset.x);
  const lastX = Number(days[last].dataset.x);
  let selected = last;

  function hide() {
    guide.setAttribute('hidden', '');
    tooltip.hidden = true;
  }

  function show(index) {
    selected = index;
    const { statsDay, x, value } = days[index].dataset;
    guide.setAttribute('x1', x);
    guide.setAttribute('x2', x);
    guide.removeAttribute('hidden');
    tooltip.querySelector('strong').textContent = statsDay;
    tooltip.querySelector('[data-recorded]').textContent = value;
    if (estimate) estimate.hidden = index !== last;
    const cohort = tooltip.querySelector('[data-cohort-count]');
    if (cohort) cohort.textContent = days[index].dataset.cohort;
    const retained = tooltip.querySelector('[data-retained-count]');
    if (retained) retained.textContent = days[index].dataset.retained;
    tooltip.hidden = false;
    const bounds = plot.getBoundingClientRect();
    const anchor = new DOMPoint(Number(x), guide.y1.baseVal.value).matrixTransform(svg.getScreenCTM());
    const offset = anchor.x - bounds.left;
    const width = tooltip.offsetWidth;
    const left = offset + 10 + width <= bounds.width ? offset + 10 : offset - width - 10;
    tooltip.style.left = Math.max(0, left) + 'px';
    tooltip.style.top = Math.max(0, anchor.y - bounds.top) + 'px';
  }

  function inspect(event) {
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    if (point.y < guide.y1.baseVal.value || point.y > guide.y2.baseVal.value) return hide();
    const fraction = last ? (point.x - firstX) / (lastX - firstX) : 0;
    show(Math.round(Math.max(0, Math.min(1, fraction)) * last));
  }
  svg.addEventListener('pointermove', inspect);
  svg.addEventListener('pointerdown', inspect);
  svg.addEventListener('pointerleave', event => { if (event.pointerType !== 'touch') hide(); });
  svg.addEventListener('pointercancel', hide);
  document.addEventListener('pointerdown', event => { if (!plot.contains(event.target)) hide(); });
  svg.addEventListener('focus', () => { if (svg.matches(':focus-visible')) show(last); });
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', event => {
    if (event.key === 'Escape') return hide();
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    show(Math.max(0, Math.min(last, selected + (event.key === 'ArrowLeft' ? -1 : 1))));
  });
}

const rotationForm = document.querySelector('[data-rotation]');
if (rotationForm) {
  const list = rotationForm.querySelector('[data-rotation-entries]');
  const tpl = rotationForm.querySelector('[data-rotation-entry-template]');
  const nextIndexInput = rotationForm.querySelector('[data-next-index]');
  const syncRotation = () => {
    const rows = [...list.querySelectorAll('[data-rotation-entry]')];
    rows.forEach((row, i) => {
      row.querySelector('[data-step-label]').textContent = 'Step ' + (i + 1);
      row.querySelector('[data-move-up]').disabled = i === 0;
      row.querySelector('[data-move-down]').disabled = i === rows.length - 1;
      row.querySelector('[data-remove-entry]').disabled = rows.length <= 1;
    });
    if (nextIndexInput) {
      nextIndexInput.max = String(Math.max(1, rows.length));
      if (Number(nextIndexInput.value) > rows.length) nextIndexInput.value = String(rows.length);
    }
  };
  syncRotation();
  rotationForm.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-add-entry')) {
      list.append(tpl.content.cloneNode(true));
      syncRotation();
    }
    const row = button.closest('[data-rotation-entry]');
    if (!row) return;
    if (button.hasAttribute('data-move-up') && row.previousElementSibling) row.previousElementSibling.before(row);
    else if (button.hasAttribute('data-move-down') && row.nextElementSibling) row.nextElementSibling.after(row);
    else if (button.hasAttribute('data-remove-entry') && list.children.length > 1) row.remove();
    syncRotation();
  });
  rotationForm.addEventListener('submit', event => {
    try {
      const entries = [...list.querySelectorAll('[data-rotation-entry]')].map(row => {
        const read = field => row.querySelector(`[data-field="${field}"]`).value;
        return {
          skin: read('skin'), balance: read('balance'), rewardPack: read('rewardPack'),
          durationSeconds: Math.round(Number(read('durationHours')) * 3600),
          gapSeconds: Math.round(Number(read('gapHours')) * 3600),
          minClientVersion: read('minClientVersion').trim(), note: read('note'),
        };
      });
      rotationForm.elements.namedItem('entries').value = JSON.stringify(entries);
    } catch (err) {
      event.preventDefault();
      rotationForm.querySelector('[data-error]').textContent = err.message;
    }
  });
}
