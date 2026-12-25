import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function git(source, ...args) {
  // Optional index refresh locks are disabled: verification must not write to the source repository.
  return execFileSync('git', ['--no-optional-locks', '-C', source, ...args], {
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
}

async function digest(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function main() {
  const [sourceArgument, baselineArgument, extra] = process.argv.slice(2);
  if (!sourceArgument || sourceArgument === '--help' || extra) {
    console.error('Usage: node tools/verify-source.mjs SOURCE_DIRECTORY [BASELINE_JSON]');
    console.error('The source path is required. The default baseline is docs/source-baseline.json.');
    process.exitCode = sourceArgument === '--help' && !extra ? 0 : 2;
    return;
  }
  const source = await realpath(resolve(sourceArgument));
  const baselinePath = resolve(baselineArgument ?? join(projectRoot, 'docs/source-baseline.json'));
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
  if (!baseline || typeof baseline.head !== 'string' || typeof baseline.status !== 'string'
    || !baseline.files || typeof baseline.files !== 'object' || Array.isArray(baseline.files))
    throw Error('Invalid source baseline: expected head, status and tracked-file SHA-256 hashes.');
  const gitRoot = await realpath(git(source, 'rev-parse', '--show-toplevel').trim());
  if (gitRoot !== source) throw Error('SOURCE_DIRECTORY must be the source Git repository root.');
  const head = git(source, 'rev-parse', 'HEAD').trim();
  const status = git(source, 'status', '--porcelain=v1');
  const tracked = [...new Set(git(source, 'ls-files', '-z').split('\0').filter(Boolean))].sort();
  const expectedPaths = Object.keys(baseline.files).sort();
  for (const path of expectedPaths) {
    if (isAbsolute(path) || path.split(/[\\/]/).includes('..') || !/^[a-f0-9]{64}$/.test(baseline.files[path]))
      throw Error('Invalid baseline file entry: ' + path);
  }
  const expected = new Set(expectedPaths), current = new Set(tracked);
  const added = tracked.filter(path => !expected.has(path));
  const deleted = expectedPaths.filter(path => !current.has(path));
  const changed = [], unreadable = [];
  let matched = 0;
  for (const path of expectedPaths) {
    if (!current.has(path)) continue;
    try {
      const actual = await digest(join(source, path));
      if (actual !== baseline.files[path]) changed.push(path);
      else matched++;
    } catch (error) {
      if (error.code === 'ENOENT') deleted.push(path);
      else unreadable.push({ path, error: error.code ?? error.message });
    }
  }
  const unchanged = head === baseline.head && status === baseline.status
    && !added.length && !deleted.length && !changed.length && !unreadable.length;
  const report = {
    checkedAt: new Date().toISOString(), result: unchanged ? 'unchanged' : 'changed',
    source, baseline: relative(projectRoot, baselinePath).split(sep).join('/'),
    scope: 'Git HEAD, porcelain status and SHA-256 of tracked working-tree file bytes; ignored files and Git internals are excluded.',
    head: { expected: baseline.head, actual: head, matches: head === baseline.head },
    status: { expected: baseline.status, actual: status, matches: status === baseline.status },
    trackedFiles: { expected: expectedPaths.length, current: tracked.length, matched,
      added, deleted: deleted.sort(), changed, unreadable },
    untrackedFiles: git(source, 'ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean).sort(),
  };
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = unchanged ? 0 : 1;
}

main().catch(error => {
  console.error('Source verification failed: ' + error.message);
  process.exitCode = 2;
});
