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
  assert.ok(edge.includes('Enter your 4-digit Student Portal PIN.'));
  assert.ok(edge.includes('Registration Number and 4-digit Student Portal PIN do not match an active student account.'));
  assert.ok(!edge.includes('Enter your registration number in the password field.'));
  assert.ok(portal.includes('public/student-account/pin-update'));
  assert.ok(portal.includes('Student Portal PIN (4 digits)'));
  assert.ok(portal.includes('Enter your created 4-digit PIN'));
  assert.ok(portal.includes('same 4-digit PIN you created for your Student Portal'));
  assert.ok(portal.includes('useScratchCard?8:4'));
  assert.ok(app.includes('password:candidatePassword'));
  assert.ok(edge.includes('verifyStudentPassword(candidate,password)'));
});

test('CBT PIN entry requires a non-empty PIN before candidate lookup and exam start', () => {
  const app = read('src/App.tsx');
  assert.ok(app.includes('disabled={!candidateReg.trim()||!candidatePassword.trim()}'));
  assert.ok(app.includes('password:candidatePassword'));
  assert.ok(app.includes('Sign in with your Registration Number and the 4-digit Student Portal PIN.'));
});

test('all active students use default PIN 0000 once and must change it before portal or CBT access', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const portal = read('src/StudentPortal.tsx');
  const migration = read('supabase/migrations/20261229000000_student_default_pin_0000_force_change.sql');

  assert.ok(migration.includes('where is_active = true'));
  assert.ok(migration.includes('pin_reset_required = true'));
  assert.ok(edge.includes('if(student.pin_reset_required){'));
  assert.ok(edge.includes('if(pin!=="0000")'));
  assert.ok(edge.includes('Your default PIN is 0000. Create a new private 4-digit PIN'));
  assert.ok(edge.includes('if(temporaryPin!=="0000")'));
  assert.ok(edge.includes('newPin==="0000"'));
  assert.ok(edge.includes('candidate.pin_reset_required)return out({error:"First sign in to the Student Portal with default PIN 0000'));
  assert.ok(portal.includes('default student PIN 0000'));
  assert.ok(portal.includes("newPin==='0000'"));
});
