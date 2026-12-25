// Run from the repo root with: npx tsx tools/localization/preview-expanded.ts
// Open the printed game URL, select Español, and inspect brackets and text fit.
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import spanish from '../../src/localization/spanish';

const dictionary = fileURLToPath(new URL('../../src/localization/spanish.ts', import.meta.url));
const accent: Record<string, string> = { a: 'áa', e: 'ée', i: 'íi', o: 'óo', u: 'úu' };
function expand(message: string) {
  const text = message.replace(/\{[^{}]+\}|[aeiou]/gi, (match) => {
    if (match.startsWith('{')) return match;
    const expanded = accent[match.toLowerCase()];
    return match === match.toUpperCase() ? expanded.toUpperCase() : expanded;
  });
  return '[' + text + ']';
}

const catalog = Object.fromEntries(Object.keys(spanish).map(key => [key, expand(key)]));
const server = await createServer({
  server: { host: '127.0.0.1', port: Number(process.env.PORT ?? 5299), strictPort: true },
  plugins: [{
    name: 'expanded-language-preview',
    enforce: 'pre',
    load(id) {
      if (id === dictionary) return 'export default ' + JSON.stringify(catalog);
    },
  }],
});
await server.listen();
server.printUrls();
