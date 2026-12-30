import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Activity, BookOpen, ClipboardCheck, FileBadge, FileText, GraduationCap, LayoutDashboard, Plus, Printer, RefreshCw, Search, ShieldCheck, Users, X, CheckCircle2, PauseCircle, Ban, Building2, Award, Download } from 'lucide-react';
import { cloudRequest, subscribeAcademicChanges, uploadOfficerAvatar } from './cloud';
import './academic.css';

type Section = 'overview' | 'registry' | 'students' | 'pin-management' | 'courses' | 'assessments' | 'packages' | 'results' | 'admissions' | 'officers' | 'admins' | 'settings';
type Student = { id:string; regNo:string; name:string; department:string; courseOfStudy:string; level:string; session:string; academicYear:string; photo?:string; isActive:boolean };
type Course = { id:string; code:string; name:string; department:string; description:string; levels:string[]; is_active:boolean; faculty_name?:string|null; department_code?:string|null; official_programme_code?:string|null; qualification?:string|null; duration_years?:number|null };
type Assessment = { id:string; title:string; assessment_type:string; course_id:string; level:string; academic_session:string; semester:string; duration_minutes:number|null; max_marks:number; status:string; cbt_questions?:{text:string;options:string[];answer:number}[]; cbt_package_status?:string };
type Score = { id:string; assessment_id:string; student_id:string; score:number; remarks:string };
type Result = { id:string; student_id:string; course_id:string; level:string; academic_session:string; semester:string; classwork_score:number; classwork_max:number; ca_score:number; ca_max:number; exam_score:number; exam_max:number; total_score:number; grade:string|null; status:string; published_at?:string };
type SubjectRecord = { id:string; course_id:string; subject_code:string; subject_name:string; level:string; academic_session:string; semester:string; credit_units:number; duration_hours:number|null; is_active:boolean; subject_type?:string|null };
type RegistrationRecord = { id:string; reg_no:string; full_name:string; level:string; session:string; academic_year:string; semester:string; selected_subject_ids:string[]; status:string; email?:string; phone_number?:string; review_note?:string; photo_url?:string; cbt_courses?:{name:string;code:string} };
type Letter = { id:string; reference_no:string; student_id:string; course_id:string; entry_level:string; academic_session:string; letter_date:string; signatory_name:string; signatory_title:string; status:string };
type AdmissionApplication = { id:string; student_registration_id?:string|null; application_no:string; applicant_first_name:string; applicant_middle_name?:string|null; applicant_last_name:string; email:string; phone_number:string; status:string; created_at:string; date_of_birth?:string|null; gender?:string|null; state_of_origin?:string|null; lga?:string|null; address?:string|null; qualification?:string|null; examination_details?:string[]; applicant_note?:string|null; review_note?:string|null; cbt_courses?:{name:string;code:string}; documents?:{name:string;url:string}[] };
type AdminAccount = { user_id:string; email:string; role:string; display_name:string; assigned_department:string; assigned_course_id:string|null; staff_id?:string|null; phone?:string; photo_url?:string|null; assigned_levels?:string[]; assignments?:{course_id:string;level:string}[]; status:string; permissions:Record<string,boolean> };
type WorkspaceData = { activeAcademicSession?:string|null; profile:any; courses:Course[]; students:Student[]; assessments:Assessment[]; scores:Score[]; academicResults:Result[]; subjectResults:any[]; admissionLetters:Letter[]; packages:any[]; adminAccounts:AdminAccount[]; adminCount:number; permissions:Record<string,boolean>; settings:{gradeBands:{grade:string;minimum:number|string}[];admissionTemplate:{title?:string;openingLine?:string;body?:string;conditions?:string;signatoryName?:string;signatoryTitle?:string}} };
const SCHOOL='HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY, KANO';
const DEFAULT_ADMISSION_OPENING='Following your application for admission into this College, I am pleased to inform you that you have been offered provisional admission to study the programme stated below for the academic session indicated, subject to the conditions set out in this letter.';
const DEFAULT_ADMISSION_BODY='Please accept this offer by completing the College registration process and complying with all instructions issued by the Admissions Office. Keep this letter safely and present it whenever requested by the College. We congratulate you on your admission and wish you a successful course of study.';
const DEFAULT_ADMISSION_CONDITIONS=['The documents and information supplied with your application must be correct and are subject to verification. You may be required to present original credentials for verification.','You must satisfy the College’s approved entry requirements for the programme.','If it is discovered that you do not possess the required entry qualifications, the College reserves the right to withdraw this offer of admission.','This admission offer is personal to you and is not transferable to another person.','Any request to correct or change your name must be supported by acceptable legal documentation and approved by the College.','All approved fees and charges must be paid within the period stipulated by the College.','You may be required to demonstrate medical and physical fitness for the programme, including clinical placement, in accordance with College requirements.'];
const LEVELS=['100L','200L','300L'];
const PERMISSIONS=['students','courses','assessments','results','admissions','admins','settings','cbt'];
const ROLE_DEFAULTS:Record<string,string[]>={admin:['students','courses','assessments','results','admissions','cbt'],exam_officer:['students','assessments','results','cbt'],cbt_coordinator:['students','assessments','results','cbt'],admissions_officer:['students','admissions'],lecturer:['students','assessments','results'],department_admin:['students','courses','assessments','results','admissions'],provost:['students','courses','assessments','results','admissions']};
const emptyData:WorkspaceData={profile:{},courses:[],students:[],assessments:[],scores:[],academicResults:[],subjectResults:[],admissionLetters:[],packages:[],adminAccounts:[],adminCount:0,permissions:{},settings:{gradeBands:[],admissionTemplate:{}}};
const moneyDate=(v:string)=>v?new Date(v).toLocaleDateString('en-GB'):'—';
function parseStudentCsv(source:string):string[][]{const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;for(let i=0;i<source.length;i++){const ch=source[i];if(quoted){if(ch==='"'&&source[i+1]==='"'){cell+='"';i++;}else if(ch==='"')quoted=false;else cell+=ch;}else if(ch==='"'&&cell.length===0)quoted=true;else if(ch===','){row.push(cell);cell='';}else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&source[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell='';}else cell+=ch;}row.push(cell);if(row.some(v=>v.trim()))rows.push(row);return rows;}

export default function AcademicWorkspace({token,localAdminMode=false,initialSection='overview'}:{token:string;localAdminMode?:boolean;initialSection?:'overview'|'packages'|'officers'|'admins'}){
 const [section,setSection]=useState<Section>(()=>{const saved=sessionStorage.getItem('richest-academic-section') as Section|null;return initialSection!=='overview'?initialSection:saved&&['overview','registry','students','pin-management','courses','assessments','packages','results','admissions','officers','admins','settings'].includes(saved)?saved:'overview';});
 useEffect(()=>{if(initialSection!=='overview')setSection(initialSection);},[initialSection]);
 const [data,setData]=useState<WorkspaceData>(emptyData);
 const [departments,setDepartments]=useState<string[]>([]);
 const [subjects,setSubjects]=useState<SubjectRecord[]>([]);
 const [studentRegistrations,setStudentRegistrations]=useState<RegistrationRecord[]>([]);
 const [studentListView,setStudentListView]=useState<'levels'|'courses'>('levels');
 const [studentListLevel,setStudentListLevel]=useState('100L');
 const [studentListCourse,setStudentListCourse]=useState('all');
 const [studentListSubject,setStudentListSubject]=useState('all');
 const [studentImportReport,setStudentImportReport]=useState<{submitted:number;imported:number;rejected:number;rowErrors:{row:number;regNo:string;error:string}[]}|null>(null);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [error,setError]=useState('');
 const [search,setSearch]=useState('');
 const [levelFilter,setLevelFilter]=useState('all');
 const [courseFilter,setCourseFilter]=useState('all');
 const [departmentFilter,setDepartmentFilter]=useState('all');
 const [editingStudent,setEditingStudent]=useState<Student|null>(null);
 const [editingCourse,setEditingCourse]=useState<Course|null>(null);
 const [showStudentForm,setShowStudentForm]=useState(false);
 const [showCourseForm,setShowCourseForm]=useState(false);
 const [showDepartmentForm,setShowDepartmentForm]=useState(false);
 const [showSubjectForm,setShowSubjectForm]=useState(false);
 const [showAssessmentForm,setShowAssessmentForm]=useState(false);
 const [assessmentTypeChoice,setAssessmentTypeChoice]=useState<'Classwork'|'Assignment'|'Test (CA)'|'Semester Exam'>('Classwork');
 const [assessmentDelivery,setAssessmentDelivery]=useState<'paper'|'cbt'>('cbt');
 const [packageVersions,setPackageVersions]=useState<string[]>(['Windows 10','Windows 11']);
 const [packageMode,setPackageMode]=useState<'online'|'offline'|'both'>('both');
 const [packageStudentSelections,setPackageStudentSelections]=useState<Record<string,string[]>>({});
 const [packageSettings,setPackageSettings]=useState<Record<string,{duration:number;department:string;levels:string[];guards:string[];notifications:boolean;autoSubmit:boolean;autoLogout:boolean}>>({});
 const packageSetting=(a:Assessment)=>packageSettings[a.id]||{duration:a.duration_minutes||30,department:courseFor(a.course_id)?.department||'',levels:[a.level],guards:['tab_hidden','window_blur','fullscreen_exit','copy_attempt','paste_attempt','context_menu','developer_tools_shortcut'],notifications:true,autoSubmit:true,autoLogout:true};
 const updatePackageSetting=(id:string,patch:Partial<ReturnType<typeof packageSetting>>)=>setPackageSettings(old=>({ ...old,[id]:{...(old[id]||{duration:30,department:'',levels:[],guards:['tab_hidden','window_blur','fullscreen_exit','copy_attempt','paste_attempt','context_menu','developer_tools_shortcut'],notifications:true,autoSubmit:true,autoLogout:true}),...patch} }));
 const [questionDrafts,setQuestionDrafts]=useState<{text:string;options:string[];answer:number}[]>([{text:'',options:['','','','',''],answer:0}]);
 const [selectedResults,setSelectedResults]=useState<string[]>([]);
 const [openMenu,setOpenMenu]=useState<string|null>(()=>sessionStorage.getItem('richest-academic-menu')||'dashboard');
 const realtimeRefreshTimer=useRef<number|null>(null);
 const [resultLevelFilter,setResultLevelFilter]=useState('all');
 const [resultSessionFilter,setResultSessionFilter]=useState('all');
 const [resultSemesterFilter,setResultSemesterFilter]=useState('all');
 const [resultCourseFilter,setResultCourseFilter]=useState('all');
 const [printRecord,setPrintRecord]=useState<{kind:'result'|'admission'|'level-results'|'certificate';value:any}|null>(null);
 const [adminRole,setAdminRole]=useState('admin');
 const [selectedPermissions,setSelectedPermissions]=useState<string[]>(ROLE_DEFAULTS.admin);
 const [editingAdmin,setEditingAdmin]=useState<AdminAccount|null>(null);
 const [adminEditRole,setAdminEditRole]=useState('admin');
 const [adminEditPermissions,setAdminEditPermissions]=useState<string[]>([]);
 const [adminEditLevels,setAdminEditLevels]=useState<string[]>(['100L','200L','300L']);
 const [adminEditCourseIds,setAdminEditCourseIds]=useState<string[]>([]);
 const [officerPhotoFile,setOfficerPhotoFile]=useState<File|null>(null);
 const [officerPhotoPreview,setOfficerPhotoPreview]=useState('');
 const [officerCourseIds,setOfficerCourseIds]=useState<string[]>([]);
 const [officerLevels,setOfficerLevels]=useState<string[]>(['100L','200L','300L']);
 const [officerAuditTarget,setOfficerAuditTarget]=useState<AdminAccount|null>(null);
 const [officerAuditLogs,setOfficerAuditLogs]=useState<any[]>([]);
 const [officerAuditLoading,setOfficerAuditLoading]=useState(false);
 const [staffInviteRole,setStaffInviteRole]=useState('cbt_coordinator');
 const [staffInviteUrl,setStaffInviteUrl]=useState('');
 const [staffInviteBusy,setStaffInviteBusy]=useState(false);
 const [publicSiteContent,setPublicSiteContent]=useState<{broadcast:string;news:{tag:string;title:string;body:string}[];notifications:{title:string;body:string;date:string}[]}>({broadcast:'',news:[],notifications:[]});
 const [publicSiteLoading,setPublicSiteLoading]=useState(false);
 const [publicComments,setPublicComments]=useState<{id:string;display_name:string;comment_text:string;status:string;created_at:string}[]>([]);
 const [publicCommentsLoading,setPublicCommentsLoading]=useState(false);
 const [commentActionBusy,setCommentActionBusy]=useState<string|null>(null);
 const [admissionApplications,setAdmissionApplications]=useState<AdmissionApplication[]>([]);
 const [admissionApplicationsLoading,setAdmissionApplicationsLoading]=useState(false);
 const [admissionApplicationSearch,setAdmissionApplicationSearch]=useState('');
 const [admissionApplicationStatus,setAdmissionApplicationStatus]=useState('all');
 const [selectedAdmissionApplication,setSelectedAdmissionApplication]=useState<AdmissionApplication|null>(null);
 const [admissionReviewNote,setAdmissionReviewNote]=useState('');
 const [admissionReviewBusy,setAdmissionReviewBusy]=useState(false);
 const [newRegistrationNumber,setNewRegistrationNumber]=useState('');
 const [newRegistrationLevel,setNewRegistrationLevel]=useState('100L');
 const [newRegistrationSession,setNewRegistrationSession]=useState('');
 const [newRegistrationAcademicYear,setNewRegistrationAcademicYear]=useState('');
 const [newRegistrationSemester,setNewRegistrationSemester]=useState('First Semester');
 const [registrationCreateBusy,setRegistrationCreateBusy]=useState(false);
 const [registrationDecisionNotes,setRegistrationDecisionNotes]=useState<Record<string,string>>({});
 const [registrationDecisionBusy,setRegistrationDecisionBusy]=useState<string|null>(null);
 const [studentPinRecords,setStudentPinRecords]=useState<{id:string;regNo:string;name:string;department:string;course:string;level:string;session:string;pinStatus:string;isActive:boolean}[]>([]);
 const [studentPinLoading,setStudentPinLoading]=useState(false);
 const [studentPinSearch,setStudentPinSearch]=useState('');
 const [studentPinBusy,setStudentPinBusy]=useState<string|null>(null);
 const [issuedPinCredentials,setIssuedPinCredentials]=useState<{regNo:string;name:string;temporaryPin:string;department?:string;course?:string;level?:string}[]>([]);


 const loadData=useCallback(async(showLoading=false)=>{
  if(!token||localAdminMode)return;
  if(showLoading)setLoading(true);setError('');
  try{
   const result=await cloudRequest('/admin/academic/bootstrap',token);
   const permissions=result.permissions||{};
   const [departmentResult,subjectResult,registrationResult]=await Promise.all([
    permissions.courses?cloudRequest('/admin/academic/departments',token):Promise.resolve({departments:[]}),
    (permissions.courses||permissions.assessments)?cloudRequest('/admin/academic/subjects',token):Promise.resolve({subjects:[]}),
    permissions.admissions?cloudRequest('/admin/academic/student-registrations',token):Promise.resolve({registrations:[]})
   ]);
   setData({...emptyData,...result});
   setDepartments(Array.isArray(departmentResult.departments)?departmentResult.departments:[]);
   setSubjects(Array.isArray(subjectResult.subjects)?subjectResult.subjects:[]);
   setStudentRegistrations(Array.isArray(registrationResult.registrations)?registrationResult.registrations:[]);
  }catch(e){setError(e instanceof Error?e.message:'Could not load the academic workspace.');}
  finally{if(showLoading)setLoading(false);}
 },[token,localAdminMode]);

 useEffect(()=>{if(data.profile?.role!=='super_admin'||!token)return;let active=true;setPublicSiteLoading(true);void cloudRequest('/admin/public-site-content',token).then(r=>{if(active){const x=r.content||{};setPublicSiteContent({broadcast:String(x.broadcast||''),news:Array.isArray(x.news)?x.news:[],notifications:Array.isArray(x.notifications)?x.notifications:[]});}}).catch(e=>{if(active)announce(e instanceof Error?e.message:'Could not load public website content.');}).finally(()=>{if(active)setPublicSiteLoading(false)});return()=>{active=false}},[data.profile?.role,token]);
 useEffect(()=>{if(data.profile?.role!=='super_admin'||!token)return;let active=true;setPublicCommentsLoading(true);void cloudRequest('/admin/public-comments',token).then(r=>{if(active)setPublicComments(Array.isArray(r.comments)?r.comments:[])}).catch(e=>{if(active)announce(e instanceof Error?e.message:'Could not load public comments.');}).finally(()=>{if(active)setPublicCommentsLoading(false)});return()=>{active=false}},[data.profile?.role,token]);

 useEffect(()=>{if(section!=='admissions'||!token||localAdminMode||!data.permissions.admissions)return;let active=true;setAdmissionApplicationsLoading(true);const params=new URLSearchParams();if(admissionApplicationStatus!=='all')params.set('status',admissionApplicationStatus);if(admissionApplicationSearch.trim())params.set('search',admissionApplicationSearch.trim());void cloudRequest('/admin/admission-applications?'+params.toString(),token).then(r=>{if(active)setAdmissionApplications(Array.isArray(r.applications)?r.applications:[])}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Could not load admission applications.')}).finally(()=>{if(active)setAdmissionApplicationsLoading(false)});return()=>{active=false}},[section,token,localAdminMode,data.permissions.admissions,admissionApplicationStatus,admissionApplicationSearch]);
 useEffect(()=>{sessionStorage.setItem('richest-academic-section',section);},[section]);
 useEffect(()=>{if(section!=='pin-management'||!token||localAdminMode||!data.permissions.students)return;let active=true;setStudentPinLoading(true);void cloudRequest('/admin/student-pins',token).then(r=>{if(active)setStudentPinRecords(Array.isArray(r.students)?r.students:[])}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Could not load student PIN records.')}).finally(()=>{if(active)setStudentPinLoading(false)});return()=>{active=false}},[section,token,localAdminMode,data.permissions.students]);
 useEffect(()=>{if(openMenu)sessionStorage.setItem('richest-academic-menu',openMenu);},[openMenu]);
 useEffect(()=>{
  if(!token||localAdminMode){setLoading(false);return;}
  void loadData(true);
  const stop=subscribeAcademicChanges(token,()=>{
   if(realtimeRefreshTimer.current!==null)window.clearTimeout(realtimeRefreshTimer.current);
   realtimeRefreshTimer.current=window.setTimeout(()=>{realtimeRefreshTimer.current=null;void loadData(false);},700);
  });
  return ()=>{if(realtimeRefreshTimer.current!==null){window.clearTimeout(realtimeRefreshTimer.current);realtimeRefreshTimer.current=null;}stop();};
 },[token,localAdminMode,loadData]);

 const request=async(path:string,body?:unknown,method:'POST'|'PUT'|'DELETE'='POST')=>cloudRequest('/admin/academic'+path,token,body,method);
 const announce=(message:string)=>{setNotice(message);window.setTimeout(()=>setNotice(''),4200);};
 const can=(key:string)=>Boolean(data.permissions[key]);
 const students=data.students||[];
 const courses=data.courses||[];
 const assessments=data.assessments||[];
 const results=data.academicResults||[];
 const subjectResults=data.subjectResults||[];
 const activeStudents=students.filter(s=>s.isActive);
 const filteredStudents=useMemo(()=>students.filter(s=>
  (levelFilter==='all'||s.level===levelFilter)&&
  (departmentFilter==='all'||s.department===departmentFilter)&&
  (courseFilter==='all'||courses.find(c=>c.id===courseFilter)?.name===s.courseOfStudy)&&
  (s.regNo+' '+s.name+' '+s.courseOfStudy).toLowerCase().includes(search.toLowerCase())
 ),[students,courses,levelFilter,courseFilter,departmentFilter,search]);
 const studentFor=(id:string)=>students.find(s=>s.id===id);
 const courseFor=(id:string)=>courses.find(c=>c.id===id);
 const selectedPrintStudent=printRecord?.kind==='result'||printRecord?.kind==='admission'||printRecord?.kind==='certificate'?studentFor(printRecord.value.student_id):undefined;
 const filteredResults=useMemo(()=>results.filter(r=>(resultLevelFilter==='all'||r.level===resultLevelFilter)&&(resultSessionFilter==='all'||r.academic_session===resultSessionFilter)&&(resultSemesterFilter==='all'||r.semester===resultSemesterFilter)&&(resultCourseFilter==='all'||r.course_id===resultCourseFilter)),[results,resultLevelFilter,resultSessionFilter,resultSemesterFilter,resultCourseFilter]);
 const printLevelResults=(level:string)=>setPrintRecord({kind:'level-results',value:{level,academic_session:resultSessionFilter,semester:resultSemesterFilter,course_id:resultCourseFilter}});

 const importStudentsCsv=async(e:ChangeEvent<HTMLInputElement>)=>{
  const file=e.target.files?.[0];if(!file)return;
  e.target.value='';if(file.size>1024*1024){announce('CSV file must be smaller than 1 MB.');return;}setBusy(true);setStudentImportReport(null);
  try{
   const parsed=parseStudentCsv(await file.text());
   if(parsed.length<2)throw new Error('CSV file is empty or contains only its header.');
   const headers=parsed[0].map(h=>h.replace(/^\uFEFF/,'').trim().toLowerCase().replace(/[\s-]+/g,'_'));
   const column=(names:string[])=>headers.findIndex(h=>names.includes(h));
   const regCol=column(['registration_number','registration_no','reg_no','regno','matric_no','matric_number']);
   const nameCol=column(['full_name','student_name','name']);
   const courseCol=column(['course','course_of_study','course_code','course_name']);
   const levelCol=column(['level','student_level']);
   const sessionCol=column(['session','academic_session']);
   if([regCol,nameCol,courseCol,levelCol,sessionCol].some(i=>i<0))throw new Error('Required CSV headers: registration_number, full_name, course, level, session.');
   const get=(cells:string[],index:number)=>index<0?'':String(cells[index]||'').trim();
   const rows=parsed.slice(1).filter(cells=>cells.some(v=>v.trim())).map(cells=>({regNo:get(cells,regCol),name:get(cells,nameCol),course:get(cells,courseCol),level:get(cells,levelCol),session:get(cells,sessionCol),academicYear:get(cells,column(['academic_year'])),photoUrl:get(cells,column(['photo_url','photo']))}));
   if(!rows.length)throw new Error('No student data rows were found in the CSV.');
   const result=await request('/students/import',{rows});
   setStudentImportReport({submitted:Number(result.submitted)||rows.length,imported:Number(result.imported)||0,rejected:Number(result.rejected)||0,rowErrors:Array.isArray(result.rowErrors)?result.rowErrors:[]});
   await loadData();announce((Number(result.imported)||0)+' student records imported; '+(Number(result.rejected)||0)+' rows need correction.');
  }catch(err){announce(err instanceof Error?err.message:'CSV import failed.');}
  finally{setBusy(false);}
 };
 const downloadStudentCsvTemplate=()=>{
  const csv='registration_number,full_name,course,level,session,academic_year,photo_url';
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download='RICHEST-student-register-template.csv';anchor.click();URL.revokeObjectURL(url);
 };
 const resetStudentPin=async(student:{id:string;regNo:string;name:string})=>{
  if(!window.confirm('Reset the portal PIN for '+student.name+' ('+student.regNo+')? The student will be required to create a new private 4-digit PIN.'))return;
  setStudentPinBusy(student.id);setIssuedPinCredentials([]);
  try{const r=await cloudRequest('/admin/student-pins/'+student.id+'/reset',token,{});if(!r.temporaryPin)throw new Error('The server did not return a temporary PIN.');setIssuedPinCredentials([{regNo:r.regNo||student.regNo,name:r.name||student.name,temporaryPin:String(r.temporaryPin)}]);setStudentPinRecords(old=>old.map(x=>x.id===student.id?{...x,pinStatus:'Reset required'}:x));announce('Temporary PIN generated. Share it privately; the student must replace it at next login.');}
  catch(e){announce(e instanceof Error?e.message:'Student PIN reset failed.');}
  finally{setStudentPinBusy(null);}
 };
 const issuePendingStudentPins=async()=>{
  if(!window.confirm('Generate one-time temporary PINs for all active students requiring PIN setup or reset in your permitted scope?'))return;
  setStudentPinBusy('bulk');setIssuedPinCredentials([]);
  try{const r=await cloudRequest('/admin/student-pins/bulk-issue',token,{});const rows=Array.isArray(r.issued)?r.issued:[];setIssuedPinCredentials(rows);setStudentPinRecords(old=>old.map(x=>rows.some((p:any)=>p.regNo===x.regNo)?{...x,pinStatus:'Reset required'}:x));announce(String(r.count||rows.length)+' temporary PINs generated. Download and share each privately.');}
  catch(e){announce(e instanceof Error?e.message:'Bulk PIN issue failed.');}
  finally{setStudentPinBusy(null);}
 };
 const downloadIssuedPins=()=>{
  if(!issuedPinCredentials.length)return;
  const quote=(v:unknown)=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const csv=['Registration Number,Student Name,Department,Course,Level,Temporary PIN',...issuedPinCredentials.map(x=>[x.regNo,x.name,x.department||'',x.course||'',x.level||'',x.temporaryPin].map(quote).join(','))].join('\r\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='RICHEST-temporary-student-PINs.csv';a.click();URL.revokeObjectURL(url);
 };
 const saveStudent=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const form=e.currentTarget;const f=new FormData(form);
  const payload={regNo:String(f.get('regNo')||'').trim().toUpperCase(),name:String(f.get('name')||'').trim(),courseId:String(f.get('courseId')||''),courseOfStudy:courseFor(String(f.get('courseId')||''))?.name||'',level:String(f.get('level')||''),session:String(f.get('session')||''),academicYear:String(f.get('academicYear')||''),isActive:f.get('isActive')==='on'};
  setBusy(true);try{await request('/students',payload);await loadData();setShowStudentForm(false);setEditingStudent(null);announce('Student record saved to Supabase.');}catch(e){announce(e instanceof Error?e.message:'Student could not be saved.');}finally{setBusy(false);}
 };
 const deactivateStudent=async(student:Student)=>{
  if(!window.confirm('Deactivate '+student.name+' ('+student.regNo+')?'))return;
  setBusy(true);try{await request('/students/'+encodeURIComponent(student.regNo),undefined,'DELETE');await loadData();announce('Student record deactivated.');}catch(e){announce(e instanceof Error?e.message:'Could not deactivate student.');}finally{setBusy(false);}
 };
 const saveCourse=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const f=new FormData(e.currentTarget);const payload={code:String(f.get('code')||'').trim(),name:String(f.get('name')||'').trim(),department:String(f.get('department')||'').trim(),description:String(f.get('description')||'').trim(),facultyName:String(f.get('facultyName')||'').trim(),departmentCode:String(f.get('departmentCode')||'').trim(),officialProgrammeCode:String(f.get('officialProgrammeCode')||'').trim(),qualification:String(f.get('qualification')||'').trim(),durationYears:String(f.get('durationYears')||'')?Number(f.get('durationYears')):null};
  setBusy(true);try{await request(editingCourse?'/courses/'+editingCourse.id:'/courses',payload,editingCourse?'PUT':'POST');await loadData();setShowCourseForm(false);setEditingCourse(null);announce(editingCourse?'Course programme details updated.':'Course created.');}catch(e){announce(e instanceof Error?e.message:'Course could not be saved.');}finally{setBusy(false);}
 };

 const saveDepartment=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const form=e.currentTarget;const name=String(new FormData(form).get('name')||'').trim();if(!name)return;
  setBusy(true);try{const result=await request('/departments',{name});setDepartments(Array.isArray(result.departments)?result.departments:[]);form.reset();setShowDepartmentForm(false);announce('Department added.');}catch(err){announce(err instanceof Error?err.message:'Department could not be added.');}finally{setBusy(false);}
 };
 const saveSubject=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const f=new FormData(e.currentTarget);const payload={courseId:String(f.get('courseId')||''),subjectCode:String(f.get('subjectCode')||''),subjectName:String(f.get('subjectName')||''),level:String(f.get('level')||'100L'),session:String(f.get('session')||'2025/2026'),semester:String(f.get('semester')||'First Semester'),creditUnits:Number(f.get('creditUnits')||3),durationHours:Number(f.get('durationHours')||1)};
  setBusy(true);try{const result=await request('/subjects',payload);setSubjects(old=>[...old,result.subject].sort((a,b)=>a.subject_code.localeCompare(b.subject_code)));setShowSubjectForm(false);announce('Subject added to the selected course.');}catch(err){announce(err instanceof Error?err.message:'Subject could not be added.');}finally{setBusy(false);}
 };
 const toggleCourse=async(course:Course)=>{
  setBusy(true);try{await request('/courses/'+course.id,{isActive:!course.is_active},'PUT');await loadData();announce('Course status updated.');}catch(e){announce(e instanceof Error?e.message:'Course status could not be updated.');}finally{setBusy(false);}
 };
 const saveAssessment=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const f=new FormData(e.currentTarget);
  const deliveryMode='cbt';
  const questions=deliveryMode==='cbt'?questionDrafts.filter(q=>q.text.trim()).map(q=>({text:q.text.trim(),options:q.options.map(option=>option.trim()),answer:q.answer})):[];
  const assessmentType=String(f.get('assessmentType')||'');
  if(assessmentType==='Semester Exam'&&!questions.length){announce('Add at least one CBT question for the Semester Exam.');return;}
  if(deliveryMode==='cbt'&&questions.some(q=>!q.text||q.options.length!==5||q.options.some(option=>!option)||!Number.isInteger(q.answer)||q.answer<0||q.answer>=q.options.length)){announce('Complete each question and all five options A–E, then mark one correct answer.');return;}
  const payload={title:String(f.get('title')||''),assessmentType:String(f.get('assessmentType')||''),resultComponent:String(f.get('resultComponent')||''),subjectId:String(f.get('subjectId')||'')||null,courseId:String(f.get('courseId')||''),level:String(f.get('level')||''),academicSession:String(f.get('academicSession')||''),semester:String(f.get('semester')||'First Semester'),durationMinutes:Number(f.get('durationMinutes')||0)||null,maxMarks:Number(f.get('maxMarks')||0),maxAttempts:Number(f.get('maxAttempts')||1),shuffleQuestions:f.get('shuffleQuestions')==='on',shuffleOptions:f.get('shuffleOptions')==='on',startsAt:String(f.get('startsAt')||'')||null,endsAt:String(f.get('endsAt')||'')||null,status:String(f.get('status')||'Scheduled'),instructions:String(f.get('instructions')||''),deliveryMode,questions};
  setBusy(true);try{await request('/assessments',payload);await loadData();setShowAssessmentForm(false);setQuestionDrafts([{text:'',options:['','','','',''],answer:0}]);setAssessmentDelivery('cbt');announce(questions.length?'CBT assessment saved and submitted for Super Admin package approval.':'Manual assessment saved for mark entry; no CBT package is required.');}catch(e){announce(e instanceof Error?e.message:'Assessment could not be created.');}finally{setBusy(false);}
 };
 const approvePackage=async(a:Assessment)=>{
  if(!window.confirm('Approve '+a.title+' for CBT package generation?'))return;
  setBusy(true);try{await request('/assessments/'+a.id+'/approve-package',{},'POST');await loadData();announce('CBT package approved. You can now generate Windows packages.');}catch(e){announce(e instanceof Error?e.message:'Package approval failed.');}finally{setBusy(false);}
 };
 const downloadExistingPackage=async(p:any)=>{
  if(p.mode==='online'){announce('This is an online-only package. The assessment is published in the secure cloud and does not need a local exam-data file.');return;}
  setBusy(true);try{const result=await cloudRequest('/admin/academic/packages/'+p.id,token);const blob=new Blob([JSON.stringify(result.payload,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='RICHEST-CBT-PACKAGE-'+p.id+'.json';link.click();URL.revokeObjectURL(url);announce('Saved CBT package downloaded.');}catch(e){announce(e instanceof Error?e.message:'Could not download this package.');}finally{setBusy(false);}
 };
 const generatePackage=async(a:Assessment,studentRegNos?:string[])=>{
  if(!packageVersions.length){announce('Select at least one Windows version.');return;}
  const settings=packageSetting(a);
  if(!Number.isFinite(settings.duration)||settings.duration<1||settings.duration>600){announce('Exam duration must be between 1 and 600 minutes.');return;}
  if(!settings.levels.length){announce('Select at least one student level.');return;}
  if(!studentRegNos?.length){announce('Select at least one student.');return;}
  setBusy(true);try{const result=await request('/assessments/'+a.id+'/generate-package',{windowsVersions:packageVersions,mode:packageMode,studentRegNos,packageSettings:settings});if(result.payload){const blob=new Blob([JSON.stringify(result.payload,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='RICHEST-CBT-'+a.id+'-'+packageMode.toUpperCase()+'.json';link.click();URL.revokeObjectURL(url);}await loadData();announce(packageMode==='online'?'Online CBT exam published securely for '+(result.package?.windows_versions||packageVersions).join(', ')+'. Students will receive it after entering their registration details.':'Exam data package generated with '+result.payload.candidates.length+' student records. Download it and import it into the Windows CBT application.');}catch(e){announce(e instanceof Error?e.message:'Windows package generation failed.');}finally{setBusy(false);}
 };
 const adjustAssessmentMarks=async(a:Assessment)=>{
  if(data.profile?.role!=='super_admin')return;
  const raw=window.prompt('Set maximum marks for '+a.title+'. C/A assessments share a 30-mark budget; Semester Exam stays at 70.',String(a.max_marks));
  if(raw===null)return;const maxMarks=Number(raw);
  if(!Number.isFinite(maxMarks)||maxMarks<=0){announce('Enter a valid maximum mark.');return;}
  setBusy(true);try{await request('/assessments/'+a.id,{maxMarks},'PUT');await loadData();announce('Assessment maximum updated. The shared C/A total cannot exceed 30.');}catch(e){announce(e instanceof Error?e.message:'Assessment maximum could not be updated.');}finally{setBusy(false);}
 };
 const updateAssessment=async(a:Assessment,status:string)=>{
  setBusy(true);try{await request('/assessments/'+a.id,{status},'PUT');await loadData();announce('Assessment status updated.');}catch(e){announce(e instanceof Error?e.message:'Assessment update failed.');}finally{setBusy(false);}
 };
 const saveScore=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const form=e.currentTarget;const f=new FormData(form);
  const payload={assessmentId:String(f.get('assessmentId')||''),studentId:String(f.get('studentId')||''),score:Number(f.get('score')||0),remarks:String(f.get('remarks')||'')};
  setBusy(true);try{await request('/scores',payload);await loadData();form.reset();announce('Score saved; academic total and grade recalculated.');}catch(e){announce(e instanceof Error?e.message:'Score could not be saved.');}finally{setBusy(false);}
 };
 const publishResults=async()=>{
  if(!selectedResults.length)return;
  if(!window.confirm('Publish '+selectedResults.length+' official result(s)? Published results will appear in the official result register.'))return;
  setBusy(true);try{const r=await request('/results/publish',{resultIds:selectedResults});await loadData();setSelectedResults([]);announce((r.published||0)+' result(s) published.');}catch(e){announce(e instanceof Error?e.message:'Results could not be published.');}finally{setBusy(false);}
 };
 const issueAdmission=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const f=new FormData(e.currentTarget);
  const payload={regNo:String(f.get('regNo')||''),courseId:String(f.get('courseId')||''),entryLevel:String(f.get('entryLevel')||''),academicSession:String(f.get('academicSession')||''),signatoryName:String(f.get('signatoryName')||'The Registrar'),signatoryTitle:String(f.get('signatoryTitle')||'Registrar')};
  setBusy(true);try{const r=await request('/admissions',payload);await loadData();announce('Admission letter issued: '+r.letter.reference_no+'. The issued-letter register has been refreshed.');}catch(e){announce(e instanceof Error?e.message:'Admission letter could not be issued.');}finally{setBusy(false);}
 };
 const issueCertificate=(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const f=new FormData(e.currentTarget);const student=students.find(s=>s.regNo===String(f.get('regNo')||''));if(!student){announce('Select a valid registered student.');return;}
  const course=courses.find(c=>c.name===student.courseOfStudy);if(!course){announce('The student course is missing from the official course register.');return;}
  setPrintRecord({kind:'certificate',value:{student_id:student.id,course_id:course.id,certificate_number:String(f.get('certificateNumber')||'').trim(),qualification:String(f.get('qualification')||'').trim(),classification:String(f.get('classification')||'').trim(),completion_year:String(f.get('completionYear')||'').trim(),award_date:String(f.get('awardDate')||'').trim(),signatory_name:String(f.get('signatoryName')||'The Registrar').trim(),signatory_title:String(f.get('signatoryTitle')||'Registrar').trim()}});
 };
 const createAdmin=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const form=e.currentTarget;const f=new FormData(form);
  const permissions=Object.fromEntries(PERMISSIONS.map(k=>[k,f.get('perm_'+k)==='on']));
  const payload={email:String(f.get('email')||''),password:String(f.get('password')||''),role:adminRole,displayName:String(f.get('displayName')||''),assignedDepartment:String(f.get('assignedDepartment')||''),assignedCourseId:String(f.get('assignedCourseId')||'')||null,permissions};
  setBusy(true);try{await request('/admins',payload);await loadData();form.reset();announce('Administrator account created.');}catch(e){announce(e instanceof Error?e.message:'Administrator account could not be created.');}finally{setBusy(false);}
 };
 const generateStaffInvite=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const f=new FormData(e.currentTarget);
  setStaffInviteBusy(true);setStaffInviteUrl('');
  try{
   const result=await request('/staff-invites',{role:staffInviteRole,assignedDepartment:String(f.get('inviteDepartment')||''),assignedCourseId:String(f.get('inviteCourseId')||'')||null,assignedLevels:LEVELS,validDays:Number(f.get('validDays')||7)});
   const token=String(result.invite?.token||'');if(!token)throw new Error('The server did not return a registration token.');
   const url=window.location.origin+window.location.pathname+'?staffInvite='+encodeURIComponent(token);
   setStaffInviteUrl(url);announce('Single-use staff registration link generated. Copy and send it to the intended staff member.');
  }catch(e){announce(e instanceof Error?e.message:'Could not generate staff registration link.');}
  finally{setStaffInviteBusy(false);}
 };
 const createExamOfficer=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const form=e.currentTarget;const f=new FormData(form);
  if(!officerCourseIds.length||!officerLevels.length){announce('Assign at least one Health Science course and one level to this Exam Officer.');return;}
  const assignments=officerCourseIds.flatMap(courseId=>officerLevels.map(level=>({courseId,level})));
  const permissions={students:true,assessments:true,results:true,cbt:true,courses:false,admissions:false,admins:false,settings:false};
  const payload={email:String(f.get('email')||''),password:String(f.get('password')||''),role:'exam_officer',displayName:String(f.get('displayName')||''),staffId:String(f.get('staffId')||''),phone:String(f.get('phone')||''),assignedDepartment:String(f.get('assignedDepartment')||''),assignedLevels:officerLevels,assignments,permissions};
  setBusy(true);
  try{
   const created=await request('/admins',payload);
   if(officerPhotoFile)await uploadOfficerAvatar(created.admin.user_id,officerPhotoFile,token);
   await loadData();form.reset();setOfficerPhotoFile(null);setOfficerPhotoPreview('');setOfficerCourseIds([]);setOfficerLevels(['100L','200L','300L']);
   announce('Exam Officer registered and awaiting Super Admin activation; course/level assignments saved'+(officerPhotoFile?' and photo uploaded.':'.'));
  }catch(e){announce(e instanceof Error?e.message:'Exam Officer account could not be created.');}
  finally{setBusy(false);}
 };
 const viewOfficerAudit=async(a:AdminAccount)=>{
  setOfficerAuditTarget(a);setOfficerAuditLoading(true);setOfficerAuditLogs([]);
  try{const r=await cloudRequest('/admin/academic/admins/'+a.user_id+'/audit',token);setOfficerAuditLogs(r.logs||[]);}
  catch(e){announce(e instanceof Error?e.message:'Could not load staff activity audit.');}
  finally{setOfficerAuditLoading(false);}
 };
 const setOfficerPhoto=(file?:File)=>{
  if(!file){setOfficerPhotoFile(null);setOfficerPhotoPreview('');return;}
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024){announce('Choose a JPG, PNG or WebP photo up to 5 MB.');return;}
  setOfficerPhotoFile(file);setOfficerPhotoPreview(URL.createObjectURL(file));
 };
 const saveAcademicSettings=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const f=new FormData(e.currentTarget);
  const gradeBands=['A','B','C','D','E','F'].map(grade=>({grade,minimum:String(f.get('grade_'+grade)||'').trim()})).filter(x=>x.minimum!=='').map(x=>({grade:x.grade,minimum:Number(x.minimum)}));
  if(gradeBands.some(x=>!Number.isFinite(x.minimum)||x.minimum<0||x.minimum>100)||new Set(gradeBands.map(x=>x.minimum)).size!==gradeBands.length){announce('Grade thresholds must be unique percentages between 0 and 100.');return;}
  const admissionTemplate={title:String(f.get('letterTitle')||'PROVISIONAL OFFER OF ADMISSION'),openingLine:String(f.get('openingLine')||DEFAULT_ADMISSION_OPENING),body:String(f.get('letterBody')||DEFAULT_ADMISSION_BODY),conditions:String(f.get('admissionConditions')||DEFAULT_ADMISSION_CONDITIONS.join('\n')),signatoryName:String(f.get('defaultSignatory')||'The Registrar'),signatoryTitle:String(f.get('defaultSignatoryTitle')||'Registrar')};
  setBusy(true);try{await request('/settings',{gradeBands,admissionTemplate},'PUT');await loadData();announce('Grading policy and admission letter template saved. Draft grades have been recalculated.');}catch(e){announce(e instanceof Error?e.message:'Academic settings could not be saved.');}finally{setBusy(false);}
 };
 const savePublicSiteContent=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const f=new FormData(e.currentTarget);
  const news=[0,1,2].map(i=>({tag:String(f.get('newsTag'+i)||'COLLEGE NEWS'),title:String(f.get('newsTitle'+i)||''),body:String(f.get('newsBody'+i)||'')})).filter(x=>x.title.trim()&&x.body.trim());
  const notifications=[0,1,2].map(i=>({title:String(f.get('noticeTitle'+i)||''),body:String(f.get('noticeBody'+i)||''),date:new Date().toISOString().slice(0,10)})).filter(x=>x.title.trim()&&x.body.trim());
  setBusy(true);try{const r=await cloudRequest('/admin/public-site-content',token,{broadcast:String(f.get('broadcast')||''),news,notifications},'PUT');const x=r.content||{};setPublicSiteContent({broadcast:x.broadcast||'',news:x.news||[],notifications:x.notifications||[]});announce('Public website news, broadcast and notifications published.');}catch(e){announce(e instanceof Error?e.message:'Public website content could not be saved.');}finally{setBusy(false);}
 };
 const moderatePublicComment=async(id:string,status:'approved'|'rejected'|'hidden')=>{
  setCommentActionBusy(id);try{await cloudRequest('/admin/public-comments',token,{id,status});setPublicComments(old=>old.map(item=>item.id===id?{...item,status}:item));announce(status==='approved'?'Comment approved and published.':status==='hidden'?'Published comment hidden.':'Comment rejected.');}
  catch(e){announce(e instanceof Error?e.message:'Comment moderation failed.');}
  finally{setCommentActionBusy(null);}
 };
 const saveAdminEdit=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();if(!editingAdmin)return;const f=new FormData(e.currentTarget);
  const payload={role:adminEditRole,displayName:String(f.get('displayName')||''),assignedDepartment:String(f.get('assignedDepartment')||''),assignedCourseId:String(f.get('assignedCourseId')||'')||null,staffId:String(f.get('staffId')||''),phone:String(f.get('phone')||''),assignedLevels:adminEditLevels,assignments:adminEditCourseIds.flatMap(courseId=>adminEditLevels.map(level=>({courseId,level}))),status:String(f.get('status')||'active'),permissions:Object.fromEntries(PERMISSIONS.map(p=>[p,adminEditPermissions.includes(p)]))};
  setBusy(true);try{await request('/admins/'+editingAdmin.user_id,payload,'PUT');await loadData();setEditingAdmin(null);announce('Administrator access and permissions updated.');}catch(e){announce(e instanceof Error?e.message:'Administrator could not be updated.');}finally{setBusy(false);}
 };
 const beginAdminEdit=(a:AdminAccount)=>{
  setEditingAdmin(a);setAdminEditRole(a.role);setAdminEditPermissions(PERMISSIONS.filter(p=>a.permissions?.[p]));setAdminEditLevels(a.assigned_levels||['100L','200L','300L']);setAdminEditCourseIds([...new Set((a.assignments||[]).map(x=>x.course_id))]);
 };
 const reviewStaffAccount=async(a:AdminAccount,status:'active'|'rejected')=>{
  const action=status==='active'?'approve':'reject';
  if(!window.confirm((status==='active'?'Approve':'Reject')+' staff registration for '+a.display_name+' ('+a.email+')?'))return;
  setBusy(true);
  try{
   await request('/admins/'+a.user_id,{status},'PUT');
   await loadData();
   announce(status==='active'?'Staff account approved. The staff member can now sign in.':'Staff registration rejected. The account cannot sign in.');
  }catch(e){announce(e instanceof Error?e.message:'Staff review action failed.');}
  finally{setBusy(false);}
 };
 const toggleAdmin=async(a:AdminAccount)=>{
  if(!['active','suspended'].includes(a.status))return;
  const next=a.status==='active'?'suspended':'active';
  if(!window.confirm((next==='suspended'?'Suspend ':'Reactivate ')+a.email+'?'))return;
  setBusy(true);try{await request('/admins/'+a.user_id,{status:next},'PUT');await loadData();announce('Administrator status updated.');}catch(e){announce(e instanceof Error?e.message:'Administrator status update failed.');}finally{setBusy(false);}
 };
 const sectionItems:{id:Section;label:string;icon:any;permission?:string}[]=[
  {id:'overview',label:'Overview',icon:LayoutDashboard},{id:'registry',label:'Academic Registry Audit',icon:Building2}, {id:'students',label:'Students',icon:Users,permission:'students'},{id:'pin-management',label:'Student PIN Management',icon:ShieldCheck,permission:'students'},
  {id:'courses',label:'Courses',icon:BookOpen,permission:'courses'},{id:'assessments',label:'Classwork & Exams',icon:ClipboardCheck,permission:'assessments'},{id:'packages',label:'CBT Packages',icon:Download,permission:'cbt'},
  {id:'results',label:'Results',icon:Award,permission:'results'},{id:'admissions',label:'Admissions',icon:FileBadge,permission:'admissions'},
  {id:'officers',label:'Staff Management',icon:ShieldCheck,permission:'admins'},{id:'admins',label:'Admin Accounts',icon:ShieldCheck,permission:'admins'},{id:'settings',label:'System Settings',icon:Building2,permission:'settings'}
 ];
 const availableSections=sectionItems.filter(x=>(!x.permission||can(x.permission))&&(x.id!=='registry'||data.profile?.role==='super_admin'));
 const menuGroups=[
  {id:'dashboard',label:'Dashboard',icon:LayoutDashboard,items:['overview']},
  {id:'students',label:'Students',icon:Users,items:['registry','students','pin-management','courses']},
  {id:'academics',label:'Academics',icon:ClipboardCheck,items:['assessments','packages']},
  {id:'results',label:'Results',icon:Award,items:['results']},
  {id:'administration',label:'Administration',icon:ShieldCheck,items:['admissions','officers','admins','settings']}
 ].map(group=>({...group,items:availableSections.filter(item=>group.items.includes(item.id))})).filter(group=>group.items.length);
 const activeMenu=menuGroups.find(group=>group.id===openMenu);
 const pageTitle=sectionItems.find(x=>x.id===section)?.label||'Overview';

 if(localAdminMode)return <section className="academic-shell"><div className="academic-offline"><ShieldCheck size={34}/><h2>Academic cloud workspace requires online admin access</h2><p>The Windows CBT offline workspace remains available on this computer. Connect to the internet and sign in to the secure cloud administrator account to manage college-wide students, courses, academic results and admission letters.</p></div></section>;
 if(!token)return <section className="academic-shell"><div className="academic-offline"><ShieldCheck size={34}/><h2>Secure administrator session required</h2><p>Sign in again to access the academic workspace.</p></div></section>;

 return <section className="academic-shell">
  <header className="academic-heading">
   <div><p className="academic-kicker">RICHEST • ACADEMIC MANAGEMENT</p><h1>{pageTitle}</h1><p>{SCHOOL}</p></div>
   <div className="academic-heading-actions"><div className="academic-user-profile"><span className="academic-user-photo">{data.profile?.photoUrl?<img src={data.profile.photoUrl} alt={data.profile.displayName||'Signed-in user'}/>:String(data.profile?.displayName||data.profile?.email||'A').slice(0,1).toUpperCase()}</span><span><b>{data.profile?.displayName||data.profile?.email||'Administrator'}</b><small>{String(data.profile?.role||'ADMIN').replace(/_/g,' ').toUpperCase()}</small></span></div><span className="academic-role"><ShieldCheck size={14}/>{String(data.profile?.role||'ADMIN') .replace(/_/g,' ').toUpperCase()}</span><button className="academic-icon-button" onClick={()=>void loadData()} title="Refresh records"><RefreshCw size={17}/></button></div>
  </header>
  <nav className="academic-nav" aria-label="Administrator sections">{menuGroups.map(group=><button type="button" key={group.id} className={group.items.some(item=>item.id===section)?'active':''} aria-expanded={openMenu===group.id} onClick={()=>setOpenMenu(openMenu===group.id?null:group.id)}><group.icon size={16}/><span>{group.label}</span><span className="academic-tab-caret">⌄</span></button>)}</nav>
  {activeMenu&&<div className="academic-subnav" role="group" aria-label={activeMenu.label+' menu'}>{activeMenu.items.map(item=><button type="button" key={item.id} className={section===item.id?'active':''} onClick={()=>{setSection(item.id);setOpenMenu(activeMenu.id);}}><item.icon size={15}/>{item.label}</button>)}</div>}
  {notice&&<div className="academic-toast"><CheckCircle2 size={16}/>{notice}<button onClick={()=>setNotice('')}><X size={14}/></button></div>}
  {error&&<div className="academic-error"><Ban size={16}/>{error}<button onClick={()=>void loadData(true)}>Retry</button></div>}
  {loading?<div className="academic-loading"><RefreshCw className="spin" size={24}/> Loading secure academic records…</div>:<>
   {section==='overview'&&<div className="academic-content">
    <div className="academic-welcome"><div><span>ACADEMIC SESSION MANAGEMENT</span><h2>Institutional Academic Control Centre</h2><p>Manage student records, paper assessments, Windows CBT examinations, official results and admission documents from the tabs above.</p></div><div className="academic-welcome-mark"><GraduationCap size={48}/></div></div>
    <div className="academic-overview-metrics"><div><span>Total Students (100L–300L)</span><b>{students.length}</b></div><div><span>Health Science Courses</span><b>{courses.length}</b></div><div><span>Registered Staff Accounts</span><b>{data.adminAccounts.filter(a=>a.role!=='super_admin').length}</b></div><div><span>Active Classwork / Tests / Exams</span><b>{assessments.filter(a=>a.status==='Active').length}</b></div><div><span>Computed / Published Results</span><b>{results.length} / {results.filter(r=>r.status==='Published').length}</b></div><div><span>Issued Admission Letters</span><b>{data.admissionLetters.length}</b></div></div>
    <div className="academic-overview-summary"><h2>Academic Overview</h2><p>Student distribution across the three approved levels</p><div className="academic-level-summary">{LEVELS.map(level=><div key={level}><span>{level}</span><b>{students.filter(s=>s.level===level).length}</b><small>registered students</small></div>)}</div><div className="academic-overview-status"><span><i/> Supabase database connected</span><span><i/> Realtime refresh enabled</span><span><i/> Role-based access active</span><small>Signed in as {data.profile?.email||'RICHEST administrator'}</small></div></div>
   </div>}
   {section==='registry'&&data.profile?.role==='super_admin'&&<div className="academic-content">
    <div className="academic-section-title"><div><h2>Academic Registry — Readiness Audit</h2><p>Super Admin read-only view of the active CBT registry and normalized-registry migration readiness.</p></div><span className="academic-role">READ ONLY</span></div>
    <div className="academic-import-report" role="note"><b>Production safety status</b><span>The normalized legacy academic tables are not yet the operational student registry. No student import, PIN migration, score change or curriculum rewrite is performed from this screen.</span></div>
    <div className="academic-overview-metrics">
     <div><span>Active CBT Courses</span><b>{courses.length}</b></div>
     <div><span>Active CBT Subjects</span><b>{subjects.filter(x=>x.is_active).length}</b></div>
     <div><span>Student Records in Workspace</span><b>{students.length}</b></div>
     <div><span>Official Academic Session</span><b>{data.activeAcademicSession||'Not configured'}</b></div>
    </div>
    <div className="academic-overview-summary">
     <h2>Registry migration blockers</h2>
     <p>Verified production audit snapshot — 26 December 2026. Counts below are audit evidence, not live staging queries.</p>
     <div className="academic-level-summary">
      <div><span>Roster staging rows</span><b>72</b><small>42 imported 100L · 13 imported 200L · 16 review · 1 draft</small></div>
      <div><span>Candidate records</span><b>55</b><small>100L and 200L in audited snapshot; no 300L candidate found</small></div>
      <div><span>Normalized student rows</span><b>0</b><small>Legacy normalized student table was empty</small></div>
     </div>
    </div>
    <div className="academic-overview-summary">
     <h2>Programme metadata review</h2>
     <p>Courses are shown from the existing CBT course records. Missing official fields require college confirmation before registry migration.</p>
     <div className="academic-table-wrap"><table className="academic-table"><thead><tr><th>Code</th><th>Programme</th><th>Department</th><th>Faculty</th><th>Qualification</th><th>Duration</th><th>Subjects</th><th>Readiness</th></tr></thead><tbody>
      {courses.map(c=>{const complete=Boolean(c.faculty_name&&c.department_code&&c.official_programme_code&&c.qualification&&c.duration_years);return <tr key={c.id}><td>{c.code}</td><td>{c.name}</td><td>{c.department||'—'}</td><td>{c.faculty_name||'Missing'}</td><td>{c.qualification||'Missing'}</td><td>{c.duration_years?c.duration_years+' years':'Missing'}</td><td>{subjects.filter(x=>x.course_id===c.id&&x.is_active).length}</td><td><span className={complete?'academic-status-active':'academic-status-pending'}>{complete?'Metadata complete':'Needs official review'}</span></td></tr>;})}
      {!courses.length&&<tr><td colSpan={8}>No course records were returned by the current permission-scoped workspace.</td></tr>}
     </tbody></table></div>
    </div>
    <div className="academic-overview-summary">
     <h2>Import safeguards</h2>
     <ul><li>Do not bulk-copy roster drafts into the legacy normalized students table: required DOB, regulation, batch and semester mapping are not present in the staging source.</li><li>Keep candidate UUIDs and PIN lifecycle intact; create an explicit identity bridge before any student import.</li><li>Do not duplicate curriculum rows marked “All Sessions” into 2025/2026 automatically.</li><li>Keep official CBT scoring on C/A 30 + Exam 70; legacy mark-entry tables are not yet approved for this workflow.</li><li>Do not invent BCH Basic Studies or ND programme metadata or missing curricula.</li></ul>
    </div>
   </div>}
   {section==='students'&&<div className="academic-content">
    <div className="academic-section-title"><div><h2>Student Registry</h2><p>Search and maintain student records across all three levels</p></div><div className="academic-row-actions">{can('students')&&<><button type="button" className="academic-secondary" onClick={downloadStudentCsvTemplate}>CSV Template</button><label className="academic-secondary" style={{cursor:'pointer'}}>Import CSV<input type="file" accept=".csv,text/csv" onChange={importStudentsCsv} disabled={busy} style={{display:'none'}}/></label><button className="academic-primary" onClick={()=>{setEditingStudent(null);setShowStudentForm(v=>!v)}}><Plus size={16}/> Add Student</button></>}</div></div>
    {can('students')&&<p className="academic-hint">Bulk import the official student register from CSV. Required columns: registration_number, full_name, course, level, session. Course must match an active course name or code.</p>}
    {studentImportReport&&<div className="academic-import-report" role="status"><b>CSV import summary</b><span>Submitted: {studentImportReport.submitted} · Imported: {studentImportReport.imported} · Rejected: {studentImportReport.rejected}</span>{studentImportReport.rowErrors.length>0&&<div className="academic-import-errors">{studentImportReport.rowErrors.slice(0,30).map((item,i)=><p key={i}>Row {item.row} {item.regNo&&'('+item.regNo+')'}: {item.error}</p>)}{studentImportReport.rowErrors.length>30&&<small>Showing first 30 rejected rows.</small>}</div>}</div>}
    <div className="academic-filterbar"><div className="academic-search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search name or matric number"/></div><select value={levelFilter} onChange={e=>setLevelFilter(e.target.value)}><option value="all">All levels</option>{LEVELS.map(l=><option key={l}>{l}</option>)}</select><select value={departmentFilter} onChange={e=>setDepartmentFilter(e.target.value)}><option value="all">All departments</option>{Array.from(new Set(courses.map(c=>c.department))).map(d=><option key={d}>{d}</option>)}</select><select value={courseFilter} onChange={e=>setCourseFilter(e.target.value)}><option value="all">All courses</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><span>{filteredStudents.length} records</span></div>
    <div className="academic-student-tabs"><button type="button" className={studentListView==='levels'?'active':''} onClick={()=>setStudentListView('levels')}><Users size={15}/> Students list</button><button type="button" className={studentListView==='courses'?'active':''} onClick={()=>setStudentListView('courses')}><BookOpen size={15}/> By course & subject</button></div>
    {studentListView==='levels'?<><div className="academic-level-tabs" role="tablist" aria-label="Student level lists">{LEVELS.map(level=><button type="button" role="tab" aria-selected={studentListLevel===level} className={studentListLevel===level?'active':''} key={level} onClick={()=>{setStudentListLevel(level);setLevelFilter(level);}}>{level}<small>{students.filter(s=>s.level===level).length} students</small></button>)}</div><div className="academic-student-list-heading"><h3>{studentListLevel} Students</h3><span>{students.filter(s=>s.level===studentListLevel).length} registered</span></div></>:<><div className="academic-course-subject-filters"><label>Course<select value={studentListCourse} onChange={e=>{setStudentListCourse(e.target.value);setStudentListSubject('all')}}><option value="all">All courses</option>{courses.map(course=><option key={course.id} value={course.id}>{course.name}</option>)}</select></label><label>Subject<select value={studentListSubject} onChange={e=>setStudentListSubject(e.target.value)}><option value="all">All subjects</option>{subjects.filter(subject=>studentListCourse==='all'||subject.course_id===studentListCourse).map(subject=><option key={subject.id} value={subject.id}>{subject.subject_code} — {subject.subject_name} ({subject.duration_hours??'—'} hrs, {subject.credit_units} units; {subject.level})</option>)}</select></label></div><div className="academic-student-list-heading"><h3>{studentListSubject!=='all'?'Students registered under selected subject':studentListCourse!=='all'?'Students in selected course':'Students by course'}</h3></div></>}

    {showStudentForm&&<div className="academic-form-panel"><div className="academic-form-title"><h3>{editingStudent?'Edit Student':'Register Student'}</h3><button onClick={()=>{setShowStudentForm(false);setEditingStudent(null)}}><X size={17}/></button></div><form key={editingStudent?.regNo||'new-student'} className="academic-form-grid" onSubmit={saveStudent}>
     <Field label="Matric / Registration No"><input name="regNo" required defaultValue={editingStudent?.regNo||''} placeholder="RICHEST/2026/001" readOnly={Boolean(editingStudent)}/></Field>
     <Field label="Student Full Name"><input name="name" required defaultValue={editingStudent?.name||''} placeholder="Full name"/></Field>
     <Field label="Health Science Course"><select name="courseId" required defaultValue={courses.find(c=>c.name===editingStudent?.courseOfStudy)?.id||''}><option value="">Select course</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
     <Field label="Level"><select name="level" required defaultValue={editingStudent?.level||'100L'}>{LEVELS.map(l=><option key={l}>{l}</option>)}</select></Field>
     <Field label="Academic Session"><input name="session" required defaultValue={editingStudent?.session||data.activeAcademicSession||'2025/2026'} placeholder={data.activeAcademicSession||'2025/2026'}/></Field>
     <Field label="Academic Year"><input name="academicYear" defaultValue={editingStudent?.academicYear||data.activeAcademicSession||'2025/2026'} placeholder={data.activeAcademicSession||'2025/2026'}/></Field>
     <label className="academic-check"><input type="checkbox" name="isActive" defaultChecked={editingStudent?.isActive!==false}/> Active student record</label>
     <button className="academic-primary" disabled={busy}><CheckCircle2 size={15}/> Save Student</button>
    </form></div>}
    {studentListView==='levels'?<div className="academic-table-wrap"><table className="academic-table"><thead><tr><th>Student</th><th>Matric No.</th><th>Course</th><th>Level</th><th>Session</th><th>Status</th><th>Actions</th></tr></thead><tbody>{filteredStudents.filter(s=>s.level===studentListLevel).map(s=><tr key={s.id}><td><b>{s.name}</b><small>{s.department}</small></td><td>{s.regNo}</td><td>{s.courseOfStudy}</td><td><span className="academic-level">{s.level}</span></td><td>{s.session}</td><td><span className={'academic-status '+(s.isActive?'good':'muted-status')}>{s.isActive?'Active':'Inactive'}</span></td><td><div className="academic-row-actions"><button onClick={()=>{setEditingStudent(s);setShowStudentForm(true)}}>Edit</button>{s.isActive&&<button className="danger" onClick={()=>void deactivateStudent(s)}>Deactivate</button>}</div></td></tr>)}{!filteredStudents.some(s=>s.level===studentListLevel)&&<tr><td colSpan={7} className="academic-empty">No students registered at this level.</td></tr>}</tbody></table></div>:<div className="academic-table-wrap"><table className="academic-table"><thead><tr><th>Student</th><th>Registration No.</th><th>Course</th><th>Subject / Selection</th><th>Level</th><th>Session</th><th>Registration</th></tr></thead><tbody>{(studentListSubject==='all'?students.filter(s=>studentListCourse==='all'||courses.find(c=>c.name===s.courseOfStudy)?.id===studentListCourse).map(s=>({student:s,registration:studentRegistrations.find(r=>r.reg_no===s.regNo)})).filter(x=>x.student):studentRegistrations.filter(r=>r.selected_subject_ids?.includes(studentListSubject)).map(r=>({student:students.find(s=>s.regNo===r.reg_no),registration:r})).filter(x=>x.student&& (studentListCourse==='all'||courses.find(c=>c.name===x.student?.courseOfStudy)?.id===studentListCourse))).map(({student,registration})=><tr key={student!.id}><td><b>{student!.name}</b><small>{student!.department}</small></td><td>{student!.regNo}</td><td>{student!.courseOfStudy}</td><td>{studentListSubject==='all'?(registration?.selected_subject_ids||[]).map(id=>subjects.find(x=>x.id===id)?.subject_name).filter(Boolean).join(', ')||'Subject selection not recorded':subjects.find(x=>x.id===studentListSubject)?.subject_name}</td><td>{student!.level}</td><td>{student!.session}</td><td><span className={'academic-status '+(registration?.status==='approved'?'good':'muted-status')}>{registration?.status||'Official register'}</span></td></tr>)}{!(studentListSubject==='all'?students.filter(s=>studentListCourse==='all'||courses.find(c=>c.name===s.courseOfStudy)?.id===studentListCourse).length:studentRegistrations.filter(r=>r.selected_subject_ids?.includes(studentListSubject)).length)&&<tr><td colSpan={7} className="academic-empty">No student records found for this course or subject.</td></tr>}</tbody></table></div>}
   </div>}
   {section==='pin-management'&&<div className="academic-content">
    <div className="academic-section-title"><div><h2>Student Portal PIN Management</h2><p>View PIN activation status and issue a temporary PIN reset when a student cannot access the portal.</p></div><div className="academic-row-actions"><button type="button" className="academic-secondary" onClick={()=>void issuePendingStudentPins()} disabled={Boolean(studentPinBusy)||studentPinLoading}>Issue PINs to students requiring setup/reset</button><button type="button" className="academic-secondary" onClick={()=>{setStudentPinLoading(true);void cloudRequest('/admin/student-pins',token).then(r=>setStudentPinRecords(Array.isArray(r.students)?r.students:[])).catch(e=>announce(e instanceof Error?e.message:'Could not refresh PIN records.')).finally(()=>setStudentPinLoading(false));}} disabled={studentPinLoading}><RefreshCw size={15}/> Refresh</button></div></div>
    <div className="academic-help"><b>Security:</b> Existing PINs are never displayed or recoverable. Reset creates a one-time temporary 4-digit PIN; the student must replace it with a private PIN after login. Share temporary credentials privately and delete downloaded copies after delivery.</div>
    <div className="academic-filterbar"><div className="academic-search"><Search size={16}/><input value={studentPinSearch} onChange={e=>setStudentPinSearch(e.target.value)} placeholder="Search name or registration number"/></div><span>{studentPinRecords.filter(x=>(x.name+' '+x.regNo+' '+x.course+' '+x.department).toLowerCase().includes(studentPinSearch.toLowerCase())).length} students</span></div>
    {issuedPinCredentials.length>0&&<div className="academic-import-report" role="status"><b>Temporary credentials — shown once</b><p>Download this file and distribute each PIN privately. Do not post credentials in a group or public channel.</p><button type="button" className="academic-primary" onClick={downloadIssuedPins}><Download size={15}/> Download temporary PIN CSV</button><div className="academic-table-wrap"><table className="academic-table"><thead><tr><th>Registration No.</th><th>Student</th><th>Temporary PIN</th></tr></thead><tbody>{issuedPinCredentials.map(x=><tr key={x.regNo}><td>{x.regNo}</td><td>{x.name}</td><td><b>{x.temporaryPin}</b></td></tr>)}</tbody></table></div><button type="button" className="academic-secondary" onClick={()=>setIssuedPinCredentials([])}>Hide temporary PINs</button></div>}
    {studentPinLoading?<div className="academic-loading"><RefreshCw className="spin" size={20}/> Loading student PIN records…</div>:<div className="academic-table-wrap"><table className="academic-table"><thead><tr><th>Student</th><th>Registration No.</th><th>Department / Course</th><th>Level</th><th>Session</th><th>PIN Status</th><th>Account</th><th>Action</th></tr></thead><tbody>{studentPinRecords.filter(x=>(x.name+' '+x.regNo+' '+x.course+' '+x.department).toLowerCase().includes(studentPinSearch.toLowerCase())).map(x=><tr key={x.id}><td><b>{x.name}</b></td><td>{x.regNo}</td><td>{x.department}<small>{x.course}</small></td><td>{x.level}</td><td>{x.session}</td><td><span className={'academic-status '+(x.pinStatus==='Active'?'good':'muted-status')}>{x.pinStatus}</span></td><td><span className={'academic-status '+(x.isActive?'good':'muted-status')}>{x.isActive?'Active':'Inactive'}</span></td><td><button type="button" className="academic-secondary" disabled={!x.isActive||Boolean(studentPinBusy)} onClick={()=>void resetStudentPin(x)}>{studentPinBusy===x.id?'Resetting…':'Reset PIN'}</button></td></tr>)}{!studentPinRecords.length&&<tr><td colSpan={8} className="academic-empty">No student PIN records are available in your permitted scope.</td></tr>}</tbody></table></div>}
   </div>}
   {section==='courses'&&<div className="academic-content">
    <div className="academic-section-title"><div><h2>Health Science Courses</h2><p>Programmes available for 100L, 200L and 300L</p></div>{can('courses')&&<button className="academic-primary" onClick={()=>{setEditingCourse(null);setShowCourseForm(v=>!v)}}><Plus size={16}/> Add Course</button>}</div>
    {showCourseForm&&<div className="academic-form-panel"><h3>{editingCourse?'Edit Course / Programme':'Add Course / Programme'}</h3><form className="academic-form-grid" onSubmit={saveCourse}><Field label="Course Code"><input name="code" required defaultValue={editingCourse?.code||''} placeholder="e.g. ND-NS"/></Field><Field label="Course / Programme Name"><input name="name" required defaultValue={editingCourse?.name||''} placeholder="Official programme name"/></Field><Field label="Faculty"><input name="facultyName" defaultValue={editingCourse?.faculty_name||''} placeholder="Official faculty name"/></Field><Field label="Department"><select name="department" required defaultValue={editingCourse?.department||''}><option value="">Select department</option>{Array.from(new Set([...departments,...(data.courses||[]).map(c=>c.department).filter(Boolean)])).sort().map(d=><option key={d} value={d}>{d}</option>)}</select></Field><Field label="Department Code"><input name="departmentCode" defaultValue={editingCourse?.department_code||''} placeholder="e.g. NS"/></Field><Field label="Official Programme Code"><input name="officialProgrammeCode" defaultValue={editingCourse?.official_programme_code||''} placeholder="e.g. ND-NS"/></Field><Field label="Qualification"><input name="qualification" defaultValue={editingCourse?.qualification||''} placeholder="e.g. ND, Diploma, Certificate"/></Field><Field label="Duration (Years)"><input name="durationYears" type="number" min="1" max="10" step="1" defaultValue={editingCourse?.duration_years||''}/></Field><Field label="Description"><input name="description" defaultValue={editingCourse?.description||''} placeholder="Short programme description"/></Field><div className="academic-row-actions"><button className="academic-primary" disabled={busy}>{editingCourse?'Update Course':'Save Course'}</button><button type="button" className="academic-secondary" onClick={()=>{setShowCourseForm(false);setEditingCourse(null)}}>Cancel</button></div></form></div>}

    <div className="academic-row-actions academic-master-actions">{can('courses')&&<><button type="button" className="academic-secondary" onClick={()=>setShowDepartmentForm(v=>!v)}>Add Department</button><button type="button" className="academic-secondary" onClick={()=>setShowSubjectForm(v=>!v)}>Add Subject</button></>}</div>
    {showDepartmentForm&&<div className="academic-form-panel"><h3>Add Department</h3><form className="academic-form-grid" onSubmit={saveDepartment}><Field label="Department Name"><input name="name" required minLength={3} placeholder="e.g. Community Health"/></Field><button className="academic-primary" disabled={busy}>Save Department</button></form></div>}
    {showSubjectForm&&<div className="academic-form-panel"><h3>Add Subject</h3><form className="academic-form-grid" onSubmit={saveSubject}>
     <Field label="Course"><select name="courseId" required defaultValue=""><option value="">Select course</option>{courses.filter(x=>x.is_active).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
     <Field label="Subject Code"><input name="subjectCode" required placeholder="e.g. CHE 101"/></Field><Field label="Subject Name"><input name="subjectName" required placeholder="Subject title"/></Field>
     <Field label="Level"><select name="level">{LEVELS.map(l=><option key={l}>{l}</option>)}</select></Field><Field label="Academic Session"><input name="session" required defaultValue={data.activeAcademicSession||'2025/2026'}/></Field>
     <Field label="Semester"><select name="semester"><option>First Semester</option><option>Second Semester</option></select></Field><Field label="Credit Units"><input name="creditUnits" type="number" min="1" max="20" defaultValue="3"/></Field><Field label="Duration Hours"><input name="durationHours" type="number" min="1" max="500" defaultValue="45"/></Field>
     <button className="academic-primary" disabled={busy}>Save Subject</button>
    </form></div>}
    <div className="academic-table-wrap"><table className="academic-table"><thead><tr><th>Subject Code</th><th>Subject Name</th><th>Category</th><th>Course</th><th>Level</th><th>Session</th></tr></thead><tbody>{subjects.map(s=><tr key={s.id}><td>{s.subject_code}</td><td>{s.subject_name}</td><td>{s.subject_type||'—'}</td><td>{courses.find(x=>x.id===s.course_id)?.name||'—'}</td><td>{s.level}</td><td>{s.academic_session}</td></tr>)}{!subjects.length&&<tr><td colSpan={6} className="academic-empty">No subjects added yet.</td></tr>}</tbody></table></div>
    <div className="academic-course-grid">{courses.map(c=><article className="academic-course-card" key={c.id}><div className="academic-course-icon"><BookOpen size={21}/></div><div className="academic-course-code">{c.official_programme_code||c.code}</div><h3>{c.name}</h3><p>{c.faculty_name||'Faculty not assigned'} · {c.department} ({c.department_code||'—'})</p><p>{c.qualification||'Programme'} · {c.duration_years?c.duration_years+' years':'Duration not set'}</p><div className="academic-course-levels">{(c.levels||LEVELS).map(l=><span key={l}>{l}</span>)}</div><footer><span className={'academic-status '+(c.is_active?'good':'muted-status')}>{c.is_active?'Active':'Suspended'}</span>{can('courses')&&<><button onClick={()=>{setEditingCourse(c);setShowCourseForm(true)}}>Edit Details</button><button onClick={()=>void toggleCourse(c)}>{c.is_active?'Deactivate':'Activate'}</button></>}</footer></article>)}</div>
   </div>}
   {section==='assessments'&&<div className="academic-content">
    <div className="academic-section-title"><div><h2>Classwork, Test (CA) & Semester Exams</h2><p>Create assessments by course, level and academic session</p></div>{can('assessments')&&<button className="academic-primary" onClick={()=>setShowAssessmentForm(v=>!v)}><Plus size={16}/> Create Assessment</button>}</div>
    {showAssessmentForm&&<div className="academic-form-panel"><form className="academic-form-grid" onSubmit={saveAssessment}>
     <Field label="Assessment Title"><input name="title" required placeholder="e.g. Human Anatomy CA 1"/></Field>
     <Field label="Assessment Type"><select name="assessmentType" value={assessmentTypeChoice} onChange={e=>setAssessmentTypeChoice(e.target.value as typeof assessmentTypeChoice)}><option>Classwork</option><option>Assignment</option><option>Test (CA)</option><option>Semester Exam</option></select></Field>
     <Field label="Subject"><select name="subjectId" required defaultValue=""><option value="">Select subject (required for teacher allocation)</option>{subjects.map(subject=><option key={subject.id} value={subject.id}>{subject.subject_code} — {subject.subject_name} • {subject.level} • {subject.academic_session}</option>)}</select></Field>
     <input type="hidden" name="deliveryMode" value="cbt"/><div className="academic-help"><b>CBT or manual assessment</b><br/>Add A–E questions for CBT delivery. Leave the question builder empty for manually scored Test, Assignment or Classwork. These C/A assessments share 30 marks in total; Semester Exam is 70 marks.</div>
     <Field label="Course"><select name="courseId" required><option value="">Select course</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
     <Field label="Level"><select name="level">{LEVELS.map(l=><option key={l}>{l}</option>)}</select></Field>
     <Field label="Academic Session"><input name="academicSession" required defaultValue={data.activeAcademicSession||'2025/2026'}/></Field>
     <Field label="Semester"><select name="semester"><option>First Semester</option><option>Second Semester</option></select></Field>
     <Field label="Duration (minutes)"><input name="durationMinutes" type="number" min="1" max="600" placeholder="Optional for classwork"/></Field>
     <Field label="Scheduled Start"><input name="startsAt" type="datetime-local"/></Field>
     <Field label="Scheduled End / Closing"><input name="endsAt" type="datetime-local"/></Field>
     <Field label={assessmentTypeChoice==='Semester Exam'?'Maximum Marks (Exam 70)':'Maximum Marks (C/A 30 combined)'}><input name="maxMarks" type="number" min="1" max={assessmentTypeChoice==='Semester Exam'?70:30} required placeholder="Enter assessment maximum"/></Field>
     <Field label="Status"><select name="status"><option>Scheduled</option><option>Active</option><option>Closed</option></select></Field>
     <Field label="Maximum Attempts"><input name="maxAttempts" type="number" min="1" max="10" defaultValue="1"/></Field>
     <label className="academic-check"><input name="shuffleQuestions" type="checkbox"/> Shuffle question order</label>
     <label className="academic-check"><input name="shuffleOptions" type="checkbox"/> Shuffle answer options</label>
     <Field label="Instructions"><input name="instructions" placeholder="Optional instructions"/></Field>
     {true&&<>     <div className="academic-question-builder">
      <div className="academic-question-builder-head"><div><b>CBT Question Builder</b><small>Add questions and mark the correct option for automatic scoring.</small></div><button type="button" onClick={()=>setQuestionDrafts(old=>[...old,{text:'',options:['','','','',''],answer:0}])}><Plus size={14}/> Add Question</button></div>
      {questionDrafts.map((q,i)=><article className="academic-question-card" key={i}>
       <div className="academic-question-title"><b>Question {i+1}</b>{questionDrafts.length>1&&<button type="button" onClick={()=>setQuestionDrafts(old=>old.filter((_,index)=>index!==i))}>Remove</button>}</div>
       <Field label="Question"><textarea rows={2} value={q.text} onChange={e=>setQuestionDrafts(old=>old.map((item,index)=>index===i?{...item,text:e.target.value}:item))} placeholder="Enter the question"/></Field>
       <div className="academic-question-options">{q.options.map((option,j)=><div className="academic-option-row" key={j}><span>Option {String.fromCharCode(65+j)}</span><div><input value={option} onChange={e=>setQuestionDrafts(old=>old.map((item,index)=>index===i?{...item,options:item.options.map((value,k)=>k===j?e.target.value:value)}:item))} placeholder={'Enter option '+String.fromCharCode(65+j)}/><label><input type="radio" name={'correct-option-'+i} checked={q.answer===j} onChange={()=>setQuestionDrafts(old=>old.map((item,index)=>index===i?{...item,answer:j}:item))}/> Correct</label></div></div>)}</div>
      </article>)}
     </div>
     <p className="academic-help">The answer key is stored securely. Students see options A–E only; correct answers are never sent to the student screen.</p>
     </>}
     <button className="academic-primary" disabled={busy}>Save Assessment</button>
    </form></div>}
    <div className="academic-assessment-grid">{assessments.map(a=><article className="academic-assessment-card" key={a.id}><div className="academic-assessment-top"><span className="academic-type">{a.assessment_type}</span><span className={'academic-status '+(a.status==='Active'?'good':a.status==='Closed'?'muted-status':'scheduled')}>{a.status}</span></div><h3>{a.title}</h3><p>{courseFor(a.course_id)?.name||'Course'} • {a.level}</p><div className="academic-assessment-meta"><span>{a.academic_session}</span><span>{a.semester}</span><span>{a.max_marks} marks</span>{a.duration_minutes&&<span>{a.duration_minutes} min</span>}</div><div className="academic-assessment-meta"><span>CBT package: {a.cbt_package_status||'not requested'}</span><span>{(a.cbt_questions||[]).length} CBT questions</span></div>{can('assessments')&&<footer>{data.profile?.role==='super_admin'&&<button onClick={()=>void adjustAssessmentMarks(a)}>Adjust maximum marks</button>}<button onClick={()=>void updateAssessment(a,a.status==='Closed'?'Scheduled':'Closed')}>{a.status==='Closed'?'Reopen':'Close assessment'}</button></footer>}</article>)}</div>
    {!assessments.length&&<div className="academic-empty-card">No assessments created yet.</div>}
   </div>}
   {section==='packages'&&<div className="academic-content">
    <div className="academic-section-title"><div><h2>CBT Package Approval & Generation</h2><p>Save assessments first, obtain Super Admin approval, then build the student exam data package.</p></div><span className="academic-role">CONTROLLED RELEASE</span></div>
    <div className="academic-form-panel">
     <h3>Windows Package Target</h3>
     <div className="academic-form-grid">
      <Field label="Windows versions"><div className="academic-permissions"><div>{['Windows 7','Windows 8','Windows 8.1','Windows 10','Windows 11'].map(v=><label key={v}><input type="checkbox" checked={packageVersions.includes(v)} onChange={e=>setPackageVersions(old=>e.target.checked?[...old,v]:old.filter(x=>x!==v))}/>{v}</label>)}</div></div></Field>
      <Field label="Package operating mode"><select value={packageMode} onChange={e=>setPackageMode(e.target.value as 'online'|'offline'|'both')}><option value="online">Online — normal internet connection</option><option value="offline">Offline — local computer storage</option><option value="both">Both — online with offline capability</option></select></Field>
     </div>
     <p className="academic-help">Windows 7/8/8.1 require the separate legacy Electron installer, which is no longer security-supported. Windows 10/11 use the modern installer. This action generates the assessment data package; download the matching Windows installer from <a href="https://github.com/Kasuwarkanawa/RICHEST-CBT-EXAM-SYSTEM/actions" target="_blank" rel="noreferrer">GitHub Actions</a>. Installers are built separately from the assessment data file.</p>
    </div>
    <div className="academic-section-title"><div><h2>Assessments awaiting package approval</h2><p>Only the Super Admin can approve an assessment for package generation.</p></div></div>
    <div className="academic-assessment-grid">{assessments.filter(a=>a.cbt_package_status!=='not_required').map(a=><article className="academic-assessment-card" key={a.id}>
     <div className="academic-assessment-top"><span className="academic-type">{a.assessment_type}</span><span className={'academic-status '+(a.cbt_package_status==='approved'||a.cbt_package_status==='generated'?'good':a.cbt_package_status==='pending_approval'?'scheduled':'muted-status')}>{a.cbt_package_status||'not requested'}</span></div>
     <h3>{a.title}</h3><p>{courseFor(a.course_id)?.name||'Course'} • {a.level} • {a.academic_session}</p>
     <div className="academic-assessment-meta"><span>{(a.cbt_questions||[]).length} questions</span><span>{students.filter(s=>s.isActive&&s.courseOfStudy===courseFor(a.course_id)?.name&&s.level===a.level&&s.session===a.academic_session).length} eligible students</span></div>
     {(()=>{const setting=packageSetting(a);const eligible=students.filter(s=>s.isActive&&s.courseOfStudy===courseFor(a.course_id)?.name&&s.department===setting.department&&setting.levels.includes(s.level)&&s.session===a.academic_session);const selected=packageStudentSelections[a.id]??eligible.map(s=>s.regNo);return <div className="academic-package-students">
      <div className="academic-form-grid">
       <Field label="Exam Duration (minutes)"><input type="number" min="1" max="600" value={setting.duration} onChange={e=>updatePackageSetting(a.id,{duration:Number(e.target.value)})}/></Field>
       <Field label="Department"><select value={setting.department} onChange={e=>{updatePackageSetting(a.id,{department:e.target.value,levels:[a.level]});setPackageStudentSelections(old=>({...old,[a.id]:[]}));}}>{Array.from(new Set([...departments,...courses.map(c=>c.department)].filter(Boolean))).map(d=><option key={d} value={d}>{d}</option>)}</select></Field>
       <Field label="Student Levels"><div className="academic-permissions"><div>{LEVELS.filter(level=>students.some(s=>s.isActive&&s.department===setting.department&&s.courseOfStudy===courseFor(a.course_id)?.name&&s.level===level&&s.session===a.academic_session)).map(level=><label key={level}><input type="checkbox" checked={setting.levels.includes(level)} onChange={e=>{const levels=e.target.checked?[...setting.levels,level]:setting.levels.filter(x=>x!==level);updatePackageSetting(a.id,{levels});setPackageStudentSelections(old=>({...old,[a.id]:(old[a.id]||[]).filter(reg=>students.some(s=>s.regNo===reg&&levels.includes(s.level)))}));}}/>{level}</label>)}</div></div></Field>
      </div>
      <div className="academic-question-title"><b>Assign CBT candidates ({selected.length}/{eligible.length})</b><div><button type="button" onClick={()=>setPackageStudentSelections(old=>({...old,[a.id]:eligible.map(s=>s.regNo)}))}>Select All Students</button><button type="button" onClick={()=>setPackageStudentSelections(old=>({...old,[a.id]:[]}))}>Clear</button></div></div>
      <div className="academic-permissions"><div>{eligible.map(student=><label key={student.id}><input type="checkbox" checked={selected.includes(student.regNo)} onChange={event=>setPackageStudentSelections(old=>({...old,[a.id]:event.target.checked?[...selected,student.regNo]:selected.filter(reg=>reg!==student.regNo)}))}/>{student.regNo} — {student.name} ({student.level})</label>)}</div></div>
      <h4>Malpractice Guards & Notifications</h4><div className="academic-permissions"><div>{[{id:'tab_hidden',label:'Tab / browser switching'},{id:'window_blur',label:'Leaving exam window'},{id:'fullscreen_exit',label:'Exiting full screen'},{id:'copy_attempt',label:'Copy attempt'},{id:'paste_attempt',label:'Paste attempt'},{id:'context_menu',label:'Right-click menu'},{id:'developer_tools_shortcut',label:'Developer tools shortcuts'}].map(g=><label key={g.id}><input type="checkbox" checked={setting.guards.includes(g.id)} onChange={e=>updatePackageSetting(a.id,{guards:e.target.checked?[...setting.guards,g.id]:setting.guards.filter(x=>x!==g.id)})}/>{g.label}</label>)}</div></div>
      <div className="academic-permissions"><div><label><input type="checkbox" checked={setting.notifications} onChange={e=>updatePackageSetting(a.id,{notifications:e.target.checked})}/> Notify supervisor when malpractice is detected</label><label><input type="checkbox" checked={setting.autoSubmit} onChange={e=>updatePackageSetting(a.id,{autoSubmit:e.target.checked})}/> Auto-submit when exam duration expires</label><label><input type="checkbox" checked={setting.autoLogout} onChange={e=>updatePackageSetting(a.id,{autoLogout:e.target.checked})}/> Auto-logout after submission</label></div></div>
      <h4>Saved Questions & Correct Answers ({(a.cbt_questions||[]).length})</h4><ol className="question-list">{(a.cbt_questions||[]).map((q:any,index:number)=><li key={index}><b>{index+1}. {q.text}</b><small>{(q.options||[]).map((option:string,j:number)=>String.fromCharCode(65+j)+'. '+option).join('  |  ')}</small><small>Correct answer: {String.fromCharCode(65+Number(q.answer))} — {(q.options||[])[Number(q.answer)]||''}</small></li>)}</ol>
     </div>;})()}
     <footer>{a.cbt_package_status==='pending_approval'&&data.profile?.role==='super_admin'&&<button disabled={busy} onClick={()=>void approvePackage(a)}>Approve Package</button>}{(a.cbt_package_status==='approved'||a.cbt_package_status==='generated')&&<button disabled={busy||!(packageStudentSelections[a.id]??students.filter(s=>s.isActive&&s.courseOfStudy===courseFor(a.course_id)?.name&&s.level===a.level&&s.session===a.academic_session).map(s=>s.regNo)).length} onClick={()=>void generatePackage(a,packageStudentSelections[a.id]??students.filter(s=>s.isActive&&s.courseOfStudy===courseFor(a.course_id)?.name&&s.level===a.level&&s.session===a.academic_session).map(s=>s.regNo))}>Generate Windows Package</button>}</footer>
    </article>)}</div>
    {!assessments.some(a=>a.cbt_package_status!=='not_required')&&<div className="academic-empty-card">No computer-based assessments are awaiting package approval.</div>}
    <div className="academic-section-title"><div><h2>Generated Package Records</h2><p>Package metadata and audit trail for previous generations.</p></div></div>
    <div className="academic-assessment-grid">{(data.packages||[]).map((p:any)=><article className="academic-assessment-card" key={p.id}><div className="academic-assessment-top"><span className="academic-type">{p.mode.toUpperCase()}</span><span className="academic-status good">{p.status}</span></div><h3>{assessments.find(a=>a.id===p.assessment_id)?.title||'Assessment package'}</h3><p>{(p.windows_versions||[]).join(' • ')}</p><div className="academic-assessment-meta"><span>{moneyDate(p.created_at)}</span><span>Package ID: {p.id.slice(0,8)}</span></div><footer><button disabled={busy} onClick={()=>void downloadExistingPackage(p)}><Download size={14}/> Download data package</button></footer></article>)}</div>
   </div>}
   {section==='results'&&<div className="academic-content">
    <div className="academic-section-title"><div><h2>Official Results & Grading</h2><p>Paper examination marks are entered manually; online CBT results sync from student computers automatically.</p></div>{data.profile?.role==='super_admin'&&<button className="academic-primary" disabled={!selectedResults.length||busy} onClick={()=>void publishResults()}><Award size={16}/> Publish Selected ({selectedResults.length})</button>}</div>
    <div className="academic-form-panel"><h3>Paper Examination — Manual Score Entry</h3><p className="academic-settings-note">Use this form when students sat the examination on paper. Select one student, enter their score, and save. Results from approved Windows CBT exams are received automatically and should not be entered again.</p><form className="academic-form-grid" onSubmit={saveScore}><Field label="Paper assessment"><select name="assessmentId" required><option value="">Select paper assessment</option>{assessments.filter(a=>a.cbt_package_status==='not_required').map(a=><option key={a.id} value={a.id}>{a.title} • {a.level} • {a.academic_session}</option>)}</select></Field><Field label="Student"><select name="studentId" required><option value="">Select student</option>{activeStudents.map(s=><option key={s.id} value={s.id}>{s.regNo} — {s.name}</option>)}</select></Field><Field label="Marks obtained"><input name="score" type="number" min="0" step="0.01" required placeholder="Enter student's paper score"/></Field><Field label="Remarks"><input name="remarks" placeholder="Optional paper / script reference"/></Field><button className="academic-primary" disabled={busy}>Save Manual Score & Recalculate</button></form></div>
    <div className="academic-section-title"><div><h2>Print Level Results</h2><p>Generate a professional printable result register for each level.</p></div></div>
    <div className="academic-filterbar"><select value={resultSessionFilter} onChange={e=>setResultSessionFilter(e.target.value)}><option value="all">All sessions</option>{Array.from(new Set(results.map(r=>r.academic_session))).sort().map(x=><option key={x}>{x}</option>)}</select><select value={resultSemesterFilter} onChange={e=>setResultSemesterFilter(e.target.value)}><option value="all">All semesters</option><option>First Semester</option><option>Second Semester</option></select><select value={resultCourseFilter} onChange={e=>setResultCourseFilter(e.target.value)}><option value="all">All courses</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><select value={resultLevelFilter} onChange={e=>setResultLevelFilter(e.target.value)}><option value="all">All levels</option>{LEVELS.map(l=><option key={l}>{l}</option>)}</select></div>
    <div className="academic-level-print-actions">{LEVELS.map(level=><button key={level} className="academic-level-print-button" onClick={()=>printLevelResults(level)}><Printer size={16}/><span>Print {level} Results</span><small>{results.filter(r=>r.level===level&&(resultSessionFilter==='all'||r.academic_session===resultSessionFilter)&&(resultSemesterFilter==='all'||r.semester===resultSemesterFilter)&&(resultCourseFilter==='all'||r.course_id===resultCourseFilter)).length} records</small></button>)}</div>
    <div className="academic-table-wrap"><table className="academic-table"><thead><tr><th><input type="checkbox" checked={filteredResults.length>0&&selectedResults.length===filteredResults.filter(r=>r.status==='Draft').length} onChange={e=>setSelectedResults(e.target.checked?filteredResults.filter(r=>r.status==='Draft').map(r=>r.id):[])}/></th><th>Student</th><th>Course / Level</th><th>Session</th><th>C.A /30</th><th>Exam /70</th><th>Total</th><th>Grade</th><th>Status</th><th>Slip</th></tr></thead><tbody>{filteredResults.map(r=>{const s=studentFor(r.student_id);return <tr key={r.id}><td><input type="checkbox" disabled={r.status==='Published'||data.profile?.role!=='super_admin'} checked={selectedResults.includes(r.id)} onChange={e=>setSelectedResults(p=>e.target.checked?[...p,r.id]:p.filter(x=>x!==r.id))}/></td><td><b>{s?.name||'Student'}</b><small>{s?.regNo}</small></td><td>{courseFor(r.course_id)?.name||'Course'}<small>{r.level}</small></td><td>{r.academic_session}<small>{r.semester}</small></td><td>{r.ca_score}/{r.ca_max}</td><td>{r.exam_score}/{r.exam_max}</td><td><b>{Number(r.total_score).toFixed(2)}%</b></td><td><span className="academic-grade">{r.grade||'Not configured'}</span></td><td><span className={'academic-status '+(r.status==='Published'?'good':'scheduled')}>{r.status}</span></td><td><button className="academic-text-button" onClick={()=>setPrintRecord({kind:'result',value:r})}><Printer size={14}/> Print</button></td></tr>})}{!filteredResults.length&&<tr><td colSpan={10} className="academic-empty">No results match the selected filters.</td></tr>}</tbody></table></div>
    <div className="academic-section-title"><div><h2>Subject-by-Subject Results</h2><p>C.A out of 30, examination out of 70, totals, grades and subject positions. Only published rows appear in the student portal.</p></div></div>
    <div className="academic-table-wrap"><table className="academic-table"><thead><tr><th>Student</th><th>Subject</th><th>Course / Level</th><th>Session</th><th>C.A /30</th><th>Exam /70</th><th>Total</th><th>Grade</th><th>Position</th><th>Status</th></tr></thead><tbody>{subjectResults.filter((r:any)=>(resultLevelFilter==='all'||r.level===resultLevelFilter)&&(resultSessionFilter==='all'||r.academic_session===resultSessionFilter)&&(resultSemesterFilter==='all'||r.semester===resultSemesterFilter)&&(resultCourseFilter==='all'||r.course_id===resultCourseFilter)).map((r:any)=>{const st=studentFor(r.student_id);return <tr key={r.id}><td><b>{st?.name||'Student'}</b><small>{st?.regNo||'—'}</small></td><td><b>{r.subject_name||r.subject?.subject_name||'Subject'}</b><small>{r.subject_code||r.subject?.subject_code||'—'}</small></td><td>{courseFor(r.course_id)?.name||'Course'}<small>{r.level}</small></td><td>{r.academic_session}<small>{r.semester}</small></td><td>{r.ca_score??0}/30</td><td>{r.exam_score??0}/70</td><td><b>{Number(r.total_score||0).toFixed(2)}%</b></td><td><span className="academic-grade">{r.grade||'—'}</span></td><td>{r.subject_position||'—'}</td><td><span className={'academic-status '+(r.status==='Published'?'good':'scheduled')}>{r.status}</span></td></tr>})}{!subjectResults.length&&<tr><td colSpan={10} className="academic-empty">Subject-level results will appear after assessments are scored.</td></tr>}</tbody></table></div>
   </div>}
   {section==='admissions'&&<div className="academic-content">
    <div className="academic-section-title"><div><h2>New Student Applications</h2><p>Review online applications before issuing a College registration number.</p></div></div>
   <div className="academic-form-panel">
    <div className="academic-form-grid"><Field label="Search applications"><input placeholder="Name, email or reference" value={admissionApplicationSearch} onChange={e=>setAdmissionApplicationSearch(e.target.value)}/></Field><Field label="Application status"><select value={admissionApplicationStatus} onChange={e=>setAdmissionApplicationStatus(e.target.value)}><option value="all">All statuses</option><option value="pending">Pending</option><option value="under_review">Under review</option><option value="correction_requested">Correction requested</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></Field></div>
    {admissionApplicationsLoading?<p className="academic-settings-note">Loading applications…</p>:<div className="academic-table-wrap"><table className="academic-table"><thead><tr><th>Reference</th><th>Applicant</th><th>Programme</th><th>Submitted</th><th>Status</th><th>Action</th></tr></thead><tbody>{admissionApplications.map(a=><tr key={a.id}><td><b>{a.application_no}</b></td><td>{[a.applicant_first_name,a.applicant_middle_name,a.applicant_last_name].filter(Boolean).join(" ")}<small>{a.email} · {a.phone_number}</small></td><td>{a.cbt_courses?.name||"—"}</td><td>{moneyDate(a.created_at)}</td><td><span className="academic-status">{a.status.replace("_"," ")}</span></td><td><button className="academic-text-button" type="button" onClick={()=>{setSelectedAdmissionApplication(a);setAdmissionReviewNote(a.review_note||"");void cloudRequest("/admin/admission-applications/"+encodeURIComponent(a.application_no),token).then(r=>setSelectedAdmissionApplication(r.application)).catch(e=>announce(e instanceof Error?e.message:"Could not open application."))}}>Review</button></td></tr>)}{!admissionApplications.length&&<tr><td colSpan={6} className="academic-empty">No applications found.</td></tr>}</tbody></table></div>}
   </div>
   {selectedAdmissionApplication&&<div className="academic-form-panel">
    <div className="academic-section-title"><div><h3>{selectedAdmissionApplication.application_no}</h3><p>{[selectedAdmissionApplication.applicant_first_name,selectedAdmissionApplication.applicant_middle_name,selectedAdmissionApplication.applicant_last_name].filter(Boolean).join(" ")}</p></div><button className="academic-text-button" type="button" onClick={()=>setSelectedAdmissionApplication(null)}>Close</button></div>
    <div className="academic-form-grid"><Field label="Email"><input readOnly value={selectedAdmissionApplication.email}/></Field><Field label="Phone"><input readOnly value={selectedAdmissionApplication.phone_number}/></Field><Field label="Programme"><input readOnly value={selectedAdmissionApplication.cbt_courses?.name||""}/></Field><Field label="Date of birth"><input readOnly value={selectedAdmissionApplication.date_of_birth||"—"}/></Field><Field label="Gender"><input readOnly value={selectedAdmissionApplication.gender||"—"}/></Field><Field label="State / LGA"><input readOnly value={[selectedAdmissionApplication.state_of_origin,selectedAdmissionApplication.lga].filter(Boolean).join(" / ")||"—"}/></Field><Field label="Qualification"><input readOnly value={selectedAdmissionApplication.qualification||"—"}/></Field></div>
    <p className="academic-settings-note">Address: {selectedAdmissionApplication.address||"—"}</p><p className="academic-settings-note">Examination details: {(selectedAdmissionApplication.examination_details||[]).join("; ")||"—"}</p><p className="academic-settings-note">Applicant note: {selectedAdmissionApplication.applicant_note||"—"}</p>
    <h4>Supporting documents</h4><div className="academic-action-row">{(selectedAdmissionApplication.documents||[]).map((d,i)=><a key={i} className="academic-text-button" href={d.url||undefined} target="_blank" rel="noreferrer">{d.name} <Download size={14}/></a>)}{!selectedAdmissionApplication.documents?.length&&<span className="academic-settings-note">No documents attached.</span>}</div>
    <label className="academic-field">Review note<textarea rows={3} maxLength={1500} value={admissionReviewNote} onChange={e=>setAdmissionReviewNote(e.target.value)} placeholder="Required for correction requests and rejection."/></label>
    {selectedAdmissionApplication.status==="approved"&&!selectedAdmissionApplication.student_registration_id&&<div className="academic-form-panel">
     <h4>Prepare student registration</h4><p className="academic-settings-note">Enter the College-issued registration number and academic placement. This creates a pending registration record only; the existing registration approval process still controls student account activation and PIN setup.</p>
     <div className="academic-form-grid"><Field label="College registration number"><input value={newRegistrationNumber} onChange={e=>setNewRegistrationNumber(e.target.value.toUpperCase())} placeholder="Enter approved registration number"/></Field><Field label="Level"><select value={newRegistrationLevel} onChange={e=>setNewRegistrationLevel(e.target.value)}><option>100L</option><option>200L</option><option>300L</option></select></Field><Field label="Academic session"><input value={newRegistrationSession} onChange={e=>setNewRegistrationSession(e.target.value)} placeholder="e.g. 2026/2027"/></Field><Field label="Academic year"><input value={newRegistrationAcademicYear} onChange={e=>setNewRegistrationAcademicYear(e.target.value)} placeholder="Enter academic year"/></Field><Field label="Semester"><select value={newRegistrationSemester} onChange={e=>setNewRegistrationSemester(e.target.value)}><option>First Semester</option><option>Second Semester</option></select></Field></div>
     <button className="academic-primary" type="button" disabled={registrationCreateBusy||newRegistrationNumber.trim().length<4||newRegistrationSession.trim().length<4||newRegistrationAcademicYear.trim().length<4} onClick={()=>{setRegistrationCreateBusy(true);void cloudRequest("/admin/admission-applications/"+encodeURIComponent(selectedAdmissionApplication.application_no)+"/registration",token,{registrationNumber:newRegistrationNumber,level:newRegistrationLevel,session:newRegistrationSession,academicYear:newRegistrationAcademicYear,semester:newRegistrationSemester},"POST").then(r=>{announce("Pending student registration created: "+r.registration.reg_no);setSelectedAdmissionApplication({...selectedAdmissionApplication,student_registration_id:r.registration.id});setNewRegistrationNumber("");return cloudRequest("/admin/admission-applications?"+new URLSearchParams({status:admissionApplicationStatus,search:admissionApplicationSearch}).toString(),token)}).then(r=>setAdmissionApplications(Array.isArray(r.applications)?r.applications:[])).catch(e=>announce(e instanceof Error?e.message:"Could not prepare student registration.")).finally(()=>setRegistrationCreateBusy(false))}}>Create pending student registration</button>
    </div>}
    {selectedAdmissionApplication.student_registration_id&&<p className="academic-settings-note">A student registration record has already been created and linked. Use Student Records → Registrations to complete its normal approval process.</p>}
    <div className="academic-action-row">{(["approved","rejected"].includes(selectedAdmissionApplication.status)?[]:["under_review","correction_requested","approved","rejected"]).map(action=><button key={action} className={action==="rejected"?"academic-danger":"academic-primary"} type="button" disabled={admissionReviewBusy||(["rejected","correction_requested"].includes(action)&&admissionReviewNote.trim().length<5)} onClick={()=>{setAdmissionReviewBusy(true);void cloudRequest("/admin/admission-applications/"+encodeURIComponent(selectedAdmissionApplication.application_no)+"/decision",token,{status:action,reviewNote:admissionReviewNote},"POST").then(r=>{announce("Application updated: "+r.application.status);setSelectedAdmissionApplication(null);return cloudRequest("/admin/admission-applications?"+new URLSearchParams({status:admissionApplicationStatus,search:admissionApplicationSearch}).toString(),token)}).then(r=>setAdmissionApplications(Array.isArray(r.applications)?r.applications:[])).catch(e=>announce(e instanceof Error?e.message:"Could not save decision.")).finally(()=>setAdmissionReviewBusy(false))}}>{action==="under_review"?"Mark under review":action==="correction_requested"?"Request correction":action==="approved"?"Approve application":"Reject application"}</button>)}</div>
    {["approved","rejected"].includes(selectedAdmissionApplication.status)&&<p className="academic-settings-note">Final decision recorded. Student registration number and PIN are created separately after approval.</p>}
   </div>}
   <div className="academic-section-title"><div><h2>Student Registration Approval</h2><p>Applications approved above appear here as pending student registrations. Approval activates the student record and enables first-time PIN setup.</p></div><button type="button" className="academic-secondary" onClick={()=>void loadData(false)}><RefreshCw size={14}/> Refresh</button></div>
   <div className="academic-form-panel"><div className="academic-table-wrap"><table className="academic-table"><thead><tr><th>Student</th><th>Registration No.</th><th>Programme</th><th>Level / Session</th><th>Contact</th><th>Decision</th></tr></thead><tbody>{studentRegistrations.filter(r=>r.status==="pending").map(r=><tr key={r.id}><td><b>{r.full_name}</b><small>{r.semester}</small></td><td>{r.reg_no}</td><td>{r.cbt_courses?.name||"—"}</td><td>{r.level}<small>{r.session} · {r.academic_year}</small></td><td>{r.email||"No email"}<small>{r.phone_number||"No phone"}</small></td><td><div className="academic-registration-decision"><textarea rows={2} aria-label={"Review note for "+r.reg_no} value={registrationDecisionNotes[r.id]||""} onChange={e=>setRegistrationDecisionNotes(old=>({...old,[r.id]:e.target.value}))} placeholder="Optional review note; required when rejecting"/><div className="academic-row-actions"><button type="button" className="academic-primary" disabled={registrationDecisionBusy===r.id||!r.email} onClick={()=>{setRegistrationDecisionBusy(r.id);void request("/student-registrations/"+r.id,{status:"approved",note:registrationDecisionNotes[r.id]||""},"PUT").then(()=>{announce("Student registration approved. Student can now create a 4-digit PIN.");setRegistrationDecisionNotes(old=>({...old,[r.id]:""}));return loadData(false)}).catch(e=>announce(e instanceof Error?e.message:"Could not approve student registration.")).finally(()=>setRegistrationDecisionBusy(null))}}>Approve & activate</button><button type="button" className="academic-danger" disabled={registrationDecisionBusy===r.id||(registrationDecisionNotes[r.id]||"").trim().length<5} onClick={()=>{setRegistrationDecisionBusy(r.id);void request("/student-registrations/"+r.id,{status:"rejected",note:registrationDecisionNotes[r.id]||""},"PUT").then(()=>{announce("Student registration rejected.");setRegistrationDecisionNotes(old=>({...old,[r.id]:""}));return loadData(false)}).catch(e=>announce(e instanceof Error?e.message:"Could not reject student registration.")).finally(()=>setRegistrationDecisionBusy(null))}}>Reject</button></div></div></td></tr>)}{!studentRegistrations.some(r=>r.status==="pending")&&<tr><td colSpan={6} className="academic-empty">No pending student registrations awaiting approval.</td></tr>}</tbody></table></div></div>
   <div className="academic-section-title"><div><h2>Admission Letter Office</h2><p>Issue official admission letters with a unique reference number</p></div></div>
    <p className="academic-settings-note">Only students whose registration has been approved and activated appear in the student list. Select the student and issue the official admission letter here; the letter will then appear in that student’s Portal.</p>
    <div className="academic-section-title"><div><h2>Issued Admission Letters</h2><p>Official register of all admission letters issued by the College. Use Print to reopen any previously issued letter.</p></div><span className="academic-role">{data.admissionLetters.length} ISSUED</span></div>
    <div className="academic-table-wrap"><table className="academic-table"><thead><tr><th>Reference No.</th><th>Student</th><th>Course</th><th>Entry Level</th><th>Session</th><th>Date</th><th>Status</th><th>Print</th></tr></thead><tbody>{data.admissionLetters.map(l=>{const s=studentFor(l.student_id);return <tr key={l.id}><td><b>{l.reference_no}</b></td><td>{s?.name||'Student'}<small>{s?.regNo}</small></td><td>{courseFor(l.course_id)?.name||'Course'}</td><td>{l.entry_level}</td><td>{l.academic_session}</td><td>{moneyDate(l.letter_date)}</td><td><span className="academic-status good">{l.status}</span></td><td><button className="academic-text-button" onClick={()=>setPrintRecord({kind:'admission',value:l})}><Printer size={14}/> Print</button></td></tr>})}{!data.admissionLetters.length&&<tr><td colSpan={8} className="academic-empty">No admission letters have been issued yet.</td></tr>}</tbody></table></div>
    <div className="academic-form-panel"><h3>Generate New Admission Letter</h3><form className="academic-form-grid" onSubmit={issueAdmission}><Field label="Student"><select name="regNo" required><option value="">Select student</option>{students.map(s=><option key={s.id} value={s.regNo}>{s.regNo} — {s.name}</option>)}</select></Field><Field label="Admitted Course"><select name="courseId" required><option value="">Select course</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field><Field label="Entry Level"><select name="entryLevel">{LEVELS.map(l=><option key={l}>{l}</option>)}</select></Field><Field label="Academic Session"><input name="academicSession" required defaultValue="2026/2027"/></Field><Field label="Signatory Name"><input name="signatoryName" defaultValue={data.settings?.admissionTemplate?.signatoryName||'The Registrar'}/></Field><Field label="Signatory Title"><input name="signatoryTitle" defaultValue={data.settings?.admissionTemplate?.signatoryTitle||'Registrar'}/></Field><button className="academic-primary" disabled={busy}><FileBadge size={15}/> Issue Admission Letter</button></form></div>
    <div className="academic-form-panel"><h3>Generate School Certificate</h3><p className="academic-settings-note">Generate a print-ready certificate using the official student register. Confirm all award details before printing.</p><form className="academic-form-grid" onSubmit={issueCertificate}>
     <Field label="Student"><select name="regNo" required><option value="">Select student</option>{activeStudents.map(s=><option key={s.id} value={s.regNo}>{s.regNo} — {s.name} • {s.courseOfStudy}</option>)}</select></Field>
     <Field label="Certificate Number"><input name="certificateNumber" required placeholder="RICHEST/2026/0001"/></Field>
     <Field label="Award / Qualification"><input name="qualification" required placeholder="Approved qualification title"/></Field>
     <Field label="Classification (optional)"><input name="classification" placeholder="Distinction / Credit / Pass"/></Field>
     <Field label="Completion Year"><input name="completionYear" required inputMode="numeric" placeholder="2026"/></Field>
     <Field label="Date of Award"><input name="awardDate" type="date" required defaultValue={new Date().toISOString().slice(0,10)}/></Field>
     <Field label="Signatory Name"><input name="signatoryName" required defaultValue="The Registrar"/></Field>
     <Field label="Signatory Title"><input name="signatoryTitle" required defaultValue="Registrar"/></Field>
     <button className="academic-primary" disabled={busy}><Award size={15}/> Generate & Print Certificate</button>
    </form></div>

   </div>}
   {section==='settings'&&<div className="academic-content">
    {data.profile?.role!=='super_admin'?<div className="academic-empty-card">Only the Super Admin can change academic settings.</div>:<>
     <div className="academic-section-title"><div><h2>Academic System Settings</h2><p>Configure the official grade boundaries and admission letter template</p></div><span className="academic-role"><ShieldCheck size={14}/> SUPER ADMIN ONLY</span></div>
     <div className="academic-form-panel"><h3>Approved Grading Policy</h3><p className="academic-settings-note">Enter the minimum percentage approved by the College for each grade. Leave a grade blank if it is not used. No grading thresholds are assumed by the system.</p><form className="academic-form-grid" onSubmit={saveAcademicSettings}>
      {['A','B','C','D','E','F'].map(g=><Field key={g} label={'Grade '+g+' — minimum percentage'}><input name={'grade_'+g} type="number" min="0" max="100" step="0.01" defaultValue={data.settings?.gradeBands?.find(x=>x.grade===g)?.minimum??''} placeholder="Not configured"/></Field>)}
      <div className="academic-settings-divider"><h3>Official Admission Letter Template</h3><p>These defaults are saved with each newly issued letter so previously issued documents retain their original wording.</p></div>
      <Field label="Letter Heading"><input name="letterTitle" defaultValue={data.settings?.admissionTemplate?.title||'PROVISIONAL OFFER OF ADMISSION'}/></Field>
      <Field label="Default Signatory Name"><input name="defaultSignatory" defaultValue={data.settings?.admissionTemplate?.signatoryName||'The Registrar'}/></Field>
      <Field label="Default Signatory Title"><input name="defaultSignatoryTitle" defaultValue={data.settings?.admissionTemplate?.signatoryTitle||'Registrar'}/></Field>
      <Field label="Opening Paragraph"><textarea name="openingLine" rows={3} defaultValue={data.settings?.admissionTemplate?.openingLine||DEFAULT_ADMISSION_OPENING}/></Field>
      <Field label="Closing / Instructions Paragraph"><textarea name="letterBody" rows={3} defaultValue={data.settings?.admissionTemplate?.body||DEFAULT_ADMISSION_BODY}/></Field>
      <Field label="Conditions of Admission — one condition per line"><textarea name="admissionConditions" rows={8} defaultValue={data.settings?.admissionTemplate?.conditions||DEFAULT_ADMISSION_CONDITIONS.join('\n')}/></Field>
      <button className="academic-primary" disabled={busy}><CheckCircle2 size={15}/> Save Official Settings</button>
     </form></div>
     <div className="academic-form-panel"><h3>Public Website Updates</h3><p>Publish the College broadcast, news cards and notification messages shown on the public homepage. Only the Super Admin can edit these items.</p>
      {publicSiteLoading?<p className="academic-settings-note">Loading website content…</p>:<form className="academic-form-grid" onSubmit={savePublicSiteContent}>
       <Field label="College broadcast message"><textarea name="broadcast" rows={3} defaultValue={publicSiteContent.broadcast} placeholder="Enter an official announcement for the homepage broadcast bar"/></Field>
       <div className="academic-settings-divider"><h3>News & Events (up to 3)</h3><p>Leave a title or body blank to omit that card.</p></div>
       {[0,1,2].map(i=><div className="academic-form-panel" key={i}><h4>News item {i+1}</h4><Field label="Category"><input name={'newsTag'+i} defaultValue={publicSiteContent.news[i]?.tag||'COLLEGE NEWS'}/></Field><Field label="Headline"><input name={'newsTitle'+i} defaultValue={publicSiteContent.news[i]?.title||''}/></Field><Field label="Details"><textarea name={'newsBody'+i} rows={3} defaultValue={publicSiteContent.news[i]?.body||''}/></Field></div>)}
       <div className="academic-settings-divider"><h3>Notifications (up to 3)</h3><p>These messages appear when visitors open the notification bell.</p></div>
       {[0,1,2].map(i=><div className="academic-form-panel" key={i}><h4>Notification {i+1}</h4><Field label="Title"><input name={'noticeTitle'+i} defaultValue={publicSiteContent.notifications[i]?.title||''}/></Field><Field label="Message"><textarea name={'noticeBody'+i} rows={2} defaultValue={publicSiteContent.notifications[i]?.body||''}/></Field></div>)}
       <button className="academic-primary" disabled={busy}><CheckCircle2 size={15}/> Publish Website Updates</button>
      </form>}
     </div>
     <div className="academic-form-panel"><div className="academic-section-title"><div><h3>Community Comment Moderation</h3><p>Review public comments before publication. Only approved comments appear on the College homepage.</p></div><button type="button" className="academic-secondary-button" onClick={()=>{setPublicCommentsLoading(true);void cloudRequest('/admin/public-comments',token).then(r=>setPublicComments(r.comments||[])).catch(e=>announce(e instanceof Error?e.message:'Could not refresh comments.')).finally(()=>setPublicCommentsLoading(false));}}>Refresh</button></div>
      {publicCommentsLoading?<p className="academic-settings-note">Loading comments…</p>:publicComments.length===0?<p className="academic-empty-card">No public comments have been submitted.</p>:<div className="academic-table-wrap"><table className="academic-table"><thead><tr><th>Visitor</th><th>Comment</th><th>Date</th><th>Status</th><th>Moderation</th></tr></thead><tbody>{publicComments.map(item=><tr key={item.id}><td>{item.display_name}</td><td className="academic-comment-cell">{item.comment_text}</td><td>{new Date(item.created_at).toLocaleDateString()}</td><td><span className={'academic-status '+(item.status==='approved'?'good':'')}>{item.status}</span></td><td><div className="academic-comment-actions">{item.status!=='approved'&&<button type="button" className="academic-text-button" disabled={commentActionBusy===item.id} onClick={()=>void moderatePublicComment(item.id,'approved')}>Approve</button>}{item.status==='approved'&&<button type="button" className="academic-text-button" disabled={commentActionBusy===item.id} onClick={()=>void moderatePublicComment(item.id,'hidden')}>Hide</button>}{item.status==='pending'&&<button type="button" className="academic-text-button danger" disabled={commentActionBusy===item.id} onClick={()=>void moderatePublicComment(item.id,'rejected')}>Reject</button>}</div></td></tr>)}</tbody></table></div>}
     </div>
    </>}
   </div>}
   {section==='officers'&&<div className="academic-content">
    {data.profile?.role!=='super_admin'?<div className="academic-empty-card">Only the Super Admin can generate staff registration links and manage staff accounts.</div>:<>
     <div className="academic-section-title"><div><h2>Staff Management</h2><p>Generate role-specific registration links, approve or reject staff accounts, suspend access and review activity logs.</p></div><span className="academic-role"><ShieldCheck size={14}/> SUPER ADMIN</span></div>
     <div className="academic-form-panel"><h3>Generate Staff Registration Link</h3><p>Generate a single-use link for the selected role. Staff complete their own profile, email, password and photo; every new account starts as Pending Approval.</p>
      <form className="academic-form-grid" onSubmit={generateStaffInvite}>
       <Field label="Staff Role"><select value={staffInviteRole} onChange={e=>setStaffInviteRole(e.target.value)}><option value="cbt_coordinator">CBT Coordinator</option><option value="admissions_officer">Admissions Officer</option><option value="finance_officer">Finance Officer</option><option value="lecturer">Lecturer</option><option value="department_admin">Department Admin</option><option value="provost">Provost</option></select></Field>
       <Field label="Department (optional)"><input name="inviteDepartment" placeholder="Department name"/></Field>
       <Field label="Course scope (optional)"><select name="inviteCourseId"><option value="">No single course restriction</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
       <Field label="Link validity"><select name="validDays" defaultValue="7"><option value="1">1 day</option><option value="3">3 days</option><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option></select></Field>
       <button className="academic-primary" disabled={staffInviteBusy}><Plus size={15}/>{staffInviteBusy?'Generating…':'Generate Registration Link'}</button>
      </form>
      {staffInviteUrl&&<div className="academic-invite-result"><b>New staff registration link</b><input readOnly value={staffInviteUrl}/><button className="academic-secondary-button" type="button" onClick={()=>{void navigator.clipboard.writeText(staffInviteUrl);announce('Registration link copied.');}}>Copy Link</button><small>Send this link only to the intended staff member. It can be used once and expires automatically.</small></div>}
     </div>
     <div className="academic-form-panel officer-registration-panel"><h3>Register Exam Officer</h3>
      <form className="academic-form-grid" onSubmit={createExamOfficer}>
       <Field label="Officer Full Name"><input name="displayName" required placeholder="Full legal name"/></Field>
       <Field label="Staff / Officer ID"><input name="staffId" required placeholder="e.g. RICHEST/EO/001"/></Field>
       <Field label="Official Email"><input name="email" type="email" required placeholder="officer@school.edu.ng"/></Field>
       <Field label="Phone Number"><input name="phone" type="tel" required placeholder="+234..."/></Field>
       <Field label="Temporary Password (12+ characters)"><input name="password" type="password" minLength={12} required autoComplete="new-password"/></Field>
       <Field label="Department"><input name="assignedDepartment" placeholder="Department name"/></Field>
       <div className="officer-photo-field"><span>Officer Photo (Gallery / Camera)</span><label className="officer-photo-picker"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setOfficerPhoto(e.target.files?.[0])}/>{officerPhotoPreview?<img src={officerPhotoPreview} alt="Officer photo preview"/>:<span className="officer-photo-placeholder"><Users size={25}/>Choose photo</span>}</label><small>JPG, PNG or WebP • Maximum 5 MB</small></div>
       <div className="officer-assignment-box"><b>Assigned Health Science Course(s)</b><div className="officer-choice-grid">{courses.map(c=><label key={c.id}><input type="checkbox" checked={officerCourseIds.includes(c.id)} onChange={e=>setOfficerCourseIds(old=>e.target.checked?[...old,c.id]:old.filter(id=>id!==c.id))}/><span>{c.name}</span></label>)}</div></div>
       <div className="officer-assignment-box"><b>Assigned Level(s)</b><div className="officer-level-choice">{LEVELS.map(level=><label key={level}><input type="checkbox" checked={officerLevels.includes(level)} onChange={e=>setOfficerLevels(old=>e.target.checked?[...old,level]:old.filter(x=>x!==level))}/>{level}</label>)}</div></div>
       <div className="academic-permissions"><b>Default Exam Officer Permissions</b><div><label><input type="checkbox" checked readOnly/> Students in assigned scope</label><label><input type="checkbox" checked readOnly/> Classwork / Tests / Exams</label><label><input type="checkbox" checked readOnly/> Results & result slips</label><label><input type="checkbox" checked readOnly/> Live CBT monitoring</label></div></div>
       <button className="academic-primary" disabled={busy||!officerCourseIds.length||!officerLevels.length}><Plus size={15}/> Register Exam Officer</button>
      </form>
     </div>
     <div className="academic-section-title officer-list-title"><div><h2>Registered Staff Accounts</h2><p>Staff identity, role, approval status, assigned scope and audit access.</p></div><span>{data.adminAccounts.filter(a=>a.role!=='super_admin').length} staff members</span></div>
     <div className="academic-admin-grid officer-admin-grid">{data.adminAccounts.filter(a=>a.role!=='super_admin').map(a=><article className="academic-admin-card officer-admin-card" key={a.user_id}>
      <div className="officer-avatar">{a.photo_url?<img src={a.photo_url} alt={a.display_name}/>:<Users size={21}/>}</div>
      <div className="academic-admin-main"><h3>{a.display_name||'Staff Member'}</h3><p>{a.email}</p><span>{a.role.replace(/_/g,' ').toUpperCase()} · {a.staff_id||'NO STAFF ID'}</span></div>
      <span className={'academic-status '+(a.status==='active'?'good':'muted-status')}>{a.status==='active'?'ACTIVE':a.status==='pending'?'PENDING APPROVAL':a.status==='rejected'?'REJECTED':'SUSPENDED'}</span>
      <div className="academic-admin-scope"><b>{a.phone||'Phone not set'}</b><br/>{(a.assignments||[]).map(x=>(courseFor(x.course_id)?.code||'Course')+' '+x.level).join(' · ')||a.assigned_department||'No course assignment'}<br/>Levels: {(a.assigned_levels||[]).join(', ')||'100L–300L'}</div>
      <div className="academic-admin-perms">{PERMISSIONS.filter(p=>a.permissions?.[p]).map(p=><small key={p}>{p}</small>)}</div>
      <button className="academic-secondary-button" type="button" onClick={()=>beginAdminEdit(a)}>Edit access</button>
      <button className="academic-secondary-button" onClick={()=>void viewOfficerAudit(a)}>View activity audit</button>
      <button type="button" className={a.status==='active'?'academic-danger-button':'academic-secondary-button'} disabled={busy||a.user_id===data.profile?.userId} onClick={()=>a.status==='pending'?void reviewStaffAccount(a,'active'):void toggleAdmin(a)}>{a.status==='pending'?'Approve Staff':a.status==='active'?'Suspend Staff':'Reinstate Staff'}</button>{a.status==='pending'&&<button type="button" className="academic-danger-button" disabled={busy} onClick={()=>void reviewStaffAccount(a,'rejected')}>Reject Application</button>}
     </article>)}</div>
      {editingAdmin&&<div className="academic-staff-inline-editor">
     {editingAdmin&&<div className="academic-form-panel"><div className="academic-form-title"><h3>Edit administrator access — {editingAdmin.email}</h3><button onClick={()=>setEditingAdmin(null)} type="button"><X size={17}/></button></div><form className="academic-form-grid" onSubmit={saveAdminEdit}>
      <Field label="Administrator Name"><input name="displayName" defaultValue={editingAdmin.display_name}/></Field>
      {editingAdmin.role==='exam_officer'&&<><Field label="Staff / Officer ID"><input name="staffId" defaultValue={editingAdmin.staff_id||''}/></Field><Field label="Phone Number"><input name="phone" defaultValue={editingAdmin.phone||''}/></Field></>}
      <Field label="Role"><select value={adminEditRole} onChange={e=>{setAdminEditRole(e.target.value);setAdminEditPermissions(ROLE_DEFAULTS[e.target.value]||[]);}}><option value="admin">Admin</option><option value="exam_officer">Exam Officer</option><option value="cbt_coordinator">CBT Coordinator</option><option value="admissions_officer">Admissions Officer</option><option value="lecturer">Lecturer</option><option value="department_admin">Department Admin</option><option value="provost">Provost</option></select></Field>
      <Field label="Assigned Department"><input name="assignedDepartment" defaultValue={editingAdmin.assigned_department}/></Field>
      <Field label="Assigned Course / Programme"><select name="assignedCourseId" defaultValue={editingAdmin.assigned_course_id||editingAdmin.assignments?.[0]?.course_id||'' }><option value="">All / no specific course</option>{courses.map(c=><option key={c.id} value={c.id}>{c.code?c.code+' — ':''}{c.name}</option>)}</select></Field>
      <Field label="Account Status"><select name="status" defaultValue={editingAdmin.status}><option value="pending">Pending approval</option><option value="active">Active</option><option value="suspended">Suspended</option></select></Field>
      {editingAdmin.role==='exam_officer'&&<><div className="officer-assignment-box"><b>Assigned courses</b><div className="officer-choice-grid">{courses.map(c=><label key={c.id}><input type="checkbox" checked={adminEditCourseIds.includes(c.id)} onChange={e=>setAdminEditCourseIds(old=>e.target.checked?[...old,c.id]:old.filter(id=>id!==c.id))}/><span>{c.name}</span></label>)}</div></div><div className="officer-assignment-box"><b>Assigned levels</b><div className="officer-level-choice">{LEVELS.map(level=><label key={level}><input type="checkbox" checked={adminEditLevels.includes(level)} onChange={e=>setAdminEditLevels(old=>e.target.checked?[...old,level]:old.filter(x=>x!==level))}/>{level}</label>)}</div></div></>}
      <div className="academic-permissions"><b>Permissions</b><div>{PERMISSIONS.map(p=><label key={p}><input type="checkbox" checked={adminEditPermissions.includes(p)} onChange={e=>setAdminEditPermissions(old=>e.target.checked?[...old,p]:old.filter(x=>x!==p))}/>{p.replace(/_/g,' ')}</label>)}</div></div>
      <button className="academic-primary" disabled={busy}><CheckCircle2 size={15}/> Save Access</button><button type="button" className="academic-secondary-button" onClick={()=>setEditingAdmin(null)}>Cancel</button>
     </form></div>}
      </div>}
    </>}
   </div>}
   {section==='admins'&&<div className="academic-content">
    {data.profile?.role!=='super_admin'?<div className="academic-empty-card">Only the Super Admin can manage administrator accounts.</div>:<>
     <div className="academic-section-title"><div><h2>Administrator & Role Management</h2><p>Create accounts, assign departments and control permissions</p></div><span className="academic-role"><ShieldCheck size={14}/> SUPER ADMIN CONTROL</span></div>
     <div className="academic-form-panel"><h3>Create Administrator Account</h3><form className="academic-form-grid" onSubmit={createAdmin}>
      <Field label="Admin Full Name"><input name="displayName" required placeholder="Full name"/></Field><Field label="Admin Email"><input name="email" type="email" required placeholder="official@richest.edu.ng"/></Field><Field label="Temporary Password (12+ characters)"><input name="password" type="password" minLength={12} required placeholder="Set a secure password"/></Field>
      <Field label="Role"><select name="role" value={adminRole} onChange={e=>{setAdminRole(e.target.value);setSelectedPermissions(ROLE_DEFAULTS[e.target.value]||[]);}}><option value="admin">Admin</option><option value="exam_officer">Exam Officer</option><option value="cbt_coordinator">CBT Coordinator</option><option value="admissions_officer">Admissions Officer</option><option value="lecturer">Lecturer</option><option value="department_admin">Department / Course Admin</option></select></Field>
      <Field label="Assigned Department"><input name="assignedDepartment" placeholder="Optional department"/></Field><Field label="Assigned Course"><select name="assignedCourseId"><option value="">All / no specific course</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <div className="academic-permissions"><b>Permission Matrix</b><div>{PERMISSIONS.map(p=><label key={p}><input type="checkbox" name={'perm_'+p} checked={selectedPermissions.includes(p)} onChange={e=>setSelectedPermissions(old=>e.target.checked?[...old,p]:old.filter(x=>x!==p))}/>{p .replace(/_/g,' ')}</label>)}</div></div>
      <button className="academic-primary" disabled={busy}><Plus size={15}/> Create Admin</button>
     </form></div>
     {editingAdmin&&<div className="academic-form-panel"><div className="academic-form-title"><h3>Edit administrator access — {editingAdmin.email}</h3><button onClick={()=>setEditingAdmin(null)} type="button"><X size={17}/></button></div><form className="academic-form-grid" onSubmit={saveAdminEdit}>
      <Field label="Administrator Name"><input name="displayName" defaultValue={editingAdmin.display_name}/></Field>
      {editingAdmin.role==='exam_officer'&&<><Field label="Staff / Officer ID"><input name="staffId" defaultValue={editingAdmin.staff_id||''}/></Field><Field label="Phone Number"><input name="phone" defaultValue={editingAdmin.phone||''}/></Field></>}
      <Field label="Role"><select value={adminEditRole} onChange={e=>{setAdminEditRole(e.target.value);setAdminEditPermissions(ROLE_DEFAULTS[e.target.value]||[]);}}><option value="admin">Admin</option><option value="exam_officer">Exam Officer</option><option value="cbt_coordinator">CBT Coordinator</option><option value="admissions_officer">Admissions Officer</option><option value="lecturer">Lecturer</option><option value="department_admin">Department Admin</option><option value="provost">Provost</option></select></Field>
      <Field label="Assigned Department"><input name="assignedDepartment" defaultValue={editingAdmin.assigned_department}/></Field>
      <Field label="Assigned Course"><select name="assignedCourseId" defaultValue={editingAdmin.assigned_course_id||''}><option value="">All / no specific course</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Account Status"><select name="status" defaultValue={editingAdmin.status}><option value="pending">Pending approval</option><option value="active">Active</option><option value="suspended">Suspended</option></select></Field>
      {editingAdmin.role==='exam_officer'&&<><div className="officer-assignment-box"><b>Assigned courses</b><div className="officer-choice-grid">{courses.map(c=><label key={c.id}><input type="checkbox" checked={adminEditCourseIds.includes(c.id)} onChange={e=>setAdminEditCourseIds(old=>e.target.checked?[...old,c.id]:old.filter(id=>id!==c.id))}/><span>{c.name}</span></label>)}</div></div><div className="officer-assignment-box"><b>Assigned levels</b><div className="officer-level-choice">{LEVELS.map(level=><label key={level}><input type="checkbox" checked={adminEditLevels.includes(level)} onChange={e=>setAdminEditLevels(old=>e.target.checked?[...old,level]:old.filter(x=>x!==level))}/>{level}</label>)}</div></div></>}
      <div className="academic-permissions"><b>Permissions</b><div>{PERMISSIONS.map(p=><label key={p}><input type="checkbox" checked={adminEditPermissions.includes(p)} onChange={e=>setAdminEditPermissions(old=>e.target.checked?[...old,p]:old.filter(x=>x!==p))}/>{p.replace(/_/g,' ')}</label>)}</div></div>
      <button className="academic-primary" disabled={busy}><CheckCircle2 size={15}/> Save Access</button><button type="button" className="academic-secondary-button" onClick={()=>setEditingAdmin(null)}>Cancel</button>
     </form></div>}
     <div className="academic-admin-grid">{data.adminAccounts.map(a=><article className="academic-admin-card" key={a.user_id}><div className="academic-admin-avatar">{a.photo_url?<img src={a.photo_url} alt={a.display_name+' profile'} style={{width:'100%',height:'100%',objectFit:'cover',borderRadius:'inherit'}}/>:(a.display_name||a.email||'A').slice(0,1).toUpperCase()}</div><div className="academic-admin-main"><h3>{a.display_name||'Administrator'}</h3><p>{a.email}</p><span>{a.role.replace(/_/g,' ').toUpperCase()}</span></div><span className={'academic-status '+(a.status==='active'?'good':a.status==='pending'?'scheduled':'muted-status')}>{a.status}</span><div className="academic-admin-scope">{a.assigned_department||'College-wide'}{a.assigned_course_id?' • '+(courseFor(a.assigned_course_id)?.name||'Assigned course'):''}</div><div className="academic-admin-perms">{PERMISSIONS.filter(p=>a.permissions?.[p]).map(p=><small key={p}>{p}</small>)}</div>{a.role!=='super_admin'&&<><button className="academic-secondary-button" onClick={()=>void viewOfficerAudit(a)}>View activity audit</button><button className="academic-secondary-button" onClick={()=>beginAdminEdit(a)}>Edit access</button>{a.status==='pending'&&<><button className="academic-primary" disabled={busy} onClick={()=>void reviewStaffAccount(a,'active')}>Approve staff</button><button className="academic-danger-button" disabled={busy} onClick={()=>void reviewStaffAccount(a,'rejected')}>Reject registration</button></>}{['active','suspended'].includes(a.status)&&<button className={a.status==='active'?'academic-danger-button':'academic-secondary-button'} disabled={a.user_id===data.profile?.userId||busy} onClick={()=>void toggleAdmin(a)}>{a.status==='active'?'Suspend account':'Reactivate account'}</button>}</>}</article>)}</div>
    </>}
   </div>}
  </>}
  {officerAuditTarget&&<div className="officer-audit-overlay"><section className="officer-audit-modal"><header><div><h2>Staff Activity Audit</h2><p>{officerAuditTarget.display_name} · {officerAuditTarget.staff_id||officerAuditTarget.email}</p></div><button onClick={()=>setOfficerAuditTarget(null)}><X size={18}/></button></header>{officerAuditLoading?<p>Loading audit records…</p>:officerAuditLogs.length?<div className="officer-audit-grid">{officerAuditLogs.map(log=><article key={log.id}><b>{String(log.action).replace(/_/g,' ')}</b><span>{log.entity_type} · {log.entity_id||'—'}</span><time>{new Date(log.created_at).toLocaleString('en-GB')}</time><small>{JSON.stringify(log.metadata||{})}</small></article>)}</div>:<p>No activity logs have been recorded for this officer yet.</p>}</section></div>}
  {printRecord&&<div className="academic-print-overlay"><div className="academic-print-actions"><button className="academic-secondary-button" onClick={()=>setPrintRecord(null)}>Close</button><button className="academic-primary" onClick={()=>window.print()}><Printer size={15}/> Print / Save PDF</button></div><article className="academic-document">
   {printRecord.kind!=='admission'&&<div className="academic-document-top"><span>OFFICIAL COLLEGE DOCUMENT</span><span>{printRecord.kind==='result'||printRecord.kind==='level-results'?'ACADEMIC RECORD':printRecord.kind==='certificate'?'CERTIFICATION OFFICE':'ADMISSIONS OFFICE'}</span></div>}
   {printRecord.kind!=='admission'&&<><div className="academic-document-brand"><div className="academic-document-crest"><img src={'./richest-school-logo.png'} alt="RICHEST school crest"/></div><div><h2>{SCHOOL}</h2><p>KANO STATE, NIGERIA</p><b>OFFICIAL ACADEMIC RECORDS</b></div></div><div className="academic-document-rule"/></>}
   {printRecord.kind==='level-results'?<><div className="academic-document-ref">LEVEL RESULT REGISTER • {printRecord.value.level} • {printRecord.value.academic_session==='all'?'ALL SESSIONS':printRecord.value.academic_session}</div><h3>OFFICIAL {printRecord.value.level} ACADEMIC RESULTS</h3><p className="academic-document-note">Semester: {printRecord.value.semester==='all'?'All Semesters':printRecord.value.semester} • Course: {printRecord.value.course_id==='all'?'All Courses':courseFor(printRecord.value.course_id)?.name||'Selected Course'} • Generated {new Date().toLocaleDateString('en-GB')}</p><table className="academic-document-table academic-level-results-table"><thead><tr><th>S/N</th><th>Registration No.</th><th>Student Name</th><th>Course</th><th>Semester</th><th>C.A /30</th><th>EXAMS /70</th><th>Total %</th><th>Grade</th><th>Status</th></tr></thead><tbody>{results.filter(r=>r.level===printRecord.value.level&&(printRecord.value.academic_session==='all'||r.academic_session===printRecord.value.academic_session)&&(printRecord.value.semester==='all'||r.semester===printRecord.value.semester)&&(printRecord.value.course_id==='all'||r.course_id===printRecord.value.course_id)).sort((a,b)=>(studentFor(a.student_id)?.name||'').localeCompare(studentFor(b.student_id)?.name||'')).map((r,i)=><tr key={r.id}><td>{i+1}</td><td>{studentFor(r.student_id)?.regNo||'—'}</td><td>{studentFor(r.student_id)?.name||'Student'}</td><td>{courseFor(r.course_id)?.code||courseFor(r.course_id)?.name||'—'}</td><td>{r.semester}</td><td>{Number(r.ca_score).toFixed(1)}/{Number(r.ca_max).toFixed(1)}</td><td>{Number(r.exam_score).toFixed(1)}/{Number(r.exam_max).toFixed(1)}</td><td><b>{Number(r.total_score).toFixed(2)}</b></td><td>{r.grade||'—'}</td><td>{r.status}</td></tr>)}</tbody></table><p className="academic-document-note">This register contains the academic records currently available in the RICHEST system. Draft records remain subject to approval before official release.</p><div className="academic-signature"><div><b>____________________________</b><span>Head of Department / Academic Officer</span></div><div><b>____________________________</b><span>Registrar</span></div></div></>:printRecord.kind==='result'?<><div className="academic-document-ref">STATEMENT OF RESULT • {printRecord.value.academic_session}</div><h3>OFFICIAL STATEMENT OF RESULT</h3><div className="academic-document-details"><span>Student Name</span><b>{selectedPrintStudent?.name}</b><span>Matriculation Number</span><b>{selectedPrintStudent?.regNo}</b><span>Course</span><b>{courseFor(printRecord.value.course_id)?.name}</b><span>Level / Semester</span><b>{printRecord.value.level} • {printRecord.value.semester}</b></div><table className="academic-document-table"><tbody><tr><th>Assessment Component</th><th>Score</th><th>Maximum</th></tr><tr><td>Continuous Assessment (C.A)</td><td>{printRecord.value.ca_score}</td><td>{printRecord.value.ca_max}</td></tr><tr><td>Semester Examination</td><td>{printRecord.value.exam_score}</td><td>{printRecord.value.exam_max}</td></tr></tbody></table><div className="academic-result-total"><span>FINAL SCORE</span><b>{Number(printRecord.value.total_score).toFixed(2)}%</b><span>GRADE</span><b>{printRecord.value.grade||'Not configured'}</b></div><p className="academic-document-note">This statement is an official academic record generated by the RICHEST Academic Management System. Result status: {printRecord.value.status}.</p></>:printRecord.kind==='certificate'?<> <div className="academic-document-ref">CERTIFICATE NO.: {printRecord.value.certificate_number} <span>DATE OF AWARD: {moneyDate(printRecord.value.award_date)}</span></div><div className="academic-certificate-heading"><h3>CERTIFICATE OF {printRecord.value.qualification.toUpperCase()}</h3><p>This is to certify that</p></div><div className="academic-certificate-name">{selectedPrintStudent?.name}</div><p className="academic-certificate-body">Registration Number <b>{selectedPrintStudent?.regNo}</b>, having fulfilled the academic requirements and regulations of the College, has been duly awarded the qualification of</p><h2 className="academic-certificate-award">{printRecord.value.qualification}</h2><div className="academic-document-details"><span>Programme / Course</span><b>{courseFor(printRecord.value.course_id)?.name}</b><span>Department</span><b>{selectedPrintStudent?.department||'—'}</b><span>Level Completed</span><b>{selectedPrintStudent?.level||'—'}</b><span>Admission Session</span><b>{selectedPrintStudent?.session||'—'}</b><span>Completion Year</span><b>{printRecord.value.completion_year}</b>{printRecord.value.classification&&<><span>Classification</span><b>{printRecord.value.classification}</b></>}</div><p className="academic-certificate-body">Given under the authority of the College at Kano, Nigeria, on {moneyDate(printRecord.value.award_date)}.</p><div className="academic-signature"><div><b>{printRecord.value.signatory_name}</b><span>{printRecord.value.signatory_title}</span></div><div className="academic-stamp">OFFICIAL<br/>COLLEGE SEAL</div></div><p className="academic-document-note">This certificate is valid only when bearing the authorised signatures and official College seal. Certificate details must be checked against the approved graduation register before issue.</p></>:<><div className="ric-admission-letter">
 <header className="ric-admission-head"><img src="./richest-school-logo.png" alt="RICHEST official crest"/><div><h2>HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY</h2><h3>KANO STATE, NIGERIA</h3><b>OFFICE OF THE REGISTRAR / ADMISSIONS OFFICE</b><strong>OFFER OF PROVISIONAL ADMISSION</strong></div></header>
 <div className="ric-admission-meta"><span>REF: {printRecord.value.reference_no}</span><span>DATE: {moneyDate(printRecord.value.letter_date)}</span></div>
 <div className="ric-admission-fields"><p>NAME OF APPLICANT: <b>{selectedPrintStudent?.name||'—'}</b></p><p>APPLICATION NO / REG. NO: <b>{selectedPrintStudent?.regNo||'—'}</b></p><p>DEPARTMENT: <b>{selectedPrintStudent?.department||'—'}</b></p><p>PROGRAMME OF STUDY: <b>{courseFor(printRecord.value.course_id)?.name||'—'}</b></p><p>ACADEMIC SESSION: <b>{printRecord.value.academic_session}</b><span>DURATION: <b>As prescribed for the programme</b></span></p></div>
 <p>Dear Candidate,</p><p><b>OFFER OF PROVISIONAL ADMISSION FOR THE {printRecord.value.academic_session} ACADEMIC SESSION</b></p>
 <p>We are pleased to inform you that you have been offered provisional admission into <b>HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY, KANO</b>, to pursue a course of study leading to the award of:</p>
 <p className="ric-admission-underline"><b>PROGRAMME:</b> {courseFor(printRecord.value.course_id)?.name||'—'}</p><p className="ric-admission-underline"><b>DEPARTMENT:</b> {selectedPrintStudent?.department||'—'}</p>
 <p>This offer is subject to the following conditions:</p><ol className="ric-admission-conditions">{String(printRecord.value.template_data?.conditions||data.settings?.admissionTemplate?.conditions||DEFAULT_ADMISSION_CONDITIONS.join('\n')).split(/\\n|\n/).map(x=>x.trim()).filter(Boolean).map((condition,i)=><li key={i}>{condition}</li>)}</ol>
 <p>{printRecord.value.template_data?.body||data.settings?.admissionTemplate?.body||DEFAULT_ADMISSION_BODY}</p>
 <p>You are required to report to the Admissions Office for registration and screening within the period stipulated by the College. Failure to register within the stipulated period may result in forfeiture of this offer.</p>
 <p>Congratulations on your admission.</p><p>Yours faithfully,</p>
 <div className="ric-admission-signatures"><div><span>____________________________</span><b>ADMISSIONS OFFICER</b></div><img src="./richest-school-logo.png" alt="College seal"/><div><span>____________________________</span><b>REGISTRAR</b></div></div>
 <small className="ric-admission-footer">For enquiries, contact Admissions Office, Hajiya Rakiya Gerawa College of Health Science and Technology, Kano State, Nigeria.</small>
 </div></>}<footer className="academic-document-footer">Hajiya Rakiya Gerawa College of Health Science and Technology, Kano • Official Institutional Document</footer>
  </article></div>}
 </section>;
}

function Field({label,children}:{label:string;children:any}){return <label className="academic-field"><span>{label}</span>{children}</label>}
function Kpi({icon:Icon,label,value,note,tone}:{icon:any;label:string;value:number;note:string;tone:string}){return <article className="academic-kpi"><span className={'academic-kpi-icon '+tone}><Icon size={19}/></span><p>{label}</p><strong>{value.toLocaleString()}</strong><small>{note}</small></article>}
function ActionCard({icon:Icon,title,desc,action,onClick}:{icon:any;title:string;desc:string;action:string;onClick:()=>void}){return <button className="academic-action-card" onClick={onClick}><span><Icon size={20}/></span><b>{title}</b><small>{desc}</small><em>{action} →</em></button>}
