import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

for (const [name, dev, debug, enabled] of [
  ['local development', true, 'false', true],
  ['debug APK', false, 'true', true],
  ['release', false, 'false', false],
  ['default build', false, undefined, false],
] as const) {
  test(`${name} compiles the game entry with console availability ${enabled}`, async () => {
    // Bundle the real boot logic; include its debug owner, leaving rendering dependencies external to isolate the entry gate.
    const result = await build({
      entryPoints: ['src/main.ts'], bundle: true, write: false, format: 'esm', minifySyntax: true,
      define: {
        'import.meta.env.DEV': String(dev),
        'import.meta.env.VITE_DEBUG': debug === undefined ? 'undefined' : JSON.stringify(debug),
      },
      plugins: [{ name: 'external-dependencies', setup(builder) {
        builder.onResolve({ filter: /.*/ }, args => args.kind === 'entry-point' || args.path === './debug/attachRescueDebug' ? undefined : { path: args.path, external: true });
      } }],
    });
    const code = result.outputFiles[0].text;
    for (const symbol of ['attachRescueDebug', 'attachRescueConsole']) {
      assert.equal(code.includes(symbol), enabled, symbol);
    }
    for (const campaignModule of ['LevelCheats', 'CompleteCheatCommand', 'ConsentCheatCommand'])
      assert.equal(code.includes(campaignModule), false, campaignModule);
  });
}

