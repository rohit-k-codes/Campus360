/* global console, process */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const ignored = new Set(['.git', 'node_modules', 'dist', 'coverage']);
const patterns = [
  /(?:AIza[0-9A-Za-z_-]{20,})/,
  /(?:GEMINI_API_KEY\s*=\s*(?!$)[^\r\n]+)/i,
  /(?:SMTP_PASS\s*=\s*(?!$)[^\r\n]+)/i,
  /(?:JWT_SECRET\s*=\s*(?!replace-with)[^\r\n]+)/i,
];

function scan(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignored.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) scan(full);
    else if (entry.isFile()) {
      const text = fs.readFileSync(full, 'utf8').slice(0, 2_000_000);
      if (patterns.some((pattern) => pattern.test(text))) {
        throw new Error(`Potential secret found in ${path.relative(root, full)}`);
      }
    }
  }
}

scan(root);
console.log('Secret scan: no obvious secrets found');
