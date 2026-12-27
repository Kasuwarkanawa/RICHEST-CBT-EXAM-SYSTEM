const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Online CBT package publishing creates a cloud exam only for approved assessments', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const start = edge.indexOf('const packageGenerateRoute');
  assert.notEqual(start, -1);
  const route = edge.slice(start, start + 9000);
  assert.ok(route.includes('assessment.cbt_package_status !== "approved"'));
  assert.ok(route.includes('assessment.cbt_package_status !== "generated"'));
  assert.ok(route.includes('assessment.cbt_questions'));
  assert.ok(route.includes('b.mode === "online" || b.mode === "both"'));
  assert.ok(route.includes('db.from("cbt_exams").upsert'));
  assert.ok(route.includes('assigned_reg_nos: exam.assigned'));
});

test('Online candidate lookup exposes only published exams assigned to that candidate', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const start = edge.indexOf('route === "student/lookup"');
  const fallback = edge.indexOf('student/lookup');
  assert.notEqual(fallback, -1);
  const route = edge.slice(Math.max(0, fallback - 500), fallback + 5000);
  assert.ok(route.includes('.eq("status", "Published")'));
  assert.ok(route.includes('.contains("assigned_reg_nos", [reg])'));
  assert.ok(route.includes('publicCandidate(candidate)'));
});

test('Online exam start validates candidate identity, assignment, schedule and active attempt recovery', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const start = edge.indexOf('route === "student/attempt/start"');
  assert.notEqual(start, -1);
  const route = edge.slice(start, start + 7500);
  assert.ok(route.includes('verifyStudentPassword(candidate,password)'));
  assert.ok(route.includes('.eq("status", "Published")'));
  assert.ok(route.includes('.contains("assigned_reg_nos", [reg])'));
  assert.ok(route.includes('exam.starts_at'));
  assert.ok(route.includes('exam.ends_at'));
  assert.ok(route.includes('access_token_hash'));
  assert.ok(route.includes('existing.id'));
});

test('Online answers require the attempt token, active status and valid question/option indexes', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const start = edge.indexOf('const studentAttempt = route.match');
  assert.notEqual(start, -1);
  const route = edge.slice(start, start + 8500);
  assert.ok(route.includes('req.headers.get("x-cbt-access")'));
  assert.ok(route.includes('hashAccessToken(accessToken)'));
  assert.ok(route.includes('action === "answer"'));
  assert.ok(route.includes('a.status !== "active"'));
  assert.ok(route.includes('qi < 0 || qi >= qs.length'));
  assert.ok(route.includes('oi < 0 || oi >= qs[qi].options.length'));
  assert.ok(route.includes('db.from("cbt_attempts").update({ answers'));
});

test('Online exam submission and server-side timeout both persist a scored result', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const start = edge.indexOf('const studentAttempt = route.match');
  const route = edge.slice(start, start + 11000);
  assert.ok(route.includes('action === "submit"'));
  assert.ok(route.includes('a.status !== "expired"'));
  assert.ok(route.includes('action === "activity"'));
  assert.ok(route.includes('auto_submission'));
  assert.ok(route.includes('student_attempt_auto_submitted'));
  assert.ok(route.includes('status:"expired"'));
  assert.ok(route.includes('action:"student_attempt_expired"'));
  assert.ok(route.includes('auto_submission===false'));
  assert.ok(route.includes('student_attempt_submitted'));
  assert.ok(route.includes('db.from("cbt_results").upsert'));
  assert.ok(route.includes('syncOnlineCbtResult(result)'));
});

test('Live CBT monitor reports scoped active attempts and malpractice events without answer keys', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const start = edge.indexOf('route === "admin/monitor"');
  assert.notEqual(start, -1);
  const route = edge.slice(start, start + 5000);
  assert.ok(route.includes('["active", "paused", "suspended"]'));
  assert.ok(route.includes('inStudentScope(user,candidate)'));
  assert.ok(route.includes('inCourseScope(user,exam.course)'));
  assert.ok(route.includes('answersSaved'));
  assert.ok(!route.includes('exam_snapshot'));
});

test('CBT defaults to automatic submission and logout, then shows the scored result before logout', () => {
  const academic = read('src/AcademicWorkspace.tsx');
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const app = read('src/App.tsx');
  assert.ok(academic.includes('autoSubmit:true,autoLogout:true'));
  assert.ok(edge.includes('autoSubmission:exam.auto_submission!==false'));
  assert.ok(edge.includes('autoLogout:exam.auto_logout!==false'));
  assert.ok(edge.includes('student_attempt_auto_submitted'));
  assert.ok(app.includes('if(data.result){'));
  assert.ok(app.includes('setCandidateResult(result)'));
  assert.ok(app.includes("localStorage.removeItem('richest-cbt-access-'+remoteAttemptId)"));
  assert.ok(app.includes('You will be logged out automatically in 15 seconds.'));
  assert.ok(app.includes('RICHEST CBT RESULT'));
  assert.ok(app.includes('candidateResult.score'));
});

test('Student CBT client persists active attempts, queues offline answers and recovers saved sessions', () => {
  const app = read('src/App.tsx');
  assert.ok(app.includes("localStorage.setItem('richest-active-attempt'"));
  assert.ok(app.includes("'richest-pending-answers'"));
  assert.ok(app.includes('syncPendingAnswers(remoteAttemptId)'));
  assert.ok(app.includes('const recoverRemoteExam=async()'));
  assert.ok(app.includes("'/api/candidate/attempt/'+saved.attemptId"));
  assert.ok(app.includes('setCandidateSeconds(Math.max(0,Math.floor((new Date(attempt.endsAt).getTime()-Date.now())/1000)))'));
});
