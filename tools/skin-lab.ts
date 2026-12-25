import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { flavourSchema } from '../src/lab/skins/flavour.ts';
import type { PublishedEntry } from '../src/lte/content/types';

const directory = fileURLToPath(new URL('../lab/skins/flavours/', import.meta.url));
const ledger = fileURLToPath(new URL('../backend/lte/published.json', import.meta.url));
const validId = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function skinLab(): Plugin {
  return {
    name: 'local-event-flavours',
    configureServer(server) {
      server.middlewares.use('/__lab/flavours', async (req, res, next) => {
        try {
          if (req.method === 'GET') {
            const files = readdirSync(directory).filter(file => file.endsWith('.json'));
            const entries = files.map(file => [
              file.slice(0, -5), flavourSchema.parse(JSON.parse(readFileSync(join(directory, file), 'utf8'))),
            ]);
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
              .end(JSON.stringify(Object.fromEntries(entries)));
            return;
          }
          if (req.method !== 'PUT') { res.writeHead(405, { Allow: 'GET, PUT' }).end(); return; }
          if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) { res.writeHead(403).end(); return; }
          if (!req.headers['content-type']?.startsWith('application/json')) { res.writeHead(415).end(); return; }
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 8192) { res.writeHead(413).end(); return; }
            chunks.push(chunk);
          }
          let edit;
          try { edit = JSON.parse(Buffer.concat(chunks).toString()); }
          catch { res.writeHead(400).end('Invalid JSON.'); return; }
          const parsed = flavourSchema.safeParse(edit?.flavour);
          if (!parsed.success || typeof edit.id !== 'string' || edit.id.length > 80 || !validId.test(edit.id)) {
            res.writeHead(400).end('Invalid flavour name or palette.'); return;
          }
          const source = parsed.data.skin;
          const entries: PublishedEntry[] = JSON.parse(readFileSync(ledger, 'utf8')).entries;
          if (!entries.some(entry => entry.kind === 'skin' && entry.id === source.id && entry.version === source.version)) {
            res.writeHead(400).end('Choose a published source skin.'); return;
          }
          const file = join(directory, edit.id + '.json');
          const current = existsSync(file) ? flavourSchema.parse(JSON.parse(readFileSync(file, 'utf8'))) : null;
          if (JSON.stringify(current) !== JSON.stringify(edit.base)) {
            res.writeHead(409).end(edit.base === null ? 'A flavour with this name already exists.' : 'The saved file changed. Save a copy or reload.');
            return;
          }
          const temp = file + '.' + randomUUID() + '.tmp';
          try {
            writeFileSync(temp, JSON.stringify(parsed.data, null, 2) + '\n');
            renameSync(temp, file);
          } finally { rmSync(temp, { force: true }); }
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(parsed.data));
        } catch (error) { next(error); }
      });
    },
  };
}
