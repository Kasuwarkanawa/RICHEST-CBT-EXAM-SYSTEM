'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const script = path.join(root, 'scripts', 'write-build-mode.cjs');
const output = path.join(root, 'electron', 'build-mode.json');

test('Windows installer embeds each selected CBT mode', () => {
  const hadPrevious = fs.existsSync(output);
  const previous = hadPrevious ? fs.readFileSync(output, 'utf8') : null;
  try {
    for (const mode of ['offline', 'online', 'both']) {
      const result = spawnSync(process.execPath, [script], {
        cwd: root,
        env: { ...process.env, RICHEST_MODE: mode, VITE_RICHEST_MODE: 'both' },
        encoding: 'utf8'
      });
      assert.equal(result.status, 0, result.stderr || result.stdout);
      assert.deepEqual(JSON.parse(fs.readFileSync(output, 'utf8')), { mode });
    }
  } finally {
    if (hadPrevious) fs.writeFileSync(output, previous, 'utf8');
    else fs.rmSync(output, { force: true });
  }
});
