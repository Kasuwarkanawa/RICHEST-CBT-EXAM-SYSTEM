const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = path => fs.readFileSync(path,'utf8');

test('Upload Samples is registered as an independent CPanel workspace',()=>{
 const app=read('src/App.tsx');
 assert.match(app,/upload-samples/);
 assert.match(app,/UploadSamples/);
 assert.match(app,/Upload Samples/);
 assert.match(app,/\['super_admin','admin','exam_officer'\]/);
});

test('Upload Samples exposes four independent replacement tabs',()=>{
 const ui=read('src/UploadSamples.tsx');
 for(const category of ['timetable','admission-letter','statement-of-results','students-results'])assert.ok(ui.includes(category));
 assert.match(ui,/Choose File & Upload/);
 assert.match(ui,/replaced/);
 assert.match(ui,/\.html/);
 assert.match(ui,/results\.table/);
});

test('sample replacement API is role protected and stores private per-category samples',()=>{
 const edge=read('supabase/functions/richest-cbt/index.ts');
 assert.match(edge,/admin\\\/samples/);
 assert.match(edge,/\["super_admin","admin","exam_officer"\]/);
 assert.match(edge,/cpanel-samples/);
 assert.match(edge,/upsert:true/);
 assert.match(edge,/cpanel_default_sample_replaced/);
 assert.match(edge,/text\/html/);
});

test('sample metadata migration enables RLS and creates a private 20 MB bucket',()=>{
 const sql=read('supabase/migrations/20261228200000_cpanel_default_sample_uploads.sql');
 assert.match(sql,/enable row level security/i);
 assert.match(sql,/public=false/);
 assert.match(sql,/20971520/);
 for(const category of ['timetable','admission-letter','statement-of-results','students-results'])assert.ok(sql.includes(category));
});

test('uploaded samples are wired into the matching operational workspaces',()=>{
 const operations=read('src/CmisOperations.tsx');
 const academic=read('src/StudentsResultsManagement.tsx');
 const app=read('src/App.tsx');
 const reference=read('src/CpanelSampleReference.tsx');
 const student=read('src/StudentPortal.tsx');
 assert.match(operations,/category="timetable"/);
 assert.match(academic,/category="students-results"/);
 assert.match(academic,/category="statement-of-results"/);
 assert.match(app,/category="admission-letter"/);
 assert.match(reference,/Print populated template/);
 assert.match(reference,/safeTemplate/);
 assert.doesNotMatch(student,/College Document Samples/);
 assert.doesNotMatch(student,/sample\.signed_url/);
 // Uploaded sample files remain available to operational workspaces, not student login payloads.
 assert.doesNotMatch(read('supabase/functions/richest-cbt/index.ts'),/studentSamples/);
});
