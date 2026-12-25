import { defineConfig } from 'vite';
import { audioMixPlugin } from './tools/audio-mix';
import { cheatConsoleGuard } from './tools/debug-build-guard.mjs';

export default defineConfig({
  server: { host: '127.0.0.1', port: 5193, strictPort: true },
  preview: { host: '127.0.0.1', port: 5193, strictPort: true },
  define: { __BUILD_ID__: JSON.stringify('get-them-out-local') },
  build: { target: 'es2022' },
  plugins: [audioMixPlugin(), cheatConsoleGuard()],
});
