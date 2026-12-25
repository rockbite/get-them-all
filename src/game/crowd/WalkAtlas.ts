import {
  BufferAttribute, Color, InstancedBufferAttribute, LinearMipmapLinearFilter, Mesh, OrthographicCamera, RenderTarget,
  Scene, TSL, type Node, type WebGPURenderer,
} from 'three/webgpu';
import type { SceneSettings } from '../settings';
import { WalkSpriteQuad, ATLAS_TILE, ATLAS_CENTER_Y, ATLAS_ELEVATION_SIN, TILE_TEXELS } from './WalkSpriteQuad';
import { HumanGeometry } from './HumanGeometry';
import { humanMaterial, setWalkerLight } from './crowdMaterials';

// Each color gets eight headings, seven swing poses and one idle pose. All panels
// are rendered in one instanced draw from the close walker and its material.
const CELLS = 8;
const STYLES = 2; // ordinary and white VIP, baked in adjoining panels
export class WalkAtlas {
  readonly spriteQuad = new WalkSpriteQuad();
  readonly target = new RenderTarget(TILE_TEXELS * CELLS * STYLES, TILE_TEXELS * CELLS, { generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  private readonly camera = new OrthographicCamera(-4 * ATLAS_TILE * STYLES, 4 * ATLAS_TILE * STYLES, 4 * ATLAS_TILE, -4 * ATLAS_TILE, .1, 100);
  private readonly scene = new Scene();
  private readonly surface = humanMaterial(true, undefined, undefined, false, undefined, undefined, undefined,
    TSL.attribute('vipRole', 'float'));
  private readonly geometry = new HumanGeometry();
  private readonly clearColor = new Color();
  private dirty = true;
  private previous: SceneSettings | undefined;

  constructor(private readonly canBake?: () => boolean) {
    const placements = new InstancedBufferAttribute(new Float32Array(64 * STYLES * 4), 4);
    const gaits = new InstancedBufferAttribute(new Float32Array(64 * STYLES * 3), 3);
    const roles = new InstancedBufferAttribute(new Float32Array(64 * STYLES), 1);
    for (let style = 0; style < STYLES; style++) for (let row = 0; row < CELLS; row++) {
      const yaw = row * Math.PI / 4;
      for (let col = 0; col < CELLS; col++) {
        const i = style * CELLS * CELLS + row * CELLS + col;
        roles.setX(i, style);
        placements.setXYZW(i, (style * CELLS + col - (STYLES * CELLS - 1) / 2) * ATLAS_TILE, -(row - 3.5) * ATLAS_TILE / ATLAS_ELEVATION_SIN,
          Math.sin(yaw), Math.cos(yaw));
        const swing = col < 7 ? (col - 3) / 3 : 0;
        gaits.setXYZ(i, swing, col < 7 ? .04 * Math.sqrt(1 - swing * swing) : 0, col < 7 ? 1 : 0);
      }
    }
    this.geometry.setAttribute('personPlacement', placements);
    this.geometry.setAttribute('personGait', gaits);
    this.geometry.setAttribute('vipRole', roles);
    this.geometry.instanceCount = 64 * STYLES;
    const mesh = new Mesh(this.geometry, this.surface.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.camera.position.set(0, ATLAS_CENTER_Y + 30 * ATLAS_ELEVATION_SIN, 30 * Math.sqrt(1 - ATLAS_ELEVATION_SIN ** 2));
    this.camera.lookAt(0, ATLAS_CENTER_Y, 0);
  }

  apply(s: SceneSettings) {
    const old = this.previous;
    this.geometry.reshape(s);
    const version = (this.geometry.attributes.position as BufferAttribute).version;
    if (version !== this.shapeVersion) {
      this.spriteQuad.fit(this.geometry, .225 * s.headSize * Math.max(1, s.headWidth));
      this.dirty = true;
      this.shapeVersion = version;
    }
    if (!old || old.humanColor !== s.humanColor || old.lightAngle !== s.lightAngle || old.contrast !== s.contrast) this.dirty = true;
    this.previous = { ...s };
    this.surface.material.color.set(s.humanColor);
    this.surface.headSize.value.set(.225 * s.headSize, s.headWidth);
    const azimuth = s.lightAngle * Math.PI / 180;
    setWalkerLight(this.surface.keyDirection.value, azimuth);
    this.surface.contrast.value = s.contrast;
  }
  private shapeVersion = -1;

  bake(renderer: WebGPURenderer) {
    if (!this.dirty || this.canBake?.() === false) return;
    const old = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    try {
      renderer.setRenderTarget(this.target);
      renderer.setClearColor(0, 0);
      renderer.render(this.scene, this.camera);
      this.dirty = false;
    } finally {
      renderer.setRenderTarget(old);
      renderer.setClearColor(this.clearColor, alpha);
    }
  }

  sample(place: Node<'vec4'>, gait: Node<'vec3'>, role: Node<'float'> = TSL.float(0)) {
    const forward = TSL.cameraWorldMatrix.mul(TSL.vec4(0, 0, 1, 0));
    const yaw = TSL.atan(place.z.mul(forward.z).sub(place.w.mul(forward.x)),
      place.w.mul(forward.z).add(place.z.mul(forward.x)));
    const row = yaw.mul(4 / Math.PI).add(.5).floor().mod(8);
    const col = gait.z.lessThan(.08).select(7, gait.x.mul(3).add(3.5).floor().clamp(0, 6));
    // Row zero is baked at the bottom. Render-target UVs start at the top.
    const atlasUV = TSL.uv().add(TSL.varying(TSL.vec2(col.add(role.mul(CELLS)), row))).div(TSL.vec2(CELLS * STYLES, CELLS)).flipY();
    return TSL.texture(this.target.texture, atlasUV);
  }

  dispose() {
    this.spriteQuad.dispose();
    this.target.dispose();
    this.surface.material.dispose();
    this.geometry.dispose();
  }
}
