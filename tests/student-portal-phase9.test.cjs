const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Student portal returns only approved attendance and published class timetable', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const portal = read('src/StudentPortal.tsx');
  assert.ok(edge.includes('cmis_attendance_records'));
  assert.ok(edge.includes('.in("cmis_attendance_sessions.status",["APPROVED","LOCKED"])'));
  assert.ok(edge.includes('.eq("status","PUBLISHED")'));
  assert.ok(edge.includes('attendance:attendanceRecords.map'));
  assert.ok(edge.includes('timetable:publishedTimetable.map'));
  assert.ok(portal.includes('My Attendance Record'));
  assert.ok(portal.includes('My Weekly Teaching Timetable'));
});

test('Student notices are restricted by publication status, dates, programme and level', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const portal = read('src/StudentPortal.tsx');
  const migration = read('supabase/migrations/20261227090000_cmis_student_notices.sql');
  assert.ok(migration.includes('create table public.cmis_student_notices'));
  assert.ok(migration.includes('enable row level security'));
  assert.ok(migration.includes('grant all on public.cmis_student_notices to service_role'));
  assert.ok(edge.includes('.eq("status","PUBLISHED").lte("starts_at",nowIso)'));
  assert.ok(edge.includes('n.audience_course_id===course?.id'));
  assert.ok(edge.includes('n.audience_level===student.level'));
  assert.ok(edge.includes('cmis_student_notice_published'));
  assert.ok(!portal.includes('College Notices & Announcements'));
});

test('CBT timeout finalizer is scheduled server-side and safely skips concurrent attempts', () => {
  const migration = read('supabase/migrations/20261227110000_cbt_background_auto_submission.sql');
  assert.ok(migration.includes('create extension if not exists pg_cron'));
  assert.ok(migration.includes('for update skip locked'));
  assert.ok(migration.includes("where a.status = 'active'"));
  assert.ok(migration.includes("a.ends_at <= now()"));
  assert.ok(migration.includes("s.auto_submission = 'false' then 'expired' else 'submitted'"));
  assert.ok(migration.includes('insert into public.cbt_results'));
  assert.ok(migration.includes("'richest-cbt-expired-attempts'"));
  assert.ok(migration.includes("'* * * * *'"));
});
