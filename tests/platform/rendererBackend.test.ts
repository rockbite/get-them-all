import assert from 'node:assert/strict';
import test from 'node:test';
import { selectGameBackend } from '../../src/engine/rendererBackend';

function gpuWith(requestAdapter: () => Promise<unknown>) {
  return { requestAdapter } as GPU;
}

test('Android renders with the same core device it negotiated and enables supported Three features', async () => {
  const device = {};
  const features = new Set(['core-features-and-limits', 'timestamp-query', 'other-feature']);
  const gpu = gpuWith(async (...args: unknown[]) => {
    assert.deepEqual(args, [{ featureLevel: 'core' }]);
    return { features, requestDevice: async (options: GPUDeviceDescriptor) => {
      assert.deepEqual(options.requiredFeatures, ['core-features-and-limits', 'timestamp-query']);
      return device;
    } };
  });
  assert.equal((await selectGameBackend('android', gpu, false)).device, device);
});

test('unavailable, compatibility-only and rejected Android devices select WebGL 2', async () => {
  let compatibilityDeviceRequests = 0;
  for (const gpu of [
    undefined,
    gpuWith(async () => null),
    gpuWith(async () => { throw Error('adapter unavailable'); }),
    gpuWith(async () => ({ features: new Set(), requestDevice: () => { compatibilityDeviceRequests++; } })),
    gpuWith(async () => ({ features: new Set(['core-features-and-limits']), requestDevice: async () => { throw Error('device unavailable'); } })),
  ]) {
    assert.deepEqual(await selectGameBackend('android', gpu, false), { forceWebGL: true });
  }
  assert.equal(compatibilityDeviceRequests, 0);
});

test('the development override and non-Android startup skip the Android adapter request', async () => {
  let requests = 0;
  const gpu = gpuWith(async () => { requests++; return null; });
  assert.deepEqual(await selectGameBackend('android', gpu, true), { forceWebGL: true });
  for (const platform of ['web', 'ios']) assert.deepEqual(await selectGameBackend(platform, gpu, false), {});
  assert.equal(requests, 0);
});
