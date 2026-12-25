import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { World } from '../../src/game/World';
import { ENTRY_ANGLE, EXIT_ANGLE } from '../../src/game/gate/GateContact';

interface RgbaImage { data: Buffer }
const { PNG } = createRequire(import.meta.url)('pngjs') as {
  PNG: { new (options: {width: number; height: number}): RgbaImage; sync: {write(image: RgbaImage): Buffer} };
};
const tau = 2 * Math.PI;
const pitch = .88; // Two 0.44 m walker diameters.
const wrap = (angle: number) => angle - tau * Math.floor(angle / tau);

function distribution(values: number[]) {
  const sorted = values.slice().sort((a, b) => a-b);
  return { mean: values.reduce((s,n) => s+n,0)/values.length, p10: sorted[Math.floor(values.length*.1)],
    p90: sorted[Math.floor(values.length*.9)] };
}

/** Fixed world-space patches, with the rotor's real hub and blade clearances removed on each sample. */
export class WheelOccupancy {
  private readonly samples: {seconds:number; riders:number; queued:number; carrying:number; whole:number}[] = [];
  private readonly sectors: number[][] = [];
  private startAngle = 0;

  begin(world: World) { this.startAngle = world.gate.angle; }

  sample(world: World, seconds: number, imageFile?: string) {
    const { gate } = world, contact = gate.contact, r = gate.radius;
    const traffic = world['crowd'].traffic;
    const side = 2*Math.ceil(r/pitch)+1;
    const hits = new Uint8Array(side*side);
    const center = Math.floor(side/2);
    const points: {x:number; z:number}[] = [];
    let riders = 0;
    const add = (p: {x:number; z:number}) => {
      if (p.x*p.x+p.z*p.z > r*r) return;
      riders++;
      hits[(center+Math.round(p.z/pitch))*side+center+Math.round(p.x/pitch)] = 1;
      if (imageFile) points.push(p);
    };
    for (const p of traffic.people) if (!p.retired && !p.tumble && p.weight>0 && p.state !== 'leaving') add(p);
    for (const p of traffic.wheelPassengers.people) if (p.state !== 'exit') add(p);

    const width = tau/contact.compartments;
    const sectorHits = Array<number>(contact.compartments).fill(0);
    const sectorArea = Array<number>(contact.compartments).fill(0);
    const carryingArc = wrap(ENTRY_ANGLE - EXIT_ANGLE);
    let carryingArea = 0, carryingHits = 0, area = 0, occupied = 0;
    for (let row=0; row<side; row++) for (let col=0; col<side; col++) {
      const x = (col-center)*pitch, z = (row-center)*pitch, radial = Math.hypot(x,z);
      if (radial < contact.hubRadius+.22 || radial > r-.22) continue;
      const angle = Math.atan2(z,x), local = wrap(angle+gate.angle-contact.wingBend(radial));
      const sector = Math.min(contact.compartments-1,Math.floor(local/width));
      const margin = contact.wingClearance(radial), offset = local-sector*width;
      if (offset < margin || offset > width-margin) continue;
      const hit = hits[row*side+col];
      area++; occupied += hit;
      sectorHits[sector] += hit; sectorArea[sector]++;
      if (wrap(ENTRY_ANGLE-angle) <= carryingArc) { carryingArea++; carryingHits += hit; }
    }
    const sectorCoverage = sectorArea.map((n,i)=>n ? sectorHits[i]/n : 0);
    this.sectors.push(sectorCoverage);
    this.samples.push({seconds,riders,queued:(world.plaza?.waitingAtDoor ?? 0)+traffic.waitingAtDoor,
      carrying:carryingHits/Math.max(1,carryingArea),whole:occupied/Math.max(1,area)});
    if (imageFile) drawWheel(world,points,imageFile);
  }

  report(world: World) {
    const s = this.samples;
    return { cellWidthMeters:pitch, secondsBetweenSamples:.5, radius:world.gate.radius,
      turns:(world.gate.angle-this.startAngle)/tau, riders:distribution(s.map(v=>v.riders)),
      waitingAtDoor:distribution(s.map(v=>v.queued)), samplesWithQueue:s.filter(v=>v.queued>0).length/s.length,
      carryingHalfCoverage:distribution(s.map(v=>v.carrying)), wholeFloorCoverage:distribution(s.map(v=>v.whole)),
      compartmentCoverage:this.sectors[0].map((_,i)=>distribution(this.sectors.map(row=>row[i]))), samples:s };
  }
}

/** Top-down simulation sample. Dark dots are individual ground-level riders at their physical diameter. */
function drawWheel(world: World, people: readonly {x:number;z:number}[], path: string) {
  const size=640, gate=world.gate, contact=gate.contact, scale=(size/2-14)/gate.radius;
  const png=new PNG({width:size,height:size});
  function set(col:number,row:number,r:number,g:number,b:number) {
    const i=4*(row*size+col);
    png.data[i]=r; png.data[i+1]=g; png.data[i+2]=b; png.data[i+3]=255;
  }
  for (let row=0;row<size;row++) for (let col=0;col<size;col++) {
    const x=(col+.5-size/2)/scale,z=(row+.5-size/2)/scale,radial=Math.hypot(x,z);
    const width=tau/contact.compartments;
    const local=wrap(Math.atan2(z,x)+gate.angle-contact.wingBend(radial))%width;
    const wall=radial < contact.hubRadius || Math.abs(radial-gate.radius) < .08 ||
      Math.min(local,width-local) < contact.wingClearance(radial)-.22/Math.max(.01,radial);
    if (radial > gate.radius+.08) set(col,row,255,255,255);
    else if (wall) set(col,row,227,145,41);
    else set(col,row,249,239,224);
  }
  for (const p of people) {
    const cx=size/2+p.x*scale,cy=size/2+p.z*scale, radius=.22*scale;
    for (let row=Math.max(0,Math.floor(cy-radius));row<Math.min(size,cy+radius);row++)
      for (let col=Math.max(0,Math.floor(cx-radius));col<Math.min(size,cx+radius);col++)
        if ((col+.5-cx)**2+(row+.5-cy)**2 <= radius*radius) set(col,row,45,43,46);
  }
  writeFileSync(path,PNG.sync.write(png));
}
