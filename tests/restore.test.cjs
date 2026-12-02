'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const script = path.resolve(__dirname, '../server/restore-backup.cjs');
const school = 'HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY KANO (RICHEST)';

function fixture() {
  return {
    format: 'RICHEST_LOCAL_SERVER_BACKUP',
    version: 1,
    school,
    exportedAt: new Date().toISOString(),
    database: {
      school,
      candidates: [{ regNo: 'TEST/001', name: 'Sample Candidate' }],
      exams: [{ id: 'exam-1', title: 'Sample Test', questions: [], assigned: [] }],
      results: [{ id: 'result-1', regNo: 'TEST/001' }],
      audit: [],
      attempts: [{ id: 'attempt-1', examId: 'exam-1', regNo: 'TEST/001', endsAt: Date.now() + 60000, submitted: false, answers: [] }]
    }
  };
}

function runRestore(args, env) {
  return spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env }
  });
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(error => error ? reject(error) : resolve(port));
    });
  });
}

test('backup restore validates first, preserves a safety copy, and restores the database', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'richest-restore-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, 'data');
  const backupPath = path.join(root, 'backup.json');
  fs.mkdirSync(dataDir);
  fs.writeFileSync(path.join(dataDir, 'database.json'), JSON.stringify({ school, candidates: [{ regNo: 'OLD', name: 'Old Record' }] }));
  fs.writeFileSync(backupPath, JSON.stringify(fixture()));
  const env = { RICHEST_DATA_DIR: dataDir, RICHEST_PORT: '0' };

  const check = runRestore(['--check', backupPath], env);
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /Check-only mode/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'database.json'), 'utf8')).candidates[0].regNo, 'OLD');

  const restore = runRestore([backupPath], env);
  assert.equal(restore.status, 0, restore.stderr);
  const restored = JSON.parse(fs.readFileSync(path.join(dataDir, 'database.json'), 'utf8'));
  assert.equal(restored.candidates[0].regNo, 'TEST/001');
  assert.equal(restored.attempts[0].id, 'attempt-1');
  assert.equal(fs.readdirSync(dataDir).some(name => name.includes('.pre-restore-') && name.endsWith('.bak')), true);
});

test('invalid backup is rejected without modifying the existing database', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'richest-invalid-restore-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, 'data');
  const backupPath = path.join(root, 'bad.json');
  fs.mkdirSync(dataDir);
  const original = JSON.stringify({ school, candidates: [], exams: [], results: [], audit: [], attempts: [] });
  fs.writeFileSync(path.join(dataDir, 'database.json'), original);
  fs.writeFileSync(backupPath, JSON.stringify({ ...fixture(), school: 'Wrong School' }));

  const result = runRestore([backupPath], { RICHEST_DATA_DIR: dataDir, RICHEST_PORT: '0' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /school identity/);
  assert.equal(fs.readFileSync(path.join(dataDir, 'database.json'), 'utf8'), original);
});

test('restore refuses to run while the configured Local Server port is occupied', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'richest-busy-restore-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const backupPath = path.join(root, 'backup.json');
  const dataDir = path.join(root, 'data');
  fs.writeFileSync(backupPath, JSON.stringify(fixture()));
  const port = await freePort();
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(port, '127.0.0.1', resolve));
  try {
    const result = runRestore([backupPath], { RICHEST_DATA_DIR: dataDir, RICHEST_PORT: String(port) });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Stop the RICHEST Local Server/);
    assert.equal(fs.existsSync(path.join(dataDir, 'database.json')), false);
  } finally {
    await new Promise(resolve => listener.close(resolve));
  }
});
