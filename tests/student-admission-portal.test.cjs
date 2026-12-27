const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Student Portal displays issued admission letters without a second login', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const portal = read('src/StudentPortal.tsx');
  assert.ok(edge.includes('letters:(lettersResult.data||[]).map'));
  assert.ok(portal.includes('Issued Admission Letters'));
  assert.ok(portal.includes('View / Print Letter'));
  assert.ok(portal.includes('selectedAdmissionLetter.template_data?.conditions'));
  assert.ok(portal.includes('selectedAdmissionLetter.template_data?.body'));
  assert.ok(portal.includes('Print / Save as PDF'));
  assert.ok(portal.includes('selectedAdmissionLetter.signatory_title'));
  assert.ok(portal.includes("data.accessType!=='scratch_card'"));
});

test('Admission letter print view isolates the official letter from the dashboard', () => {
  const portal = read('src/StudentPortal.tsx');
  const styles = read('src/student-admission.css');
  assert.ok(portal.includes('student-portal-admission-print student-admission-result'));
  assert.ok(styles.includes('body:has(.student-portal-admission-print) .student-portal-content>*:not(.student-portal-admission-print)'));
  assert.ok(styles.includes('print-color-adjust:exact'));
});
