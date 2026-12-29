const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=p=>fs.readFileSync(path.join(process.cwd(),p),'utf8');

test('timetable uploads are scoped to department, course, selected levels and session',()=>{
 const edge=read('supabase/functions/richest-cbt/index.ts');
 const migration=read('supabase/migrations/20261229150000_cmis_timetable_upload_distribution.sql');
 const ui=read('src/UploadSamples.tsx');
 assert.match(edge,/admin\\\/cmis\\\/timetable-uploads/);
 assert.match(edge,/course\.department!==department/);
 assert.match(edge,/levels\.some\(\(level:string\)=>!allowedLevels\.includes\(level\)\)/);
 assert.match(migration,/create table if not exists public\.cmis_timetable_uploads/);
 assert.match(migration,/enable row level security/);
 assert.match(ui,/Select Level\(s\)/);
 assert.match(ui,/Upload to Selected Department \/ Course \/ Level/);
});

test('timetable approval must precede issue and student visibility is audience scoped',()=>{
 const edge=read('supabase/functions/richest-cbt/index.ts');
 const ui=read('src/UploadSamples.tsx');
 const student=read('src/StudentPortal.tsx');
 assert.match(edge,/Only a pending timetable can be approved/);
 assert.match(edge,/Approve the timetable before issuing it to students/);
 assert.match(edge,/\.eq\("status","ISSUED"\)/);
 assert.match(edge,/\.eq\("department",student\.department\)/);
 assert.match(edge,/\.contains\("levels",\[student\.level\]\)/);
 assert.match(ui,/Timetable Dashboard/);
 assert.match(ui,/Issue to Selected Students/);
 assert.match(student,/Official Timetable Documents/);
 assert.match(student,/Preview \/ Print/);
 assert.match(student,/Download/);
});
