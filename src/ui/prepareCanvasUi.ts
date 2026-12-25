import { AccessibilitySystem, Assets, DOMPipe, extensions, loadEnvironmentExtensions } from 'pixi.js';
import hudManifest from '../../public/assets/generated/manifest.json';

let ready: Promise<void> | undefined;

export function prepareCanvasUi() {
  return ready ??= initialize();
}

async function initialize() {
  await loadEnvironmentExtensions(false);
  // Pixi's browser defaults add HTML controls on phones and a DOM overlay on Tab.
  extensions.remove(AccessibilitySystem, DOMPipe);
  // Constructing Pixi Assets clears its shared cache. Initialize it before any
  // renderer registers bitmap fonts. The HUD bundle is fetched later by loadHudKit.
  await Assets.init({ manifest: hudManifest, basePath: new URL(import.meta.env.BASE_URL, document.baseURI).href });
}
