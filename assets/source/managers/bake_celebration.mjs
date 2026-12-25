// Rebuild the shared Blender action and its runtime tracks from the repository root.
// Set BLENDER when the Blender executable is outside PATH.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./bake_celebration.py', import.meta.url));
execFileSync(process.env.BLENDER || 'blender', [
  '-b', '--python-exit-code', '1', '-P', script, '--', ...process.argv.slice(2),
], { stdio: 'inherit' });
