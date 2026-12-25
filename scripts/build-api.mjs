import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const apiDir = path.join(rootDir, 'api');

fs.mkdirSync(apiDir, { recursive: true });

await build({
  entryPoints: [path.join(rootDir, 'backend', 'vercelHandler.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  packages: 'external',
  outfile: path.join(apiDir, 'index.mjs'),
  logLevel: 'info',
  sourcemap: false,
});

console.log('Built Vercel serverless function: api/index.mjs');
