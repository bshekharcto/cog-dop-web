// Builds the hosted DEMO site: demo sign-in ON (sample data inside the app), every other username goes to the real production API.
// Output: dist/showcase/browser (static files + vercel.json for the single-page-app rewrite). The normal `npm run build` is unchanged (demo OFF).
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';

const r = spawnSync('npx', ['ng', 'build', '--configuration', 'showcase', '--output-path', 'dist/showcase'], { stdio: 'inherit', shell: true });
if (r.status !== 0) process.exit(r.status ?? 1);
if (!existsSync('dist/showcase/browser/index.html')) { console.error('build output not found: dist/showcase/browser/index.html'); process.exit(1); }
copyFileSync('vercel.json', 'dist/showcase/browser/vercel.json');
console.log('\nShowcase build ready: dist/showcase/browser  (upload this folder to Vercel; demo users work, other users use api.cognecto.com)');
