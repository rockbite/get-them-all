import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHarness } from './harness';
import { syncContent } from '../src/content/sync';
import type { PublishedEntry } from '../../src/lte/content/types';
test('immutable ledger synchronization refuses changed, missing and withdrawn bytes', async () => {
  const { ctx, close } = await createHarness(),
    dir = await mkdtemp(join(tmpdir(), 'lte-content-test-'));
  try {
    await cp(ctx.config.contentDir, dir, { recursive: true });
    const sync = () => syncContent(ctx.db, dir, ctx.clock.now());
    await sync();
    const ledgerFile = join(dir, 'published.json');
    const ledger = JSON.parse(await readFile(ledgerFile, 'utf8')) as { entries: PublishedEntry[] };
    const size = ledger.entries.length;
    const skin = ledger.entries.find((e) => e.kind === 'skin')!;
    const header = join(dir, skin.assets!.header.file),
      headerBytes = await readFile(header);
    await unlink(header);
    await assert.rejects(sync, /skin .*ENOENT/);
    await writeFile(header, headerBytes);
    const balance = ledger.entries.find((e) => e.kind === 'balance')!,
      balanceFile = join(dir, balance.file),
      bytes = await readFile(balanceFile);
    await writeFile(balanceFile, Buffer.concat([bytes, Buffer.from(' ')]));
    await assert.rejects(sync, /Hash or byte length mismatch/);
    await writeFile(balanceFile, bytes);
    ledger.entries.splice(ledger.entries.indexOf(balance), 1);
    await writeFile(ledgerFile, JSON.stringify(ledger));
    await assert.rejects(sync, /Withdrawn published version/);
    assert.equal((await ctx.db.query('SELECT count(*)::integer n FROM content_versions')).rows[0].n, size);
    await assert.rejects(ctx.db.query('DELETE FROM content_assets'), /cannot be changed/);
    await assert.rejects(ctx.db.query('UPDATE content_versions SET bytes = 0'), /cannot be changed/);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await close();
  }
});
