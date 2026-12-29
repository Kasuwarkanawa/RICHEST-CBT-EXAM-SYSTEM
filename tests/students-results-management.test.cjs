const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Results Management schema reuses RICHEST records and protects private allocation/PIN tables', () => {
  const sql = read('supabase/migrations/20261223010000_students_results_management_foundation.sql');
  assert.match(sql, /alter table public\.cbt_academic_results/i);
  assert.match(sql, /ca1_score/i);
  assert.match(sql, /ca2_score/i);
  assert.match(sql, /affective_ratings/i);
  assert.match(sql, /psychomotor_ratings/i);
  assert.match(sql, /create table if not exists public\.cbt_subject_teacher_allocations/i);
  assert.match(sql, /create table if not exists public\.cbt_result_checker_pins/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /revoke all on public\.cbt_subject_teacher_allocations from anon, authenticated/i);
  assert.match(sql, /revoke all on public\.cbt_result_checker_pins from anon, authenticated/i);
  assert.match(sql, /grant all on public\.cbt_result_checker_pins to service_role/i);
});

test('Results Management Edge Function enforces teacher allocation and result state transitions', () => {
  const source = read('supabase/functions/richest-cbt/index.ts');
  assert.match(source, /admin\/academic\/allocations/);
  assert.match(source, /admin\/academic\/scores\/bulk/);
  assert.match(source, /admin\/academic\/results\/workflow/);
  assert.match(source, /admin\/academic\/result-pins/);
  assert.match(source, /This assessment is not included in your subject allocation/);
  assert.match(source, /This result has been submitted, approved, published or locked/);
  assert.match(source, /Draft.*Submitted.*Approved.*Published/);
  assert.match(source, /makeStudentPassword\(pin\)/);
});

test('Results Management workspace is registered in the Super Admin CPanel', () => {
  const app = read('src/App.tsx');
  const component = read('src/StudentsResultsManagement.tsx');
  assert.match(app, /StudentsResultsManagement/);
  assert.match(app, /results-management/);
  for (const feature of ['Bulk result upload','Master Broadsheet','Result verification & approval','Student report card','Result checker scratch cards']) {
    assert.ok(component.includes(feature), 'Missing workspace feature: ' + feature);
  }
});

test('Subject-level results are calculated and ranked for report cards', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const portal = read('src/StudentPortal.tsx');
  assert.ok(edge.includes('cbt_subject_results'));
  assert.ok(edge.includes('recalculateSubjectPositions'));
  assert.ok(edge.includes('subject_position'));
  assert.ok(portal.includes('Subject Position'));
});

test('Admin results backup exports academic data without credentials or PIN hashes', () => {
  const component = read('src/StudentsResultsManagement.tsx');
  assert.ok(component.includes('Download Results Backup'));
  assert.ok(component.includes('RICHEST_STUDENTS_RESULTS_MANAGEMENT'));
  assert.ok(component.includes('student PIN hashes and scratch-card PIN hashes'));
});


test('Student registration accepts the shared course subject list for either semester', () => {
  const source = read('supabase/functions/richest-cbt/index.ts');
  const publicSubjects = source.slice(source.indexOf('route === "public/subjects"'), source.indexOf('route==="POST /not-a-route"') > -1 ? source.indexOf('route==="POST /not-a-route"') : source.indexOf('route==="public/student-account/pin-update"'));
  assert.match(publicSubjects, /\.eq\("course_id",courseId\).*\.in\("academic_session",\[session,"All Sessions"\]\)/s);
  assert.doesNotMatch(publicSubjects, /\.eq\("semester",semester\)/);
  const registration = source.slice(source.indexOf('route === "public/student-registration"'), source.indexOf('route === "health"'));
  assert.match(registration, /\.in\("academic_session",\[session,"All Sessions"\]\)/);
  assert.doesNotMatch(registration, /\.eq\("semester",semester\)/);
  assert.match(registration, /semester,phone_number:phone/);
});


test('Approved student subject enrolments flow into the student portal and academic score entry', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const portal = read('src/StudentPortal.tsx');
  const workspace = read('src/StudentsResultsManagement.tsx');
  assert.match(edge, /cbt_candidate_subjects.*candidate_id.*student\.id/s);
  assert.match(edge, /enrolledSubjects/);
  assert.match(edge, /enrolledSubjectIds:enrolmentsByStudent\.get\(s\.id\)/);
  assert.match(portal, /Registered Subjects/);
  assert.match(portal, /data\.enrolledSubjects/);
  assert.match(workspace, /enrolledSubjectIds\.includes\(s\.id\)/);
  assert.match(workspace, /s\.academic_session==='All Sessions'\|\|s\.academic_session===session/);
});


test('Teacher subject allocation validates the active course, level and session subject', () => {
  const source = read('supabase/functions/richest-cbt/index.ts');
  const route = source.slice(source.indexOf('route === "admin/academic/allocations"'), source.indexOf('const allocationRoute'));
  assert.match(route, /select\("id,course_id,level,academic_session,is_active"\)/);
  assert.match(route, /subject\.level !== b\.level/);
  assert.match(route, /subject\.academic_session/);
  assert.match(route, /subject\.is_active === false/);
});


test('Single and bulk score entry enforce approved student subject enrolments', () => {
  const source = read('supabase/functions/richest-cbt/index.ts');
  assert.match(source, /if\(assessment\.subject_id\)\{[\s\S]{0,500}cbt_candidate_subjects/);
  assert.match(source, /This subject is not included in the student's approved subject registration/);
  assert.match(source, /enrolmentsByStudent/);
  assert.match(source, /Subject is not included in the student's approved subject registration/);
});


test('Score Entry reveals both C/A and Exam inputs and only enables Save when both marks are valid', () => {
  const workspace = read('src/StudentsResultsManagement.tsx');
  const css = read('src/students-results.css');
  assert.match(workspace, /scoreEntryOpen/);
  assert.match(workspace, /onClick=\{\(\)=>\{resetScoreFields\(\);setScoreEntryOpen\(true\)/);
  assert.match(workspace, /C\/A Score \(Maximum/);
  assert.match(workspace, /Exam Score \(Maximum/);
  assert.match(workspace, /disabled=\{busy\|\|!marksReady\}/);
  assert.match(workspace, /\/admin\/academic\/scores\/pair/);
  assert.match(workspace, /Number\(caMark\)<=30/);
  assert.match(workspace, /Number\(examMark\)<=70/);
  assert.match(workspace, /const caMaximum=30;/);
  assert.match(workspace, /const examMaximum=70;/);
  assert.match(workspace, /max=\{caMaximum\}/);
  assert.match(workspace, /max=\{examMaximum\}/);
  assert.doesNotMatch(workspace, /C\.A out of 20%|EXAMS out of 80%|C\.A \/20|Exam \/80/);
  assert.match(workspace, /C\.A out of 30%/);
  assert.match(workspace, /EXAMS out of 70%/);
  assert.match(css, /srm-save-score-button:not\(:disabled\)\{background:#0f7a45/);
});


test('Student registration keeps the same subject list when switching semesters', () => {
  const source = read('src/StudentRegistration.tsx');
  assert.match(source, /new URLSearchParams\(\{courseId,level,session\}\)/);
  assert.match(source, /\},\[courseId,level,session\]\);/);
  assert.doesNotMatch(source, /new URLSearchParams\(\{courseId,level,session,semester\}\)/);
});



test('Individual Statement of Results prints as one compact A4 document without forced blank pages', () => {
  const css = read('src/students-results.css');
  const printBlock = css.slice(css.lastIndexOf('/* Compact, isolated A4 print layout'));
  assert.match(printBlock, /@page \{ size: A4 portrait; margin: 5mm; \}/);
  assert.match(printBlock, /#srm-print-report[\s\S]*zoom: \.75/);
  assert.match(printBlock, /break-inside: auto !important/);
  assert.match(printBlock, /page-break-inside: auto !important/);
  assert.doesNotMatch(printBlock, /position: absolute !important/);
});

test('Score Entry follows official 30-mark C/A and 70-mark examination policy using atomic pair save', () => {
  const workspace = read('src/StudentsResultsManagement.tsx');
  const edge = read('supabase/functions/richest-cbt/index.ts');
  assert.match(workspace, /C\/A\) out of 30/);
  assert.match(workspace, /Examination \(70\)/);
  assert.match(workspace, /\/admin\/academic\/scores\/pair/);
  assert.match(edge, /caScore > 30/);
  assert.match(edge, /examScore > 70/);
  assert.match(edge, /richest_save_academic_score_pair/);
});

test('Subject-linked academic score aggregation and single/bulk entry enforce the official 30/70 policy', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  assert.match(edge, /const caMax=30;/);
  assert.match(edge, /groupRows\(rows,"EXAM",70,"Semester Exam"\)/);
  assert.match(edge, /Combined C\/A allocation cannot exceed 30 marks/);
  assert.match(edge, /subject-linked Semester Exam maximum must be exactly 70/);
  assert.match(edge, /const cap=isCa\?30:70/);
  assert.match(edge, /\.not\("subject_id","is",null\)/);
  assert.match(edge, /Official RICHEST format: C\/A is one 30-mark budget/);
});


test('Database result constraints and defaults match the official C/A 30 plus Exam 70 policy', () => {
  const sql = read('supabase/migrations/20261228180000_restore_official_30_70_result_policy.sql');
  assert.match(sql, /ca_max set default 30/i);
  assert.match(sql, /exam_max set default 70/i);
  assert.match(sql, /drop constraint if exists cbt_academic_results_official_component_max_check/i);
  assert.match(sql, /drop constraint if exists cbt_subject_results_official_component_max_check/i);
  assert.match(sql, /check \(ca_max = 30 and exam_max = 70\)/i);
  assert.match(sql, /raise exception .*outside the approved limits/i);
});


test('Official RICHEST scoring is consistently C/A 30 plus Exam 70 across API, SQL and result sheets', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const workspace = read('src/StudentsResultsManagement.tsx');
  const academic = read('src/AcademicWorkspace.tsx');
  const migration = read('supabase/migrations/20261228180000_restore_official_30_70_result_policy.sql');
  assert.match(edge, /caScore > 30/);
  assert.match(edge, /examScore > 70/);
  assert.match(edge, /const caMax=30/);
  assert.match(edge, /groupRows\(rows,"EXAM",70,"Semester Exam"\)/);
  assert.match(edge, /const cap=isCa\?30:70/);
  assert.match(workspace, /C\.A out of 30%/);
  assert.match(workspace, /EXAMS out of 70%/);
  assert.match(academic, /C\.A \/30/);
  assert.match(academic, /Exam \/70/);
  assert.match(migration, /ca_max set default 30/i);
  assert.match(migration, /exam_max set default 70/i);
  assert.match(migration, /check \(ca_max = 30 and exam_max = 70\)/i);
  assert.match(migration, /ca_row\.max_marks <> 30/);
  assert.match(migration, /exam_row\.max_marks <> 70/);
  assert.match(migration, /score > 70/);
});


test('Official examination result sheet keeps the approved header and student-column order with 30/70 marks', () => {
  const workspace = read('src/StudentsResultsManagement.tsx');
  const start = workspace.indexOf('<article className="srm-notice-board-printable"');
  const end = workspace.indexOf('</article>', start);
  assert.ok(start >= 0 && end > start, 'Official result sheet markup must exist');
  const sheet = workspace.slice(start, end);
  assert.match(sheet, /DEPARTMENT:[\s\S]*SEMESTER:[\s\S]*SESSION:[\s\S]*COURSE TITLE:[\s\S]*CODE:/);
  assert.doesNotMatch(sheet, /LEVEL:/);
  assert.match(sheet, /S\/N[\s\S]*FULL_NAMES[\s\S]*REG_NO[\s\S]*C\.A out of 30%[\s\S]*EXAMS out of 70%[\s\S]*TOTAL out of 100%[\s\S]*GRADE/);
  assert.doesNotMatch(sheet, /CA1|CA2|Classwork/);
});

test('Official 30/70 aggregate persists the overall total before grade calculation', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const migration = read('supabase/migrations/20261228180000_restore_official_30_70_result_policy.sql');
  assert.match(edge, /total_score: overall\.totalScore/);
  assert.match(migration, /new\.total_score := coalesce\(new\.ca_score, 0\) \+ coalesce\(new\.exam_score, 0\)/);
  assert.match(migration, /pct := new\.total_score/);
});


test('Subject Allocation course and subject filters do not trigger a full Results Management reload', () => {
  const workspace = read('src/StudentsResultsManagement.tsx');
  assert.match(workspace, /const loadData=useCallback\(async\(\)=>\{/);
  assert.match(workspace, /setCourseId\(current=>current\|\|academic\.courses\[0\]\.id\)/);
  assert.match(workspace, /setPinCourseId\(current=>current\|\|academic\.courses\[0\]\.id\)/);
  assert.match(workspace, /\},\[token\]\);\s*useEffect\(\(\)=>\{if\(active\)void loadData\(\);\},\[active,loadData\]\)/);
  assert.doesNotMatch(workspace, /\},\[token,courseId,pinCourseId\]\)/);
});
