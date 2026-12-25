// Run from the repository root with node --import tsx tools/lte/alien-pickup/bake.ts
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { airfieldModels } from '../../../src/lte/eventClass/alien-pickup/Airfield';
import { decoy, spacecraft } from '../../../src/lte/eventClass/alien-pickup/Saucer';

const work = mkdtempSync(join(tmpdir(), 'alien-pickup-'));
const models = { ...airfieldModels, decoy, saucer: spacecraft };
const data = Object.entries(models).map(([name, build]) => [name, build().surfaceData()]);
try {
  const meshes = join(work, 'meshes.json');
  writeFileSync(meshes, JSON.stringify(Object.fromEntries(data)));
  execFileSync(
    process.env.BLENDER || 'blender',
    [
      '--background',
      '--factory-startup',
      '--python-exit-code',
      '1',
      '--python',
      'tools/lte/alien-pickup/occlusion.py',
      '--',
      meshes,
      'src/lte/eventClass/alien-pickup/occlusion.json',
    ],
    { stdio: 'inherit' }
  );
} finally {
  rmSync(work, { recursive: true });
}
