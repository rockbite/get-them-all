import type { BufferGeometry } from 'three/webgpu';
import { shadeMapSize } from '../batch/DecalBatch';
import type { AircraftSpec } from './AircraftTypes';

/**
 * Bake the actual wings, airframe, nacelles and wheels into one soft ground shadow:
 * a shade map for the shared shadow draw, and the side of the square it covers.
 */
export function aircraftShadow(body: BufferGeometry, spec: AircraftSpec) {
  const resolution=shadeMapSize, extent=Math.max(spec.span,spec.length)+3;
  const ink=new Float32Array(resolution**2), feet=new Float32Array(ink.length);
  const position=body.getAttribute('position'), pixel=resolution/extent;
  const edge=(x: number,y: number,ax: number,ay: number,bx: number,by: number)=>(x-ax)*(by-ay)-(y-ay)*(bx-ax);
  const indices=body.index;
  for(let i=0;i<(indices?.count ?? position.count);i+=3) {
    const points=[i,i+1,i+2].map(k=>{
      const j=indices ? indices.getX(k) : k;
      const h=position.getY(j);
      return [resolution*.5+(position.getX(j)+.25*h)*pixel,resolution*.5-(position.getZ(j)+.17*h)*pixel,h];
    });
    const [[ax,ay,ah],[bx,by,bh],[cx,cy,ch]]=points;
    const sign=Math.sign(edge(cx,cy,ax,ay,bx,by));
    if (!sign) continue;
    const low=Math.min(ah,bh,ch)<.26;
    for(let y=Math.max(0,Math.floor(Math.min(ay,by,cy)));y<Math.min(resolution,Math.ceil(Math.max(ay,by,cy)));y++)
      for(let x=Math.max(0,Math.floor(Math.min(ax,bx,cx)));x<Math.min(resolution,Math.ceil(Math.max(ax,bx,cx)));x++) {
        if (edge(x+.5,y+.5,ax,ay,bx,by)*sign<0 || edge(x+.5,y+.5,bx,by,cx,cy)*sign<0 || edge(x+.5,y+.5,cx,cy,ax,ay)*sign<0) continue;
        ink[y*resolution+x]=1;
        if (low) feet[y*resolution+x]=1;
      }
  }
  function blur(input: Float32Array,sigma: number) {
    const r=Math.ceil(3*sigma), kernel=Array.from({length:2*r+1},(_,i)=>Math.exp(-.5*((i-r)/sigma)**2));
    const sum=kernel.reduce((a,b)=>a+b);
    let pixels=input;
    for (const vertical of [false,true]) {
      const result=new Float32Array(input.length);
      for(let y=0;y<resolution;y++) for(let x=0;x<resolution;x++) {
        let v=0;
        for(let k=-r;k<=r;k++) {
          const xx=vertical?x:x+k, yy=vertical?y+k:y;
          if(xx>=0 && xx<resolution && yy>=0 && yy<resolution) v+=pixels[yy*resolution+xx]*kernel[k+r];
        }
        result[y*resolution+x]=v/sum;
      }
      pixels=result;
    }
    return pixels;
  }
  const diffuse=blur(ink,.30*pixel), ambient=blur(ink,.61*pixel), contact=blur(feet,.083*pixel);
  return { extent, shade: Uint8Array.from(diffuse,(v,i)=>Math.round(255*(.42*v+.28*ambient[i]+.30*contact[i]))) };
}
