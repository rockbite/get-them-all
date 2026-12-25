import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import type { Layout } from '../src/game/stations/StationLayout';

import { layoutIdPattern, layoutSchema } from '../src/game/layouts/layoutValidation';

const catalog = fileURLToPath(new URL('../src/game/data/station-layouts.json', import.meta.url));

export function layoutLab(): Plugin {
  return {
    name: 'local-station-layout-editor',
    handleHotUpdate(ctx) {
      if (ctx.file !== catalog) return;
      // Preserve every open draft. A newly opened editor reads the updated catalog.
      for (const mod of ctx.modules) ctx.server.moduleGraph.invalidateModule(mod);
      return [];
    },
    configureServer(server) {
      server.middlewares.use('/__lab/layout', async (req, res, next) => {
        if (req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            .end(readFileSync(catalog, 'utf8'));
          return;
        }
        if (req.method !== 'PUT') { res.writeHead(405, { Allow: 'GET, PUT' }).end(); return; }
        if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) { res.writeHead(403).end(); return; }
        if (!req.headers['content-type']?.startsWith('application/json')) { res.writeHead(415).end(); return; }
        try {
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 16384) { res.writeHead(413).end(); return; }
            chunks.push(chunk);
          }
          let edit;
          try { edit = JSON.parse(Buffer.concat(chunks).toString()); }
          catch { res.writeHead(400).end('Invalid layout edit'); return; }

          // Keep the small read/compare/rename operation together across simultaneous editor saves.
          const layouts: Record<string, Layout> = JSON.parse(readFileSync(catalog, 'utf8'));
          if (typeof edit?.id !== 'string' || edit.id.length > 64 || !layoutIdPattern.test(edit.id) || edit.id in Object.prototype) {
            res.writeHead(400).end('Use a lowercase layout ID with letters, numbers and hyphens.'); return;
          }
          const existing = layouts[edit.id];
          if (JSON.stringify(edit.base) !== JSON.stringify(existing ?? null)) {
            res.writeHead(409).end('This layout changed on disk. Reload to use the latest version.'); return;
          }
          const layout = edit.layout ?? (existing && { ...existing, slots: edit.slots });
          const checked = layoutSchema.safeParse(layout);
          if (!checked.success) { res.writeHead(400).end(checked.error.issues[0].message); return; }
          if (existing && Object.keys(existing.stations).sort().join('/') !== Object.keys(layout.stations).sort().join('/')) {
            res.writeHead(400).end('Keep the station IDs already assigned to this layout.'); return;
          }
          layouts[edit.id] = layout;
          const temp = catalog + '.' + randomUUID() + '.tmp';
          try {
            writeFileSync(temp, JSON.stringify(layouts, null, 2) + '\n');
            renameSync(temp, catalog);
          } finally { rmSync(temp, { force: true }); }
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(layout));
        } catch (error) { next(error); }
      });
    },
  };
}
