const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const academic = fs.readFileSync(path.join(root, 'src/AcademicWorkspace.tsx'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'src/academic.css'), 'utf8');
const api = fs.readFileSync(path.join(root, 'supabase/functions/richest-cbt/index.ts'), 'utf8');

test('pending staff approval button invokes the approval workflow', () => {
  assert.match(academic, /a\.status==='pending'\?void reviewStaffAccount\(a,'active'\):void toggleAdmin\(a\)/);
  assert.match(academic, /onClick=\{\(\)=>void reviewStaffAccount\(a,'rejected'\)\}/);
});

test('staff status badge remains readable in mobile staff cards', () => {
  assert.match(styles, /\.officer-admin-card>\.academic-status\{[^}]*white-space:nowrap/);
  assert.match(styles, /\.officer-admin-card>button\{[^}]*min-height:44px/);
});

test('staff self-registration generates a unique institutional Staff ID when omitted', () => {
  assert.match(api, /const generatedStaffId=staffId\|\|\("RICHEST\/"/);
  assert.match(api, /staff_id:generatedStaffId/);
  assert.match(api, /staffId:generatedStaffId/);
  assert.match(api, /patch\.status===\"active\"&&!targetProfile\.staff_id/);
});
