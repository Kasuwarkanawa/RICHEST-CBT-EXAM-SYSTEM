const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Student portal returns published academic results only', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const portal = read('src/StudentPortal.tsx');
  assert.match(edge, /cbt_academic_results[\s\S]{0,900}eq\("status","Published"\)/);
  assert.match(edge, /ca1_score,ca1_max,ca2_score,ca2_max/);
  assert.match(portal, /Published Academic Results \/ Statement of Results/);
  assert.doesNotMatch(portal, /Assessment Records/);
});

test('Parent scratch-card access is scoped and atomically limited', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const sql = read('supabase/migrations/20261223020000_secure_result_checker_pin_consumption.sql');
  const portal = read('src/StudentPortal.tsx');
  assert.match(edge, /pin_last4/);\n  assert.match(edge, /student_id:student\.id/);\n  assert.match(edge, /candidatePin\.student_id!==student\.id/);
  assert.match(edge, /candidatePin\.course_id!==course\.id/);
  assert.match(edge, /candidatePin\.academic_session!==student\.session/);
  assert.match(edge, /consume_result_checker_pin/);
  assert.match(sql, /use_count = use_count \+ 1/);
  assert.match(sql, /grant execute on function public\.consume_result_checker_pin\(uuid\) to service_role/i);
  assert.match(portal, /8-digit parent\/guardian scratch-card PIN/);
  assert.match(portal, /maxLength=\{requiresPinSetup\?4:8\}/);
});
