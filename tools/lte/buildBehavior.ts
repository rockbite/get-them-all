import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import * as renderer from '../../src/lte/eventClass/rendererApi';

const libraries: Record<string, string[]> = {
  'three/webgpu': Object.keys(renderer),
  'three/addons/loaders/GLTFLoader.js': ['GLTFLoader'],
};

/** Compile against the actual named exports of the host ABI, without bundling the renderer. */
export async function buildBehavior(classId: string, output: string, config?: unknown) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(classId)) throw Error('Invalid event class ID');
  const directory = resolve('src/lte/eventClass', classId);
  const result = await build({
    entryPoints: [resolve(directory, 'index.ts')],
    bundle: true, format: 'iife', globalName: 'behavior', target: 'es2022', platform: 'browser',
    write: false, metafile: true, legalComments: 'none',
    plugins: [{
      name: 'event-host',
      setup(builder) {
        builder.onResolve({filter: /^three\//}, args => {
          if (!Object.hasOwn(libraries, args.path)) throw Error('Unsupported event host library: ' + args.path);
          return {path: args.path, namespace: 'event-host'};
        });
        builder.onLoad({filter: /.*/, namespace: 'event-host'}, args => ({
          contents: 'export const {' + libraries[args.path].join(',') + '} = host[' + JSON.stringify(args.path) + '];',
        }));
      },
    }],
  });
  for (const input of Object.keys(result.metafile.inputs)) {
    if (!input.startsWith('event-host:') && !resolve(input).startsWith(directory + '/'))
      throw Error('Behavior imports outside its package: ' + input);
  }
  const wrapper = [
    'export const apiVersion = 1;',
    'function packageExports(host) {',
    result.outputFiles[0].text,
    'return behavior;',
    '}',
    'export function bind(host) { return packageExports(host).createEvent; }',
  ].join('\n');
  // Only the local authoring tool runs the package validator. Servers verify the published bytes.
  const authoringModule = wrapper + '\nexport { packageExports };';
  const module = await import('data:text/javascript;base64,' + Buffer.from(authoringModule).toString('base64'));
  const authored = module.packageExports({'three/webgpu': renderer, 'three/addons/loaders/GLTFLoader.js': {}});
  if (typeof authored.createEvent !== 'function') throw Error('Event class must export createEvent');
  authored.validateConfig?.(config);
  await writeFile(output, wrapper);
}
