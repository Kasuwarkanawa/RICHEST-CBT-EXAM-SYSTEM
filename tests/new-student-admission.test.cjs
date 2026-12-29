const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(root,'src','App.tsx'),'utf8');
const form=fs.readFileSync(path.join(root,'src','AdmissionApplication.tsx'),'utf8');
const api=fs.readFileSync(path.join(root,'supabase','functions','richest-cbt','index.ts'),'utf8');
const migration=fs.readFileSync(path.join(root,'supabase','migrations','20261228120000_new_student_admission_applications.sql'),'utf8');
const returning=fs.readFileSync(path.join(root,'src','StudentRegistration.tsx'),'utf8');
const academic=fs.readFileSync(path.join(root,'src','AcademicWorkspace.tsx'),'utf8');
const portal=fs.readFileSync(path.join(root,'src','StudentPortal.tsx'),'utf8');
test('new applicants use a separate application screen from returning student registration',()=>{
 assert.match(app,/AdmissionApplication=lazy\(\(\)=>import\('\.\/AdmissionApplication'\)\)/);
 assert.match(app,/AdmissionApplication onBack=/);
 assert.match(returning,/Use the registration number already issued by the College/);
 assert.match(form,/This form is for new applicants only/);
});
test('new admission form loads active college courses and captures applicant contact and programme',()=>{
 assert.match(form,/studentRequest\('\/public\/courses'\)/);
 assert.match(form,/studentRequest\('\/public\/admission-applications'/);
 for(const field of ['firstName','lastName','phone','email','courseId'])assert.ok(form.includes(field),field);
});
test('new admission supporting documents are limited and submitted to private storage',()=>{
 assert.match(form,/documents/);
 assert.match(form,/3 MB/);
 assert.match(migration,/create table if not exists public\.cbt_admission_applications/);
 assert.match(migration,/public\.false|false/);
 assert.match(migration,/admission-applications/);
 assert.match(api,/db\.storage\.from\("admission-applications"\)\.upload/);
});
test('public application submission validates programme, input lengths and applies rate limits',()=>{
 assert.match(api,/route === "public\/admission-applications"/);
 assert.match(api,/\.eq\("is_active",true\)/);
 assert.match(api,/count\|\|0\)>=3|count\|\|0\) >= 3/);
 assert.match(api,/application_no:applicationNo/);
});
test('applicants can check status only with matching application number and email',()=>{
 assert.match(form,/studentRequest\('\/public\/admission-applications\/status'/);
 assert.match(api,/route === "public\/admission-applications\/status"/);
 assert.match(api,/\.eq\("application_no",applicationNo\)\.eq\("email",email\)/);
});
test('admission application records are private and not directly accessible to public clients',()=>{
 assert.match(migration,/enable row level security/i);
 assert.match(migration,/revoke all on public\.cbt_admission_applications from anon, authenticated/i);
 assert.match(migration,/grant all on public\.cbt_admission_applications to service_role/i);
});


test('Admissions review queue is permission-protected and uses private signed document links',()=>{
 assert.match(api,/admin\/admission-applications/);
 assert.match(api,/forbidden\(actor,"admissions"\)/);
 assert.match(api,/createSignedUrl\(path,300\)/);
 assert.match(academic,/New Student Applications/);
 assert.match(academic,/Supporting documents/);
});
test('admission decisions validate transitions, require review notes and create audit records',()=>{
 assert.match(api,/correction_requested/);
 assert.match(api,/already reached a final decision/);
 assert.match(api,/at least five characters/);
 assert.match(api,/action:"admission_application_"\+status/);
});
test('approved applicants remain separate from student registration and PIN creation',()=>{
 assert.match(academic,/Student registration number and PIN are created separately after approval/);
 assert.match(api,/Only an authorised Admissions Officer or administrator/);
});

const registrationMigration=fs.readFileSync(path.join(root,'supabase','migrations','20261228150000_link_admission_to_student_registration.sql'),'utf8');
test('approved applications can be converted only into a pending student registration record',()=>{
 assert.match(api,/Only an approved admission application can be prepared/);
 assert.match(api,/cbt_student_registrations/);
 assert.match(api,/status:"pending"/);
 assert.match(api,/student_registration_id/);
 assert.match(registrationMigration,/references public\.cbt_student_registrations\(id\)/);
 assert.match(academic,/Create pending student registration/);
});
test('admission conversion does not create a PIN or activate a candidate account',()=>{
 assert.match(api,/Pending student registration created/);
 assert.match(academic,/existing registration approval process still controls student account activation and PIN setup/);
 const admissionStart=api.indexOf('// Admissions Officer review queue');
 const admissionRoutes=api.slice(admissionStart,api.indexOf('Unsupported admission review operation',admissionStart));
 assert.doesNotMatch(admissionRoutes,/makeStudentPassword|auth\.admin\.createUser|cbt_candidates"\)\.insert/);
});

test('Admissions CPanel exposes pending registration approval and rejection controls',()=>{
 assert.match(academic,/Student Registration Approval/);
 assert.match(academic,/studentRegistrations\.filter\(r=>r\.status==="pending"\)/);
 assert.match(academic,/request\("\/student-registrations\/"\+r\.id,\{status:"approved"/);
 assert.match(academic,/request\("\/student-registrations\/"\+r\.id,\{status:"rejected"/);
 assert.match(academic,/Student can now create a 4-digit PIN/);
});
test('registration activation remains scoped and requires an email address',()=>{
 assert.match(api,/You do not have permission to approve registrations/);
 assert.match(api,/outside your assigned course or level scope/);
 assert.match(api,/A valid student email is required before portal access can be activated/);
 assert.match(api,/pin_reset_required:!\(request\.pin_hash&&request\.pin_salt\)/);
});

test('Admissions approval controls call the existing AcademicWorkspace-relative registration route',()=>{
 assert.match(academic,/const request=async\(path:string,body\?:unknown,method:'POST'\|'PUT'\|'DELETE'='POST'\)=>cloudRequest\('\/admin\/academic'\+path/);
 assert.match(academic,/request\("\/student-registrations\/"\+r\.id,\{status:"approved"/);
 assert.match(academic,/request\("\/student-registrations\/"\+r\.id,\{status:"rejected"/);
 assert.doesNotMatch(academic,/request\("\/admin\/academic\/student-registrations\/"\+r\.id/);
});

test('approved and activated students flow into the existing admission letter office and student portal',()=>{
 assert.match(academic,/Only students whose registration has been approved and activated appear in the student list/);
 assert.match(academic,/issue the official admission letter here/i);
 assert.match(portal,/Issued Admission Letters/);
});

test('Student Portal supports viewing and printing issued admission letters',()=>{
 assert.match(portal,/View \/ Print Letter/);
 assert.match(portal,/selectedAdmissionLetter\.template_data\?\.conditions/);
 assert.match(portal,/Print \/ Save as PDF/);
 assert.match(portal,/selectedAdmissionLetter\.signatory_title/);
 assert.match(portal,/import '\.\/student-admission\.css'/);
 assert.match(portal,/data\.accessType!=='scratch_card'/);
});
test('Admission letter print view isolates the official letter from the student dashboard',()=>{
 const styles=fs.readFileSync(path.join(root,'src/student-admission.css'),'utf8');
 assert.match(styles,/body:has\(\.student-portal-admission-print\) \.student-portal-content>\*:not\(\.student-portal-admission-print\)/);
 assert.match(styles,/print-color-adjust:exact/);
});

test('Student Portal uses the combined College C/A and examination result layout',()=>{
 for(const label of ['C/A (30%)','EXAMS (70%)','TOTAL (100%)','GRADE']) assert.ok(portal.includes('<th>'+label+'</th>'));
 for(const forbidden of ['<th>CA1</th>','<th>CA2</th>','<th>Classwork</th>']) assert.ok(!portal.includes(forbidden));
 for(const field of ['r.ca_score','r.ca_max','r.exam_score','r.exam_max','r.total_score','r.grade','r.subject_position']) assert.ok(portal.includes(field));
 assert.ok(api.includes('ca_score,ca_max,exam_score,exam_max,total_score,grade'));
 assert.ok(api.includes('.eq("status","Published")'));
});

test('Student Portal transcript loads every published result page without fixed 300/100 row truncation',()=>{
 const start=api.indexOf('const transcriptPageSize=500');
 const end=api.indexOf('if(enrolledError)',start);
 assert.ok(start>=0&&end>start,'paged transcript query block exists');
 const transcriptApi=api.slice(start,end);
 assert.match(transcriptApi,/\.range\(offset,offset\+transcriptPageSize-1\)/);
 assert.match(transcriptApi,/subjectResults\.push\(\.\.\.\(page\.data\|\|\[\]\)\)/);
 assert.match(transcriptApi,/overallResults\.push\(\.\.\.\(page\.data\|\|\[\]\)\)/);
 assert.match(transcriptApi,/if\(\(page\.data\|\|\[\]\)\.length<transcriptPageSize\)break/);
 assert.doesNotMatch(transcriptApi,/\.limit\((300|100)\)/);
});


test('Academic CPanel exposes permission-scoped Student PIN Management and one-time reset credentials',()=>{
 assert.match(academic,/Student PIN Management/);
 assert.match(academic,/cloudRequest\('\/admin\/student-pins',token\)/);
 assert.match(academic,/cloudRequest\('\/admin\/student-pins\/'\+student\.id\+'\/reset',token,\{\}\)/);
 assert.match(academic,/student must replace it with a private PIN after login/);
 assert.match(academic,/Existing PINs are never displayed or recoverable/);
 assert.match(academic,/temporaryPin/);
 assert.match(api,/admin\/student-pins/);
 assert.match(api,/forbidden\(user,"students"\)/);
 assert.match(api,/student_portal_pin_reset/);
});
test('Bulk PIN issue is restricted to active students awaiting initial activation and is auditable',()=>{
 assert.match(academic,/admin\/student-pins\/bulk-issue/);
 assert.match(academic,/downloadIssuedPins/);
 assert.match(academic,/RICHEST-temporary-student-PINs\.csv/);
 assert.match(api,/\.eq\("is_active",true\)\.eq\("pin_reset_required",true\)/);
 assert.match(api,/student_portal_bulk_pin_issued/);
 assert.match(api,/inStudentScope\(user,student\)/);
});

test('issuing an admission letter refreshes and shows the issued-letter register without opening a blocking preview',()=>{
 assert.match(academic,/await loadData\(\);announce\('Admission letter issued:/);
 assert.match(academic,/Issued Admission Letters/);
 assert.match(academic,/data\.admissionLetters\.map\(l=>/);
});
test('admission letter screen preview is compact and A4 print layout remains responsive',()=>{
 const styles=fs.readFileSync(path.join(root,'src/student-admission.css'),'utf8');
 assert.match(styles,/max-width:794px/);
 assert.match(styles,/min-height:0/);
 assert.match(styles,/@media print/);
});
