import { PlaneGeometry } from 'three/webgpu';
import preferred from '../../game/preferred.json';
import { showLogo } from '../logo/showLogo';
import rockbite from '../logo/rockbite.glb?url';
import appQuantum from '../appquantum/appquantum.glb?url';
import shadowUrl from './shadow.png?url';

showLogo({
  // These transforms match the projections baked into the shared backdrop shadow.
  sculpts: [
    { sculptUrl: rockbite, pigment: preferred.humanColor, scale: .78, position: [0, 1.5, 0] },
    { sculptUrl: appQuantum, scale: .83, position: [0, 0, -.25] },
  ],
  shadowUrl, background: preferred.floorColor,
  targetY: 2.68, cameraOffset: [1.25, 1.45, 13], halfHeight: 3.46, halfWidth: 3.48,
  shadowPlane: new PlaneGeometry(8, 8).translate(0, 2.68, -.405),
});
