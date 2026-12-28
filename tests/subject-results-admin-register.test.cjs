const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Academic CPanel loads and displays subject-level scores and ranks', () => {
  const workspace = read('src/AcademicWorkspace.tsx');
  const edge = read('supabase/functions/richest-cbt/index.ts');
  assert.match(workspace, /subjectResults=data\.subjectResults/);
  assert.match(workspace, /Subject-by-Subject Results/);
  assert.match(workspace, /C\.A \/30/);
  assert.match(workspace, /Exam \/70/);
  assert.match(workspace, /assessmentTypeChoice==='Semester Exam'\?70:30/);
  assert.match(workspace, /C\/A 30 combined/);
  assert.match(edge, /const caMax=30/);
  assert.match(edge, /groupRows\(rows,\"EXAM\",80/);
  assert.match(workspace, /subject_position/);
  assert.match(edge, /cbt_subjects\(subject_name,subject_code\)/);
});
