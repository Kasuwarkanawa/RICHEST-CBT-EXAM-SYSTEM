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


test('Parent scratch-card results are restricted to the card session and level', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  assert.ok(edge.includes('subjectResultsQuery.eq("academic_session",matchedScratchCard.academic_session).eq("level",matchedScratchCard.level)'));
  assert.ok(edge.includes('overallResultsQuery.eq("academic_session",matchedScratchCard.academic_session).eq("level",matchedScratchCard.level)'));
  assert.ok(edge.includes('enrolledSubjects:accessType==="student_pin"?enrolledSubjects:[]'));
});

test('Finance invoice issuance validates student session, programme and schedule effective dates', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  assert.ok(edge.includes('select("id,reg_no,full_name,level,course_of_study,session")'));
  assert.ok(edge.includes('schedule.academic_sessions?.code!==student.session'));
  assert.ok(edge.includes('if(schedule.effective_from&&today<schedule.effective_from)'));
  assert.ok(edge.includes('if(schedule.effective_to&&today>schedule.effective_to)'));
  assert.ok(edge.includes('course.code!==programme.code&&course.name!==programme.name'));
});
