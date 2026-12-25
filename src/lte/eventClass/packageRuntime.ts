import type { EventClassFactory } from './EventClass';
import * as renderer from './rendererApi';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** ABI 1 supplies the host's renderer constructors so scene objects share its module identity. */
const factories = new Map<string, Promise<EventClassFactory>>();
export function openBehavior(bytes: Uint8Array, digest: string) {
  const cached = factories.get(digest);
  if (cached) return cached;
  const loading = bindBehavior(bytes).catch(error => { factories.delete(digest); throw error; });
  factories.set(digest, loading);
  return loading;
}

async function bindBehavior(bytes: Uint8Array): Promise<EventClassFactory> {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {type: 'text/javascript'}));
  try {
    const module = await import(/* @vite-ignore */ url);
    if (module.apiVersion !== 1) throw Error('Unsupported event behavior API');
    const factory = module.bind({ 'three/webgpu': renderer, 'three/addons/loaders/GLTFLoader.js': { GLTFLoader } });
    if (typeof factory !== 'function') throw Error('Missing event factory');
    return factory;
  } finally {
    URL.revokeObjectURL(url);
  }
}
