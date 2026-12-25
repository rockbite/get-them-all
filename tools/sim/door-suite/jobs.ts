import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

export function json<T>(path: string): T { return JSON.parse(readFileSync(path, 'utf8')); }
export function save(path: string, value: unknown) {
  writeFileSync(path + '.tmp', JSON.stringify(value, null, 2) + '\n');
  renameSync(path + '.tmp', path);
}

// Stream large purchase audits to disk. A failed/interrupted child never populates the cache.
export async function command(args: string[], output: string) {
  const child = spawn(process.execPath, ['--import', 'tsx', ...args], {stdio: ['ignore','pipe','pipe']});
  const exit = new Promise<void>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => code === 0 ? resolve() :
      reject(Error(args.join(' ') + ' exited ' + (code ?? signal) + ' (see ' + output + '.stderr)')));
  });
  const results = await Promise.allSettled([exit, pipeline(child.stdout, createWriteStream(output+'.tmp')),
    pipeline(child.stderr, createWriteStream(output+'.stderr'))]);
  for (const r of results) if (r.status === 'rejected') throw r.reason;
  renameSync(output+'.tmp', output);
}

export class Measurements {
  private readonly running = new Map<string, Promise<unknown>>();
  constructor(private dir: string) { mkdirSync(dir, {recursive: true}); }
  async get<T>(kind: string, args: string[]): Promise<T> {
    const id = createHash('sha256').update(JSON.stringify(args)).digest('hex').slice(0,24);
    const path = join(this.dir, kind+'-'+id+'.json');
    if (existsSync(path)) return json(path);
    if (!this.running.has(path)) {
      const pending = command(args, path).then(() => json(path)).finally(() => this.running.delete(path));
      this.running.set(path, pending);
    }
    return await this.running.get(path) as T;
  }
}

export async function pool<T>(items: T[], workers: number, act: (item: T) => Promise<void>) {
  let index = 0, failed = false;
  const run = async () => {
    while (!failed && index < items.length) {
      try { await act(items[index++]); }
      catch (error) { failed = true; throw error; }
    }
  };
  const results = await Promise.allSettled(Array.from({length: Math.min(workers,items.length)}, run));
  for (const r of results) if (r.status === 'rejected') throw r.reason;
}
