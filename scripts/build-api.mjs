import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const apiDir = path.join(rootDir, 'api');

fs.mkdirSync(apiDir, { recursive: true });

// Remove previous generated helper chunks while keeping api/index.mjs intact
for (const entry of fs.readdirSync(apiDir)) {
  if (entry.startsWith('_') && entry.endsWith('.mjs')) {
    fs.rmSync(path.join(apiDir, entry), { force: true });
  }
}

await build({
  entryPoints: { _app: path.join(rootDir, 'server.ts') },
  bundle: true,
  splitting: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  outdir: apiDir,
  outExtension: { '.js': '.mjs' },
  chunkNames: '_chunk-[hash]',
  logLevel: 'info',
  sourcemap: false,
});

console.log('Built Vercel serverless app bundle: api/_app.mjs');
