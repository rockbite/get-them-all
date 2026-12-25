import { GPUFeatureName as ThreeFeature } from 'three/src/renderers/webgpu/utils/WebGPUConstants.js';

export interface RendererBackendOptions {
  device?: GPUDevice;
  forceWebGL?: boolean;
}

const threeFeatures = new Set<string>(Object.values(ThreeFeature));
const coreAdapter: GPURequestAdapterOptions & { featureLevel: 'core' } = { featureLevel: 'core' };

export function developmentForcesWebGL() {
  return import.meta.env.DEV && new URLSearchParams(location.search).has('webgl');
}

/** An Android compatibility adapter can initialize and then crash WebView during presentation. */
export async function selectGameBackend(platform: string, gpu: GPU | undefined, forceWebGL: boolean): Promise<RendererBackendOptions> {
  if (forceWebGL) return { forceWebGL: true };
  if (platform !== 'android') return {};
  try {
    const adapter = await gpu?.requestAdapter(coreAdapter);
    if (adapter?.features.has(ThreeFeature.CoreFeaturesAndLimits)) {
      const requiredFeatures = Array.from(adapter.features)
        .filter((feature): feature is GPUFeatureName => threeFeatures.has(feature));
      const device = await adapter.requestDevice({ requiredFeatures });
      return { device };
    }
  } catch {
    // WebView can reject either request. Select WebGL before Three acquires the canvas.
  }
  return { forceWebGL: true };
}
