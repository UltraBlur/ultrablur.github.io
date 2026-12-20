/* Rebuild the five analytic series on the common 1/8-stop grid.
   Samples above code value 1 allow chart clipping at the window edge.
   They do not extend the nominal range of a broadcast standard. */
import fs from 'node:fs';
import transfer from '../../assets/js/lib/transfer-analytic.js';

const file = new URL('../../data/curves.json', import.meta.url);
const original = fs.readFileSync(file, 'utf8');
let output = original;
for (const [slug, id] of Object.entries({
  'tf-bt709': 'bt709-oetf', 'tf-bt2020': 'bt2020-oetf',
  'apple-log2': 'apple-log2', 'oppo-log': 'oppo-log', 'oppo-log2': 'oppo-log2'
})) {
  const tf = transfer.instantiate(id);
  const points = Array.from({ length: 161 }, (_, i) => {
    const stop = (i - 64) / 8;
    const value = tf.encode(0.18 * 2 ** stop);
    if (!Number.isFinite(value)) throw Error(slug + ': non-finite sample');
    return [stop, Number(value.toFixed(6))];
  });
  // Keep all unrelated series, including their source precision, byte-for-byte.
  const key = JSON.stringify(slug) + ':';
  const start = output.indexOf(key) + key.length;
  const end = output.indexOf(']]', start);
  if (start < key.length || end < start || !output.startsWith('[[', start)) throw Error('Missing curve ' + slug);
  output = output.slice(0, start) + JSON.stringify(points) + output.slice(end + 2);
}
JSON.parse(output);
if (process.argv.includes('--check')) {
  if (original !== output) throw Error('Regenerate data/curves.json with node scripts/data/gen-oetf-curves.mjs');
} else if (original !== output) fs.writeFileSync(file, output);
