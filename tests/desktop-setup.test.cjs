'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const repoRoot = path.resolve(__dirname, '..');

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

test('desktop first-run setup creates a persistent admin credential without a LAN setup script', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'richest-desktop-'));
  const dataDir = path.join(root, 'data');
  const configFile = path.join(root, 'admin-config.json');
  const port = await freePort();
  const base = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, [path.join(repoRoot, 'server/index.cjs')], {
    cwd: repoRoot,
    env: {
      ...process.env,
      RICHEST_HOST: '127.0.0.1',
      RICHEST_PORT: String(port),
      RICHEST_DATA_DIR: dataDir,
      RICHEST_ADMIN_CONFIG_FILE: configFile,
      RICHEST_ADMIN_EMAIL: 'wizardmaster979@gmail.com',
      RICHEST_ADMIN_PASSWORD_HASH: '',
      RICHEST_ALLOW_FILE_ORIGIN: '1'
    },
    stdio: 'ignore'
  });

  try {
    const deadline = Date.now() + 10000;
    let health;
    while (Date.now() < deadline) {
      try {
        const response = await fetch(base + '/api/health');
        if (response.ok) { health = await response.json(); break; }
      } catch {}
      if (child.exitCode !== null) throw new Error('Desktop service exited before health check.');
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(health?.adminConfigured, false);

    const weak = await fetch(base + '/api/admin/setup', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'null' },
      body: JSON.stringify({ email: 'wizardmaster979@gmail.com', password: 'short' })
    });
    assert.equal(weak.status, 400);

    const password = 'RICHEST-Private-Admin-2026!';
    const setup = await fetch(base + '/api/admin/setup', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'null' },
      body: JSON.stringify({ email: 'wizardmaster979@gmail.com', password })
    });
    assert.equal(setup.status, 201);
    assert.equal(fs.existsSync(configFile), true);
    const saved = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    assert.equal(saved.adminEmail, 'wizardmaster979@gmail.com');
    assert.match(saved.passwordHash, /^scrypt:/);

    const duplicate = await fetch(base + '/api/admin/setup', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'null' },
      body: JSON.stringify({ email: 'other@example.edu', password })
    });
    assert.equal(duplicate.status, 409);

    const login = await fetch(base + '/api/admin/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'wizardmaster979@gmail.com', password })
    });
    assert.equal(login.status, 200);
    const localSession = await login.json();
    assert.ok(localSession.token);

    const blockedExport = await fetch(base + '/api/desktop/export-results', {
      headers: { origin: 'null' }
    });
    assert.equal(blockedExport.status, 401);

    const authorisedExport = await fetch(base + '/api/desktop/export-results', {
      headers: { origin: 'null', authorization: 'Bearer ' + localSession.token }
    });
    assert.equal(authorisedExport.status, 200);
    const transfer = await authorisedExport.json();
    assert.equal(transfer.format, 'RICHEST_CBT_RESULT_TRANSFER');
    assert.deepEqual(transfer.results, []);
  } finally {
    child.kill('SIGTERM');
    await Promise.race([
      new Promise(resolve => child.once('exit', resolve)),
      new Promise(resolve => setTimeout(resolve, 2000))
    ]);
    if (child.exitCode === null) child.kill('SIGKILL');
    fs.rmSync(root, { recursive: true, force: true });
  }
});
