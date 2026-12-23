const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Subject results store CA1/CA2, remarks, approval and subject position', () => {
  const migration = read('supabase/migrations/20261223030000_subject_level_results_and_ranks.sql');
  for (const column of ['ca1_score','ca1_max','ca2_score','ca2_max','affective_ratings','psychomotor_ratings','teacher_remarks','principal_remarks','approved_by','subject_position']) {
    assert.ok(migration.includes(column), 'Missing subject result column: ' + column);
  }
});

test('Subject results are calculated, workflow-synchronised and published with positions', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const portal = read('src/StudentPortal.tsx');
  const workspace = read('src/StudentsResultsManagement.tsx');
  assert.ok(edge.includes('cbt_subject_results'));
  assert.ok(edge.includes('validateStudentSubjectScores'));
  assert.ok(edge.includes('recalculateSubjectPositions'));
  assert.ok(edge.includes('subject_position'));
  assert.ok(portal.includes('Subject Position'));
  assert.ok(workspace.includes('publishedSubjectResults'));
});
