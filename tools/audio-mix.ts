import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { readCueMix, readMixer } from '../src/audio/CueMixSettings.ts';
import { readWheelSynth } from '../src/audio/WheelSynthSettings.ts';
import { readMusicSettings } from '../src/audio/MusicSettings.ts';
import { readVoiceMix } from '../src/audio/VoiceSettings.ts';
import { readVoiceLibrary } from '../src/audio/VoiceDrawing.ts';
import { readDoorRotation } from '../src/audio/DoorRotationSettings.ts';
import { readMasterSettings } from '../src/audio/MasterSettings.ts';
import { readVehicleMix } from '../src/audio/VehicleSettings.ts';

/** Local authoring only: a fixed mix file, same-origin requests and validated values. */
export function audioMixPlugin(): Plugin {
  const target = fileURLToPath(new URL('../src/audio/mix.json', import.meta.url));
  let writes = Promise.resolve();
  return {
    name: 'local-audio-mix', apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const routes = { '/__audio/mixer': 'mixer', '/__audio/mix': 'wheelTick', '/__audio/cues': 'cues', '/__audio/music': 'music',
          '/__audio/voices': 'voices', '/__audio/voice-library': 'voiceLibrary', '/__audio/door-rotation': 'doorRotation',
          '/__audio/master': 'master', '/__audio/vehicles': 'vehicles' } as const;
        const key = routes[req.url as keyof typeof routes];
        if (!key) return next();
        if (req.method !== 'PUT') { res.writeHead(405, { Allow: 'PUT' }).end(); return; }
        if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) {
          res.writeHead(403).end(); return;
        }
        if (!req.headers['content-type']?.startsWith('application/json')) { res.writeHead(415).end(); return; }
        const chunks: Buffer[] = [];
        let length = 0;
        for await (const chunk of req) {
          length += chunk.length;
          if (length > (key === 'voiceLibrary' ? 131072 : 4096)) { res.writeHead(413).end(); return; }
          chunks.push(chunk);
        }
        let settings;
        try {
          const validate = key === 'mixer' ? readMixer : key === 'wheelTick' ? readWheelSynth : key === 'cues' ? readCueMix : key === 'music' ? readMusicSettings
            : key === 'voices' ? readVoiceMix : key === 'voiceLibrary' ? readVoiceLibrary : key === 'master' ? readMasterSettings
              : key === 'vehicles' ? readVehicleMix : readDoorRotation;
          settings = validate(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        }
        catch (error) { res.writeHead(400).end(String(error)); return; }
        const write = writes.then(async () => {
          const temporary = target + '.' + randomUUID() + '.tmp';
          try {
            const mix = JSON.parse(await readFile(target, 'utf8'));
            if (key === 'mixer') Object.assign(mix, settings);
            else mix[key] = settings;
            await writeFile(temporary, JSON.stringify(mix, null, 2) + '\n');
            await rename(temporary, target);
          } finally { await rm(temporary, { force: true }); }
        });
        writes = write.catch(() => {});
        try { await write; res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(settings)); }
        catch (error) {
          server.config.logger.error('Could not save audio mix: ' + String(error));
          res.writeHead(500).end('Could not save audio mix.');
        }
      });
    },
  };
}
