const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Student Portal overall results show the published score components and class position', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const portal = read('src/StudentPortal.tsx');
  assert.ok(edge.includes('classwork_score,classwork_max,ca1_score,ca1_max,ca2_score,ca2_max,ca_score,ca_max,exam_score,exam_max,total_score,grade,class_position'));
  for (const label of ['Classwork', 'CA1', 'CA2', 'Exam', 'Total %', 'Grade', 'Class Position']) {
    assert.ok(portal.includes('<th>' + label + '</th>'), 'missing overall result column: ' + label);
  }
  for (const field of ['classwork_score', 'ca1_score', 'ca2_score', 'exam_score', 'total_score', 'class_position']) {
    assert.ok(portal.includes('r.' + field), 'missing overall result value: ' + field);
  }
  assert.ok(portal.includes('data.overallResults.map'));
  assert.ok(edge.includes('.eq("status","Published")'));
});
