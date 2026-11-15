import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const base = process.argv[2] || '/ProEase_Career_Advisor/';
const dir = path.resolve('dist');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.webmanifest'), 'utf8'));
const worker = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8');
assert.ok(html.includes(`${base}manifest.webmanifest`), 'Manifest must use the deployment base');
assert.equal(manifest.display, 'standalone');
for (const field of ['id', 'scope', 'start_url']) {
  assert.equal(new URL(manifest[field], `https://example.test${base}manifest.webmanifest`).pathname, base, `Invalid manifest ${field}`);
}
for (const size of [192, 512]) {
  const icon = manifest.icons.find(icon => icon.sizes === `${size}x${size}` && icon.purpose === 'any');
  assert.ok(icon, `Missing ${size}px install icon`);
  const png = fs.readFileSync(path.join(dir, icon.src));
  assert.equal(png.toString('ascii', 1, 4), 'PNG');
  assert.equal(png.readUInt32BE(16), size);
  assert.equal(png.readUInt32BE(20), size);
}
assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable' && icon.sizes === '512x512'));
assert.ok(worker.includes('SKIP_WAITING'), 'Worker must support controlled updates');
const entries = [...worker.matchAll(/(?:"url"|url):["']([^"']+)["']/g)].map(match => match[1]);
assert.ok(entries.length > 5, 'Precache entries must be present');
for (const entry of entries) {
  assert.ok(/^(assets\/|icons\/|index\.html$|manifest\.webmanifest$|version\.json$)/.test(entry), `Unexpected private/server resource in precache: ${entry}`);
  assert.ok(fs.existsSync(path.join(dir, entry)), `Missing precache file ${entry}`);
}
assert.ok(entries.includes('version.json'), 'Every deployment needs a version marker');
assert.ok(!entries.some(entry => entry.endsWith('.cjs') || entry.endsWith('.map')), 'Server output and source maps must not be precached');
console.log(`PWA packaging passed: standalone manifest, scoped start URL, icons and ${entries.length} static cache entries.`);
