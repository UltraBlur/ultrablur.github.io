import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'perf-build-test-'));
try {
  const file = join(dir, '.keep');
  writeFileSync(file, 'keep');
  symlinkSync(dir, join(dir, 'link'));
  const build = dest => spawnSync('bash', ['scripts/perf/build.sh', dest], { encoding: 'utf8' });
  for (const dest of [dir, file, join(dir, 'link')]) {
    const result = build(dest);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(readFileSync(file, 'utf8'), 'keep');
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('✓ perf-build: existing files and links preserved');
