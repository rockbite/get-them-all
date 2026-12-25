import { attachCameraGestures } from '../engine/CameraGestures';
import { GameView } from '../engine/GameView';
import preferred from '../game/preferred.json';
import { limits, readSettings, type SceneSettings } from '../game/settings';
import { buildControls } from './controls';

function byId<T extends HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

const status = byId('save-status');
const saveButton = byId<HTMLButtonElement>('save');
const revertButton = byId<HTMLButtonElement>('revert');
const scenePanel = byId('scene-panel');
const humansPanel = byId('humans-panel');
const sceneTab = byId<HTMLButtonElement>('tab-scene');
const humansTab = byId<HTMLButtonElement>('tab-humans');
const reference = byId<HTMLDialogElement>('reference-dialog');
const previewStatus = byId('preview-status');

let saved = readSettings(preferred);
let draft = { ...saved };
let errorMessage = '';
let saving = false;
let inspecting = false;
const comparison = byId('comparison');
const scale = byId<HTMLSelectElement>('human-scale');
function updateHumanView() {
  comparison.hidden = !inspecting;
  comparison.dataset.scale = scale.value;
  view?.world.setInspection(inspecting, scale.value === 'close');
}
scale.addEventListener('change', updateHumanView);
let view: GameView | undefined;
let stopGestures: (() => void) | undefined;
let bounceTimer: number | undefined;

function equivalent(a: SceneSettings, b: SceneSettings) {
  return (Object.keys(a) as (keyof SceneSettings)[]).every(key => a[key] === b[key]);
}

function updateStatus() {
  const dirty = !equivalent(saved, draft);
  const state = errorMessage ? 'error' : dirty ? 'dirty' : 'saved';
  status.parentElement!.dataset.state = state;
  status.textContent = errorMessage || (saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved to game');
  saveButton.disabled = saving || !dirty;
  revertButton.disabled = saving || !dirty;
}

function applyDraft() {
  window.clearTimeout(bounceTimer);
  view?.world.apply(draft);
}

function edit(patch: Partial<SceneSettings>) {
  draft = { ...draft, ...patch };
  errorMessage = '';
  applyDraft();
  updateStatus();
}

function previewBounce() {
  if (!view) return;
  window.clearTimeout(bounceTimer);
  const [min, max] = limits.radius;
  const distance = (max - min) * 0.24;
  const pulse = draft.radius > max - distance ? draft.radius - distance : draft.radius + distance;
  view.world.apply({ ...draft, radius: Math.max(min, Math.min(max, pulse)) });
  bounceTimer = window.setTimeout(applyDraft, 600);
}

const refreshControls = buildControls(scenePanel, humansPanel, () => draft, edit, previewBounce);
refreshControls();

function chooseTab(human: boolean) {
  if (inspecting === human) return;
  inspecting = human;
  const url = new URL(location.href);
  url.hash = human ? 'humans' : '';
  history.replaceState(null, '', url);
  scenePanel.hidden = human;
  humansPanel.hidden = !human;
  sceneTab.setAttribute('aria-selected', String(!human));
  humansTab.setAttribute('aria-selected', String(human));
  sceneTab.tabIndex = human ? -1 : 0;
  humansTab.tabIndex = human ? 0 : -1;
  byId('preview').setAttribute('aria-label', human ? 'Human preview' : 'Scene preview');
  scenePanel.parentElement!.scrollTop = 0;
  applyDraft();
  updateHumanView();
}

sceneTab.addEventListener('click', () => chooseTab(false));
humansTab.addEventListener('click', () => chooseTab(true));
sceneTab.parentElement!.addEventListener('keydown', event => {
  if (!['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const human = event.key === 'End' || (event.key !== 'Home' && !inspecting);
  chooseTab(human);
  (human ? humansTab : sceneTab).focus();
});

byId('view-reference').addEventListener('click', () => reference.showModal());
reference.addEventListener('click', event => {
  if (event.target !== reference) return;
  const rect = reference.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
    reference.close();
  }
});

revertButton.addEventListener('click', () => {
  edit(saved);
  refreshControls();
});

saveButton.addEventListener('click', async () => {
  const submitted = { ...draft };
  saving = true;
  errorMessage = '';
  updateStatus();
  try {
    const response = await fetch('/__lab/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(submitted),
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
      throw new Error('Save failed. Check that the lab server is running and try again.');
    }
    saved = readSettings(await response.json());
    if (equivalent(draft, submitted)) {
      draft = { ...saved };
      applyDraft();
      refreshControls();
    }
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : 'Could not save game settings.';
  } finally {
    saving = false;
    updateStatus();
  }
});

import.meta.hot?.accept('../game/preferred.json', module => {
  if (!module || saving) return;
  const wasSaved = equivalent(saved, draft);
  saved = readSettings(module.default);
  if (wasSaved) {
    draft = { ...saved };
    applyDraft();
    refreshControls();
  }
  updateStatus();
});

async function startLab() {
  const next = new GameView(byId('preview'), draft, { compareHumans: true });
  try {
    await next.init();
    view = next;
    stopGestures = attachCameraGestures(view.renderer.domElement, view.world, 'lab');
    view.world.apply(draft);
    updateHumanView();
    view.start();
    previewStatus.hidden = true;
  } catch (error) {
    next.destroy();
    throw error;
  }
}

if (location.hash === '#humans') chooseTab(true);
window.addEventListener('hashchange', () => chooseTab(location.hash === '#humans'));

void startLab().catch(error => {
  previewStatus.textContent = 'Preview could not start. ' + (error instanceof Error ? error.message : String(error));
});

import.meta.hot?.dispose(() => {
  window.clearTimeout(bounceTimer);
  stopGestures?.();
  view?.destroy();
});
