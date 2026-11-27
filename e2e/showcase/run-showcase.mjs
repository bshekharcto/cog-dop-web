// npm run qa:e2e:showcase : checks the BUILT hosted-demo site. Builds it first when missing (use `npm run build:showcase` to rebuild after changes).
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

if (!existsSync('dist/showcase/browser/index.html')) {
  console.log('dist/showcase not built yet - building it first...');
  const b = spawnSync('npm', ['run', 'build:showcase'], { stdio: 'inherit', shell: true });
  if (b.status !== 0) process.exit(b.status ?? 1);
}
const r = spawnSync('npx', ['playwright', 'test', '--config', 'playwright.showcase.config.ts', ...process.argv.slice(2)], { stdio: 'inherit', shell: true });
process.exit(r.status ?? 1);
