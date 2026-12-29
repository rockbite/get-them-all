import {
  Scene, Color, WebGLRenderer, OrthographicCamera, HemisphereLight, DirectionalLight,
  Group, Mesh, MeshLambertMaterial, MeshBasicMaterial, PlaneGeometry, CircleGeometry,
  RingGeometry, SphereGeometry, CylinderGeometry, InstancedMesh,
  BufferGeometry, Float32BufferAttribute, Object3D, Vector2, Vector3, Raycaster, Plane,
  SRGBColorSpace, NoToneMapping,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { WheelArt } from './wheel-art.js';

const PALETTE = {
  ground: '#f4e7d9', wall: '#f9eddf', orange: '#ff8520', human: '#414142',
  zombie: '#70cc3d', blue: '#63a4c5', teal: '#449b85', danger: '#d88770',
};
const BODY = [[0, 0], [.035, .52], [.09, .78], [.19, .95], [.39, 1], [.61, .95], [.76, .87], [.89, .69], [.965, .43], [1, 0]];
const LIMB = [[0, 0], [.045, .58], [.13, .88], [.23, .98], [.43, 1], [.72, .96], [.865, .85], [.955, .56], [1, 0]];

// Profile and body proportions copied from the project's HumanGeometry. The head
// uses a small mesh in place of its WebGPU billboard shader in this offline demo.
function contourGeometry(contour, slices, rx, height, rz) {
  const positions = [], normals = [], colors = [], indices = [];
  for (let row = 0; row < contour.length; row++) {
    const [y, radius] = contour[row];
    const lower = contour[Math.max(0, row - 1)], upper = contour[Math.min(contour.length - 1, row + 1)];
    for (let col = 0; col < slices; col++) {
      const phi = col * Math.PI * 2 / slices, c = Math.cos(phi), s = Math.sin(phi);
      positions.push(c * radius * rx, y * height, s * radius * rz);
      const nx = c * (upper[0] - lower[0]) / rx, ny = (lower[1] - upper[1]) / height, nz = s * (upper[0] - lower[0]) / rz;
      const norm = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / norm, ny / norm, nz / norm);
      const shade = 1 - .2 * y ** 3; colors.push(shade, shade, shade);
      if (row < contour.length - 1) {
        const a = row * slices + col, b = row * slices + (col + 1) % slices;
        if (row > 0) indices.push(a, a + slices, b);
        if (row < contour.length - 2) indices.push(b, a + slices, b + slices);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return geometry;
}

export class LabRenderer {
  constructor(host, onObjectClick) {
    this.host = host; this.onObjectClick = onObjectClick;
    this.scene = new Scene(); this.scene.background = new Color(PALETTE.ground);
    this.renderer = new WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
    this.renderer.outputColorSpace = SRGBColorSpace; this.renderer.toneMapping = NoToneMapping;
    this.renderer.setPixelRatio(1);
    this.renderer.domElement.setAttribute('aria-label', 'Interactive rescue puzzle board');
    this.renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y';
    this.host.appendChild(this.renderer.domElement);
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    this.labels = document.createElement('div');
    this.labels.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
    this.host.appendChild(this.labels);
    this.camera = new OrthographicCamera(-6, 6, 5, -5, .1, 100);
    const elevation = Math.asin(.815);
    this.camera.position.set(.105, 20 * Math.sin(elevation), .055 + 20 * Math.cos(elevation));
    this.camera.lookAt(.105, 0, .055);
    this.scene.add(new HemisphereLight(0xfffdfa, 0xfff7f0, 2.3));
    const key = new DirectionalLight(0xfffaf3, .85); key.position.set(-4, 7, -2); this.scene.add(key);
    this.staticRoot = new Group(); this.fixtureRoot = new Group(); this.wheelRoot = new Group();this.linkRoot=new Group();
    this.scene.add(this.staticRoot, this.fixtureRoot, this.wheelRoot,this.linkRoot);
    this.geometries = []; this.materials = [];
    this.box = this.keepGeometry(new RoundedBoxGeometry(1, 1, 1, 2, .085));
    this.plane = this.keepGeometry(new PlaneGeometry(1, 1));
    this.circle = this.keepGeometry(new CircleGeometry(1, 24));
    this.ring = this.keepGeometry(new RingGeometry(.33, .4, 32));
    this.cylinder = this.keepGeometry(new CylinderGeometry(1, 1, 1, 16));
    this.head = this.keepGeometry(new SphereGeometry(.225, 12, 8));
    this.body = this.keepGeometry(contourGeometry(BODY, 8, .192, .565, .152));
    this.arm = this.keepGeometry(contourGeometry(LIMB, 5, .052, .295, .058));
    this.leg = this.keepGeometry(contourGeometry(LIMB, 5, .070, .335, .075));
    this.paint = {};
    for (const [name, color] of Object.entries(PALETTE)) this.paint[name] = this.material(color);
    this.paint.floor = this.material('#eee0cd');
    this.paint.water = this.material('#a6ced3');
    this.paint.bridge = this.material('#c8a877');
    this.paint.plate = this.material('#b5bc9c');
    this.paint.linkIdle = this.material('#b9ad9d');
    this.paint.shadow = this.keepMaterial(new MeshBasicMaterial({ color: '#5b493b', transparent: true, opacity: .13, depthWrite: false }));
    this.paint.actor = this.keepMaterial(new MeshLambertMaterial({ vertexColors: true }));
    this.paint.head = this.keepMaterial(new MeshLambertMaterial());
    this.paint.group = this.keepMaterial(new MeshBasicMaterial({ color: '#ffffff' }));
    this.paint.hit = this.keepMaterial(new MeshBasicMaterial({ visible: false }));
    this.ground = new Mesh(this.plane, this.paint.ground); this.ground.rotation.x = -Math.PI / 2;
    this.ground.scale.set(80, 80, 1); this.ground.position.y = -.025; this.scene.add(this.ground);
    this.fixtures = new Map(); this.wheels = new Map(); this.actorRecords = new Map(); this.actors = [];
    this.interactions = {}; this.dragging = null; this.continuous = false;
    this.batches = []; this.capacity = 0;
    this.scratch = new Object3D(); this.actorRoot = new Object3D(); this.part = new Object3D();
    this.actorRoot.add(this.part); this.projected = new Vector3(); this.ray = new Raycaster(); this.pointer = new Vector2();
    this.groundPlane = new Plane(new Vector3(0,1,0),0);this.groundPoint = new Vector3();
    this.rayObjects = []; this.color = new Color(); this.staticKey = ''; this.frameWidth = 10; this.frameHeight = 7;
    this.click = event => {
      const bounds = this.renderer.domElement.getBoundingClientRect();
      this.pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.top) / bounds.height * 2);
      this.ray.setFromCamera(this.pointer, this.camera);
      const hits = this.ray.intersectObjects(this.rayObjects, false);
      if (hits.length) this.onObjectClick(hits[0].object.userData.id);
    };
    this.renderer.domElement.addEventListener('click', this.click);
    this.pointerDown=event=>{
      if(!this.pointerOnGround(event))return;
      for(const wheel of this.wheels.values()) {
        if(Math.hypot(this.groundPoint.x+4-wheel.data.x,this.groundPoint.z+3-wheel.data.y)<=wheel.data.radius+.1){this.beginWheelDrag(event,wheel);return;}
      }
    };
    this.pointerMove=event=>this.moveWheelDrag(event);
    this.pointerUp=event=>this.endWheelDrag(event);
    this.renderer.domElement.addEventListener('pointerdown',this.pointerDown);
    this.renderer.domElement.addEventListener('pointermove',this.pointerMove);
    this.renderer.domElement.addEventListener('pointerup',this.pointerUp);
    this.renderer.domElement.addEventListener('pointercancel',this.pointerUp);
    this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(host);
    this.resize();
  }

  keepGeometry(g) { this.geometries.push(g); return g; }
  keepMaterial(m) { this.materials.push(m); return m; }
  material(color) { return this.keepMaterial(new MeshLambertMaterial({ color })); }

  setInteractionCallbacks(callbacks) {this.interactions=callbacks;}

  pointerOnGround(event) {
    const bounds=this.renderer.domElement.getBoundingClientRect();
    this.pointer.set((event.clientX-bounds.left)/bounds.width*2-1,1-(event.clientY-bounds.top)/bounds.height*2);
    this.ray.setFromCamera(this.pointer,this.camera);
    return Boolean(this.ray.ray.intersectPlane(this.groundPlane,this.groundPoint));
  }

  beginWheelDrag(event,wheel) {
    if(event.button!==undefined&&event.button!==0||this.dragging)return;
    this.interactions.onSelectWheel?.(wheel.data.id);
    if(wheel.data.locked||!this.pointerOnGround(event))return;
    event.preventDefault();
    const dx=this.groundPoint.x+4-wheel.data.x,dz=this.groundPoint.z+3-wheel.data.y;
    this.dragging={id:wheel.data.id,pointer:event.pointerId,target:event.currentTarget,
      angle:Math.hypot(dx,dz)>.12?Math.atan2(dx,-dz):null};
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.currentTarget.style.touchAction='none';
    this.interactions.onDragStart?.(wheel.data.id);
  }

  moveWheelDrag(event) {
    const drag=this.dragging;
    if(!drag||event.pointerId!==drag.pointer||!this.pointerOnGround(event))return;
    event.preventDefault();
    const wheel=this.wheels.get(drag.id);if(!wheel)return;
    const dx=this.groundPoint.x+4-wheel.data.x,dz=this.groundPoint.z+3-wheel.data.y;
    if(Math.hypot(dx,dz)<.12)return;
    const angle=Math.atan2(dx,-dz);
    if(drag.angle!==null){let delta=angle-drag.angle;while(delta>Math.PI)delta-=Math.PI*2;while(delta< -Math.PI)delta+=Math.PI*2;
      if(Math.abs(delta)>.0001)this.interactions.onDrag?.(drag.id,delta);}
    drag.angle=angle;
  }

  endWheelDrag(event) {
    const drag=this.dragging;if(!drag||event.pointerId!==drag.pointer)return;
    event.preventDefault();drag.target.releasePointerCapture?.(drag.pointer);
    drag.target.style.touchAction=drag.target===this.renderer.domElement?'pan-y':'none';
    this.dragging=null;this.interactions.onDragEnd?.(drag.id);
  }

  mesh(root, geometry, material, x, y, z, sx = 1, sy = 1, sz = 1) {
    const mesh = new Mesh(geometry, material); mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); root.add(mesh); return mesh;
  }

  setScene(data) {
    const now = performance.now();
    this.continuous=Boolean(data.continuous);
    const wheelData=data.wheels||[];
    const key = JSON.stringify([data.tiles,wheelData.map(w=>[w.id,w.x,w.y,w.radius,w.ports])]);
    if (key !== this.staticKey) {
      this.staticKey = key; this.rebuildBoard(data.tiles, data.objects || [], data.marks || [],wheelData);
    }
    const wheelIds=new Set();
    for(const data of wheelData){
      wheelIds.add(data.id);let wheel=this.wheels.get(data.id);
      const signature=JSON.stringify([data.radius,data.ports]);
      if(wheel&&wheel.signature!==signature){wheel.dispose();this.wheels.delete(data.id);wheel=undefined;}
      if(!wheel){wheel=new WheelArt(this,data);wheel.signature=signature;this.wheels.set(data.id,wheel);}
      wheel.sync(data);
    }
    for(const [id,wheel] of this.wheels)if(!wheelIds.has(id)){wheel.dispose();this.wheels.delete(id);}
    this.syncLinks(data.links||[],wheelData);
    const ids = new Set(), occurrences = new Map();
    for (const object of data.objects || []) {
      // An action may control several visible objects (a switch and two gates).
      // Scene identity is distinct from the action id passed back on activation.
      const actionKind = `${object.id}:${object.kind}`;
      const occurrence = occurrences.get(actionKind) || 0;
      occurrences.set(actionKind, occurrence + 1);
      const fixtureKey = `${actionKind}:${occurrence}`;
      ids.add(fixtureKey);
      let fixture = this.fixtures.get(fixtureKey);
      if (!fixture) {
        fixture = this.createFixture(object); this.fixtures.set(fixtureKey, fixture);
        fixture.group.position.set(object.x - 4, 0, object.y - 3);
      }
      fixture.fromX = fixture.group.position.x; fixture.fromZ = fixture.group.position.z;
      fixture.toX = object.x - 4; fixture.toZ = object.y - 3; fixture.start = now;
      fixture.translating = Math.abs(fixture.fromX - fixture.toX) + Math.abs(fixture.fromZ - fixture.toZ) > .001;
      fixture.data = object;
      fixture.button.textContent = object.label;
      fixture.button.setAttribute('aria-label', object.label);
      const interactive = object.interactive !== false;
      fixture.button.tabIndex = interactive ? 0 : -1;
      fixture.button.setAttribute('aria-disabled', String(!interactive));
      fixture.button.style.pointerEvents = interactive ? 'auto' : 'none';
      fixture.button.style.cursor = interactive ? 'pointer' : 'default';
      fixture.button.style.opacity = '1';
      if (!interactive && document.activeElement === fixture.button) fixture.button.blur();
      fixture.button.style.borderColor = object.active ? '#d77313' : '#c5b8a8';
      fixture.button.style.background = object.active ? '#fff0dc' : '#fffaf2';
      fixture.button.setAttribute('aria-pressed', String(Boolean(object.active)));
      fixture.angle = (object.direction || 0) * Math.PI / 2 + (object.kind === 'gate' && object.active ? Math.PI / 2 : 0);
      if (fixture.light) fixture.light.material = object.active ? this.paint.orange : object.kind === 'plate' ? this.paint.plate : this.paint.wall;
      if (object.kind === 'shield') fixture.moving.visible = Boolean(object.active);
      if (object.kind === 'bridge') {
        fixture.moving.rotation.y = (object.direction || 0) * Math.PI / 2;
        // An unpowered bridge folds up against its bank, visibly clearing water.
        fixture.moving.scale.x = object.active ? 1 : .12;
        const retreat = object.active ? 0 : -.42;
        fixture.moving.position.set(retreat * Math.cos(fixture.angle), object.active ? 0 : .04, -retreat * Math.sin(fixture.angle));
      }
    }
    for (const [id, fixture] of this.fixtures) if (!ids.has(id)) { this.removeFixture(fixture); this.fixtures.delete(id); }
    this.rayObjects = [...this.fixtures.values()].map(f => f.hit);
    this.actors = [];
    for (const actor of data.actors || []) {
      let record = this.actorRecords.get(actor.id);
      if (!record) {
        record = { id: actor.id, x: actor.x, y: actor.y, fromX: actor.x, fromY: actor.y, yaw: 0 };
        this.actorRecords.set(actor.id, record);
      }
      record.fromX = record.x; record.fromY = record.y; record.toX = actor.x; record.toY = actor.y;
      const dx = record.toX - record.fromX, dz = record.toY - record.fromY;
      record.moving = Math.abs(dx) + Math.abs(dz) > .001;
      if (record.moving) record.yaw = Math.atan2(-dx, -dz);
      record.start = now; record.data = actor; this.actors.push(record);
      if(this.continuous){record.x=record.toX;record.y=record.toY;}
    }
    this.ensureCrowd(this.actors.length);
    this.updateMarks(data.marks || []); this.placeLabels();
  }

  syncLinks(links,wheels) {
    // Fixed ground linkages express relationships, not extra blocking doors.
    // Activity changes only material; angles/actors never rebuild this geometry.
    const signature=JSON.stringify([links.map(l=>[l.from,l.to,l.kind]),wheels.map(w=>[w.id,w.x,w.y,w.radius])]);
    if(signature!==this.linksKey){
      this.linksKey=signature;
      for(const child of this.linkRoot.children)child.dispose();this.linkRoot.clear();this.linkRecords=[];
      for(let i=0;i<links.length;i++){
        const link=links[i],a=wheels.find(w=>w.id===link.from),b=wheels.find(w=>w.id===link.to);
        if(!a||!b)throw new Error(`Mechanical link references a missing wheel: ${link.from} → ${link.to}`);
        const dx=b.x-a.x,dz=b.y-a.y,distance=Math.hypot(dx,dz);
        const start=a.radius+.18,span=distance-start-b.radius-.18;
        if(span<=.06)continue;
        const count=Math.max(1,Math.ceil(span/.28)),batch=new InstancedMesh(this.box,this.paint.linkIdle,count);
        const angle=Math.atan2(dz,dx),segment=span/count;
        for(let j=0;j<count;j++){
          const along=start+segment*(j+.5);
          this.scratch.position.set(a.x-4+dx/distance*along,.022,a.y-3+dz/distance*along);
          this.scratch.rotation.set(0,-angle,0);
          this.scratch.scale.set(segment*(link.kind==='echo'?.52:.82),.025,link.kind==='gear'?.075:.055);
          this.scratch.updateMatrix();batch.setMatrixAt(j,this.scratch.matrix);
        }
        this.linkRoot.add(batch);this.linkRecords.push({index:i,batch});
      }
    }
    for(const record of this.linkRecords||[]){
      const link=links[record.index];
      record.batch.material=link.active===false?this.paint.linkIdle:link.kind==='echo'?this.paint.blue:link.kind==='clutch'?this.paint.teal:this.paint.orange;
    }
  }

  rebuildBoard(tiles, objects, marks, wheels=[]) {
    for (const child of this.staticRoot.children) if (child.isInstancedMesh) child.dispose();
    this.staticRoot.clear();
    const set = new Set(tiles.map(t => `${t.x},${t.y}`));
    let minX = 8, maxX = 0, minY = 6, maxY = 0;
    const walls = [], floorGroups = new Map();
    for (const tile of tiles) {
      minX = Math.min(minX, tile.x); maxX = Math.max(maxX, tile.x); minY = Math.min(minY, tile.y); maxY = Math.max(maxY, tile.y);
      let material = this.paint.floor;
      if (tile.kind === 'exit') material = this.paint.blue;
      else if (tile.kind === 'danger') material = this.paint.danger;
      else if (tile.kind === 'water') material = this.paint.water;
      else if (tile.kind === 'bridge') material = this.paint.bridge;
      else if (tile.kind === 'plate') material = this.paint.plate;
      if (!floorGroups.has(material)) floorGroups.set(material, []);
      floorGroups.get(material).push(tile);
      if (tile.kind === 'exit') {
        const ring = this.mesh(this.staticRoot, this.ring, this.paint.wall, tile.x - 4, .013, tile.y - 3); ring.rotation.x = -Math.PI / 2;
      }
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        if (set.has(`${tile.x + dx},${tile.y + dy}`)) continue;
        // Joined room walls terminate at the real circular surround. Grid-cell
        // boundaries must never create a second wall through a wheel mouth.
        const wx=tile.x+dx*.5,wz=tile.y+dy*.5;
        if(wheels.some(w=>Math.hypot(wx-w.x,wz-w.y)<w.radius+.38))continue;
        // The front-facing rim stays low to preserve visibility of characters.
        const height = dy === 1 ? .16 : .42;
        walls.push({ x: tile.x - 4 + dx * .5, z: tile.y - 3 + dy * .5, height, sx: dx ? .13 : 1.09, sz: dx ? 1.09 : .13 });
      }
    }
    for (const [material, floorTiles] of floorGroups) {
      const batch = new InstancedMesh(this.plane, material, floorTiles.length);
      for (let i = 0; i < floorTiles.length; i++) {
        const tile = floorTiles[i]; this.scratch.position.set(tile.x - 4, .006, tile.y - 3);
        this.scratch.rotation.set(-Math.PI / 2, 0, 0); this.scratch.scale.set(1, 1, 1); this.scratch.updateMatrix(); batch.setMatrixAt(i, this.scratch.matrix);
      }
      this.staticRoot.add(batch);
    }
    const wallBatch = new InstancedMesh(this.box, this.paint.wall, walls.length);
    const wallShadows = new InstancedMesh(this.plane, this.paint.shadow, walls.length);
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i]; this.scratch.position.set(w.x, w.height / 2, w.z); this.scratch.rotation.set(0, 0, 0); this.scratch.scale.set(w.sx, w.height, w.sz); this.scratch.updateMatrix();
      wallBatch.setMatrixAt(i, this.scratch.matrix);
      this.scratch.position.set(w.x + .035, .009, w.z + .08); this.scratch.rotation.set(-Math.PI / 2, 0, 0); this.scratch.scale.set(w.sx + .08, w.sz + .12, 1); this.scratch.updateMatrix(); wallShadows.setMatrixAt(i, this.scratch.matrix);
    }
    this.staticRoot.add(wallBatch, wallShadows);
    // Include controls outside walkable paths and their explanatory labels.
    // Framing is updated only with board rebuilds, never while a deck is moving.
    for (const item of objects) {
      minX = Math.min(minX, item.x); maxX = Math.max(maxX, item.x);
      minY = Math.min(minY, item.y); maxY = Math.max(maxY, item.y);
    }
    for (const mark of marks) {
      minX = Math.min(minX, mark.x); maxX = Math.max(maxX, mark.x);
      minY = Math.min(minY, mark.y); maxY = Math.max(maxY, mark.y);
    }
    for(const wheel of wheels){
      minX=Math.min(minX,wheel.x-wheel.radius);maxX=Math.max(maxX,wheel.x+wheel.radius);
      minY=Math.min(minY,wheel.y-wheel.radius);maxY=Math.max(maxY,wheel.y+wheel.radius);
    }
    // The sparse board keeps the source game's continuous warm ground; no raised
    // path tiles or extra postprocessing are introduced.
    this.frameWidth = Math.max(7.5, maxX - minX + 2.0);
    this.frameHeight = Math.max(5.2, (maxY - minY + 1.8) * .815 + .85);
    this.centerX = (minX + maxX) / 2 - 4; this.centerY = (minY + maxY) / 2 - 3;
    this.resize();
  }

  createFixture(object) {
    const group = new Group(), moving = new Group(); group.add(moving); this.fixtureRoot.add(group);
    const fixture = { kind: object.kind, group, moving, angle: 0, data: object, light: null };
    const orange = this.paint.orange, ivory = this.paint.wall;
    if (object.kind === 'gate') {
      this.mesh(moving, this.box, orange, 0, .36, 0, .89, .63, .13);
      this.mesh(group, this.cylinder, orange, 0, .37, 0, .11, .76, .11);
      const base = this.mesh(group, this.ring, ivory, 0, .02, 0, 1.12, 1.12, 1); base.rotation.x = -Math.PI / 2;
    } else if (object.kind === 'rotor') {
      // A directional corridor makes its two connections visible. An equal
      // cross would look unchanged after the rule's meaningful quarter-turn.
      this.mesh(moving, this.box, ivory, 0, .012, 0, .99, .025, .66);
      this.mesh(moving, this.box, orange, 0, .165, -.30, .99, .28, .075);
      this.mesh(moving, this.box, orange, 0, .165, .30, .99, .28, .075);
      const base = this.mesh(group, this.ring, this.paint.bridge, 0, .009, 0, 1.2, 1.2, 1); base.rotation.x = -Math.PI / 2;
    } else if (object.kind === 'switch' || object.kind === 'beacon') {
      this.mesh(group, this.cylinder, ivory, 0, .1, 0, .25, .2, .25);
      this.mesh(group, this.cylinder, orange, 0, .35, 0, .065, .55, .065);
      fixture.light = this.mesh(group, this.head, orange, 0, .66, 0, .85, .85, .85);
      if (object.kind === 'beacon') {
        const ring = this.mesh(moving, this.ring, this.paint.teal, 0, .03, 0, 1.55, 1.55, 1); ring.rotation.x = -Math.PI / 2;
      }
    } else if (object.kind === 'crate') {
      this.mesh(group, this.box, this.paint.bridge, 0, .29, 0, .52, .57, .52);
      this.mesh(group, this.box, ivory, 0, .3, -.27, .36, .06, .03);
    } else if (object.kind === 'shield') {
      this.mesh(group, this.cylinder, this.paint.teal, 0, .06, 0, .3, .12, .3);
      const cover = this.mesh(moving, this.head, this.paint.blue, 0, .27, 0, 1.7, 1.7, .45); cover.rotation.z = -.2;
    } else if (object.kind === 'plate') {
      fixture.light = this.mesh(group, this.box, object.active ? this.paint.orange : this.paint.plate, 0, .05, 0, .72, .1, .72);
    } else if (object.kind === 'key') {
      const hoop = this.mesh(group, this.ring, orange, -.1, .23, 0, .6, .6, 1); hoop.rotation.x = -Math.PI / 2;
      this.mesh(group, this.box, orange, .17, .23, 0, .4, .1, .09);
      this.mesh(group, this.box, orange, .34, .23, .07, .08, .1, .2);
    } else if (object.kind === 'bridge') {
      for (let i = -2; i <= 2; i++) this.mesh(moving, this.box, this.paint.bridge, i * .19, .015, 0, .16, .03, .8);
    } else throw new Error(`Unknown concept fixture: ${object.kind}`);
    const hit = this.mesh(group, this.box, this.paint.hit, 0, .42, 0, .92, .9, .92);
    hit.userData.id = object.id; fixture.hit = hit;
    const button = document.createElement('button'); button.type = 'button'; button.className = 'board-object-label';
    button.style.cssText = 'position:absolute;pointer-events:auto;transform:translate(-50%,-100%);padding:5px 8px;min-height:30px;max-width:126px;font:700 10px/1.15 system-ui,sans-serif;color:#5b493b;border:1px solid #c5b8a8;border-radius:8px;background:#fffaf2;box-shadow:0 2px 4px #50381814;cursor:pointer;white-space:normal;text-align:center';
    button.addEventListener('click', () => {
      if (fixture.data.interactive !== false) this.onObjectClick(object.id);
    });
    this.labels.appendChild(button); fixture.button = button;
    return fixture;
  }

  removeFixture(fixture) { this.fixtureRoot.remove(fixture.group); fixture.button.remove(); }

  updateMarks(marks) {
    const signature=JSON.stringify(marks);
    if(signature===this.marksKey)return;
    this.marksKey=signature;
    if (this.markElements) for (const mark of this.markElements) mark.element.remove();
    this.markElements = [];
    for (const mark of marks) {
      const element = document.createElement('div'); element.textContent = mark.text;
      element.style.cssText = 'position:absolute;transform:translate(-50%,0);font:700 10px/1.2 system-ui,sans-serif;color:#796957;text-align:center;max-width:140px;white-space:nowrap;pointer-events:none';
      this.labels.appendChild(element); this.markElements.push({ ...mark, element });
    }
  }

  ensureCrowd(count) {
    if (count <= this.capacity) { for (const batch of this.batches) batch.count = count; return; }
    for (const batch of this.batches) { this.scene.remove(batch); batch.dispose(); }
    this.capacity = Math.max(count, 16);
    this.batches = [this.head, this.body, this.arm, this.arm, this.leg, this.leg, this.circle, this.ring].map((geometry, i) => {
      const batch = new InstancedMesh(geometry, i === 0 ? this.paint.head : i === 6 ? this.paint.shadow : i === 7 ? this.paint.group : this.paint.actor, this.capacity);
      batch.count = count; batch.frustumCulled = false; this.scene.add(batch); return batch;
    });
  }

  posePart(index, actorIndex, x, y, z, rx, rz, scale = 1) {
    this.part.position.set(x, y, z); this.part.rotation.set(rx, 0, rz); this.part.scale.setScalar(scale); this.part.updateMatrix();
    this.part.matrixWorld.multiplyMatrices(this.actorRoot.matrix, this.part.matrix);
    this.batches[index].setMatrixAt(actorIndex, this.part.matrixWorld);
  }

  draw(now = performance.now()) {
    for (const fixture of this.fixtures.values()) {
      if (fixture.translating) {
        const t = Math.min(1, Math.max(0, (now - fixture.start) / 430)), ease = t * t * (3 - 2 * t);
        fixture.group.position.x = fixture.fromX + (fixture.toX - fixture.fromX) * ease;
        fixture.group.position.z = fixture.fromZ + (fixture.toZ - fixture.fromZ) * ease;
        this.placeFixtureLabel(fixture);
        if (t === 1) fixture.translating = false;
      }
      fixture.moving.rotation.y += (fixture.angle - fixture.moving.rotation.y) * .18;
      if (fixture.kind === 'beacon' && fixture.data.active) {
        const pulse = 1 + Math.sin(now / 350) * .08; fixture.moving.scale.set(pulse, 1, pulse);
      }
    }
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i], t = Math.min(1, Math.max(0, (now - a.start) / 430));
      const ease = this.continuous?1:t * t * (3 - 2 * t);
      a.x = a.fromX + (a.toX - a.fromX) * ease; a.y = a.fromY + (a.toY - a.fromY) * ease;
      const lost = a.data.status === 'lost', rescued = a.data.status === 'rescued';
      const walking = this.continuous ? a.data.motion==='walking'||a.data.motion==='entering'||a.data.moving : a.moving&&t<1;
      const walk = walking ? Math.sin(now / 85 + i) * .48 : Math.sin(now / 700 + i) * .025;
      const lift = rescued ? Math.abs(Math.sin(now / 240 + i)) * .07 : 0;
      this.actorRoot.position.set(a.x - 4, .025 + lift, a.y - 3); this.actorRoot.rotation.set(lost ? -1.35 : 0, a.yaw, 0); this.actorRoot.scale.setScalar(.67); this.actorRoot.updateMatrix();
      this.posePart(0, i, 0, 1.021, 0, 0, 0);
      this.posePart(1, i, 0, .273, 0, 0, 0);
      this.posePart(2, i, -.17, .415, 0, walk, rescued ? -.8 : -.1);
      this.posePart(3, i, .17, .415, 0, -walk, rescued ? .8 : .1);
      this.posePart(4, i, -.092, .02, -.003, -walk, 0);
      this.posePart(5, i, .092, .02, -.003, walk, 0);
      this.scratch.position.set(a.x - 4 + .045, .018, a.y - 3 + .05); this.scratch.rotation.set(-Math.PI / 2, 0, 0); this.scratch.scale.set(.22, .16, 1); this.scratch.updateMatrix();
      this.batches[6].setMatrixAt(i, this.scratch.matrix);
      const groupScale = lost ? .9 : a.data.group ? .66 : 0;
      this.scratch.position.set(a.x - 4, .024, a.y - 3); this.scratch.scale.set(groupScale, groupScale, 1); this.scratch.updateMatrix();
      this.batches[7].setMatrixAt(i, this.scratch.matrix);
      this.color.set(lost ? '#bd4e38' : a.data.group === 'B' ? '#d39136' : '#438cae'); this.batches[7].setColorAt(i, this.color);
      this.color.set(lost ? '#a77669' : a.data.kind === 'zombie' ? PALETTE.zombie : PALETTE.human);
      for (let j = 0; j < 6; j++) this.batches[j].setColorAt(i, this.color);
    }
    for (const batch of this.batches) { batch.instanceMatrix.needsUpdate = true; if (batch.instanceColor) batch.instanceColor.needsUpdate = true; }
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    const width = this.host.clientWidth, height = this.host.clientHeight;
    if (width < 1 || height < 1) return;
    this.width = width; this.height = height;
    const nativeWidth = width * devicePixelRatio, nativeHeight = height * devicePixelRatio;
    const scale = Math.min(1, 1080 / Math.min(nativeWidth, nativeHeight), Math.sqrt(2600000 / (nativeWidth * nativeHeight)));
    this.renderer.setSize(Math.floor(nativeWidth * scale), Math.floor(nativeHeight * scale), false);
    const aspect = width / height, span = Math.max(this.frameHeight, this.frameWidth / aspect);
    this.camera.left = -span * aspect / 2; this.camera.right = span * aspect / 2;
    this.camera.top = span / 2; this.camera.bottom = -span / 2;
    const cx = this.centerX || 0, cy = this.centerY || 0, elevation = Math.asin(.815);
    this.camera.position.set(cx + .105, 20 * Math.sin(elevation), cy + .055 + 20 * Math.cos(elevation));
    this.camera.lookAt(cx + .105, 0, cy + .055); this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
    this.placeLabels();
  }

  placeLabels() {
    if (!this.width) return;
    for (const fixture of this.fixtures.values()) this.placeFixtureLabel(fixture);
    for(const wheel of this.wheels.values()){
      this.projected.set(wheel.data.x-4,0,wheel.data.y-3).project(this.camera);
      wheel.hitRegion.style.left=`${(this.projected.x+1)*this.width/2}px`;
      wheel.hitRegion.style.top=`${(1-this.projected.y)*this.height/2}px`;
      const worldWidth=this.camera.right-this.camera.left,worldHeight=this.camera.top-this.camera.bottom;
      wheel.hitRegion.style.width=`${(wheel.data.radius+.1)*2/worldWidth*this.width}px`;
      wheel.hitRegion.style.height=`${(wheel.data.radius+.1)*2*.815/worldHeight*this.height}px`;
      this.projected.set(wheel.data.x-4,.91,wheel.data.y-3).project(this.camera);
      wheel.button.style.left=`${(this.projected.x+1)*this.width/2}px`;
      wheel.button.style.top=`${(1-this.projected.y)*this.height/2}px`;
    }
    for (const mark of this.markElements || []) {
      this.projected.set(mark.x - 4, .02, mark.y - 3).project(this.camera);
      mark.element.style.left = `${(this.projected.x + 1) * this.width / 2}px`; mark.element.style.top = `${(1 - this.projected.y) * this.height / 2 + 7}px`;
    }
  }

  placeFixtureLabel(fixture) {
    if (!this.width) return;
    this.projected.set(fixture.group.position.x, .95, fixture.group.position.z).project(this.camera);
    fixture.button.style.left = `${(this.projected.x + 1) * this.width / 2}px`;
    fixture.button.style.top = `${(1 - this.projected.y) * this.height / 2}px`;
  }

  dispose() {
    this.observer.disconnect(); this.renderer.domElement.removeEventListener('click', this.click);
    this.renderer.domElement.removeEventListener('pointerdown',this.pointerDown);
    this.renderer.domElement.removeEventListener('pointermove',this.pointerMove);
    this.renderer.domElement.removeEventListener('pointerup',this.pointerUp);
    this.renderer.domElement.removeEventListener('pointercancel',this.pointerUp);
    for(const wheel of this.wheels.values())wheel.dispose();
    for(const batch of this.linkRoot.children)batch.dispose();
    for (const batch of this.batches) batch.dispose();
    for (const child of this.staticRoot.children) if (child.isInstancedMesh) child.dispose();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.scene.clear(); this.renderer.dispose(); this.renderer.domElement.remove(); this.labels.remove();
  }
}
