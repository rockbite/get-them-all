import {
  Color, LinearSRGBColorSpace, Mesh, MeshBasicNodeMaterial, OrthographicCamera, PlaneGeometry,
  Scene, SRGBColorSpace, TextureLoader, TSL, UnsignedByteType, Vector3, WebGPURenderer,
} from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { setWalkerLight, walkerLighting } from '../../game/crowd/crowdMaterials';
import preferred from '../../game/preferred.json';
import { readSettings } from '../../game/settings';
import { developmentForcesWebGL } from '../../engine/rendererBackend';

const preset = readSettings(preferred);
const azimuth = preset.lightAngle * Math.PI / 180;
const output = TSL.workingToColorSpace(TSL.output, SRGBColorSpace);

interface Sculpt {
  sculptUrl: string;
  pigment?: string;
  scale?: number;
  position?: [number, number, number];
}

interface LogoStudy {
  sculpts: Sculpt[];
  shadowUrl: string;
  background: string;
  targetY: number;
  cameraOffset: [number, number, number];
  halfHeight: number;
  halfWidth: number;
  shadowPlane: PlaneGeometry;
}

async function openLab(study: LogoStudy) {
  const host = document.querySelector<HTMLElement>('#viewport')!;
  const renderer = new WebGPURenderer({
    antialias: true, alpha: false, outputBufferType: UnsignedByteType, forceWebGL: developmentForcesWebGL(),
  });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  const loader = new GLTFLoader();
  const [, stamp, models] = await Promise.all([
    renderer.init(), new TextureLoader().loadAsync(study.shadowUrl),
    Promise.all(study.sculpts.map(sculpt => loader.loadAsync(sculpt.sculptUrl))),
  ]);
  host.append(renderer.domElement);
  const scene = new Scene();
  renderer.setClearColor(new Color(study.background).convertLinearToSRGB());
  const light = TSL.uniform(setWalkerLight(new Vector3(), azimuth));
  const key = TSL.normalWorld.dot(light);
  const { diffuse, sheen } = walkerLighting(key, TSL.float(preset.contrast));
  const surfaceColor = TSL.materialColor.rgb.mul(diffuse).add(sheen);
  const pigments = new Map<number, MeshBasicNodeMaterial>();
  models.forEach(({ scene: model }, index) => {
    const { position, scale, pigment } = study.sculpts[index];
    if (position) model.position.set(...position);
    if (scale) model.scale.setScalar(scale);
    model.traverse(object => {
      if (!(object instanceof Mesh)) return;
      const color: Color = pigment ? new Color(pigment) : object.material.color;
      const hex = color.getHex();
      let material = pigments.get(hex);
      if (!material) {
        material = new MeshBasicNodeMaterial({ color });
        material.colorNode = surfaceColor;
        material.outputNode = output;
        pigments.set(hex, material);
      }
      object.material = material;
    });
    scene.add(model);
  });
  stamp.colorSpace = SRGBColorSpace;
  const shadow = new MeshBasicNodeMaterial({ map: stamp, transparent: true, depthWrite: false });
  shadow.outputNode = output;
  const footprint = new Mesh(study.shadowPlane, shadow);
  scene.add(footprint);

  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 80);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.minZoom = .55;
  controls.maxZoom = 3;
  controls.minPolarAngle = .22;
  controls.maxPolarAngle = Math.PI / 2 - .015;
  controls.target.set(0, study.targetY, 0);
  camera.position.copy(controls.target).add(new Vector3(...study.cameraOffset));
  controls.update();
  controls.saveState();
  const render = () => renderer.render(scene, camera);
  controls.addEventListener('change', render);
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = host;
    const aspect = width / height;
    const halfHeight = Math.max(study.halfHeight, study.halfWidth / aspect);
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
    renderer.setDrawingBufferSize(width, height, Math.min(window.devicePixelRatio, 2));
    render();
  };
  new ResizeObserver(resize).observe(host);
  document.querySelector('#reset')!.addEventListener('click', () => controls.reset());
  resize();
  document.querySelector('#status')!.remove();
}
export function showLogo(study: LogoStudy) {
  openLab(study).catch(error => {
    console.error(error);
    document.querySelector('#status')!.textContent = 'The 3D preview could not load. Reload to try again.';
  });
}
