import {
  Box3, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, LinearSRGBColorSpace, Matrix4, Mesh,
  MeshBasicNodeMaterial, OrthographicCamera, PlaneGeometry, RenderTarget, Scene, SRGBColorSpace, TSL,
  UnsignedByteType, Vector2, Vector3, WebGPURenderer,
} from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { setWalkerLight, walkerLighting } from '../../game/crowd/crowdMaterials';
import preferred from '../../game/preferred.json';
import { readSettings } from '../../game/settings';
import { developmentForcesWebGL } from '../../engine/rendererBackend';
import rockbiteUrl from '../logo/rockbite.glb?url';
import appQuantumUrl from '../appquantum/appquantum.glb?url';
// The side-by-side layout's own head and "ROCKBITE": tools/build-side-by-side-logo.mjs makes it from the sculpt.
import besideUrl from './rockbite-side-by-side.glb?url';

// Seconds the finished logo holds before the intro loops.
const HOLD = 1.6;
// One film frame. Every beat sits on one, and "ones and twos" makes its drawings on them.
const TICK = 1 / 24;

// Placement shared with the logo lab at /lab/logos/.
const MARK_SCALE = .78, MARK_Y = 1.5, WORD_SCALE = .83, WORD_Z = -.25, WALL_Z = -.405;
const TARGET_Y = 2.68, HALF_HEIGHT = 3.46, HALF_WIDTH = 3.48;
// The camera opens on Rockbite alone, then pulls back to the lockup.
const OPENING_ZOOM = 1.45, OPENING_RISE = .74;
// Monogram: "A" and "Q" grow and close up once the lowercase letters tuck away.
const MONOGRAM_SCALE = 1.25, MONOGRAM_A_X = -.585, MONOGRAM_Q_X = .545;
// The upper head hinges at the back of the mouth: it tips back to open, then snaps down to bite.
const JAW_HINGE_X = -.45, JAW_HINGE_Y = 2.43, JAW_OPEN = .32, JAW_CLOSE = .2;
// The whole mark squashes onto its base on the bite, and stretches a little before and after.
const SQUASH_WIDE = .13, SQUASH_SHORT = .2, STRETCH = .35;
// The pupil rides the rim of the eye. It starts looking ahead and ends where the logo has it.
const EYE_X = .6, EYE_Y = 3.93, EYE_REACH = .19, EYE_AHEAD = .35, EYE_REST = -Math.PI / 2;
// Wall shadow offset per unit of height above the wall.
const SHADOW_X = .42, SHADOW_Y = -.5, SHADOW_STRENGTH = .46;
// Side by side, as in the horizontal logo: the head stands on the left, "ROCKBITE" over "GAMES"
// on its right at TITLE_RATIO times the size they have under the head, and the name below.
const BESIDE_SCALE = .7, TITLE_RATIO = 2.56, TITLE_DEPTH = .62;
const BESIDE_GAP = .165, ROW_GAP = .127, BESIDE_BASE = 1.82;
const BESIDE_OPENING_RISE = .44, BESIDE_RISE = -.48;
// The sculpt has "ROCKBITE" fused to the head, so this layout has its own model of the two,
// in the sculpt's coordinates. Its head stands on BUST_BOTTOM.
const BUST_BOTTOM = 1.285;

const params = new URLSearchParams(location.search);
const preset = readSettings(preferred);
const output = TSL.workingToColorSpace(TSL.output, SRGBColorSpace);
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const span = (time: number, [from, to]: readonly [number, number]) => clamp((time - from) / (to - from));
const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;
const easeIn = (x: number) => x * x * x;
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const easeInOut = (x: number) => x < .5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
const snapInOut = (x: number) => x <= 0 ? 0 : x >= 1 ? 1 : x < .5 ? 2 ** (20 * x - 10) / 2 : 1 - 2 ** (10 - 20 * x) / 2;
/** Arrives, swings past and settles, like a weight on a spring. */
const spring = (x: number, damping: number, swing: number) =>
  x >= 1 ? 1 : 1 - Math.exp(-damping * x) * Math.cos(swing * x);

/** Where every moving thing is at one moment of the intro. */
interface Moment {
  /** Rockbite's turn about its vertical axis, in radians. 0 faces the camera. */
  angle: number;
  /** Rockbite's size, 0 to 1, and how far above its place it still is, 1 to 0. */
  pop: number; drop: number;
  /** -1 jaw wide open, 0 at rest, 1 bitten shut. */
  jaw: number;
  /** Where on the eye's rim the pupil sits, in radians. */
  look: number;
  /**
   * How far a letter of the name still is from its place, 1 to 0, and how much it stretches
   * along its path while it flies. `order` counts letters outward from where "App" meets "Quantum".
   */
  enter(order: number): number;
  smear(order: number): number;
  /** The lowercase letters tucking into their capital, and A and Q closing up, both 0 to 1. */
  tuck: number; close: number;
  /** The camera's pull back from Rockbite to the lockup, 0 to 1. */
  pull: number;
  /** Side by side only: the head's slide from the middle of the frame to its place on the left, 0 to 1. */
  shift: number;
  /**
   * Side by side only: how far a row of the title still lies flat, 1 to 0, and its size, 0 to 1.
   * Row 0 is "ROCKBITE", row 1 is "GAMES".
   */
  raise(row: number): number;
  grow(row: number): number;
}
/** A layout and its timing. */
interface Intro {
  /** Seconds from the first frame to the finished lockup. */
  duration: number;
  /** The head on the left with the title beside it. Otherwise the title is under the head. */
  beside: boolean;
  /** The motion drawn on ones and twos, and the same motion with a fresh drawing on every screen frame. */
  drawn(time: number): Moment;
  smooth(time: number): Moment;
}
type Beat = readonly [number, number];
type Beats = Record<'turn' | 'drop' | 'pop' | 'jawOpen' | 'chomp' | 'impact' | 'jawRecover' | 'camera' | 'name' | 'eye', Beat>
  & Partial<Record<'tuck' | 'monogram' | 'slide' | 'title', Beat>>;
/** How the name arrives: the curve of its slide, how far each letter trails the one ahead, its stretch. */
interface Entrance { lag: number; remaining(x: number): number; smear(x: number): number }

// The opening both intros share: Rockbite turns in and settles, opens its jaw, holds it, bites,
// and springs back while the camera pulls back from it.
const opening = {
  turn: [0, 16 * TICK], drop: [0, 8 * TICK], pop: [0, 6 * TICK],
  jawOpen: [15 * TICK, 19 * TICK], chomp: [21 * TICK, 22 * TICK], impact: [22 * TICK, 26 * TICK],
  jawRecover: [26 * TICK, 35 * TICK],
  camera: [29 * TICK, 34 * TICK],
} as const;
// Stacked: the name slides in under the title. The pupil drops while the name is still landing,
// and the name folds into "AQ". Only these beats run at double speed, including letter lag.
const aqTick = TICK / 2;
const aqStart = 32 * TICK;
const aqTime = (offset: number) => aqStart + offset * aqTick;
// Damped return from rest so the reversal follows an arc without a jump in speed.
const rowEase = (x: number) => x >= 1 ? 1 : 1 - Math.exp(-6 * x) * (Math.cos(6 * x) + Math.sin(6 * x));
const stackedBeats: Beats = {
  ...opening,
  name: [aqStart, aqTime(9)],
  eye: [aqTime(7), aqTime(12)],
  tuck: [aqTime(14), aqTime(19)], monogram: [aqTime(14), aqTime(20)],
};
// Side by side: the head steps aside as the camera pulls back, "ROCKBITE" and "GAMES" stand up
// beside it, and the name slides in below and stays whole.
const besideBeats: Beats = {
  ...opening,
  slide: [29 * TICK, 35 * TICK],
  title: [31 * TICK, 39 * TICK],
  name: [35 * TICK, 44 * TICK],
  eye: [42 * TICK, 47 * TICK],
};
// "GAMES" stands up this long after "ROCKBITE", and each row reaches full size this fast.
const ROW_LAG = 2 * TICK, ROW_GROW = 5 * TICK;

const flowing = (beats: Beats, entrance: Entrance) => (time: number): Moment => {
  // Anticipation: the jaw opens, then keeps drifting open until the bite.
  const open = easeOut(span(time, beats.jawOpen)) + .08 * span(time, [beats.jawOpen[1], beats.chomp[0]]);
  // The bite lands deepest on impact and relaxes into the held squash.
  const impact = span(time, beats.impact);
  const shut = 1 + .22 * Math.exp(-6 * impact) * Math.cos(8 * impact);
  const arrival = (order: number) => span(time - order * entrance.lag, beats.name);
  const { tuck, monogram, slide, title } = beats;
  return {
    angle: mix(-Math.PI / 2, 0, spring(span(time, beats.turn) ** 2.2, 6.5, 8)),
    pop: easeOut(span(time, beats.pop)),
    drop: 1 - easeOut(span(time, beats.drop)),
    jaw: mix(-open, shut, easeIn(span(time, beats.chomp))) * (1 - spring(span(time, beats.jawRecover), 5.5, 10)),
    look: mix(EYE_AHEAD, EYE_REST, spring(span(time, beats.eye) ** 1.4, 7, 8)),
    enter: order => entrance.remaining(arrival(order)),
    smear: order => entrance.smear(arrival(order)),
    tuck: tuck ? easeInOut(span(time, tuck)) : 0,
    close: monogram ? easeInOut(span(time, monogram)) : 0,
    pull: snapInOut(span(time, beats.camera)),
    shift: slide ? easeInOut(span(time, slide)) : 0,
    // Each row stands up the way the head turns in: past upright, then back.
    raise: row => title ? 1 - spring(span(time - row * ROW_LAG, title) ** 1.5, 6.5, 8) : 0,
    grow: row => title ? easeOut(span(time - row * ROW_LAG, [title[0], title[0] + ROW_GROW])) : 1,
  };
};

/**
 * Plays a motion the way stepped animation is drawn. Each part of the picture gets its own
 * drawings: a new one on every film frame while it moves fast, on every second frame while it
 * moves slowly, on every third while it barely moves. The parts change on different frames, and
 * the camera moves on every frame, so the picture never freezes as a whole.
 */
const stepped = (smooth: (time: number) => Moment, duration: number) => {
  const last = Math.round(duration / TICK);
  const exposures = (offset: number, motion: (from: Moment, to: Moment) => number) => {
    const shown: number[] = [];
    let drawing = -offset;
    for (let tick = 0; tick <= last; tick++) {
      const speed = motion(smooth((tick - 1) * TICK), smooth(tick * TICK));
      const hold = speed > .1 ? 1 : speed > .02 ? 2 : 3;
      if (tick - drawing >= hold || tick === last) drawing = tick;
      shown.push(Math.max(0, drawing) * TICK);
    }
    return shown;
  };
  const body = exposures(0, (from, to) => Math.abs(to.angle - from.angle) + .3 * Math.abs(to.jaw - from.jaw)
    + Math.abs(to.pop - from.pop) + Math.abs(to.drop - from.drop) + Math.abs(to.shift - from.shift));
  const title = exposures(0, (from, to) => Math.abs(to.raise(0) - from.raise(0)) + Math.abs(to.raise(1) - from.raise(1))
    + Math.abs(to.grow(0) - from.grow(0)) + Math.abs(to.grow(1) - from.grow(1)));
  const name = exposures(1, (from, to) => 2 * Math.abs(to.enter(0) - from.enter(0))
    + 2 * Math.abs(to.enter(6) - from.enter(6)) + Math.abs(to.tuck - from.tuck) + Math.abs(to.close - from.close));
  const eye = exposures(1, (from, to) => Math.abs(to.look - from.look));
  return (time: number): Moment => {
    const tick = Math.min(last, Math.max(0, Math.floor(time / TICK + 1e-6)));
    const word = smooth(name[tick]), rows = smooth(title[tick]);
    return {
      ...smooth(body[tick]),
      look: smooth(eye[tick]).look,
      enter: word.enter, smear: word.smear, tuck: word.tuck, close: word.close,
      raise: rows.raise, grow: rows.grow,
      pull: smooth(tick * TICK).pull,
    };
  };
};

// The name slides in from the edge of the frame and slows into place, so it is seen arriving.
// Each letter trails the one ahead by a third of a frame and stretches while it is moving fast.
const trailing: Entrance = {
  lag: TICK / 3,
  remaining: x => (1 - x) ** 3,
  smear: x => x <= 0 || x >= 1 ? 0 : .6 * (1 - x) ** 2,
};

const intro = (beats: Beats, duration: number, beside: boolean): Intro => {
  const smooth = flowing(beats, beside ? trailing : { ...trailing, lag: aqTick / 3 });
  return { duration, beside, smooth, drawn: stepped(smooth, duration) };
};
const intros = {
  stacked: intro(stackedBeats, aqTime(22), false),
  beside: intro(besideBeats, 50 * TICK, true),
  rows: intro({ ...stackedBeats, eye: [aqTime(10), aqTime(17)] }, aqTime(22), false),
};

interface Part { mesh: Mesh; home: Vector3; size: Vector3 }

/** The Rockbite sculpt is one mesh. Its loose pieces are split out so they can move on their own. */
function splitIslands(source: BufferGeometry) {
  const position = source.getAttribute('position'), normal = source.getAttribute('normal');
  const index = source.getIndex()!;
  const welded = new Int32Array(position.count);
  const seen = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map(v => Math.round(v * 1e4)).join();
    let id = seen.get(key);
    if (id === undefined) seen.set(key, id = seen.size);
    welded[i] = id;
  }
  const parent = Int32Array.from({ length: seen.size }, (_, i) => i);
  const root = (node: number) => {
    while (parent[node] !== node) node = parent[node] = parent[parent[node]];
    return node;
  };
  for (let i = 0; i < index.count; i += 3) {
    const a = root(welded[index.getX(i)]);
    parent[root(welded[index.getX(i + 1)])] = a;
    parent[root(welded[index.getX(i + 2)])] = a;
  }
  const islands = new Map<number, number[]>();
  for (let i = 0; i < index.count; i += 3) {
    const island = root(welded[index.getX(i)]);
    let corners = islands.get(island);
    if (!corners) islands.set(island, corners = []);
    corners.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  }
  return [...islands.values()].map(corners => {
    const remap = new Map<number, number>();
    const positions: number[] = [], normals: number[] = [];
    const indices = corners.map(corner => {
      let next = remap.get(corner);
      if (next === undefined) {
        remap.set(corner, next = remap.size);
        positions.push(position.getX(corner), position.getY(corner), position.getZ(corner));
        normals.push(normal.getX(corner), normal.getY(corner), normal.getZ(corner));
      }
      return next;
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
    geometry.setIndex(indices);
    return geometry;
  });
}

/** Moves a geometry to its own centre so the mesh scales and turns about itself. */
function centred(geometry: BufferGeometry, material: MeshBasicNodeMaterial): Part {
  geometry.computeBoundingBox();
  const home = geometry.boundingBox!.getCenter(new Vector3());
  const size = geometry.boundingBox!.getSize(new Vector3());
  geometry.translate(-home.x, -home.y, -home.z);
  const mesh = new Mesh(geometry, material);
  mesh.position.copy(home);
  mesh.frustumCulled = false;
  return { mesh, home, size };
}

async function openIntro() {
  const host = document.querySelector<HTMLElement>('#viewport')!;
  const renderer = new WebGPURenderer({
    antialias: true, alpha: false, outputBufferType: UnsignedByteType, forceWebGL: developmentForcesWebGL(),
  });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  const loader = new GLTFLoader();
  const [, rockbite, appQuantum, besideModel] = await Promise.all([
    renderer.init(), loader.loadAsync(rockbiteUrl), loader.loadAsync(appQuantumUrl), loader.loadAsync(besideUrl),
  ]);
  host.append(renderer.domElement);

  const scene = new Scene();
  const background = new Color(params.has('splash') ? '#f8eddf' : preset.floorColor);
  const clear = background.clone().convertLinearToSRGB();
  const light = TSL.uniform(setWalkerLight(new Vector3(), preset.lightAngle * Math.PI / 180));
  const { diffuse, sheen } = walkerLighting(TSL.normalWorld.dot(light), TSL.float(preset.contrast));
  const surfaceColor = TSL.materialColor.rgb.mul(diffuse).add(sheen);
  const pigments = new Map<number, MeshBasicNodeMaterial>();
  const pigment = (color: Color) => {
    let material = pigments.get(color.getHex());
    if (!material) {
      material = new MeshBasicNodeMaterial({ color });
      material.colorNode = surfaceColor;
      material.outputNode = output;
      pigments.set(color.getHex(), material);
    }
    return material;
  };

  // Rockbite: head (with the ROCKBITE row), rock, pebbles, pupil and the GAMES letters.
  const mark = new Group();
  const charcoal = pigment(new Color(preset.humanColor));
  let sculpt: Mesh | undefined;
  rockbite.scene.traverse(object => { if (object instanceof Mesh) sculpt = object; });
  const islands = splitIslands(sculpt!.geometry).sort((a, b) =>
    b.getAttribute('position').count - a.getAttribute('position').count);
  const headGeometry = islands[0];
  const head = new Mesh(headGeometry, charcoal);
  head.frustumCulled = false;
  const loose = islands.slice(1).map(island => centred(island, charcoal));
  const rock = loose.find(part => part.size.y > .8)!;
  const pupil = loose.find(part => part.home.y > 3.5)!;
  const pebbles = loose.filter(part => part !== rock && part !== pupil && part.home.y > 1);
  const games = loose.filter(part => part.home.y < 1);
  // Side by side, the head stands without the ROCKBITE row.
  const besidePart = (name: string) => (besideModel.scene.getObjectByName(name) as Mesh).geometry;
  const bust = new Mesh(besidePart('head'), charcoal);
  bust.frustumCulled = false;
  mark.add(head, bust, ...loose.map(part => part.mesh));
  scene.add(mark);

  // Side by side, "ROCKBITE" and "GAMES" are two rows of their own, each turning about its middle.
  const titleScale = BESIDE_SCALE * TITLE_RATIO;
  headGeometry.computeBoundingBox();
  const headWidth = headGeometry.boundingBox!.max.x - headGeometry.boundingBox!.min.x;
  const lockupWidth = headWidth * BESIDE_SCALE + BESIDE_GAP + headWidth * titleScale;
  const headX = (headWidth * BESIDE_SCALE - lockupWidth) / 2;
  const titleRow = (parts: Part[], meshes: Mesh[], base: number) => {
    const box = new Box3();
    parts.forEach(part => box.expandByPoint(part.home.clone().addScaledVector(part.size, .5))
      .expandByPoint(part.home.clone().addScaledVector(part.size, -.5)));
    const centre = box.getCenter(new Vector3()), height = (box.max.y - box.min.y) * titleScale;
    const group = new Group();
    meshes.forEach((mesh, index) => {
      mesh.position.copy(parts[index].home).sub(centre);
      mesh.frustumCulled = false;
      group.add(mesh);
    });
    scene.add(group);
    return { group, meshes, height, x: (lockupWidth - (box.max.x - box.min.x) * titleScale) / 2, y: base + height / 2 };
  };
  const gamesRow = titleRow(games, games.map(part => new Mesh(part.mesh.geometry, charcoal)), BESIDE_BASE);
  const titleTop = centred(besidePart('rockbite'), charcoal);
  const rows = [titleRow([titleTop], [titleTop.mesh], BESIDE_BASE + gamesRow.height + ROW_GAP), gamesRow];
  // Both heads open and shut their jaw by bending their own vertices.
  const jaws = [head, bust].map(mesh => {
    const position = mesh.geometry.getAttribute('position') as BufferAttribute;
    const normal = mesh.geometry.getAttribute('normal') as BufferAttribute;
    return { mesh, position, normal, restPosition: Float32Array.from(position.array), restNormal: Float32Array.from(normal.array) };
  });

  // AppQuantum: one mesh per letter, already separate in the model.
  const word = new Group();
  word.scale.setScalar(WORD_SCALE);
  word.position.z = WORD_Z;
  const letters: Part[] = [];
  [...appQuantum.scene.children].sort((a, b) => Number(a.name.split('-')[1]) - Number(b.name.split('-')[1]))
    .forEach(child => {
      if (!(child instanceof Mesh)) return;
      const letter = centred(child.geometry, letters.length < 3 ? pigment(child.material.color) : charcoal);
      letters.push(letter);
      word.add(letter.mesh);
    });
  scene.add(word);
  const capitalA = letters[0], capitalQ = letters[3];

  // Shadows: every part is drawn again, flattened onto the wall along the light, into a small
  // target that the wall blurs. The baked lab shadow cannot follow moving parts.
  const shadowScene = new Scene();
  const ink = new MeshBasicNodeMaterial({ color: 0, side: DoubleSide });
  const casters = [
    head, bust, ...loose.map(part => part.mesh), ...rows.flatMap(row => row.meshes), ...letters.map(part => part.mesh),
  ].map(source => {
    const shadow = new Mesh(source.geometry, ink);
    shadow.matrixAutoUpdate = false;
    shadow.frustumCulled = false;
    shadowScene.add(shadow);
    return { source, shadow };
  });
  const flatten = new Matrix4().set(
    1, 0, SHADOW_X, -SHADOW_X * WALL_Z,
    0, 1, SHADOW_Y, -SHADOW_Y * WALL_Z,
    0, 0, .001, WALL_Z * .999,
    0, 0, 0, 1,
  );
  const target = new RenderTarget(4, 4, { depthBuffer: true });
  const texel = TSL.uniform(new Vector2());
  const taps: [number, number, number][] = [];
  for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) taps.push([x, y, Math.exp(-(x * x + y * y) / 6)]);
  const total = taps.reduce((sum, tap) => sum + tap[2], 0);
  const lit = taps.map(([x, y, weight]) =>
    TSL.texture(target.texture, TSL.screenUV.add(TSL.vec2(x, y).mul(texel))).r.mul(weight / total))
    .reduce((sum, tap) => sum.add(tap));
  const wallMaterial = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
  wallMaterial.colorNode = TSL.mix(
    TSL.uniform(background), TSL.uniform(new Color('#b9a48e')), TSL.float(1).sub(lit).mul(SHADOW_STRENGTH));
  wallMaterial.outputNode = output;
  const wall = new Mesh(new PlaneGeometry(60, 60).translate(0, TARGET_Y, WALL_Z), wallMaterial);
  wall.renderOrder = -1;
  scene.add(wall);

  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 80);
  camera.position.set(1.25, TARGET_Y + 1.45, 13);
  camera.lookAt(0, TARGET_Y, 0);
  let aspect = 1;

  // The intro on screen, and whether it plays smooth in place of on ones and twos.
  const layout = params.get('layout');
  let showing = layout === 'rows' ? intros.rows : layout === 'stacked' ? intros.stacked : intros.beside;
  let smooth = params.has('smooth');
  // The edges of "App" and "Quantum" that meet in the middle of the name.
  const seam = [letters[2].home.x + letters[2].size.x / 2, letters[3].home.x - letters[3].size.x / 2];
  const middle = (first: Part, last: Part) =>
    (first.home.x - first.size.x / 2 + last.home.x + last.size.x / 2) / 2;
  const appCentre = middle(capitalA, letters[2]), quantumCentre = middle(capitalQ, letters[letters.length - 1]);
  // Keep the letter spacing through the pass. App lifts clear of Quantum in depth
  // before the silhouettes cross, then both curve back to the centre on separate rows.
  const crossWords = (time: number, reach: number) => {
    const beat = ((smooth ? time : Math.floor(time / TICK + 1e-6) * TICK) - aqStart) / aqTick;
    const arrive = easeOut(clamp(beat / 6));
    const windup = easeInOut(clamp((beat - 6) / 2));
    const pass = clamp((beat - 8) / 6);
    const cross = .5 - .5 * Math.cos(Math.PI * pass);
    const lift = easeInOut(clamp((beat - 8) / 2)) * (1 - easeInOut(clamp((beat - 16) / 4)));
    const split = rowEase(clamp((beat - 13) / 8));
    const settle = rowEase(clamp((beat - 14.5) / 7.5));
    const stretch = 1 + .1 * Math.sin(Math.PI * pass) - .045 * windup * (1 - cross);
    for (let i = 0; i < letters.length; i++) {
      const { mesh, home } = letters[i];
      const app = i < 3, side = app ? 1 : -1;
      const centre = app ? appCentre : quantumCentre;
      const entry = -side * (reach + seam[app ? 0 : 1] + .35) * (1 - arrive);
      const x = mix(centre - side * .15 * windup, side * (app ? 2.29 : 1.31), cross) * (1 - settle);
      const y = (app ? .42 : -.69) * split;
      mesh.visible = true;
      mesh.position.set(x + (home.x - centre) * stretch + entry, home.y + y, app ? .48 * lift : 0);
      mesh.scale.set(stretch, 1 / stretch, 1);
    }
  };
  const pose = (time: number) => {
    const { angle, pop, drop, jaw, look, enter, smear, tuck, close, pull, shift, raise, grow } = (smooth ? showing.smooth : showing.drawn)(time);
    const apart = showing.beside;
    head.visible = !apart;
    bust.visible = apart;
    games.forEach(part => part.mesh.visible = !apart);
    // Rockbite arrives edge-on, so its thickness reads first, swings round to face us, and bites.
    const press = jaw > 0 ? jaw : jaw * STRETCH;
    const markScale = apart ? BESIDE_SCALE : MARK_SCALE;
    const scale = markScale * pop, tall = scale * (1 - SQUASH_SHORT * press);
    mark.rotation.y = angle;
    mark.scale.set(scale * (1 + SQUASH_WIDE * press), tall, scale);
    // The sculpt lifts off the wall while it turns so its edges clear the wall.
    const lift = Math.abs(Math.sin(angle)) * .95 * markScale;
    // Side by side, the head stands on its own underside, in the middle until the title needs the room.
    if (apart) mark.position.set(headX * shift, BESIDE_BASE - BUST_BOTTOM * tall + drop * .6, lift);
    else mark.position.set(0, MARK_Y + drop * .6, lift);
    rows.forEach((row, index) => {
      const turn = -Math.PI / 2 * raise(index), size = titleScale * grow(index);
      row.group.rotation.x = turn;
      row.group.scale.set(size, size, size * TITLE_DEPTH);
      row.group.position.set(row.x, row.y, Math.abs(Math.sin(turn)) * row.height * .3);
      row.meshes.forEach(mesh => mesh.visible = apart && size > .001);
    });

    const bend = -jaw * (jaw > 0 ? JAW_CLOSE : JAW_OPEN), cos = Math.cos(bend), sin = Math.sin(bend);
    for (const { mesh, position, normal, restPosition, restNormal } of jaws) {
      if (!mesh.visible) continue;
      for (let i = 0; i < position.count; i++) {
        const x = restPosition[i * 3], y = restPosition[i * 3 + 1];
        const weight = clamp((y - JAW_HINGE_Y + .35) / .9);
        const blend = weight * weight * (3 - 2 * weight);
        const dx = x - JAW_HINGE_X, dy = y - JAW_HINGE_Y;
        position.setXY(i, x + (dx * cos - dy * sin - dx) * blend, y + (dx * sin + dy * cos - dy) * blend);
        const nx = restNormal[i * 3], ny = restNormal[i * 3 + 1];
        normal.setXY(i, nx + (nx * cos - ny * sin - nx) * blend, ny + (nx * sin + ny * cos - ny) * blend);
      }
      position.needsUpdate = normal.needsUpdate = true;
    }
    const crush = Math.max(0, jaw);
    rock.mesh.scale.set(1 + .1 * crush, 1 - .22 * crush, 1);
    pebbles.forEach(pebble => pebble.mesh.position.copy(pebble.home)
      .addScaledVector(new Vector3().subVectors(pebble.home, rock.home).setZ(0).normalize(), crush * .14));

    // One eye move, alone and one way: once the name has landed the pupil rolls down the rim to
    // look at it, which is where the logo has it. Until then it sits still on the head.
    const eyeX = EYE_X + Math.cos(look) * EYE_REACH - JAW_HINGE_X;
    const eyeY = EYE_Y + Math.sin(look) * EYE_REACH - JAW_HINGE_Y;
    pupil.mesh.position.set(
      JAW_HINGE_X + eyeX * cos - eyeY * sin, JAW_HINGE_Y + eyeX * sin + eyeY * cos, pupil.home.z);

    // "App" from the left and "Quantum" from the right meet. Then both halves do the same thing:
    // the lowercase letters slide into their capital and shrink away, and A and Q close up.
    const twoRows = showing === intros.rows;
    const reach = Math.max(HALF_HEIGHT, HALF_WIDTH / aspect) * aspect / WORD_SCALE / (twoRows ? .92 : 1);
    if (twoRows) crossWords(time, reach);
    else letters.forEach((letter, index) => {
      const amber = index < 3;
      const order = amber ? 2 - index : index - 3;
      const travel = reach + (amber ? seam[0] : -seam[1]) + .3;
      const offset = (amber ? -travel : travel) * enter(order);
      const stretch = 1 + smear(order);
      const capital = amber ? capitalA : capitalQ;
      const capitalX = mix(capital.home.x, amber ? MONOGRAM_A_X : MONOGRAM_Q_X, close);
      const size = letter === capital ? mix(1, MONOGRAM_SCALE, close) : 1 - tuck;
      letter.mesh.position.set((letter === capital ? capitalX : mix(letter.home.x, capitalX, tuck)) + offset, letter.home.y, 0);
      letter.mesh.scale.set(size * stretch, size, size);
      letter.mesh.visible = size > .001;
    });

    // Camera: close on Rockbite, then one snap back and down to the lockup.
    const zoom = mix(OPENING_ZOOM, twoRows ? .92 : 1, pull);
    const rise = apart ? mix(BESIDE_OPENING_RISE, BESIDE_RISE, pull) : mix(OPENING_RISE, twoRows ? -.21 : 0, pull);
    const halfHeight = Math.max(HALF_HEIGHT, HALF_WIDTH / aspect) / zoom;
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = rise + halfHeight;
    camera.bottom = rise - halfHeight;
    camera.updateProjectionMatrix();
  };

  const draw = (time: number) => {
    pose(time);
    scene.updateMatrixWorld(true);
    casters.forEach(({ source, shadow }) => {
      shadow.visible = source.visible;
      shadow.matrix.multiplyMatrices(flatten, source.matrixWorld);
      shadow.matrixWorldNeedsUpdate = true;
    });
    renderer.setRenderTarget(target);
    renderer.setClearColor(0xffffff);
    renderer.render(shadowScene, camera);
    renderer.setRenderTarget(null);
    renderer.setClearColor(clear);
    renderer.render(scene, camera);
  };

  let started = performance.now();
  let scrubbed: number | undefined;
  const size = (width: number, height: number, pixelRatio: number) => {
    aspect = width / height;
    renderer.setDrawingBufferSize(width, height, pixelRatio);
    const shadowHeight = Math.round(height * pixelRatio / 3);
    target.setSize(Math.round(shadowHeight * aspect), shadowHeight);
    // One tap step, as a fraction of the frame, so the blur keeps its width at any size.
    texel.value.set(.0038 / aspect, .0038);
  };
  const resize = () => size(host.clientWidth, host.clientHeight, Math.min(window.devicePixelRatio, 2));
  new ResizeObserver(resize).observe(host);
  resize();
  const replay = () => {
    if (scrubbed !== undefined) resize();
    scrubbed = undefined;
    started = performance.now();
  };
  // "Layout" switches between the two lockups. "Smooth" swaps the ones-and-twos drawings for a
  // fresh drawing on every screen frame.
  const arrange = document.querySelector<HTMLButtonElement>('#layout')!;
  const fluid = document.querySelector<HTMLButtonElement>('#smooth')!;
  const label = () => {
    arrange.textContent = showing === intros.rows ? 'Layout: two rows' : showing.beside ? 'Layout: side by side' : 'Layout: stacked';
    fluid.textContent = smooth ? 'Smooth: on' : 'Smooth: off';
    fluid.setAttribute('aria-pressed', String(smooth));
  };
  label();
  arrange.addEventListener('click', () => {
    showing = showing.beside ? intros.stacked : showing === intros.stacked ? intros.rows : intros.beside;
    label();
    replay();
  });
  fluid.addEventListener('click', () => {
    smooth = !smooth;
    label();
    replay();
  });
  document.querySelector('#replay')!.addEventListener('click', replay);
  renderer.domElement.addEventListener('pointerdown', replay);
  renderer.setAnimationLoop(() => {
    if (scrubbed !== undefined) return;
    const time = (performance.now() - started) / 1000;
    if (time > showing.duration + HOLD) started = performance.now();
    draw(Math.min(time, showing.duration));
  });
  // Frame-accurate stills for reference renders: logoIntro.seek(seconds) draws that moment.
  Object.assign(window, {
    logoIntro: {
      durations: { stacked: intros.stacked.duration, beside: intros.beside.duration, rows: intros.rows.duration },
      seek(time: number, width?: number, height?: number, layout?: keyof typeof intros, playSmooth = smooth) {
        scrubbed = time;
        if (layout) showing = intros[layout];
        smooth = playSmooth;
        label();
        if (width && height) size(width, height, 1);
        draw(time);
      },
    },
  });
  document.querySelector('#status')!.remove();
}

openIntro().catch(error => {
  console.error(error);
  document.querySelector('#status')!.textContent = 'The intro could not load. Reload to try again.';
});
