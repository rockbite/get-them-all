import { bakeBridge } from '../../../tools/lte/flood/BridgeQuay';
import { GameView } from '../../engine/GameView';
import { levels } from '../../game/economy/Balance';
import preferred from '../../game/preferred.json';
import { readSettings } from '../../game/settings';
import { stationLayout, type Layout, type Slot } from '../../game/stations/StationLayout';
import { fleetPaints } from '../../game/layouts/HarborGround';
import { layoutIdPattern, terminalTypes } from '../../game/layouts/layoutValidation';
import { terrainEditor } from './terrainEditor';
import { attachLayoutGestures } from './gestures';
import { airfieldLayout } from '../../lte/content/eventVenue';
import { airfieldElevation, airfieldNames, airfieldScene, alienPickup, hasAirfieldModels, previewAirfield } from './airfieldPreview';

function el<T extends HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
const layoutSelect = el<HTMLSelectElement>('layout');
const stationSelect = el<HTMLSelectElement>('station');
const pose = el<HTMLFieldSetElement>('pose');
const keys = ['depth', 'side', 'yaw'] as const;
const rotation = el<HTMLInputElement>('rotation');
const pivot = el('pivot');
const save = el<HTMLButtonElement>('save');
const revert = el<HTMLButtonElement>('revert');
const status = el('status');
let ids: string[];
let saved: Record<string, Layout>;
let drafts: Record<string, Layout>;
const settings = readSettings(preferred);
const view = new GameView(el('preview'), settings);
const world = view.world;
let id: string;
let order: string[] = [];
let selected = -1;
let saving = false;
let cyclePreview = false;
let airfield: ReturnType<typeof previewAirfield> | undefined;
view.beforeWorldRender = dt => airfield?.update(dt);
let quayPreview: ReturnType<typeof stationLayout> | undefined;
let bakeTimer = 0;
const tideLevel = el<HTMLInputElement>('tide-level');
tideLevel.oninput = () => world.setHarborTide(tideLevel.valueAsNumber / 100);

function bakePreview() {
  const ground = quayPreview?.places[0]?.ground;
  if (ground?.spec.terraced && quayPreview) {
    world.setHarborSurface(bakeBridge(ground,quayPreview.places));
    world.setHarborTide(tideLevel.valueAsNumber / 100);
  }
}
let stopGestures: (() => void) | undefined;
const errors = new Map<string, string>();

function slotIndex() {
  return drafts[id].stations[order[selected]].slot;
}
function isDirty() {
  return JSON.stringify(drafts[id]) !== JSON.stringify(saved[id]);
}

function updateStatus() {
  const dirty = isDirty(),
    error = errors.get(id);
  status.textContent = error ?? (saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved to game');
  status.parentElement!.dataset.state = error ? 'error' : dirty ? 'dirty' : 'saved';
  save.disabled = saving || !dirty;
  revert.disabled = saving || !dirty || !saved[id];
  const link = el<HTMLAnchorElement>('event-link');
  const flood = Object.keys(drafts[id].stations).sort().join(',') === 'a,b,c,d,e,f,g';
  link.hidden = dirty || !saved[id] || (!flood && !airfield);
}

function showPose() {
  pose.disabled = selected < 0;
  pivot.hidden = selected < 0;
  const slot = selected < 0 ? undefined : drafts[id].slots[slotIndex()];
  for (const key of keys) el<HTMLInputElement>(key).value = slot ? String(slot[key]) : '';
  rotation.value = String(slot?.yaw ?? 0);
  const binding = drafts[id].stations[order[selected]];
  terminal.value = binding?.model ?? binding?.type ?? '';
  el('paint-label').hidden = !binding?.model;
  paint.value = binding?.paint ?? fleetPaints.Coral;
}

function select(index: number) {
  selected = index;
  stationSelect.value = String(index);
  showPose();
}

function edit(slot: Slot) {
  if (selected < 0) return;
  drafts[id].slots[slotIndex()] = slot;
  world.setStationSlot(selected, slot);
  if (quayPreview?.places[0]?.ground?.spec.terraced) {
    clearTimeout(bakeTimer);
    bakeTimer = window.setTimeout(bakePreview,120);
  }
  errors.delete(id);
  showPose();
  updateStatus();
}

for (const key of keys) {
  const input = el<HTMLInputElement>(key);
  input.addEventListener('change', () => {
    const value = input.valueAsNumber;
    if (!Number.isFinite(value) || (key === 'depth' && value <= 0)) {
      showPose();
      return;
    }
    const angle = ((((value + 180) % 360) + 360) % 360) - 180;
    edit({ ...drafts[id].slots[slotIndex()], [key]: key === 'yaw' ? angle : value });
  });
}
rotation.addEventListener('input', () => edit({ ...drafts[id].slots[slotIndex()], yaw: rotation.valueAsNumber }));

const title = (s: string) => s.replaceAll('-', ' ').replace(/^./, (c) => c.toUpperCase());

const terminal = el<HTMLSelectElement>('terminal'),
  paint = el<HTMLSelectElement>('paint');
for (const kind of terminalTypes) terminal.add(new Option(title(kind), kind));
terminal.add(new Option('Open rescue boat', 'rescue-boat'));
for (const [name, color] of Object.entries(fleetPaints)) paint.add(new Option(name, color));
const cycles = el<HTMLInputElement>('cycles'),
  harbor = el<HTMLInputElement>('harbor');
function choose(key: string, keep = -1) {
  const changed = key !== id;
  id = key;
  layoutSelect.value = key;
  const layout = drafts[key];
  const bound = levels.filter((level) => level.layoutId === key);
  order = bound[0]?.stations.map((s) => s.id) ?? Object.keys(layout.stations);
  const definition = { id: key, layoutId: key, stations: order.map((id) => ({ id })) };
  if (changed) cycles.checked = bound.length === 0 && order.length === 1;
  cyclePreview = cycles.checked;
  const alien = hasAirfieldModels(key, layout);
  const changePalette = alien !== !!airfield;
  airfield?.dispose();
  airfield = undefined;
  if (changePalette) world.apply(alien ? { ...settings, ...airfieldScene } : settings);
  const previewLayout = stationLayout(definition, alien ? airfieldLayout(layout, alienPickup.skinVersion) : layout);
  if (alien) previewLayout.openingView = { ...layout.openingView, elevation: airfieldElevation };
  if (el<HTMLInputElement>('overview').checked) {
    const far = Math.max(...layout.slots.map((s) => s.depth)) + 5;
    const side = Math.max(...layout.slots.map((s) => Math.abs(s.side))) + 3;
    previewLayout.openingView = {
      ...previewLayout.openingView!,
      focusDepth: far / 2 - 1,
      zoom: Math.min(0.8, 3.8 / side, (alien ? 22 : 28) / (far + 8)),
    };
  }
  world.previewLayout(previewLayout, cyclePreview);
  if (alien) airfield = previewAirfield(world);
  clearTimeout(bakeTimer);
  quayPreview = previewLayout;
  if (changed) tideLevel.value = '0';
  el('tide-control').hidden = !layout.terrain?.terraced;
  bakePreview();
  el('context').textContent =
    (alien ? 'Alien Pickup' : bound.map((level) => title(level.id)).join(', ') || 'Local layout') +
    ' · ' +
    layout.openingView.zoom +
    '× zoom';
  stationSelect.replaceChildren(
    new Option('Select a station…', '-1'),
    ...order.map((key, index) => {
      const s = layout.stations[key];
      const label = alien ? airfieldNames[index] : title(s.model ?? s.type);
      return new Option(key.toUpperCase() + ' · ' + label, String(index));
    }),
  );
  el<HTMLInputElement>('focusDepth').value = String(layout.openingView.focusDepth);
  el<HTMLInputElement>('zoom').value = String(layout.openingView.zoom);
  el<HTMLInputElement>('heading').value = String(layout.openingView.yaw);
  harbor.checked = !!layout.terrain;
  el('terrain').hidden = !layout.terrain;
  if (layout.terrain) {
    el<HTMLInputElement>('water').value = layout.terrain.water;
    el<HTMLInputElement>('paving').value = layout.terrain.paving ?? preferred.floorColor;
    terrainEditor(el('sections'), layout.terrain, refresh);
  }
  const play = new URL(location.href);
  if (!alien && play.hostname === '127.0.0.1') play.hostname = 'localhost';
  play.port = '5190';
  play.pathname = '/';
  play.search = new URLSearchParams({
    webgl: '',
    ltePreview: 'hud',
    skin: alien ? alienPickup.skin : 'the-great-flood',
    skinVersion: alien ? String(alienPickup.skinVersion) : layout.terrain?.terraced ? '4' : '3',
    balance: alien ? alienPickup.balance.split('@')[0] : 'tpb-wobble',
    ...(alien ? { balanceVersion: alienPickup.balance.split('@')[1] } : {}),
    pack: alien ? alienPickup.pack : 'the-great-flood-managers',
    packVersion: alien ? String(alienPickup.packVersion) : '3',
    sceneLayout: key,
  }).toString();
  const link = el<HTMLAnchorElement>('event-link');
  link.textContent = alien ? 'Play saved layout in Alien Pickup ↗' : 'Play saved layout in Flood ↗';
  link.href = play.href;
  select(keep);
  updateStatus();
}
function refresh() {
  errors.delete(id);
  choose(id, selected);
}
function enableWaterfront() {
  const layout = drafts[id];
  const far = Math.max(...layout.slots.map((s) => s.depth)) + 3;
  layout.terrain ??= {
    water: '#1688c6',
    shore: [
      { depth: -40, left: -12, right: 12 },
      { depth: 0, left: -6, right: 6 },
      { depth: far, left: -4, right: 4 },
    ],
    props: [],
  };
}
el<HTMLInputElement>('overview').onchange = () => choose(id, selected);
cycles.onchange = () => choose(id, selected);
terminal.onchange = () => {
  const station = drafts[id].stations[order[selected]];
  if (terminal.value === 'rescue-boat') {
    enableWaterfront();
    station.type = 'ferry';
    station.model = terminal.value;
    station.paint = fleetPaints.Coral;
  } else {
    station.type = terminal.value;
    delete station.model;
    delete station.paint;
  }
  refresh();
};
paint.onchange = () => {
  drafts[id].stations[order[selected]].paint = paint.value;
  refresh();
};
harbor.onchange = () => {
  if (harbor.checked) enableWaterfront();
  else if (Object.values(drafts[id].stations).some((s) => s.model === 'rescue-boat')) {
    harbor.checked = true;
    errors.set(id, 'Choose a dry-land terminal for each rescue berth before removing the water.');
    updateStatus();
    return;
  } else delete drafts[id].terrain;
  refresh();
};
for (const key of ['water', 'paving'] as const)
  el<HTMLInputElement>(key).onchange = (e) => {
    drafts[id].terrain![key] = (e.target as HTMLInputElement).value;
    refresh();
  };
for (const [input, key] of [
  ['focusDepth', 'focusDepth'],
  ['zoom', 'zoom'],
  ['heading', 'yaw'],
] as const) {
  const field = el<HTMLInputElement>(input);
  field.onchange = () => {
    if (Number.isFinite(field.valueAsNumber) && field.checkValidity())
      drafts[id].openingView[key] = field.valueAsNumber;
    refresh();
  };
}
el('copy').onclick = () => {
  const input = el<HTMLInputElement>('new-id'),
    key = input.value.trim();
  if (!layoutIdPattern.test(key) || key in drafts) {
    input.setCustomValidity('Choose an unused lowercase ID with letters, numbers and hyphens.');
    input.reportValidity();
    input.oninput = () => input.setCustomValidity('');
    return;
  }
  drafts[key] = structuredClone(drafts[id]);
  ids.push(key);
  layoutSelect.add(new Option(title(key), key));
  input.value = '';
  choose(key);
};
layoutSelect.addEventListener('change', () => choose(layoutSelect.value));
for (const [button, step] of [
  ['previous', -1],
  ['next', 1],
] as const) {
  el(button).addEventListener('click', () => choose(ids[(ids.indexOf(id) + step + ids.length) % ids.length]));
}
stationSelect.addEventListener('change', () => {
  select(Number(stationSelect.value));
  if (selected >= 0) world.panToStation(selected);
});
revert.addEventListener('click', () => {
  drafts[id] = structuredClone(saved[id]);
  errors.delete(id);
  choose(id);
});

save.addEventListener('click', async () => {
  const key = id;
  saving = true;
  errors.delete(key);
  updateStatus();
  try {
    const response = await fetch('/__lab/layout', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: key, base: saved[key] ?? null, layout: drafts[key] }),
    });
    if (!response.ok) throw new Error((await response.text()) || 'Could not save layout.');
    saved[key] = await response.json();
  } catch (error) {
    errors.set(key, error instanceof Error ? error.message : 'Could not save layout.');
  } finally {
    saving = false;
    updateStatus();
  }
});

function refreshPivot() {
  if (selected < 0) return;
  const position = world.stationScreenPosition(selected, 0)!;
  pivot.style.left = (position.x + 1) * 50 + '%';
  pivot.style.top = (1 - position.y) * 50 + '%';
}

async function start() {
  const response = await fetch('/__lab/layout');
  if (!response.ok) throw new Error('Could not read game layouts');
  saved = await response.json();
  drafts = structuredClone(saved);
  ids = Object.keys(saved);
  for (const key of ids) layoutSelect.add(new Option(title(key), key));
  const requested = new URLSearchParams(location.search).get('layout');
  choose(requested && ids.includes(requested) ? requested : ids[0]);
  await view.init();
  stopGestures = attachLayoutGestures(
    view.renderer.domElement,
    world,
    (index) => {
      select(index);
      return drafts[id].slots[slotIndex()];
    },
    edit,
  );
  view.start(refreshPivot, (dt) => {
    if (cyclePreview) world.tickLayoutPreview(dt);
  });
  el('loading').hidden = true;
}
void start().catch((error) => {
  el('loading').textContent = 'Preview could not start. ' + String(error);
});
import.meta.hot?.dispose(() => {
  stopGestures?.();
  airfield?.dispose();
  view.destroy();
});
