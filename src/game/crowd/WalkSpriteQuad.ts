import { PlaneGeometry, Vector3 } from 'three/webgpu';
import type { HumanGeometry } from './HumanGeometry';

export const ATLAS_TILE = 2.2;
export const ATLAS_CENTER_Y = .82;
export const ATLAS_ELEVATION_SIN = .815;
export const TILE_TEXELS = 64;
const elevationCos = Math.sqrt(1 - ATLAS_ELEVATION_SIN ** 2);
const axisX = new Vector3(1, 0, 0), axisZ = new Vector3(0, 0, 1);

/** Shared billboard corners and cell UVs, updated only when the baked body changes shape. */
export class WalkSpriteQuad extends PlaneGeometry {
  constructor() { super(ATLAS_TILE, ATLAS_TILE); }

  fit(body: HumanGeometry, headRadius: number) {
    const { position, limbJoint, headCorner, personGait } = body.attributes;
    const vertex = new Vector3();
    let halfWidth = 0, bottom = Infinity, top = -Infinity;
    // The bake repeats the first eight poses for each heading. Sweeping the horizontal
    // radius covers every heading, including the diagonals, in a single bound per pose.
    for (let pose = 0; pose < 8; pose++) {
      const swing = personGait.getX(pose), bob = personGait.getY(pose), stride = personGait.getZ(pose);
      for (let i = 0; i < position.count; i++) {
        vertex.set(position.getX(i), position.getY(i), position.getZ(i));
        const pivot = limbJoint.getX(i), hip = limbJoint.getZ(i);
        vertex.y -= pivot;
        vertex.applyAxisAngle(axisX, swing * limbJoint.getY(i));
        vertex.y += pivot;
        if (hip > 0) {
          vertex.y -= hip;
          vertex.applyAxisAngle(axisX, -.09 * stride).applyAxisAngle(axisZ, .07 * swing);
          vertex.y += hip + bob;
        }
        // The four head vertices store its center. The shader expands them into an ellipsoid.
        const head = headCorner.getZ(i) ? headRadius : 0;
        const reach = Math.hypot(vertex.x, vertex.z);
        const y = (vertex.y - ATLAS_CENTER_Y) * elevationCos;
        halfWidth = Math.max(halfWidth, reach + head);
        bottom = Math.min(bottom, y - reach * ATLAS_ELEVATION_SIN - head);
        top = Math.max(top, y + reach * ATLAS_ELEVATION_SIN + head);
      }
    }

    // Leave two texels for filtering and snap outwards to four-texel mip boundaries.
    const texel = (offset: number) => TILE_TEXELS * (.5 + offset / ATLAS_TILE);
    const lower = (offset: number) => Math.max(0, 4 * Math.floor((texel(offset) - 2) / 4)) / TILE_TEXELS;
    const upper = (offset: number) => Math.min(TILE_TEXELS, 4 * Math.ceil((texel(offset) + 2) / 4)) / TILE_TEXELS;
    const left = lower(-halfWidth), right = upper(halfWidth), low = lower(bottom), high = upper(top);
    const corners = this.attributes.position, uv = this.attributes.uv;
    for (let i = 0; i < 4; i++) {
      const u = i % 2 ? right : left, v = i < 2 ? high : low;
      uv.setXY(i, u, v);
      corners.setXYZ(i, (u - .5) * ATLAS_TILE, (v - .5) * ATLAS_TILE, 0);
    }
    corners.needsUpdate = uv.needsUpdate = true;
  }
}
