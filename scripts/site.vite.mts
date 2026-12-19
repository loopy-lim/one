import { createReadStream, statSync } from 'node:fs';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const apk = fileURLToPath(new URL('../apps/mobile/android/app/build/outputs/apk/release/app-release.apk', import.meta.url));

export default defineConfig({
  server: { host: '127.0.0.1', port: 4174, strictPort: true },
  plugins: [{
    name: 'one-local-android',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url !== '/one-android.apk') return next();
        res.setHeader('Cache-Control', 'no-store');
        if (req.socket.remoteAddress !== '127.0.0.1' && req.socket.remoteAddress !== '::1') {
          res.writeHead(403).end();
          return;
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.writeHead(405, { Allow: 'GET, HEAD' }).end();
          return;
        }
        const file = statSync(apk, { throwIfNoEntry: false });
        if (!file?.isFile() || !file.size) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'application/vnd.android.package-archive',
          'Content-Disposition': 'attachment; filename="One-android-test.apk"',
          'Content-Length': file.size,
          'X-Content-Type-Options': 'nosniff',
        });
        if (req.method === 'HEAD') res.end();
        else pipeline(createReadStream(apk), res, () => {});
      });
    },
  }],
});
