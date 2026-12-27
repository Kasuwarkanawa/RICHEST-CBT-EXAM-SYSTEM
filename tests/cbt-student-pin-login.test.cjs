const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('CBT candidate login uses the same four-digit PIN credential as the Student Portal', () => {
  const app = read('src/App.tsx');
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const portal = read('src/StudentPortal.tsx');

  assert.ok(app.includes('4-digit Student PIN'));
  assert.ok(app.includes('pattern="[0-9]{4}"'));
  assert.ok(app.includes('maxLength={4}'));
  assert.ok(app.includes('replace(/\\D/g,"").slice(0,4)'));
  assert.ok(app.includes('password:candidatePassword'));
  assert.ok(!app.includes('password:candidatePassword||candidateReg.trim().toUpperCase()'));
  assert.ok(!app.includes('Password (Registration Number)'));

  assert.ok(edge.includes('verifyStudentPassword(candidate,password)'));
  assert.ok(edge.includes('route === "student/lookup"'));
  assert.ok(edge.includes('route === "student/attempt/start"'));
  assert.ok(portal.includes('public/student-account/pin-update'));
});

test('CBT PIN entry requires a non-empty PIN before candidate lookup and exam start', () => {
  const app = read('src/App.tsx');
  assert.ok(app.includes('disabled={!candidateReg.trim()||!candidatePassword.trim()}'));
  assert.ok(app.includes('password:candidatePassword'));
  assert.ok(app.includes('Sign in with your Registration Number and the 4-digit Student Portal PIN.'));
});
