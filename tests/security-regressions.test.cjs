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
  assert.match(migration, /REVOKE SELECT ON TABLE public\.cbt_candidates FROM anon, authenticated/i);
  assert.match(migration, /GRANT SELECT \([\s\S]*?email[\s\S]*?\) ON TABLE public\.cbt_candidates TO authenticated/i);
  assert.match(migration, /REVOKE SELECT \\(password_hash, password_salt\\)/i);
  assert.doesNotMatch(migration, /GRANT SELECT \\([\\s\\S]*?password_hash|password_salt/i);
});

test("exam answer JSON is not directly selectable by anon or authenticated roles", () => {
  assert.match(migration, /REVOKE SELECT ON TABLE public\.cbt_exams FROM anon, authenticated/i);
  assert.match(migration, /REVOKE SELECT \\(questions\\) ON TABLE public\\.cbt_exams/i);
  assert.match(migration, /DROP POLICY IF EXISTS cbt_exams_admin_read/i);
});

test("curriculum totals require an active authorized profile and matching scope", () => {
  assert.match(migration, /p\.status = 'active'/);
  assert.match(migration, /permissions -> 'courses'/);
  assert.match(migration, /assigned_course_id/);
  assert.match(migration, /assigned_department/);
  assert.match(migration, /assigned_levels/);
});
