'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const repoRoot = path.resolve(__dirname, '..');
const password = 'RICHEST-Encrypted-Storage-Test-2026!';
const adminEmail = 'wizardmaster979@gmail.com';

async function freePort() {
  return await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(error => error ? reject(error) : resolve(port));
    });
  });
}

function passwordHash(value) {
  const salt = crypto.randomBytes(16);
  return 'scrypt:' + salt.toString('hex') + ':' + crypto.scryptSync(value, salt, 64).toString('hex');
}

function launch(port, dataDir, key) {
  return spawn(process.execPath, [path.join(repoRoot, 'server/index.cjs')], {
    cwd: repoRoot,
    env: {
      ...process.env,
      RICHEST_HOST: '127.0.0.1',
      RICHEST_PORT: String(port),
      RICHEST_DATA_DIR: dataDir,
      RICHEST_ADMIN_EMAIL: adminEmail,
      RICHEST_ADMIN_PASSWORD_HASH: passwordHash(password),
      RICHEST_DB_ENCRYPTION_KEY: key,
      RICHEST_REQUIRE_ENCRYPTION: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

async function waitForHealth(baseUrl, child) {
  let serviceOutput = '';
  child.stdout.on('data', chunk => { serviceOutput += chunk.toString(); });
  child.stderr.on('data', chunk => { serviceOutput += chunk.toString(); });
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('Encrypted local server exited before becoming healthy (code ' + child.exitCode + ', signal ' + child.signalCode + '). ' + serviceOutput);
    try {
      const response = await fetch(baseUrl + '/api/health');
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  throw new Error('Encrypted local server did not become healthy.');
}

async function login(baseUrl) {
  const response = await fetch(baseUrl + '/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password })
  });
  assert.equal(response.status, 200);
  return (await response.json()).token;
}

async function stop(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([
    new Promise(resolve => child.once('exit', resolve)),
    new Promise(resolve => setTimeout(resolve, 2500))
  ]);
  if (child.exitCode === null) child.kill('SIGKILL');
}

test('Windows-mode local database is encrypted, survives restart and rejects a wrong key', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'richest-cbt-encrypted-'));
  const port = await freePort();
  const baseUrl = 'http://127.0.0.1:' + port;
  const key = crypto.randomBytes(32).toString('base64');
  let child;
  try {
    child = launch(port, dataDir, key);
    await waitForHealth(baseUrl, child);
    const token = await login(baseUrl);
    const response = await fetch(baseUrl + '/api/admin/candidates', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({
        regNo: 'RIGCHEST/ENCRYPTED/001', name: 'Private Encryption Test Candidate',
        department: 'CHEW', courseOfStudy: 'Community Health', level: '100L',
        session: '2025/2026', academicYear: '2025/2026'
      })
    });
    assert.equal(response.status, 201, await response.text());

    const databaseFile = path.join(dataDir, 'database.json');
    const encryptedText = fs.readFileSync(databaseFile, 'utf8');
    const envelope = JSON.parse(encryptedText);
    assert.equal(envelope.format, 'RICHEST_CBT_AES_256_GCM');
    assert.equal(envelope.version, 1);
    assert.ok(envelope.iv && envelope.tag && envelope.ciphertext);
    assert.equal(encryptedText.includes('Private Encryption Test Candidate'), false);
    assert.equal(encryptedText.includes('RIGCHEST/ENCRYPTED/001'), false);

    await stop(child);
    child = null;

    const secondPort = await freePort();
    const secondBase = 'http://127.0.0.1:' + secondPort;
    child = launch(secondPort, dataDir, key);
    await waitForHealth(secondBase, child);
    const secondToken = await login(secondBase);
    const records = await fetch(secondBase + '/api/admin/data', {
      headers: { authorization: 'Bearer ' + secondToken }, cache: 'no-store'
    }).then(r => r.json());
    assert.ok(records.candidates.some(candidate => candidate.regNo === 'RIGCHEST/ENCRYPTED/001'));
    await stop(child);
    child = null;

    const wrongPort = await freePort();
    child = launch(wrongPort, dataDir, crypto.randomBytes(32).toString('base64'));
    await Promise.race([
      new Promise(resolve => child.once('exit', resolve)),
      new Promise(resolve => setTimeout(resolve, 3000))
    ]);
    assert.notEqual(child.exitCode, null, 'A wrong encryption key must stop the local service rather than opening empty records.');
  } finally {
    await stop(child);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('legacy plaintext local database is encrypted during the first protected startup', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'richest-cbt-legacy-db-'));
  const port = await freePort();
  const baseUrl = 'http://127.0.0.1:' + port;
  const key = crypto.randomBytes(32).toString('base64');
  let child;
  try {
    fs.writeFileSync(path.join(dataDir, 'database.json'), JSON.stringify({
      school: 'RICHEST', candidates: [{ regNo: 'LEGACY/001', name: 'Legacy Student' }],
      exams: [], results: [], audit: [], attempts: []
    }));
    child = launch(port, dataDir, key);
    await waitForHealth(baseUrl, child);
    const encrypted = JSON.parse(fs.readFileSync(path.join(dataDir, 'database.json'), 'utf8'));
    assert.equal(encrypted.format, 'RICHEST_CBT_AES_256_GCM');
    assert.equal(JSON.stringify(encrypted).includes('Legacy Student'), false);
  } finally {
    await stop(child);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Electron main-process source passes Node syntax validation', () => {
  const result = spawnSync(process.execPath, ['--check', path.join(repoRoot, 'electron/main.cjs')], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout || 'Electron main process syntax check failed.');
});
