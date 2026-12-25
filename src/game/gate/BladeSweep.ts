import binary from '../crowd/native/wheelWasm';
import type { Walker } from '../crowd/DoorTraffic';
import type { GroundPoint } from './GateContact';

const states = ['arrival','drum','leaving'] as const;
type State = typeof states[number];
type WallContact = (p: GroundPoint,r: number,x: number,z: number,state: State) => boolean | undefined;
type Native = Record<'create'|'shape'|'runs'|'chords'|'masks'|'spans'|'result'|'sweep'|'walk'|'bodies'|'shoulders'|'settle',(...args: number[])=>number> & { memory: WebAssembly.Memory };
let module: WebAssembly.Module | undefined;

/** A whole rotating sweep crosses the JS boundary once. The wall callback
 * preserves the same facade, entrance and fare-bearing exit in every backend. */
export class BladeSweep {
  private readonly api: Native;
  private readonly wheel: number;
  private result!: Float64Array;
  private slots?: Float64Array;
  private resultPtr=0;
  private radius = .22;
  private readonly probe = { x:0, z:0 };
  constructor(walls: WallContact, exit: GroundPoint) {
    module ??= new WebAssembly.Module(Uint8Array.from(atob(binary), c => c.charCodeAt(0)));
    this.api = new WebAssembly.Instance(module,{gate:{wall:(x:number,z:number,px:number,pz:number,state:number) => {
      const p=this.probe; p.x=x; p.z=z;
      if (this.result.buffer!==this.api.memory.buffer) this.result=new Float64Array(this.api.memory.buffer,this.resultPtr,4);
      const crossed=walls(p,this.radius,px,pz,states[state]);
      this.result[0]=p.x; this.result[1]=p.z;
      if (crossed) {this.result[2]=exit.x;this.result[3]=exit.z;}
      return Number(!!crossed);
    }}}).exports as unknown as Native;
    this.wheel=this.api.create();
  }
  layout(shape: number[],runs: Float32Array,chords: Float32Array,side: number,half: number,count: number,
    masks: Uint16Array,spans: Uint16Array) {
    const a=this.api,w=this.wheel;
    const grid=a.masks(w,side,half,count);
    const mem=a.memory.buffer;
    new Float64Array(mem,a.shape(w),shape.length).set(shape);
    new Float32Array(mem,a.runs(w),runs.length).set(runs);
    new Float32Array(mem,a.chords(w),chords.length).set(chords);
    new Uint16Array(mem,grid,side*side).set(masks.subarray(0,side*side));
    new Uint16Array(mem,a.spans(w),side*side*10).set(spans.subarray(0,side*side*10));
    this.resultPtr=a.result(w);this.result=new Float64Array(mem,this.resultPtr,4);
  }
  begin(start: number,end: number,push: number,pump: number) { this.api.sweep(this.wheel,start,end,push,pump); }
  contacts(people: Walker[],mask: number,settle: boolean,offsetX: number,offsetZ: number) {
    if (!people.length) return;
    const ptr=this.api.bodies(this.wheel,people.length,mask), buffer=this.api.memory.buffer;
    if (this.result.buffer !== buffer) this.result=new Float64Array(buffer,this.resultPtr,4);
    if (!this.slots || this.slots.buffer!==buffer || this.slots.byteOffset!==ptr || this.slots.length<people.length*6) {
      this.slots=new Float64Array(buffer,ptr,people.length*6);
    }
    let slots=this.slots;
    for (let i=0; i<people.length; i++) {
      const p=people[i],o=i*6;
      slots[o]=p.x;slots[o+1]=p.z;
      slots[o+2]=p.tumble || p.boardingPath || p.retired ? -1 : p.state==='drum'?1:p.state==='leaving'?2:0;
      slots[o+3]=settle || !p.kind ? 0 : 1;
    }
    if (settle) this.api.settle(this.wheel,mask);
    else this.api.shoulders(this.wheel,mask);
    if (slots.buffer!==this.api.memory.buffer) {
      this.slots=slots=new Float64Array(this.api.memory.buffer,ptr,people.length*6);
      this.result=new Float64Array(this.api.memory.buffer,this.resultPtr,4);
    }
    for (let i=0; i<people.length; i++) {
      const p=people[i],o=i*6;
      p.x=slots[o];p.z=slots[o+1];
      if (!settle) continue;
      if (slots[o+3]) p.hitBlade=true;
      if (p.state==='drum' && slots[o+2]===2) {
        p.exitX=offsetX+slots[o+4];p.exitZ=offsetZ+slots[o+5];
        p.crossedExit=true;p.unpaidAtExit=p.weight>0;p.state='leaving';
      }
    }
  }
  walk(p: GroundPoint,px: number,pz: number,r: number,steps: number,travel: number,dt: number,state: State) {
    this.radius=r;
    const flags=this.api.walk(this.wheel,px,pz,p.x,p.z,r,steps,travel,dt,state==='drum'?1:state==='leaving'?2:0);
    p.x=this.result[0]; p.z=this.result[1];
    return flags;
  }
}
