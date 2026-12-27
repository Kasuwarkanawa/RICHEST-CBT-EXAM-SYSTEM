const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Fee invoice generation rejects academic-session and programme mismatches before invoice insertion', () => {
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const route = edge.slice(edge.indexOf('const b=await body(req),regNo=String(b.registrationNumber'), edge.indexOf('if(route===financeRoot+"/payments"&&req.method==="POST")'));
  assert.ok(route.includes('academic_sessions(code)'));
  assert.ok(route.includes('programs(name)'));
  assert.ok(route.includes('student.session'));
  assert.ok(route.includes('scheduleSession!==studentSession'));
  assert.ok(route.includes('scheduleProgramme!==studentProgramme'));
  const invoiceInsert = route.indexOf('.from("cmis_student_invoices").insert');
  assert.notEqual(invoiceInsert, -1);
  assert.ok(route.indexOf('scheduleSession!==studentSession') < invoiceInsert);
  assert.ok(route.indexOf('scheduleProgramme!==studentProgramme') < invoiceInsert);
  assert.ok(route.includes('schedule.level!==student.level'));
});
