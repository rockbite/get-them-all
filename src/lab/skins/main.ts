import type { PublishedEntry } from '../../lte/content/types';
import type { Flavour } from './flavour';
import { FlavourPreview } from './preview';

function el<T extends HTMLElement>(id: string) { return document.getElementById(id) as T; }
const editor = el<HTMLFieldSetElement>('editor');
const library = el<HTMLSelectElement>('library');
const venues = el<HTMLSelectElement>('venue');
const compare = el<HTMLInputElement>('compare');
const copyDialog = el<HTMLDialogElement>('copy-dialog');
const copyEvent = el<HTMLSelectElement>('copy-event');
const copyName = el<HTMLInputElement>('copy-name');
const save = el<HTMLButtonElement>('save');
const copy = el<HTMLButtonElement>('copy');
const revert = el<HTMLButtonElement>('revert');
const status = el('status');
const preview = new FlavourPreview(el('preview'));
let files: Record<string, Flavour>;
let id: string;
let draft: Flavour;
let busy = true;
let message = '';

const dirty = () => palette.some(([key]) => draft.scene[key] !== files[id].scene[key]);
function updateStatus() {
  const changed = dirty();
  editor.disabled = busy;
  save.disabled = revert.disabled = busy || !changed;
  copy.disabled = busy;
  status.parentElement!.dataset.state = message ? 'error' : changed ? 'dirty' : 'saved';
  status.textContent = message || (busy ? 'Saving…' : changed ? 'Unsaved colours' : 'Saved in lab');
}

const palette = [
  ['wallColor', 'Walls'], ['doorColor', 'Wheel'], ['humanColor', 'Walkers'], ['sleepingHumanColor', 'Sleeping walkers'], ['floorColor', 'Ground'],
] as const;
const refreshFields = palette.map(([key, name]) => {
  const row = document.createElement('div');
  row.className = 'tint';
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'color';
  input.id = label.htmlFor = key;
  label.textContent = name;
  const hex = document.createElement('output');
  hex.htmlFor.add(key);
  const reset = document.createElement('button');
  reset.textContent = 'Inherit';
  reset.setAttribute('aria-label', 'Inherit event colour for ' + name.toLowerCase());
  input.oninput = () => { draft.scene[key] = input.value; message = ''; draw(); };
  reset.onclick = () => { delete draft.scene[key]; message = ''; draw(); };
  row.append(input, label, hex, reset);
  el('palette').append(row);
  return () => {
    input.value = (!compare.checked && draft.scene[key]) || preview.original[key];
    hex.value = input.value.toUpperCase();
    input.disabled = compare.checked;
    reset.disabled = compare.checked || !draft.scene[key];
  };
});

function draw() {
  preview.paint(compare.checked ? {} : draft.scene);
  refreshFields.forEach(refresh => refresh());
  updateStatus();
}
function selectFile(key: string) {
  id = key;
  draft = structuredClone(files[id]);
  library.replaceChildren(...Object.entries(files).sort(([,a], [,b]) => a.name.localeCompare(b.name))
    .map(([key, file]) => new Option(file.name, key)));
  library.value = id;
  const url = new URL(location.href);
  url.searchParams.set('flavour', id);
  history.replaceState(null, '', url);
  compare.checked = false;
  message = '';
}

async function openFile(key: string) {
  busy = true;
  editor.disabled = save.disabled = copy.disabled = revert.disabled = true;
  try {
    const art = await preview.load(files[key].skin);
    selectFile(key);
    el<HTMLImageElement>('art').src = art;
    el('event-name').textContent = preview.skin.name;
    venues.replaceChildren(...preview.skin.venues.map((venue, i) =>
      new Option(venue.layoutId.replaceAll('-', ' ') + ' · ' + venue.stations, String(i))));
    busy = false;
    draw();
  } catch (error) {
    if (!draft) throw error;
    library.value = id;
    busy = false;
    message = String(error);
    updateStatus();
  }
}
library.onchange = () => {
  if (dirty() && !window.confirm('Discard unsaved colours and open this flavour?')) { library.value = id; return; }
  void openFile(library.value);
};
venues.onchange = () => { preview.showVenue(venues.selectedIndex); draw(); };
compare.onchange = draw;
revert.onclick = () => { draft = structuredClone(files[id]); compare.checked = false; message = ''; draw(); };

async function persist(key: string, flavour: Flavour, base: Flavour | null) {
  busy = true;
  message = '';
  updateStatus();
  try {
    const response = await fetch('/__lab/flavours', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: key, flavour, base }),
    });
    if (!response.ok) throw Error(await response.text() || 'Could not save flavour.');
    files[key] = await response.json();
    if (draft.skin.id === flavour.skin.id && draft.skin.version === flavour.skin.version) selectFile(key);
    else await openFile(key);
  } catch (error) { message = error instanceof Error ? error.message : 'Save failed.'; }
  finally { busy = false; draw(); }
}
save.onclick = () => void persist(id, draft, files[id]);
copy.onclick = () => {
  copyName.value = draft.name + ' copy';
  copyName.setCustomValidity('');
  copyEvent.value = draft.skin.id + '@' + draft.skin.version;
  copyDialog.showModal();
  copyName.select();
};
copyName.oninput = () => copyName.setCustomValidity('');
el('cancel').onclick = () => copyDialog.close();
el('copy-form').onsubmit = event => {
  event.preventDefault();
  const name = copyName.value.trim();
  const key = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!key || Object.hasOwn(files, key)) {
    copyName.setCustomValidity(key ? 'Choose a different name.' : 'Include a letter or number in the name.');
    copyName.reportValidity();
    return;
  }
  copyDialog.close();
  const [eventId, version] = copyEvent.value.split('@');
  void persist(key, { ...draft, name, skin: { id: eventId, version: Number(version) } }, null);
};

async function start() {
  const [response, ledger] = await Promise.all([fetch('/__lab/flavours'), fetch('/backend/lte/published.json')]);
  if (!response.ok || !ledger.ok) throw Error('Could not load the flavour library.');
  const entries: PublishedEntry[] = (await ledger.json()).entries;
  for (const skin of entries.filter(entry => entry.kind === 'skin').reverse()) {
    copyEvent.add(new Option(skin.id + ' · v' + skin.version, skin.id + '@' + skin.version));
  }
  files = await response.json();
  const requested = new URLSearchParams(location.search).get('flavour') ?? 'harbour-alert';
  await preview.init();
  await openFile(Object.hasOwn(files, requested) ? requested : Object.keys(files)[0]);
  el('loading').hidden = true;
}
void start().catch(error => { el('loading').textContent = 'Preview could not start. ' + String(error); });
window.addEventListener('beforeunload', event => { if (draft && dirty()) event.preventDefault(); });
import.meta.hot?.dispose(() => preview.destroy());
