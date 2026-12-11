import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createApiApp } from './apps/api/src/app.ts';

/**
 * Single production entrypoint:
 *   /api/v1/*        -> Express API
 *   /assets/*        -> shared images (CMS hero images etc.) from public/assets
 *   everything else  -> the Expo web build (apps/app/dist), with SPA fallback to index.html
 *
 * Build the web app first with `npm run app:build:web`. Without a build, only the API and assets are served.
 */

function readArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1];
  }
  const prefixed = process.argv.find((a) => a.startsWith(`${flag}=`));
  return prefixed ? prefixed.split('=')[1] : undefined;
}

const port = Number(readArgValue('--port') || process.env.PORT || 4000);
const host = readArgValue('--host') || process.env.HOST || '0.0.0.0';

const root = process.cwd();
const webDist = path.resolve(root, 'apps/app/dist');
const webIndex = path.join(webDist, 'index.html');

const server = express();
server.disable('x-powered-by');

server.use(createApiApp());
// The web app must not be framed by other sites (clickjacking) and must not be sniffed as another type.
server.use((_req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});
// Public CMS images may be shown by the app on another origin (Expo web dev server, native apps).
server.use(
  '/assets',
  (_req, res, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  },
  express.static(path.resolve(root, 'public/assets'), { maxAge: '7d' }),
);

if (fs.existsSync(webIndex)) {
  server.use(express.static(webDist, { index: false, maxAge: '1h' }));
  server.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(webIndex);
  });
} else {
  server.get('/', (_req, res) => {
    res
      .type('text/plain')
      .send('BashaBari API is running at /api/v1. Build the web app with `npm run app:build:web` to serve it here.');
  });
}

server.listen(port, host, () => {
  console.log(`BashaBari API${fs.existsSync(webIndex) ? ' + web app' : ''} listening on http://${host}:${port}`);
});

// Hosts without background workers (e.g. Render's free plan) can run the job loop in this process.
if (process.env.RUN_WORKER_IN_PROCESS === 'true') {
  const { startWorkerLoop } = await import('./apps/api/src/worker.ts');
  startWorkerLoop();
  console.log('BashaBari worker running inside the web process');
}
