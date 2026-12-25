import { currentMonsterSkin } from '../../lte/content/currentMonsterSkin';
import { Group, Light, OrthographicCamera, Vector3, type Object3D } from 'three/webgpu';
import { GameView } from '../../engine/GameView';
import { radialDecal } from '../../game/batch/DecalBatch';
import type { MonsterPerformance } from '../../lte/eventClass/godzilla-evacuation/MonsterPerformance';
import { loadMonster } from '../../lte/eventClass/godzilla-evacuation/MonsterActor';
import { MonsterStudy, type PerformanceMode } from './MonsterStudy';
import { fireStart, impactTime } from '../../lte/eventClass/godzilla-evacuation/BreathEffects';
import preferred from '../../game/preferred.json';
import { readSettings } from '../../game/settings';
import { stationLayout } from '../../game/stations/StationLayout';
import { eventSceneSettings } from '../../lte/content/eventVenue';
import { clientCatalog } from '../../lte/content/clientCatalog';
import { BUCKET_CAPACITY } from '../../lte/contract/competition';
import { EventContentLoader } from '../../lte/content/EventContentLoader';
import { DevContentSource } from '../../lte/content/ContentSource';
import { IndexedContentStore } from '../../lte/content/ContentStore';
import type { PublishedEntry } from '../../lte/content/types';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const host = element('viewport'),
  status = element('loading');
const angle = element<HTMLInputElement>('angle'),
  mouth = element<HTMLInputElement>('mouth');
const timeline = element<HTMLInputElement>('timeline'),
  motion = element<HTMLSelectElement>('motion');
const play = element<HTMLButtonElement>('play'),
  speed = element<HTMLSelectElement>('speed');
const bones = element<HTMLInputElement>('bones'),
  bake = element<HTMLInputElement>('baked');
const timeLabel = element<HTMLOutputElement>('time'),
  mouthValue = element<HTMLOutputElement>('mouth-value');
const beat = element('beat');
let settings = readSettings(preferred);
const view = new GameView(host, settings);
const { world, renderer } = view;
const figure = new Group(),
  actor = new Group();
const closeCamera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 180);
const target = new Vector3(),
  foot = new Vector3();
const hiddenForStudy = new Map<Object3D, boolean>();
const contacts: { bone: string; shadow: ReturnType<typeof world.art.shadows.part> }[] = [];
const sizeObserver = new ResizeObserver(() => schedule());
let event: ReturnType<typeof loadMonster> | undefined;
let monster: MonsterPerformance, study: MonsterStudy;
let inPlaza = false,
  playing = true,
  frame = 0,
  elapsed = 0,
  previous = 0;
let mode: PerformanceMode = 'sequence';

function setView(plaza: boolean) {
  inPlaza = plaza;
  element('sculpt').setAttribute('aria-pressed', String(!plaza));
  element('plaza').setAttribute('aria-pressed', String(plaza));
  element('turn').hidden = plaza;
  for (const [node, visible] of hiddenForStudy) node.visible = plaza && visible;
  figure.position.set(plaza ? -7.2 : 0, 0, plaza ? 1.0 : -38);
  figure.rotation.y = plaza ? -0.6 : 0;
  figure.scale.setScalar(plaza ? 1.22 : 1);
  figure.updateMatrixWorld(true);
  schedule();
}

function setMode(next: PerformanceMode) {
  mode = next;
  motion.value = mode;
  elapsed = previous = 0;
  timeline.max = String(study.duration(mode));
  timeline.disabled = play.disabled = mode === 'pose';
  setPlaying(mode !== 'pose');
}

function setPlaying(value: boolean) {
  playing = value;
  previous = 0;
  play.textContent = value ? 'Pause' : 'Play';
  schedule();
}

function describe(phase: number) {
  if (mode === 'pose') return 'Reference pose';
  const t = mode === 'sequence' ? phase - 2 * monster.walkLength : phase;
  if (mode === 'walk' || t < 0) return 'Heavy walk';
  if (t < 2.15) return 'Dorsal charge';
  if (t < fireStart) return 'Mouth charge';
  if (t < impactTime) return 'Beam release';
  return t < 4.7 ? 'Ground impact' : 'Recovery';
}

function draw() {
  const aspect = host.clientWidth / Math.max(1, host.clientHeight);
  const full = mode === 'sequence' || mode === 'breath';
  const height = Math.max(4.8, (full ? 9.5 : 6.2) / aspect);
  closeCamera.top = height / 2;
  closeCamera.bottom = -height / 2;
  closeCamera.left = (-height * aspect) / 2;
  closeCamera.right = (height * aspect) / 2;
  closeCamera.updateProjectionMatrix();
  const yaw = 0.52 + (angle.valueAsNumber * Math.PI) / 180;
  const camera = inPlaza ? world.camera : closeCamera;
  const aimCamera = () => {
    target.set(full ? 0.35 : -0.58, 1.48, 0);
    if (mode === 'sequence' && elapsed < 2 * monster.walkLength) {
      // Hold some of the framing on the target so the forward travel reads on the plain studio floor.
      target.x += 0.58 * monster.root.position.x;
      target.z += 0.58 * monster.root.position.z;
      actor.localToWorld(target);
    } else monster.root.localToWorld(target);
    closeCamera.position.set(
      target.x + Math.sin(yaw) * 32,
      target.y + (full ? 6.2 : 3.1),
      target.z + Math.cos(yaw) * 32,
    );
    closeCamera.lookAt(target);
    closeCamera.updateMatrixWorld(true);
  };
  aimCamera();
  study.sample(mode, elapsed, camera, mouth.valueAsNumber / 100, true);
  aimCamera();
  study.skeleton.visible = bones.checked;
  const phase = elapsed % study.duration(mode);
  for (const { bone, shadow } of contacts) {
    monster.bonePosition(bone, foot);
    shadow.position.set(foot.x + 0.12, 0.007, foot.z);
    shadow.opacity = (0.46 - Math.max(0, foot.y - 0.235) * 1.7) * settings.shadowStrength;
  }
  timeline.value = String(phase);
  timeLabel.value = phase.toFixed(1) + ' s';
  beat.textContent = describe(phase);
  const opening = Math.round(100 * monster.mesh.morphTargetInfluences![monster.mouthIndex]);
  mouth.value = String(opening);
  mouthValue.value = opening + '%';
  world.prepare(renderer);
  renderer.render(world.scene, camera);
}

function tick(now: number) {
  frame = 0;
  if (!study || document.hidden) return;
  if (playing && previous) elapsed += Math.min(0.12, (now - previous) / 1000) * Number(speed.value);
  if (mode === 'sequence') elapsed %= study.duration(mode);
  previous = now;
  draw();
  if (playing) schedule();
}
function schedule() {
  if (!frame && !document.hidden) frame = requestAnimationFrame(tick);
}
function visibility() {
  previous = 0;
  schedule();
}

async function init() {
  const response = await fetch('/__lte/content/published.json');
  if (!response.ok) throw Error('Could not load the LTE content ledger.');
  const { entries }: { entries: PublishedEntry[] } = await response.json();
  const ref = entries.find((e) => e.kind === 'skin' && e.id === currentMonsterSkin.id && e.version === currentMonsterSkin.version);
  if (!ref) throw Error('The current Monster Evacuation skin is missing.');
  const content = new EventContentLoader(
    new DevContentSource(),
    new IndexedContentStore(),
    clientCatalog,
    BUCKET_CAPACITY,
  );
  const skin = await content.skin(ref);
  settings = eventSceneSettings(readSettings(preferred), skin);
  world.apply(settings);
  const [bytes] = await Promise.all([content.model(ref, 'monster'), view.init()]);
  event = loadMonster({ scene: { root: actor, camera: world.camera, output: world.art.output }, asset: () => bytes });
  monster = await event.ready;
  study = new MonsterStudy(monster);
  const venue = skin.venues[0];
  world.previewLayout(
    stationLayout({ id: skin.id, layoutId: venue.layoutId, stations: venue.stationIds.map((id) => ({ id })) }),
  );
  world.update(0);
  const bodyShadow = world.art.shadows.part(
    radialDecal(1.83, 1.27, [0.22, 0.55, 0.8, 1], (t) => (1 - t * t) ** 2),
  );
  bodyShadow.position.set(0.1, 0.006, 0);
  bodyShadow.color.set(0x4f5563);
  bodyShadow.opacity = 0.3 * settings.shadowStrength;
  monster.root.add(bodyShadow);
  for (const bone of ['FootL', 'FootR']) {
    const shadow = world.art.shadows.part(
      radialDecal(0.68, 0.56, [0.22, 0.55, 0.8, 1], (t) => (1 - t * t) ** 2),
    );
    shadow.color.copy(bodyShadow.color);
    contacts.push({ bone, shadow });
    monster.root.add(shadow);
  }
  world.art.shadows.build();
  for (const node of world.scene.children) {
    if (!(node instanceof Light) && node.name !== 'Plaza floor' && node !== world.art.shadows.mesh)
      hiddenForStudy.set(node, node.visible);
  }
  figure.add(actor);
  world.scene.add(figure, study.skeleton);
  setView(true);
  const count = () => {
    renderer.info.reset();
    world.prepare(renderer);
    renderer.render(world.scene, world.camera);
    return renderer.info.render.drawCalls;
  };
  monster.root.visible = false;
  const base = count();
  monster.root.visible = true;
  study.sample('walk', 0.6, world.camera, 0, false);
  const walkCalls = count() - base;
  study.sample('breath', impactTime + 0.1, world.camera, 0, false);
  const impactCalls = count() - base;
  const geometry = monster.mesh.geometry;
  const triangles = (geometry.index?.count ?? geometry.attributes.position.count) / 3;
  element('stats').textContent =
    triangles.toLocaleString() +
    ' body triangles · +' +
    walkCalls +
    ' draws walking · +' +
    impactCalls +
    ' with target';
  setView(false);
  setMode('sequence');
  sizeObserver.observe(host);
  draw();
  status.hidden = true;
}

motion.onchange = () => setMode(motion.value as PerformanceMode);
play.onclick = () => setPlaying(!playing);
element('replay').onclick = () => {
  elapsed = 0;
  setPlaying(mode !== 'pose');
};
timeline.oninput = () => {
  setPlaying(false);
  elapsed = Math.min(timeline.valueAsNumber, study.duration(mode) - 0.0001);
  draw();
};
mouth.oninput = () => {
  if (mode !== 'pose') setMode('pose');
  schedule();
};
element<HTMLInputElement>('wire').onchange = () => {
  monster.material.wireframe = element<HTMLInputElement>('wire').checked;
  monster.material.needsUpdate = true;
  schedule();
};
bones.onchange = angle.oninput = schedule;
bake.onchange = () => {
  monster.bake(bake.checked);
  schedule();
};
element('sculpt').onclick = () => setView(false);
element('plaza').onclick = () => {
  setView(true);
};
element('face').onclick = () => {
  angle.value = '60';
  schedule();
};
element('reset').onclick = () => {
  angle.value = '0';
  schedule();
};
let drag: { x: number; start: number } | undefined;
host.onpointerdown = (e) => {
  if (inPlaza || !monster) return;
  drag = { x: e.clientX, start: angle.valueAsNumber };
  host.setPointerCapture(e.pointerId);
};
host.onpointermove = (e) => {
  if (!drag) return;
  angle.value = String(((drag.start + (e.clientX - drag.x) * 0.45 + 540) % 360) - 180);
  schedule();
};
host.onlostpointercapture = () => {
  drag = undefined;
};
document.addEventListener('visibilitychange', visibility);
void init().catch((error) => {
  status.textContent = 'Could not load the performance. ' + String(error);
  console.error(error);
});
import.meta.hot?.dispose(() => {
  cancelAnimationFrame(frame);
  sizeObserver.disconnect();
  document.removeEventListener('visibilitychange', visibility);
  study?.dispose();
  event?.dispose();
  view.destroy();
});
