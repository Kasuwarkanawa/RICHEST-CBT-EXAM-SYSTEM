import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const edge = readFileSync(new URL("../supabase/functions/richest-cbt/index.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/20261209190000_harden_candidate_exam_and_curriculum_access.sql", import.meta.url), "utf8");

test("student login and attempt start verify salted PBKDF2 password hashes", () => {
  assert.equal((edge.match(/verifyStudentPassword\(candidate,password\)/g) || []).length, 2);
  assert.doesNotMatch(edge, /password\s*!==\s*reg/);
});

test("candidate password hash and salt are not selectable via PostgREST", () => {
  assert.ok(migration.includes("REVOKE SELECT ON TABLE public.cbt_candidates FROM anon, authenticated"));
  assert.ok(migration.includes("REVOKE SELECT (password_hash, password_salt)"));
  assert.ok(migration.includes("GRANT SELECT ("));
  assert.ok(!migration.includes("GRANT SELECT (password_hash"));
});

test("exam answer JSON is not directly selectable by anon or authenticated roles", () => {
  assert.ok(migration.includes("REVOKE SELECT ON TABLE public.cbt_exams FROM anon, authenticated"));
  assert.ok(migration.includes("REVOKE SELECT (questions) ON TABLE public.cbt_exams"));
  assert.ok(migration.includes("DROP POLICY IF EXISTS cbt_exams_admin_read"));
});

test("curriculum totals require an active authorized profile and matching scope", () => {
  assert.match(migration, /p\.status = 'active'/);
  assert.ok(migration.includes("permissions -> 'courses'"));
  assert.ok(migration.includes("assigned_course_id"));
  assert.ok(migration.includes("assigned_department"));
  assert.ok(migration.includes("assigned_levels"));
  assert.ok(migration.includes("'provost'"));
  assert.ok(migration.includes("CREATE POLICY cbt_candidates_admin_read"));
  assert.ok(migration.includes("CREATE POLICY cbt_assessments_admin_read"));
  assert.ok(migration.includes("CREATE POLICY cbt_assessment_scores_admin_read"));
  assert.ok(migration.includes("CREATE POLICY cbt_academic_results_admin_read"));
});
