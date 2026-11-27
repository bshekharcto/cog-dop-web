// Serves the BUILT showcase site (dist/showcase/browser) like Vercel would: static files, anything else -> index.html (single-page app).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const ROOT = join(process.cwd(), 'dist', 'showcase', 'browser');
const PORT = Number(process.env.SHOWCASE_PORT ?? 4310);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain', '.webp': 'image/webp', '.map': 'application/json' };

createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent((req.url ?? '/').split('?')[0]));
    let file = join(ROOT, path);
    let ok = false;
    if (file.startsWith(ROOT)) { try { ok = (await stat(file)).isFile(); } catch { /* not a file */ } }   // never serve outside the build folder
    if (!ok) file = join(ROOT, 'index.html');                                  // single-page-app fallback
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch (e) { res.writeHead(500); res.end(String(e)); }
}).listen(PORT, () => console.log(`showcase site on http://localhost:${PORT} (from ${ROOT})`));
