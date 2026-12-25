import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { compileMutations } from '../backend/src/mutations/compiler';
import { balanceBaseHash } from '../src/game-data/balance/patch';

const file = new URL('../.local-mutations/selected.json', import.meta.url);
const [command, ...paths] = process.argv.slice(2);
if (command === 'clear') {
  await rm(file, { force: true });
  console.log('Local mutation selection cleared. Restart the dev server.');
} else if (command === 'status') {
  console.log('Current base:', await balanceBaseHash());
  try { console.log(await readFile(file, 'utf8')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; console.log('No local mutation selected.'); }
} else if (command === 'validate' || command === 'select') {
  if (!paths.length) throw Error('Pass one to eight .mutation.js files in execution order.');
  const compiled = await compileMutations(await Promise.all(paths.map(path => readFile(path, 'utf8'))));
  console.log(JSON.stringify({ mutations: compiled.metadata, ...compiled.artifact }, null, 2));
  if (command === 'select') {
    await mkdir(new URL('../.local-mutations/', import.meta.url), { recursive: true });
    await writeFile(file, JSON.stringify(compiled.artifact));
    console.log('Selected for isolated local preview. Restart npm run dev.');
  }
} else throw Error('Usage: mutations.ts validate|select <file...> | status | clear');
