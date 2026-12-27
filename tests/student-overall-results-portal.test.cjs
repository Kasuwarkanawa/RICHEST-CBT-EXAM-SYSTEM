const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Student Portal uses one combined C/A column and the approved 30/70 result layout', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const portal = read('src/StudentPortal.tsx');
  for (const label of ['C/A (30%)', 'EXAMS (70%)', 'TOTAL (100%)', 'GRADE']) {
    assert.ok(portal.includes('<th>' + label + '</th>'), 'missing result column: ' + label);
  }
  for (const forbidden of ['<th>CA1</th>', '<th>CA2</th>', '<th>Classwork</th>']) {
    assert.ok(!portal.includes(forbidden), 'unexpected separate assessment column: ' + forbidden);
  }
  for (const field of ['ca_score', 'ca_max', 'exam_score', 'exam_max', 'total_score', 'grade']) {
    assert.ok(portal.includes('r.' + field), 'missing published result value: ' + field);
  }
  assert.ok(edge.includes('ca_score,ca_max,exam_score,exam_max,total_score,grade'));
  assert.ok(edge.includes('.eq("status","Published")'));
});
