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

test('admin password hash generator accepts a password through stdin', () => {
  const password = 'RICHEST-Setup-Test-Password-2026!';
  const generated = spawnSync(process.execPath, [path.join(repoRoot, 'server/create-admin-hash.cjs'), '--stdin'], {
    input: password,
    encoding: 'utf8'
  });
  assert.equal(generated.status, 0, generated.stderr);
  const parts = generated.stdout.trim().split(':');
  assert.equal(parts.length, 3);
  assert.equal(parts[0], 'scrypt');
  const expected = crypto.scryptSync(password, Buffer.from(parts[1], 'hex'), 64).toString('hex');
  assert.equal(parts[2], expected);
});

function makePasswordHash(password) {
  const salt = crypto.randomBytes(16);
  return 'scrypt:' + salt.toString('hex') + ':' + crypto.scryptSync(password, salt, 64).toString('hex');
}

async function waitForHealth(baseUrl, child) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('Local Server exited before becoming healthy.');
    try {
      const response = await fetch(baseUrl + '/api/health');
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Local Server did not become healthy within 10 seconds.');
}

function launchServer({ port, dataDir, passwordHash, allowFileOrigin = false }) {
  return spawn(process.execPath, [path.join(repoRoot, 'server/index.cjs')], {
    cwd: repoRoot,
    env: {
      ...process.env,
      RICHEST_HOST: '127.0.0.1',
      RICHEST_PORT: String(port),
      RICHEST_DATA_DIR: dataDir,
      RICHEST_ADMIN_EMAIL: 'wizardmaster979@gmail.com',
      RICHEST_ADMIN_PASSWORD_HASH: passwordHash,
      RICHEST_ALLOW_FILE_ORIGIN: allowFileOrigin ? '1' : ''
    },
    stdio: 'ignore'
  });
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([
    new Promise(resolve => child.once('exit', resolve)),
    new Promise(resolve => setTimeout(resolve, 3000))
  ]);
  if (child.exitCode === null) child.kill('SIGKILL');
}

test('Local Server supports secure admin access and recoverable, idempotent CBT attempts', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'richest-cbt-test-'));
  const port = await freePort();
  const baseUrl = 'http://127.0.0.1:' + port;
  const password = 'RICHEST-Test-Password-2026!';
  const passwordHash = makePasswordHash(password);
  let child;

  try {
    child = launchServer({ port, dataDir, passwordHash, allowFileOrigin: true });
    await waitForHealth(baseUrl, child);

    const health = await fetch(baseUrl + '/api/health').then(r => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.service, 'RICHEST CBT Local Storage');
    assert.equal(health.adminConfigured, true);

    const denied = await fetch(baseUrl + '/api/admin/data');
    assert.equal(denied.status, 401);

    const badLogin = await fetch(baseUrl + '/api/admin/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'wizardmaster979@gmail.com', password: 'incorrect-password' })
    });
    assert.equal(badLogin.status, 401);

    const login = await fetch(baseUrl + '/api/admin/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'wizardmaster979@gmail.com', password })
    });
    assert.equal(login.status, 200);
    const { token } = await login.json();
    assert.ok(token);

    const adminHeaders = { 'content-type': 'application/json', authorization: 'Bearer ' + token };
    const offlinePackage = {
      format: 'RICHEST_CBT_OFFLINE_DATA', version: 1, school: 'HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY, KANO',
      candidates: [{ regNo: 'RICHEST/TEST/OFFLINE', name: 'Offline Test Candidate', courseOfStudy: 'Community Health', level: 'ND I', session: '2026/2027', academicYear: '2026' }],
      exams: [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', title: 'Offline Test', course: 'ICT', kind: 'Examination', duration: 10, passMark: 50, questions: [{ text: '2 + 2?', options: ['3', '4'], answer: 1 }], assigned: ['RICHEST/TEST/OFFLINE'], status: 'Published' }]
    };
    const unauthorisedImport = await fetch(baseUrl + '/api/desktop/import', {
      method: 'POST', headers: { origin: 'null', 'content-type': 'application/json' }, body: JSON.stringify(offlinePackage)
    });
    assert.equal(unauthorisedImport.status, 401);
    const foreignSchoolImport = await fetch(baseUrl + '/api/desktop/import', {
      method: 'POST', headers: { ...adminHeaders, origin: 'null' },
      body: JSON.stringify({ ...offlinePackage, school: 'ANOTHER COLLEGE' })
    });
    assert.equal(foreignSchoolImport.status, 400);
    assert.match((await foreignSchoolImport.json()).error, /school identity mismatch/);
    const authorisedImport = await fetch(baseUrl + '/api/desktop/import', {
      method: 'POST', headers: { ...adminHeaders, origin: 'null' }, body: JSON.stringify(offlinePackage)
    });
    assert.equal(authorisedImport.status, 200);
    assert.deepEqual(await authorisedImport.json(), { ok: true, candidates: 1, exams: 1 });
    const candidateResponse = await fetch(baseUrl + '/api/admin/candidates', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ regNo: 'RICHEST/TEST/001', name: 'Test Candidate', department: 'CHEW', courseOfStudy: 'Community Health', level: 'ND I', session: '2026/2027', academicYear: '2026', photo: 'data:image/png;base64,AAAA' })
    });
    assert.equal(candidateResponse.status, 201, await candidateResponse.text());
    const initialStudentLookup = await fetch(baseUrl + '/api/candidate/lookup', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/TEST/001', password: '0000' })
    });
    assert.equal(initialStudentLookup.status, 200);
    assert.equal((await initialStudentLookup.json()).candidate.pinResetRequired, true);
    const studentPinChange = await fetch(baseUrl + '/api/candidate/pin/change', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/TEST/001', currentPin: '0000', newPin: '4826' })
    });
    assert.equal(studentPinChange.status, 200);
    assert.equal((await studentPinChange.json()).candidate.pinResetRequired, false);

    const disposableCandidate = await fetch(baseUrl + '/api/admin/candidates', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ regNo: 'RICHEST/TEST/DELETE', name: 'Disposable Candidate', department: 'ICT', level: '100' })
    });
    assert.equal(disposableCandidate.status, 201);
    const deletedCandidate = await fetch(baseUrl + '/api/admin/candidates/RICHEST%2FTEST%2FDELETE', {
      method: 'DELETE', headers: adminHeaders
    });
    assert.equal(deletedCandidate.status, 200);

    const disposableExam = await fetch(baseUrl + '/api/admin/exams', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ id: 'disposable-exam', title: 'Disposable', course: 'ICT', duration: 10, passMark: 50, questions: [], assigned: [], status: 'Draft' })
    });
    assert.equal(disposableExam.status, 201);
    const deletedExam = await fetch(baseUrl + '/api/admin/exams/disposable-exam', {
      method: 'DELETE', headers: adminHeaders
    });
    assert.equal(deletedExam.status, 200);

    const examResponse = await fetch(baseUrl + '/api/admin/exams', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({
        id: 'test-exam-001', title: 'Automated LAN Test', course: 'ICT',
        kind: 'Examination', duration: 10, passMark: 50,
        malpracticeGuards: ['tab_hidden'], malpracticeNotifications: true, autoSubmission: false, autoLogout: false,
        questions: [
          { text: 'Two plus two?', options: ['3', '4'], answer: 1 },
          { text: 'Capital of Nigeria?', options: ['Abuja', 'Kano'], answer: 0 }
        ],
        assigned: ['RICHEST/TEST/001'], status: 'Published'
      })
    });
    assert.equal(examResponse.status, 201);

    const manualResultResponse = await fetch(baseUrl + '/api/admin/results', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ regNo: 'RICHEST/TEST/001', examId: 'test-exam-001', score: 8, total: 10 })
    });
    assert.equal(manualResultResponse.status, 201);
    const manualResult = await manualResultResponse.json();
    assert.equal(manualResult.percentage, 80);
    assert.equal(manualResult.source, 'manual');

    const offlineImportResponse = await fetch(baseUrl + '/api/admin/results', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ id: 'offline-result-001', regNo: 'RICHEST/TEST/001', examId: 'test-exam-001', score: 7, total: 10, source: 'offline_import', date: '2026-11-30T10:00:00.000Z' })
    });
    assert.equal(offlineImportResponse.status, 201);
    const offlineResult = await offlineImportResponse.json();
    assert.equal(offlineResult.source, 'offline_import');
    assert.equal(offlineResult.date, '2026-11-30T10:00:00.000Z');

    const replayedOfflineImport = await fetch(baseUrl + '/api/admin/results', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ id: 'offline-result-001', regNo: 'RICHEST/TEST/001', examId: 'test-exam-001', score: 7, total: 10, source: 'offline_import', date: '2026-11-30T10:00:00.000Z' })
    });
    assert.equal(replayedOfflineImport.status, 200);
    assert.equal((await replayedOfflineImport.json()).alreadyImported, true);

    const conflictingOfflineImport = await fetch(baseUrl + '/api/admin/results', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ id: 'offline-result-001', regNo: 'RICHEST/TEST/001', examId: 'test-exam-001', score: 9, total: 10, source: 'offline_import', date: '2026-11-30T10:00:00.000Z' })
    });
    assert.equal(conflictingOfflineImport.status, 409);
    assert.match((await conflictingOfflineImport.json()).error, /different data/);

    const protectedCandidateDelete = await fetch(baseUrl + '/api/admin/candidates/RICHEST%2FTEST%2F001', {
      method: 'DELETE', headers: adminHeaders
    });
    assert.equal(protectedCandidateDelete.status, 409);
    const protectedExamDelete = await fetch(baseUrl + '/api/admin/exams/test-exam-001', {
      method: 'DELETE', headers: adminHeaders
    });
    assert.equal(protectedExamDelete.status, 409);

    const invalidManualResult = await fetch(baseUrl + '/api/admin/results', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ regNo: 'RICHEST/TEST/001', examId: 'test-exam-001', score: 11, total: 10 })
    });
    assert.equal(invalidManualResult.status, 400);

    const wrongPasswordLookup = await fetch(baseUrl + '/api/candidate/lookup', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/TEST/001', password: 'WRONG-PASSWORD' })
    });
    assert.equal(wrongPasswordLookup.status, 401);

    const lookup = await fetch(baseUrl + '/api/candidate/lookup?registrationNumber=RICHEST%2FTEST%2F001&password=RICHEST%2FTEST%2F001&session=2026%2F2027&academicYear=2026&level=ND%20I&courseOfStudy=Community%20Health');
    assert.equal(lookup.status, 200);
    const lookupData = await lookup.json();
    assert.equal(lookupData.exams.length, 1);
    assert.equal(lookupData.exams[0].autoSubmission, false);
    assert.equal(lookupData.exams[0].autoLogout, false);
    assert.deepEqual(lookupData.exams[0].malpracticeGuards, ['tab_hidden']);
    assert.equal(lookupData.candidate.courseOfStudy, 'Community Health');
    assert.equal(lookupData.candidate.session, '2026/2027');
    assert.equal(lookupData.candidate.academicYear, '2026');
    assert.equal(lookupData.candidate.photo, 'data:image/png;base64,AAAA');

    const start = await fetch(baseUrl + '/api/candidate/attempt/start', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/TEST/001', password: '4826', session: '2026/2027', academicYear: '2026', level: 'ND I', courseOfStudy: 'Community Health', examId: 'test-exam-001' })
    });
    assert.equal(start.status, 201);
    const started = await start.json();

    const pauseAttempt = await fetch(baseUrl + '/api/admin/attempts/' + started.attemptId + '/control', {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ action: 'pause' })
    });
    assert.equal(pauseAttempt.status, 200);
    assert.equal((await pauseAttempt.json()).status, 'paused');
    const pausedAnswer = await fetch(baseUrl + '/api/candidate/attempt/' + started.attemptId + '/answer', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/TEST/001', questionIndex: 0, optionIndex: 1 })
    });
    assert.equal(pausedAnswer.status, 423);
    const resumeAttempt = await fetch(baseUrl + '/api/admin/attempts/' + started.attemptId + '/control', {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ action: 'resume' })
    });
    assert.equal(resumeAttempt.status, 200);
    assert.equal((await resumeAttempt.json()).status, 'active');

    const suspendAttempt = await fetch(baseUrl + '/api/admin/attempts/' + started.attemptId + '/control', {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ action: 'suspend' })
    });
    assert.equal(suspendAttempt.status, 200);
    const suspendedState = await suspendAttempt.json();
    assert.equal(suspendedState.status, 'suspended');
    await new Promise(resolve => setTimeout(resolve, 40));
    const resumeSuspendedAttempt = await fetch(baseUrl + '/api/admin/attempts/' + started.attemptId + '/control', {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ action: 'resume' })
    });
    assert.equal(resumeSuspendedAttempt.status, 200);
    const resumedSuspendedState = await resumeSuspendedAttempt.json();
    assert.equal(resumedSuspendedState.status, 'active');
    assert.ok(Date.parse(resumedSuspendedState.endsAt) > Date.parse(suspendedState.endsAt),
      'The exam deadline must extend by the time spent suspended.');

    const suspiciousActivity = await fetch(baseUrl + '/api/candidate/attempt/' + started.attemptId + '/heartbeat', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/TEST/001', activity: 'tab_hidden' })
    });
    assert.equal(suspiciousActivity.status, 200);
    assert.equal((await suspiciousActivity.json()).activeAlerts.length, 1);
    const pasteSignal = await fetch(baseUrl + '/api/candidate/attempt/' + started.attemptId + '/heartbeat', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/TEST/001', activity: 'paste_attempt' })
    });
    assert.equal((await pasteSignal.json()).activeAlerts.length, 1);
    const liveMonitor = await fetch(baseUrl + '/api/admin/monitor', { headers: adminHeaders });
    assert.equal(liveMonitor.status, 200);
    const liveData = await liveMonitor.json();
    assert.equal(liveData.students.length, 1);
    assert.equal(liveData.alerts.length, 1);
    const dismissAlert = await fetch(baseUrl + '/api/admin/alerts/' + liveData.alerts[0].id + '/dismiss', {
      method: 'POST', headers: adminHeaders
    });
    assert.equal(dismissAlert.status, 200);
    const afterDismissHeartbeat = await fetch(baseUrl + '/api/candidate/attempt/' + started.attemptId + '/heartbeat', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/TEST/001' })
    });
    assert.equal((await afterDismissHeartbeat.json()).activeAlerts.length, 0);

    const duplicateActiveStart = await fetch(baseUrl + '/api/candidate/attempt/start', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/TEST/001', password: '4826', session: '2026/2027', academicYear: '2026', level: 'ND I', courseOfStudy: 'Community Health', examId: 'test-exam-001' })
    });
    assert.equal(duplicateActiveStart.status, 409);

    const wrongCandidateAnswer = await fetch(baseUrl + '/api/candidate/attempt/' + started.attemptId + '/answer', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/OTHER/999', questionIndex: 0, optionIndex: 1 })
    });
    assert.equal(wrongCandidateAnswer.status, 403);

    const saveAnswer = await fetch(baseUrl + '/api/candidate/attempt/' + started.attemptId + '/answer', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/TEST/001', questionIndex: 0, optionIndex: 1 })
    });
    assert.equal(saveAnswer.status, 200);

    const saveSecondAnswer = await fetch(baseUrl + '/api/candidate/attempt/' + started.attemptId + '/answer', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/TEST/001', questionIndex: 1, optionIndex: 0 })
    });
    assert.equal(saveSecondAnswer.status, 200);

    // Editing the published exam must not change the active candidate's question or answer-key snapshot.
    const editDuringAttempt = await fetch(baseUrl + '/api/admin/exams', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({
        id: 'test-exam-001', title: 'Edited While Candidate Is Testing', course: 'ICT',
        kind: 'Examination', duration: 10, passMark: 50,
        questions: [
          { text: 'Changed question one?', options: ['3', '4'], answer: 0 },
          { text: 'Changed question two?', options: ['Abuja', 'Kano'], answer: 1 }
        ],
        assigned: ['RICHEST/TEST/001'], status: 'Published'
      })
    });
    assert.equal(editDuringAttempt.status, 201);

    const saveGrades = await fetch(baseUrl + '/api/admin/settings/grades', {
      method: 'PUT', headers: adminHeaders,
      body: JSON.stringify({ gradeBands: [{ grade: 'A', minimum: 80 }, { grade: 'B', minimum: 70 }, { grade: 'C', minimum: 60 }] })
    });
    assert.equal(saveGrades.status, 200);
    assert.equal((await saveGrades.json()).gradeBands.length, 3);
    const invalidGrades = await fetch(baseUrl + '/api/admin/settings/grades', {
      method: 'PUT', headers: adminHeaders,
      body: JSON.stringify({ gradeBands: [{ grade: 'A', minimum: 80 }, { grade: 'B', minimum: 80 }] })
    });
    assert.equal(invalidGrades.status, 400);

    await stopServer(child);
    child = null;

    child = launchServer({ port, dataDir, passwordHash });
    await waitForHealth(baseUrl, child);

    const recoveredResponse = await fetch(baseUrl + '/api/candidate/attempt/' + started.attemptId);
    assert.equal(recoveredResponse.status, 200);
    const recovered = await recoveredResponse.json();
    assert.equal(recovered.submitted, false);
    assert.ok(Date.parse(recovered.endsAt) >= Date.parse(started.endsAt));
    assert.equal(recovered.answers[0], 1);
    assert.equal(recovered.exam.questions.length, 2);
    assert.equal(recovered.exam.questions[0].text, 'Two plus two?');

    const submit = await fetch(baseUrl + '/api/candidate/attempt/' + started.attemptId + '/submit', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      // Deliberately forged answers must be ignored; the server should score its saved answers.
      body: JSON.stringify({ registrationNumber: 'RICHEST/TEST/001', answers: [0, 1] })
    });
    assert.equal(submit.status, 201);
    const firstResult = (await submit.json()).result;
    assert.equal(firstResult.score, 2);
    assert.equal(firstResult.total, 2);

    const duplicateSubmit = await fetch(baseUrl + '/api/candidate/attempt/' + started.attemptId + '/submit', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/TEST/001', answers: [0, 1] })
    });
    assert.equal(duplicateSubmit.status, 200);
    const duplicateBody = await duplicateSubmit.json();
    assert.equal(duplicateBody.alreadySubmitted, true);
    assert.equal(duplicateBody.result.id, firstResult.id);

    // Admin sessions are intentionally memory-only and must be re-established after a server restart.
    const relogin = await fetch(baseUrl + '/api/admin/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'wizardmaster979@gmail.com', password })
    });
    assert.equal(relogin.status, 200);
    const { token: restoredAdminToken } = await relogin.json();

    const data = await fetch(baseUrl + '/api/admin/data', { headers: { authorization: 'Bearer ' + restoredAdminToken } });
    assert.equal(data.status, 200);
    const adminData = await data.json();
    assert.equal(adminData.results.length, 3);
    assert.deepEqual(adminData.gradeBands, [{ grade: 'A', minimum: 80 }, { grade: 'B', minimum: 70 }, { grade: 'C', minimum: 60 }]);
    assert.ok(adminData.audit.some(event => event.action === 'grade_scale_updated'));
    assert.ok(adminData.audit.some(event => event.action === 'candidate_attempt_submitted'));

    // Plain server/browser sessions must not receive local database backups.
    // Only the offline desktop origin can export a password-protected encrypted backup.
    const blockedBrowserBackup = await fetch(baseUrl + '/api/admin/backup', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + restoredAdminToken, 'content-type': 'application/json' },
      body: JSON.stringify({ backupPassword: 'RICHEST-USB-Backup-2026!' })
    });
    assert.equal(blockedBrowserBackup.status, 403);

    const logout = await fetch(baseUrl + '/api/admin/logout', {
      method: 'POST', headers: { authorization: 'Bearer ' + restoredAdminToken }
    });
    assert.equal(logout.status, 200);
    const afterLogout = await fetch(baseUrl + '/api/admin/data', { headers: { authorization: 'Bearer ' + restoredAdminToken } });
    assert.equal(afterLogout.status, 401);
  } finally {
    await stopServer(child);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});


test('Local Server health check identifies missing admin configuration without exposing secrets', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'richest-cbt-unconfigured-'));
  const port = await freePort();
  const baseUrl = 'http://127.0.0.1:' + port;
  let child;
  try {
    child = launchServer({ port, dataDir, passwordHash: '' });
    await waitForHealth(baseUrl, child);
    const health = await fetch(baseUrl + '/api/health').then(response => response.json());
    assert.equal(health.ok, true);
    assert.equal(health.adminConfigured, false);
    assert.equal(Object.hasOwn(health, 'passwordHash'), false);
    const login = await fetch(baseUrl + '/api/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'wizardmaster979@gmail.com', password: 'any-private-test-value' })
    });
    assert.equal(login.status, 503);
    assert.match((await login.json()).error, /password hash is not configured/i);
  } finally {
    await stopServer(child);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});


test('Local Server temporarily locks admin login after repeated failures from one client', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'richest-cbt-login-lock-'));
  const port = await freePort();
  const baseUrl = 'http://127.0.0.1:' + port;
  const passwordHash = makePasswordHash('RICHEST-Lock-Test-Password-2026!');
  let child;
  try {
    child = launchServer({ port, dataDir, passwordHash });
    await waitForHealth(baseUrl, child);
    for (let i = 0; i < 5; i += 1) {
      const response = await fetch(baseUrl + '/api/admin/login', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'wrong@example.com', password: 'incorrect-password' })
      });
      assert.equal(response.status, i === 4 ? 429 : 401);
    }
    const blocked = await fetch(baseUrl + '/api/admin/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'wizardmaster979@gmail.com', password: 'RICHEST-Lock-Test-Password-2026!' })
    });
    assert.equal(blocked.status, 429);
    const details = await blocked.json();
    assert.equal(details.retryAfterSeconds, 900);
  } finally {
    await stopServer(child);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
