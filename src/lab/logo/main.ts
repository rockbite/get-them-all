import { PlaneGeometry } from 'three/webgpu';
import preferred from '../../game/preferred.json';
import { showLogo } from './showLogo';
import sculptUrl from './rockbite.glb?url';
import shadowUrl from './shadow.png?url';

showLogo({
  sculpts: [{ sculptUrl, pigment: preferred.humanColor }], shadowUrl, background: preferred.floorColor,
  targetY: 2.38, cameraOffset: [3.3, 2.2, 13], halfHeight: 3.22, halfWidth: 2.32,
  shadowPlane: new PlaneGeometry(9, 9).rotateX(-Math.PI / 2),
});
