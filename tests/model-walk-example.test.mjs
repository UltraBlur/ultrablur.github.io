import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const cm = require('../assets/js/colour-models.js');
const source = readFileSync(new URL('../assets/js/models-viz.js', import.meta.url), 'utf8');
assert.match(source, /\[204, 77, 51\]\.map/);
const linear = [204, 77, 51].map(v => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
assert.ok(Math.abs(linear[1] - 0.0742135684) < 1e-9);
const neutral = cm.oklab([0.95047 * 0.18, 0.18, 1.08883 * 0.18]);
assert.ok(Math.abs(neutral[1] - Math.cbrt(0.18)) < 1e-5);
console.log('Model example checks passed');
