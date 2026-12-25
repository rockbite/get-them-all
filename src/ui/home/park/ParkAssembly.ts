import { BufferGeometry, Euler, Float32BufferAttribute, Group, Matrix4, Mesh, Quaternion, Vector3 } from 'three/webgpu';
import { clamp01, plotTop, smooth } from '../../../game/park/ParkRideShapes';
import type { ParkAttraction } from '../../../game/park/ParkCatalog';
import { ParkMaterials, parkColors as C, type ParkPieceRange } from './ParkGeometry';
import type { RideModel } from './ParkRideModels';

interface Source { geometry: BufferGeometry; matrix: Matrix4; color: number; start: number; count: number }
interface Piece { part: number; sources: Source[]; home: Vector3; size: Vector3; rest: Vector3; tilt: Quaternion }
interface Flight { piece: Piece; node: Group; meshes: Mesh[]; start: number; landed: number }
export interface PieceLanding { x: number; y: number; z: number; radius: number; index: number; total: number }

const flightTime = .68, settleTime = .42;
const point = new Vector3(), scratch = new Matrix4(), one = new Vector3(1, 1, 1), axis = new Vector3(0, 1, 0), turn = new Quaternion();

function rebuild(sources: readonly Source[], place: (source: Source) => Matrix4) {
  let total = 0;
  for (const s of sources) total += s.count;
  const positions = new Float32Array(total * 3), normals = new Float32Array(total * 3), tones = new Float32Array(total * 3);
  let at = 0;
  for (const s of sources) {
    const p = s.geometry.getAttribute('position'), n = s.geometry.getAttribute('normal'), c = s.geometry.getAttribute('color'), m = place(s);
    for (let i = s.start; i < s.start + s.count; i++, at += 3) {
      point.fromBufferAttribute(p, i).applyMatrix4(m).toArray(positions, at);
      point.fromBufferAttribute(n, i).transformDirection(m).toArray(normals, at);
      tones[at] = c.getX(i); tones[at + 1] = c.getY(i); tones[at + 2] = c.getZ(i);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(tones, 3));
  return geometry;
}

/**
 * The unfinished ride, lying in dusty pieces on its plot. Paid parts wake up, regain their colour, swoop
 * overhead and slam into place one after another. Waiting rubble is a single merged draw.
 */
export class ParkAssembly {
  readonly root = new Group();
  private readonly pieces: Piece[] = [];
  private rubble?: Mesh;
  private flights: Flight[] = [];
  private clock = -1;
  private end = 0;
  get busy() { return this.clock >= 0; }

  constructor(private readonly materials: ParkMaterials, ride: ParkAttraction, model: RideModel, private readonly landed: (landing: PieceLanding) => void) {
    const space = new Matrix4(), low = new Vector3(), high = new Vector3();
    model.root.updateWorldMatrix(true, true); space.copy(model.root.matrixWorld).invert();
    ride.parts.forEach((part, index) => {
      for (const key of part.visuals) for (const group of model.parts[key]) {
        const found = new Map<number, Piece>();
        group.traverse(object => {
          if (!(object instanceof Mesh)) return;
          const matrix = new Matrix4().multiplyMatrices(space, object.matrixWorld);
          for (const range of object.userData.pieces as ParkPieceRange[]) {
            let piece = found.get(range.piece);
            if (!piece) { piece = { part: index, sources: [], home: new Vector3(), size: new Vector3(), rest: new Vector3(), tilt: new Quaternion() }; found.set(range.piece, piece); this.pieces.push(piece); }
            piece.sources.push({ geometry: object.geometry, matrix, color: object.userData.color, start: range.start, count: range.count });
          }
        });
        for (const piece of found.values()) {
          low.setScalar(Infinity); high.setScalar(-Infinity);
          for (const s of piece.sources) for (let i = s.start; i < s.start + s.count; i++) {
            point.fromBufferAttribute(s.geometry.getAttribute('position'), i).applyMatrix4(s.matrix); low.min(point); high.max(point);
          }
          piece.home.addVectors(low, high).multiplyScalar(.5); piece.size.subVectors(high, low);
        }
      }
    });
    this.scatter(ride.footprint.width, ride.footprint.depth);
  }

  private scatter(width: number, depth: number) {
    const count = this.pieces.length;
    this.pieces.forEach((piece, i) => {
      const { size, home } = piece, noise = (k: number) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5; return v - Math.floor(v) - .5; };
      if (Math.max(size.x, size.z) > 2.5) {
        // Big bodies stay where they collapsed, mostly sunk into the plot.
        piece.rest.set(home.x + noise(1) * .4, plotTop - size.y * .5 + Math.min(.62, size.y * .42), home.z + noise(2) * .3);
        piece.tilt.setFromEuler(new Euler(noise(3) * .24, noise(4) * .4, noise(5) * .24));
        return;
      }
      const a = i * 2.39996 + .6, r = .42 + .4 * Math.sqrt((i + .5) / count);
      const lying = size.y > Math.max(size.x, size.z) * 1.15, thick = lying ? Math.min(size.x, size.z) : size.y;
      piece.rest.set(Math.sin(a) * width * .5 * r, plotTop + thick * (.12 + .2 * Math.abs(noise(6))), Math.cos(a) * depth * .5 * r);
      piece.tilt.setFromEuler(new Euler((lying ? Math.PI / 2 : 0) + noise(3) * .7, noise(4) * 6, noise(5) * .7, 'YXZ'));
    });
  }

  /** Show every part from `completed` onward as waiting rubble. */
  showRubble(completed: number) {
    this.rubble?.geometry.dispose(); this.rubble?.removeFromParent(); this.rubble = undefined;
    const sources: Source[] = [], owner = new Map<Source, Piece>();
    for (const piece of this.pieces) if (piece.part >= completed) for (const s of piece.sources) { sources.push(s); owner.set(s, piece); }
    if (!sources.length) return;
    const placed = new Matrix4();
    this.rubble = new Mesh(rebuild(sources, s => {
      const piece = owner.get(s)!;
      return placed.compose(piece.rest, piece.tilt, one).multiply(scratch.makeTranslation(-piece.home.x, -piece.home.y, -piece.home.z)).multiply(s.matrix);
    }), this.materials.get(C.dust));
    this.root.add(this.rubble);
  }

  /** Launch one part. Returns the time until its last piece has settled. */
  begin(part: number, lead: number) {
    this.finishFlights();
    this.showRubble(part + 1);
    const pieces = this.pieces.filter(p => p.part === part)
      .sort((a, b) => a.home.y - a.size.y / 2 - b.home.y + b.size.y / 2 || Math.atan2(a.home.x, a.home.z) - Math.atan2(b.home.x, b.home.z));
    const stagger = Math.min(.17, 1.35 / Math.max(1, pieces.length));
    this.flights = pieces.map((piece, i) => {
      const node = new Group(), colors = new Map<number, Source[]>(), meshes: Mesh[] = [];
      for (const s of piece.sources) colors.set(s.color, [...colors.get(s.color) ?? [], s]);
      const back = new Matrix4().makeTranslation(-piece.home.x, -piece.home.y, -piece.home.z), local = new Matrix4();
      for (const [color, sources] of colors) {
        const mesh = new Mesh(rebuild(sources, s => local.multiplyMatrices(back, s.matrix)), this.materials.wake(color));
        mesh.userData.wake = 0; meshes.push(mesh); node.add(mesh);
      }
      node.position.copy(piece.rest); node.quaternion.copy(piece.tilt); this.root.add(node);
      return { piece, node, meshes, start: lead + i * stagger, landed: -1 };
    });
    this.clock = 0;
    this.end = lead + Math.max(0, pieces.length - 1) * stagger + flightTime + settleTime;
    return this.end;
  }

  update(dt: number) {
    if (this.clock < 0) return;
    this.clock += dt;
    for (let i = 0; i < this.flights.length; i++) {
      const f = this.flights[i], { piece, node } = f, time = this.clock - f.start;
      if (time < 0) {
        // Everything still waiting trembles harder as its moment comes.
        const shake = clamp01(1 + time / .45) * .045;
        node.position.set(piece.rest.x + Math.sin(this.clock * 61 + i) * shake, piece.rest.y + Math.abs(Math.sin(this.clock * 47 + i * 2)) * shake, piece.rest.z);
        continue;
      }
      const t = Math.min(1, time / flightTime), hover = 1.35 + Math.min(1, piece.size.y * .2);
      const rise = smooth(clamp01(t / .66)), fall = clamp01((t - .66) / .34) ** 2.4;
      const swirl = Math.sin(rise * Math.PI) * .85, angle = Math.atan2(piece.home.x - piece.rest.x, piece.home.z - piece.rest.z) + Math.PI / 2;
      node.position.set(piece.rest.x + (piece.home.x - piece.rest.x) * rise + Math.sin(angle) * swirl,
        piece.rest.y + (piece.home.y + hover - piece.rest.y) * (1 - (1 - rise) ** 2) - hover * fall,
        piece.rest.z + (piece.home.z - piece.rest.z) * rise + Math.cos(angle) * swirl);
      node.quaternion.copy(piece.tilt).slerp(turn.identity(), rise).premultiply(turn.setFromAxisAngle(axis, (1 - smooth(rise)) * -Math.PI * 1.2 * Math.min(1, t * 6)));
      for (const mesh of f.meshes) mesh.userData.wake = smooth(clamp01(t / .4));
      if (t < 1) { const stretch = 1 + Math.sin(clamp01((t - .66) / .34) * Math.PI) * .12; node.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch)); continue; }
      if (f.landed < 0) {
        f.landed = 0; node.quaternion.identity();
        this.landed({ x: piece.home.x, y: Math.max(plotTop, piece.home.y - piece.size.y / 2), z: piece.home.z,
          radius: Math.max(piece.size.x, piece.size.z) / 2, index: i, total: this.flights.length });
      }
      f.landed = time - flightTime;
      const ring = Math.exp(-f.landed * 8.5) * Math.cos(f.landed * 25), squash = 1 - .26 * ring;
      node.scale.set(2 - squash, squash, 2 - squash); node.scale.x = node.scale.z = 1 + (1 - squash) * .55;
      node.position.copy(piece.home); node.position.y -= (1 - squash) * piece.size.y / 2;
    }
    if (this.clock >= this.end) this.finishFlights();
  }

  private finishFlights() {
    for (const f of this.flights) { for (const mesh of f.meshes) mesh.geometry.dispose(); f.node.removeFromParent(); }
    this.flights = []; this.clock = -1;
  }

  dispose() { this.finishFlights(); this.rubble?.geometry.dispose(); this.root.clear(); this.root.removeFromParent(); }
}

/** The chunky padlock on an untouched plot. It pops when the first part is paid. */
export class ParkLock {
  readonly root = new Group();
  private readonly body: Group;
  private readonly shackle: Group;
  private readonly meshes: Mesh[] = [];
  private clock = 0;
  private drop = -1;
  private opening = -1;
  burst?: () => void;
  get falling() { return this.root.visible && this.drop >= 0 && this.drop < 1.25; }

  constructor(materials: ParkMaterials, body: Group, shackle: Group, private readonly base: number) {
    this.body = new Group(); this.shackle = shackle; this.body.add(body, shackle); this.root.add(this.body);
    this.body.rotation.set(-.42, .3, 0, 'YXZ');
    this.root.traverse(object => { if (object instanceof Mesh) { object.material = materials.wake(object.userData.color); object.userData.wake = .34; this.meshes.push(object); } });
  }
  show(dropIn: boolean) { this.root.visible = true; this.opening = -1; this.drop = dropIn ? 0 : -1; this.wake(.34); this.shackle.position.y = 0; this.shackle.rotation.y = 0; this.update(0); }
  open() { this.root.visible = true; this.opening = 0; this.drop = -1; }
  hide() { this.root.visible = false; this.opening = -1; }
  private wake(value: number) { for (const mesh of this.meshes) mesh.userData.wake = value; }

  update(dt: number) {
    if (!this.root.visible) return;
    this.clock += dt;
    this.root.position.y = this.base + Math.sin(this.clock * 2) * .035; this.root.scale.setScalar(1); this.body.rotation.z = 0;
    if (this.drop >= 0) {
      this.drop += dt;
      const t = clamp01((this.drop - .55) / .42), after = Math.max(0, this.drop - .97), ring = Math.exp(-after * 7) * Math.cos(after * 22) * (t === 1 ? .3 : 0);
      this.root.position.y += (1 - t * t) * 7; this.root.scale.set(1 + ring * .6, 1 - ring, 1 + ring * .6);
      if (after > 1) this.drop = -1;
    }
    if (this.opening < 0) {
      // A small rattle every few seconds says "open me".
      const rattle = this.clock % 4.2; if (rattle < .5) this.body.rotation.z = Math.sin(rattle * 38) * .09 * (1 - rattle / .5);
      return;
    }
    const before = this.opening; this.opening += dt;
    const t = this.opening, shake = clamp01(t / .34);
    this.wake(.34 + .66 * shake);
    if (t < .34) this.body.rotation.z = Math.sin(t * 62) * .16 * shake;
    const pop = clamp01((t - .34) / .12); this.shackle.position.y = .24 * pop; this.shackle.rotation.y = pop * .75;
    const jump = clamp01((t - .42) / .42);
    this.root.position.y += Math.sin(jump * Math.PI * .62) * 2.1; this.body.rotation.y = .3 + jump * jump * 7;
    this.root.scale.setScalar(jump < .7 ? 1 + jump * .25 : Math.max(.01, 1.18 * (1 - (jump - .7) / .3)));
    if (before < .8 && t >= .8) this.burst?.();
    if (t >= .86) { this.hide(); this.body.rotation.y = .3; }
  }
}
