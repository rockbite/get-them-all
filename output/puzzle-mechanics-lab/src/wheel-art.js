import { BufferGeometry, Float32BufferAttribute, Group, Mesh, RingGeometry } from 'three';

const QUARTER = Math.PI / 2;
const MOUTH_HALF = .30;

// The original door's fixed ivory surround has cut-out mouths; only the four
// orange blades and their riders rotate. The beveled profile follows that art.
function surroundGeometry(radius, ports) {
  const positions = [], indices = [];
  const inner = radius - .07, outer = radius + .09, height = .64;
  const profile = [[inner+.025,.015],[outer-.025,.015],[outer,.04],
    [outer,height-.035],[outer-.035,height],[inner+.035,height],
    [inner,height-.035],[inner,.04]];
  const sorted = [...ports].sort((a,b)=>a-b);
  const arcs = sorted.length ? sorted.map((port,i)=>[
    port*QUARTER+MOUTH_HALF,
    sorted[(i+1)%sorted.length]*QUARTER+(i===sorted.length-1?Math.PI*2:0)-MOUTH_HALF,
  ]) : [[0,Math.PI*2]];
  for(const [start,end] of arcs) {
    const segments = Math.max(2,Math.ceil((end-start)*20)), first = positions.length/3;
    for(let i=0;i<=segments;i++) {
      const angle=start+(end-start)*i/segments;
      for(const [r,y] of profile) positions.push(Math.sin(angle)*r,y,-Math.cos(angle)*r);
    }
    for(let i=0;i<segments;i++) for(let p=0;p<8;p++) {
      const a=first+i*8+p,b=first+i*8+(p+1)%8,c=a+8,d=b+8;
      indices.push(a,b,c,b,d,c);
    }
    // The mouths expose solid end caps, not hollow open-ended walls.
    for(let p=1;p<7;p++) {
      indices.push(first,first+p+1,first+p);
      const last=first+segments*8; indices.push(last,last+p,last+p+1);
    }
  }
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();return geometry;
}

export class WheelArt {
  constructor(owner,data) {
    this.owner=owner;this.data=data;this.root=new Group();this.rotor=new Group();
    this.root.add(this.rotor);owner.wheelRoot.add(this.root);
    this.geometries=[];
    const radius=data.radius;
    const floor=owner.mesh(this.root,owner.circle,owner.paint.floor,0,.012,0,radius,radius,1);floor.rotation.x=-Math.PI/2;
    const surround=surroundGeometry(radius,data.ports);this.geometries.push(surround);
    this.root.add(new Mesh(surround,owner.paint.wall));
    const outer=new RingGeometry(radius+.13,radius+.17,64);this.geometries.push(outer);
    this.selection=new Mesh(outer,owner.paint.orange);this.selection.rotation.x=-Math.PI/2;
    this.selection.position.y=.018;this.root.add(this.selection);
    const hubRadius=Math.max(.17,radius*.105),bladeStart=hubRadius*.65,bladeEnd=radius-.085;
    for(let i=0;i<4;i++) {
      const a=-Math.PI/4+i*QUARTER,mid=(bladeStart+bladeEnd)/2;
      const blade=owner.mesh(this.rotor,owner.box,owner.paint.orange,
        Math.cos(a)*mid,.335,Math.sin(a)*mid,bladeEnd-bladeStart,.63,.13);
      blade.rotation.y=-a;
      // Every pocket retains a fixed identity: one through four ivory studs.
      const center=i*QUARTER;
      for(let dot=0;dot<=i;dot++) {
        const side=(dot-i/2)*.10,radial=radius*.76;
        owner.mesh(this.rotor,owner.cylinder,owner.paint.wall,
          Math.sin(center)*radial+Math.cos(center)*side,.025,
          -Math.cos(center)*radial+Math.sin(center)*side,.025,.02,.025);
      }
    }
    owner.mesh(this.rotor,owner.cylinder,owner.paint.orange,0,.37,0,hubRadius,.72,hubRadius);
    // A unique north-pocket index makes a quarter-turn visibly different even
    // when all four compartments are empty.
    owner.mesh(this.rotor,owner.box,owner.paint.wall,0,.739,-hubRadius*.53,.06,.012,.09);
    // An ellipse follows the projected floor disk. Touch scrolling stays enabled
    // elsewhere on the board; a drag begun on the wheel belongs to the wheel.
    this.hitRegion=document.createElement('div');this.hitRegion.dataset.wheelId=data.id;
    this.hitRegion.setAttribute('aria-hidden','true');
    this.hitRegion.style.cssText='position:absolute;pointer-events:auto;transform:translate(-50%,-50%);border-radius:50%;touch-action:none;cursor:grab';
    this.hitRegion.addEventListener('pointerdown',event=>owner.beginWheelDrag(event,this));
    this.hitRegion.addEventListener('pointermove',event=>owner.moveWheelDrag(event));
    this.hitRegion.addEventListener('pointerup',event=>owner.endWheelDrag(event));
    this.hitRegion.addEventListener('pointercancel',event=>owner.endWheelDrag(event));
    owner.labels.appendChild(this.hitRegion);
    this.button=document.createElement('button');this.button.type='button';
    this.button.className='board-wheel-label';
    this.button.style.cssText='position:absolute;pointer-events:auto;transform:translate(-50%,-50%);min-width:30px;min-height:30px;padding:3px 6px;border:1px solid #c98d4b;border-radius:50%;background:#fff4df;color:#835126;font:800 11px/1 system-ui,sans-serif;box-shadow:0 2px 4px #50381814;cursor:grab;touch-action:none';
    this.button.addEventListener('click',()=>owner.interactions.onSelectWheel?.(this.data.id));
    this.button.addEventListener('pointerdown',event=>owner.beginWheelDrag(event,this));
    this.button.addEventListener('pointermove',event=>owner.moveWheelDrag(event));
    this.button.addEventListener('pointerup',event=>owner.endWheelDrag(event));
    this.button.addEventListener('pointercancel',event=>owner.endWheelDrag(event));
    owner.labels.appendChild(this.button);this.sync(data);
  }

  sync(data) {
    this.data=data;this.root.position.set(data.x-4,0,data.y-3);
    this.rotor.rotation.y=-data.angle;this.selection.visible=Boolean(data.selected);
    const text=data.label||data.id;
    const stamp=`${text}|${Boolean(data.selected)}|${Boolean(data.locked)}`;
    if(stamp===this.uiStamp)return;
    this.uiStamp=stamp;this.button.textContent=text;
    this.button.setAttribute('aria-label',`Select wheel ${text}${data.locked?', mechanically locked':''}`);
    this.button.setAttribute('aria-pressed',String(Boolean(data.selected)));
    this.button.style.borderColor=data.selected?'#a95a1f':'#c98d4b';
    this.button.style.background=data.locked?'#e8dfcf':data.selected?'#ffd28f':'#fff4df';
    this.button.style.cursor=data.locked?'not-allowed':'grab';
    this.hitRegion.style.cursor=data.locked?'not-allowed':'grab';
  }

  dispose() {this.owner.wheelRoot.remove(this.root);this.button.remove();this.hitRegion.remove();for(const g of this.geometries)g.dispose();}
}
