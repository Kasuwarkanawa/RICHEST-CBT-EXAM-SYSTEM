const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Student portal returns published academic results only', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const portal = read('src/StudentPortal.tsx');
  assert.ok(edge.includes('.eq("status","Published")'));
  assert.ok(edge.includes('ca1_score,ca1_max,ca2_score,ca2_max'));
  assert.ok(portal.includes('Published Academic Results / Statement of Results'));
  assert.ok(!portal.includes('Assessment Records'));
});

test('Parent scratch-card access is student-specific and atomically limited', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const consumeSql = read('supabase/migrations/20261223020000_secure_result_checker_pin_consumption.sql');
  const studentScopeSql = read('supabase/migrations/20261223021000_student_specific_result_checker_pins.sql');
  const portal = read('src/StudentPortal.tsx');
  assert.ok(edge.includes('pin_last4'));
  assert.ok(edge.includes('student_id:student.id'));
  assert.ok(edge.includes('candidatePin.student_id!==student.id'));
  assert.ok(edge.includes('candidatePin.course_id!==course.id'));
  assert.ok(edge.includes('candidatePin.academic_session!==student.session'));
  assert.ok(edge.includes('consume_result_checker_pin'));
  assert.ok(consumeSql.includes('use_count = use_count + 1'));
  assert.ok(consumeSql.includes('grant execute on function public.consume_result_checker_pin(uuid) to service_role'));
  assert.ok(studentScopeSql.includes('student_id uuid references public.cbt_candidates'));
  assert.ok(studentScopeSql.includes('alter column student_id set not null'));
  assert.ok(portal.includes('8-digit parent/guardian scratch-card PIN'));
  assert.ok(portal.includes('maxLength={requiresPinSetup?4:8}'));
});


test('Student Portal PIN routes enforce hashed-IP rate limiting and atomic account lockout', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const migration = read('supabase/migrations/20261227100000_student_portal_login_rate_limits.sql');
  assert.ok(edge.includes('async function enforceStudentPortalIpLimit(req: Request)'));
  assert.ok(edge.includes('crypto.subtle.digest("SHA-256"'));
  assert.ok(edge.includes('db.rpc("record_student_portal_ip_attempt"'));
  assert.ok(edge.includes('db.rpc("record_student_portal_pin_failure"'));
  assert.ok(edge.includes('db.rpc("reset_student_portal_pin_failures"'));
  for (const route of ['student/portal-login', 'student/portal-set-pin']) {
    const start = edge.indexOf('route==="' + route + '"');
    assert.notEqual(start, -1, route + ' route must exist');
    assert.ok(edge.slice(start, start + 500).includes('enforceStudentPortalIpLimit(req)'), route + ' must enforce IP rate limit');
  }
  assert.ok(migration.includes('attempt_count + 1 > 120'));
  assert.ok(migration.includes("interval '15 minutes'"));
  assert.ok(migration.includes('pin_failed_attempts + 1 >= 5'));
  assert.ok(migration.toLowerCase().includes('revoke all on table public.student_portal_ip_rate_limits from public, anon, authenticated'));
  assert.ok(migration.toLowerCase().includes('grant execute on function public.record_student_portal_ip_attempt(text) to service_role'));
});

test('PIN update lockout and incorrect-current-PIN responses do not reveal lockout state', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const publicFailure = 'Current PIN is incorrect. Existing account was not changed.';
  assert.ok(edge.includes('student.pin_locked_until&&new Date(student.pin_locked_until).getTime()>Date.now())return out({error:"' + publicFailure + '"},401)'));
  assert.ok(edge.includes('return out({error:"' + publicFailure + '"},401);'));
  assert.ok(edge.includes('await recordStudentPinFailure(student.id)'));
});


test('Online CBT candidate login uses the Student PIN and enforces rate limits and account lockout', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const app = read('src/App.tsx');
  const lookupStart = edge.indexOf('route === "student/lookup"');
  const attemptStart = edge.indexOf('route === "student/attempt/start"');
  assert.notEqual(lookupStart, -1);
  assert.notEqual(attemptStart, -1);
  for (const start of [lookupStart, attemptStart]) {
    const route = edge.slice(start, start + 2400);
    assert.ok(route.includes('enforceStudentPortalIpLimit(req)'));
    assert.ok(route.includes('recordStudentPinFailure(candidate.id)'));
    assert.ok(route.includes('resetStudentPinFailures(candidate.id)'));
    assert.ok(route.includes('pin_locked_until'));
    assert.ok(route.includes('verifyStudentPassword(candidate,password)'));
  }
  assert.ok(app.includes('Student PIN (4 digits)'));
  assert.ok(app.includes('password:candidatePassword'));
  assert.ok(app.includes('maxLength={4}'));
  assert.ok(!app.includes('password:candidatePassword||candidateReg.trim().toUpperCase()'));
});
