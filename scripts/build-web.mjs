import { build } from 'esbuild';
import { mkdir, rm, copyFile, writeFile } from 'node:fs/promises';
await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
const worker = await build({ entryPoints: ['web/worker.js'], bundle: true, write: false, format: 'iife', target: 'es2022', minify: true, legalComments: 'inline' });
await build({ entryPoints: ['web/app.js'], outfile: 'dist/app.js', bundle: true, format: 'iife', target: 'es2022', minify: true, define: { __WORKER_SOURCE__: JSON.stringify(worker.outputFiles[0].text) } });
await Promise.all(['index.html', 'styles.css'].map(name => copyFile(`web/${name}`, `dist/${name}`)));
await writeFile('dist/.nojekyll', '');
