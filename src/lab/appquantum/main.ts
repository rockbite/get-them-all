import { PlaneGeometry } from 'three/webgpu';
import { showLogo } from '../logo/showLogo';
import sculptUrl from './appquantum.glb?url';
import shadowUrl from './shadow.png?url';

showLogo({
  sculpts: [{ sculptUrl }], shadowUrl, background: '#1c1c1c',
  targetY: .49, cameraOffset: [1.7, 2.1, 13], halfHeight: 1.35, halfWidth: 4.1,
  shadowPlane: new PlaneGeometry(8.5, 2.4).translate(0, .5, -.18),
});
