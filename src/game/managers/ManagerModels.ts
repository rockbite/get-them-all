import {
  Color, DirectionalLight, DoubleSide, HemisphereLight, ImageLoader, LinearSRGBColorSpace, OrthographicCamera, Scene, MeshPhysicalNodeMaterial, RepeatWrapping, SkinnedMesh, SRGBColorSpace,
  Texture, TSL, type Node, type WebGPURenderer,
} from 'three/webgpu';

const veilUrl = new URL('./veil.png', import.meta.url).href;
const sampleUrl = new URL('../../../assets/runtime/managers/warmup.glb', import.meta.url).href;
const studioColor = new Color(.82, .74, .65);
export const managerStudioTint = studioColor.getHex(LinearSRGBColorSpace);

/** All inventory portraits share one opaque skinned PBR surface. */
export class ManagerModels {
  readonly studio = new Scene();
  // Frame the tallest hat and the airborne cheer, including the landing boots.
  readonly camera = new OrthographicCamera(-.65, .65, .89, -.65, .01, 12);
  private readonly material: MeshPhysicalNodeMaterial;
  private readonly weave = new Texture();
  private sample?: SkinnedMesh;

  constructor(private readonly output: Node<'vec4'>) {
    this.studio.background = studioColor;
    const key = new DirectionalLight(0xfffaf3, 2.3);
    key.position.set(-3, 5, 4);
    this.studio.add(new HemisphereLight(0xfffdfa, 0xffede0, 1.8), key);
    this.camera.position.set(1.37, 1.25, 3.76);
    this.camera.lookAt(0, .56, 0);
    this.weave.wrapS = this.weave.wrapT = RepeatWrapping;
    this.weave.colorSpace = SRGBColorSpace;
    this.weave.flipY = false;
    this.material = this.fieldMaterial();
  }

  fieldMaterial() {
    const material = new MeshPhysicalNodeMaterial({ vertexColors: true, side: DoubleSide });
    const finish = TSL.varying(TSL.attribute('_finish', 'vec4'));
    material.colorNode = TSL.mix(TSL.vec3(1), TSL.texture(this.weave).rgb, finish.w);
    material.roughnessNode = finish.x;
    material.metalnessNode = finish.y;
    material.specularIntensityNode = finish.z;
    material.outputNode = this.output;
    return material;
  }


  async load(url: string) {
    return (await this.read(url)).model;
  }

  private async read(url: string) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const model = await new GLTFLoader().loadAsync(url);
    const meshes: SkinnedMesh[] = [];
    model.scene.traverse(object => { if (object instanceof SkinnedMesh) meshes.push(object); });
    const [mesh] = meshes;
    if (meshes.length !== 1 || mesh.skeleton.bones.length !== 6 || !mesh.geometry.hasAttribute('_finish')) {
      throw new Error('Expected a packed manager GLB from pack_runtime.py');
    }
    if (Array.isArray(mesh.material)) throw new Error('Packed manager has multiple materials');
    mesh.material.dispose();
    mesh.material = this.material;
    return { model, mesh };
  }

  async warmupMesh() {
    if (!this.sample) {
      const [image, sample] = await Promise.all([new ImageLoader().loadAsync(veilUrl), this.read(sampleUrl)]);
      this.weave.image = image;
      this.weave.needsUpdate = true;
      this.sample = sample.mesh;
      this.sample.frustumCulled = false;
    }
    return this.sample;
  }

  async warmUp(renderer: WebGPURenderer) {
    const sample = await this.warmupMesh();
    this.studio.add(sample);
    try {
      await renderer.compileAsync(this.studio, this.camera);
    } finally {
      this.studio.remove(sample);
    }
  }

  dispose() {
    this.sample?.geometry.dispose();
    this.sample?.skeleton.dispose();
    this.material.dispose();
    this.weave.dispose();
  }
}
