// Build: bundle src/main.ts -> dist/app.js, compile the service worker, copy static files.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const BUILD_ID = Date.now().toString(36);

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
cpSync('public', 'dist', { recursive: true });

await build({ entryPoints: ['src/main.ts'], bundle: true, format: 'iife', target: 'safari15', minify: true, sourcemap: true, outfile: 'dist/app.js' });
await build({ entryPoints: ['src/sw.ts'], bundle: true, format: 'iife', target: 'safari15', minify: true, outfile: 'dist/sw.js' });

const sw = readFileSync('dist/sw.js', 'utf8').replace('__BUILD__', BUILD_ID);
writeFileSync('dist/sw.js', sw);
console.log(`Built dist/ (cache ${BUILD_ID})`);
