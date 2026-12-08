/* global console */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const assetsDir = path.resolve('dist/client/assets');
if (!fs.existsSync(assetsDir)) {
  throw new Error('Build client assets before running bundle budget check.');
}

const gzipBytes = fs
  .readdirSync(assetsDir)
  .filter(
    (name) =>
      name.endsWith('.js') && (name.startsWith('index-') || name.startsWith('react-vendor-')),
  )
  .reduce(
    (total, name) => total + zlib.gzipSync(fs.readFileSync(path.join(assetsDir, name))).length,
    0,
  );

const limit = 200 * 1024;
console.log(`Initial JS bundle (gzip across JS assets): ${Math.ceil(gzipBytes / 1024)} KiB`);
if (gzipBytes > limit) {
  throw new Error(`Bundle budget exceeded: ${Math.ceil(gzipBytes / 1024)} KiB > 200 KiB`);
}
