'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const migration = readFileSync(path.join(__dirname, '../supabase/migrations/20261209210000_harden_cbt_rls_and_private_student_photos.sql'), 'utf8');

test('RLS helper functions are kept outside the exposed public schema and curriculum totals are service-role only', () => {
  assert.ok(migration.includes('DROP POLICY IF EXISTS cbt_curriculum_totals_scoped_admin ON public.cbt_curriculum_semester_totals;'));
  assert.match(migration, /CREATE SCHEMA IF NOT EXISTS cbt_private/);
  assert.match(migration, /REVOKE ALL ON SCHEMA cbt_private FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /GRANT USAGE ON SCHEMA cbt_private TO authenticated/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION cbt_private\.cbt_profile_can_access_course_level/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION cbt_private\.cbt_profile_can_access_assessment_scores/);
  assert.match(migration, /SET search_path = ''/);
  assert.match(migration, /REVOKE ALL ON FUNCTION cbt_private\.cbt_profile_can_access_course_level/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION cbt_private\.cbt_profile_can_access_course_level/);
  assert.doesNotMatch(migration, /CREATE OR REPLACE FUNCTION public\.cbt_profile_can_access/);
});
