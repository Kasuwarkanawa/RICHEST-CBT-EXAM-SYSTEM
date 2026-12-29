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
  assert.ok(portal.includes('8-digit parent/guardian result scratch-card PIN'));
  assert.ok(portal.includes('maxLength={useScratchCard?8:4}'));
  assert.ok(portal.includes('Use parent/guardian scratch card instead'));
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

test('Student Portal exposes only the signed-in candidate CBT attempt results separately from academic results', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const portal = read('src/StudentPortal.tsx');
  assert.ok(edge.includes('db.from("cbt_results").select("id,score,total,percentage,source,submitted_at,cbt_exams(title,course,kind)")'));
  assert.ok(edge.includes('.eq("candidate_id",student.id).order("submitted_at",{ascending:false}).limit(100)'));
  assert.ok(edge.includes('accessType==="student_pin"'));
  assert.ok(edge.includes('scores:cbtResults'));
  assert.ok(portal.includes('My CBT Examination Results'));
  assert.ok(portal.includes('separate from your official published academic results'));
  assert.ok(portal.includes('data.scores.map'));
  assert.ok(portal.includes("data.accessType!=='scratch_card'"));
});

test('Student Portal response preserves CBT attempt results instead of overwriting scores with an empty array', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const start = edge.indexOf('const cbtResultsResult=accessType==="student_pin"');
  const end = edge.indexOf('if(req.method==="GET"&&route==="student/admission-letter")', start);
  assert.ok(start >= 0 && end > start, 'student portal response block exists');
  const response = edge.slice(start, end);
  assert.match(response, /scores:cbtResults/);
  assert.doesNotMatch(response, /scores:\[\]/);
  assert.equal((response.match(/scores:/g) || []).length, 1, 'response must define scores exactly once');
});


test('Student dashboard restores a tab-scoped session after mobile background tab reload without storing the PIN', () => {
  const portal = read('src/StudentPortal.tsx');
  assert.ok(portal.includes("const STUDENT_SESSION_KEY='richest-student-dashboard-session'"));
  assert.ok(portal.includes('const STUDENT_SESSION_TTL=8*60*60*1000'));
  assert.ok(portal.includes('useState<StudentData|null>(()=>readStudentDashboardSession())'));
  assert.ok(portal.includes("saved.accessType!=='student_pin'"));
  assert.ok(portal.includes('sessionStorage.setItem(STUDENT_SESSION_KEY'));
  assert.ok(portal.includes('sessionStorage.removeItem(STUDENT_SESSION_KEY)'));
  assert.ok(portal.includes('const logout=()=>{try{sessionStorage.removeItem(STUDENT_SESSION_KEY);}catch{}'));
  assert.ok(portal.includes('student:data.student,savedAt:Date.now(),data}'));
  assert.ok(!portal.includes('pin:data.student'));
  assert.ok(!portal.includes('password:data.student'));
});


test('Student dashboard shows the official programme when no subjects are enrolled and exposes secure Edit Profile', () => {
  const portal = read('src/StudentPortal.tsx');
  const edge = read('supabase/functions/richest-cbt/index.ts');
  assert.ok(portal.includes('OFFICIAL PROGRAMME'));
  assert.ok(portal.includes('COURSE OF STUDY ON COLLEGE RECORD'));
  assert.ok(portal.includes('No approved subjects linked yet'));
  assert.ok(portal.includes('Edit Profile'));
  assert.ok(portal.includes('Save Profile Changes'));
  assert.ok(portal.includes('/student/portal-profile-update'));
  assert.ok(edge.includes('route==="student/portal-profile-update"'));
  assert.ok(edge.includes('verifyStudentPassword(student,pin)'));
  assert.ok(edge.includes('phone_number:phone||null,email:email||null'));
  assert.ok(edge.includes('student_portal_contact_profile_updated'));
  assert.ok(edge.includes('Registration Number or PIN is incorrect.'));
  const routeStart = edge.indexOf('route===\"student/portal-profile-update\"');
  const routeEnd = edge.indexOf('route===\"student/portal-login\"', routeStart);
  const profileRoute = edge.slice(routeStart, routeEnd);
  assert.ok(!profileRoute.includes('full_name:'));
});
