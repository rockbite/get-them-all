import { type Box3, type Plane, Frustum, Matrix4, type OrthographicCamera } from 'three/webgpu';

/** Conservative bounds enclose every permitted body shape and its projected stamp. */
export class CrowdVisibility {
  private readonly frustum = new Frustum();
  private readonly viewProjection = new Matrix4();
  private readonly groundClip = new Float64Array(24);
  private readonly gateClip = new Float64Array(24);
  private gateClipLength = 0;
  private configured = false;
  revision = 0;

  setCamera(camera: OrthographicCamera) {
    this.revision++;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(
      camera.projectionMatrix, camera.matrixWorldInverse,
    ), camera.coordinateSystem, camera.reversedDepth);
    for (let i = 0; i < 6; i++) {
      const plane = this.frustum.planes[i], k = 4*i;
      this.groundClip[k] = plane.normal.x;
      this.groundClip[k+1] = plane.normal.z;
      this.groundClip[k+2] = plane.constant + .68*plane.normal.y + 1.42;
      this.groundClip[k+3] = plane.normal.y;
    }
    this.configured = true;
  }

  writePlanes(out: Float32Array, maxScale: number) {
    if (!this.configured) { out.fill(0); return; }
    for (let i = 0; i < 6; i++) {
      const p = this.frustum.planes[i], n = i*4;
      out[n] = p.normal.x; out[n+1] = p.normal.y; out[n+2] = p.normal.z;
      // The packed scan tests a walker centered at .65 with radius .78. Expand
      // its planes once per camera change to include the larger VIP silhouette.
      out[n+3] = p.constant + (maxScale - 1) * (.65 * p.normal.y + .78);
    }
  }

  private cutsBox(box: Box3, plane: Plane) {
    const { x, y, z } = plane.normal;
    return x * (x < 0 ? box.max.x : box.min.x) + y * (y < 0 ? box.max.y : box.min.y) +
      z * (z < 0 ? box.max.z : box.min.z) + plane.constant < 0;
  }

  containsBox(box: Box3) {
    return !this.configured || this.frustum.planes.every(plane => !this.cutsBox(box, plane));
  }

  /** Only planes cutting the gate crowd's bounds can reject one of its walkers. */
  prepareGate(box: Box3) {
    this.gateClipLength = 0;
    if (!this.configured) return;
    for (let i = 0; i < 6; i++) {
      const plane = this.frustum.planes[i], { x, y, z } = plane.normal;
      if (!this.cutsBox(box, plane)) continue;
      const k = this.gateClipLength;
      this.gateClip[k] = x; this.gateClip[k + 1] = z; this.gateClip[k + 2] = y;
      this.gateClip[k + 3] = plane.constant + 1.42;
      this.gateClipLength += 4;
    }
  }

  containsGate(x: number, z: number, y = .68) {
    const planes = this.gateClip;
    for (let k = 0; k < this.gateClipLength; k += 4) {
      if (planes[k]*x + planes[k+1]*z + planes[k+2]*y + planes[k+3] < 0) return false;
    }
    return true;
  }

  intersects(box: Box3) {
    return !this.configured || this.frustum.intersectsBox(box);
  }

  containsFigure(x: number, z: number, floor: number, scale: number) {
    if (!this.configured) return true;
    const y = floor + .65 * scale, radius = .78 * scale;
    for (const plane of this.frustum.planes) {
      if (plane.normal.x*x + plane.normal.y*y + plane.normal.z*z + plane.constant < -radius) return false;
    }
    return true;
  }

  contains(x: number, z: number, y = .68) {
    if (!this.configured) return true;
    const planes = this.groundClip;
    const height = y - .68;
    for (let k = 0; k < 24; k += 4) {
      if (planes[k]*x + planes[k+1]*z + planes[k+2] + planes[k+3]*height < 0) return false;
    }
    return true;
  }
}
