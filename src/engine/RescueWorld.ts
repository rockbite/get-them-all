import { Color, DirectionalLight, HemisphereLight, OrthographicCamera, Scene, SRGBColorSpace, TSL } from 'three/webgpu';
import type { RescueContext } from '../game/minigame/RescueContext';
import { wheelViewHeight } from '../game/gate/WheelFraming';
import type { SceneSettings } from '../game/settings';

/** Original camera, material transfer and lighting without the campaign world. */
export class RescueWorld implements RescueContext {
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, .1, 90);
  readonly art = { output: TSL.workingToColorSpace(TSL.output, SRGBColorSpace) };

  constructor(settings: SceneSettings) {
    this.scene.background = new Color(settings.floorColor);
    const fill = new HemisphereLight(0xfffdfa, 0xfff7f0, 3.23 - .58 * settings.contrast);
    const key = new DirectionalLight(0xfffaf3, .78 * settings.contrast);
    const azimuth = settings.lightAngle * Math.PI / 180;
    key.position.set(-Math.cos(azimuth), 1.55, -Math.sin(azimuth));
    this.scene.add(fill, key);
  }

  resize(width: number, height: number) {
    const aspect = width / height;
    const span = wheelViewHeight(aspect, 1, 0);
    const elevation = Math.asin(.815);
    this.camera.position.set(.105, 20 * Math.sin(elevation), .055 + 20 * Math.cos(elevation));
    this.camera.lookAt(.105, 0, .055);
    this.camera.left = -span * aspect / 2;
    this.camera.right = span * aspect / 2;
    this.camera.top = span / 2;
    this.camera.bottom = -span / 2;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  dispose() { this.scene.clear(); }
}
