import type { OrthographicCamera } from 'three/webgpu';

const framedDiameter = 2.25;

/** Keep the authored opening composition and add room for the actual drum growth
 * along the narrow viewport axis, including when a venue has a wide opening view. */
export function wheelViewHeight(aspect: number, layoutZoom: number, radiusGrowth: number) {
  const starter = Math.max(12.85, 7.65 / aspect);
  return starter + framedDiameter * Math.max(0, radiusGrowth) * layoutZoom / Math.min(1, aspect);
}

/** After a station inspection, the crank gesture should fit inside the viewport. */
export function wheelFocusZoom(camera: OrthographicCamera, radius: number) {
  const span = Math.min(camera.right - camera.left, camera.top - camera.bottom);
  const fit = span / (framedDiameter * radius);
  return Math.min(fit, 1, Math.max(.65, camera.zoom));
}
