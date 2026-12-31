import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { CheckCircle2, ClipboardList, Download, FileSpreadsheet, Lock, Printer, RefreshCw, Upload, Users } from 'lucide-react';
import { cloudRequest } from './cloud';
import CpanelSampleReference from './CpanelSampleReference';
import './students-results.css';

type AnyRow = Record<string, any>;
type View = 'overview'|'scores'|'allocations'|'workflow'|'report-cards'|'notice-board'|'broadsheet'|'pins';
const VIEWS: {id:View;label:string}[] = [
 {id:'overview',label:'Overview'},{id:'scores',label:'Score Entry'},{id:'allocations',label:'Subject Allocation'},
 {id:'workflow',label:'Approval & Locking'},{id:'report-cards',label:'Statement of Results'},{id:'notice-board',label:'Notice Board Results'},{id:'broadsheet',label:'Master Broadsheet'},{id:'pins',label:'Scratch Cards'}
];
const AFFECTIVE=['Punctuality','Neatness','Attendance','Attentiveness','Cooperation','Leadership','Honesty','Courtesy'];
const PSYCHOMOTOR=['Handwriting','Sports','Practical Skills','Manipulation of Tools','Drawing','Coordination'];
const RATING=['Excellent','Very Good','Good','Fair','Poor'];
const sampleEscape=(value:unknown)=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;').replace(/'/g,'&#39;');
const csvRows=(text:string):string[][]=>{
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){const ch=text[i];if(quoted){if(ch==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(ch==='"')quoted=false;else cell+=ch;}else if(ch==='"'&&cell.length===0)quoted=true;else if(ch===','){row.push(cell);cell='';}else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell='';}else cell+=ch;}
 row.push(cell);if(row.some(x=>x.trim()))rows.push(row);return rows;
};
const jsonDownload=(name:string,payload:any)=>{
 const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);
};
const csvDownload=(name:string,rows:any[][])=>{
 const csv=rows.map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');
 const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);
};

function StudentResultEntry({token,students,courses,subjects,assessments,subjectResults,onSaved}:{token:string;students:AnyRow[];courses:AnyRow[];subjects:AnyRow[];assessments:AnyRow[];subjectResults:AnyRow[];academicResults:AnyRow[];onSaved:()=>Promise<void>}){
 const [query,setQuery]=useState('');
 const [studentId,setStudentId]=useState('');
 const [selectedStudentRecord,setSelectedStudentRecord]=useState<AnyRow|null>(null);
 const [searchResults,setSearchResults]=useState<AnyRow[]>([]);
 const [searchBusy,setSearchBusy]=useState(false);
 const [courseId,setCourseId]=useState('');
 const [level,setLevel]=useState('');
 const [subjectId,setSubjectId]=useState('');
 const [semester,setSemester]=useState('First Semester');
 const [scoreEntryOpen,setScoreEntryOpen]=useState(false);
 const [caAssessmentId,setCaAssessmentId]=useState('');
 const [examAssessmentId,setExamAssessmentId]=useState('');
 const [caMark,setCaMark]=useState('');
 const [examMark,setExamMark]=useState('');
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [savedSubjects,setSavedSubjects]=useState<string[]>([]);
 const selectedStudent=selectedStudentRecord||students.find(s=>s.id===studentId);
 const matches=searchResults;
 useEffect(()=>{
  const term=query.trim();
  if(studentId||term.length<2){setSearchResults([]);setSearchBusy(false);return;}
  let active=true;
  const timer=window.setTimeout(async()=>{
   setSearchBusy(true);
   try{const response=await cloudRequest('/admin/academic/students/search?q='+encodeURIComponent(term),token);if(active)setSearchResults(response.students||[]);}
   catch{if(active)setSearchResults([]);}
   finally{if(active)setSearchBusy(false);}
  },300);
  return()=>{active=false;window.clearTimeout(timer);};
 },[query,studentId,token]);
 const course=courses.find(c=>c.id===courseId);
 const levelOptions=['100L','200L','300L'];
 const levelCourseIds=new Set(subjects.filter(s=>s.is_active!==false&&s.level===level&&(s.academic_session==='All Sessions'||s.academic_session===selectedStudent?.session)).map(s=>s.course_id));
 const studentCourses=courses.filter(c=>c.is_active!==false&&levelCourseIds.has(c.id)&&(!c.department||!selectedStudent?.department||String(c.department).trim().toLowerCase()===String(selectedStudent.department).trim().toLowerCase()));
 const availableSemesters=[...new Set(subjects.filter(s=>s.course_id===courseId&&s.level===level&&(s.academic_session==='All Sessions'||s.academic_session===selectedStudent?.session)&&s.is_active!==false).map(s=>s.semester).filter(Boolean))];
 useEffect(()=>{if(availableSemesters.length&&!availableSemesters.includes(semester)){setSemester(availableSemesters.includes('First Semester')?'First Semester':availableSemesters[0]);setSubjectId('');}},[courseId,level,studentId,availableSemesters.join('|'),semester]);
 const enrolledSubjectIds=Array.isArray(selectedStudent?.enrolledSubjectIds)?selectedStudent.enrolledSubjectIds:[];
 const courseSubjects=subjects.filter(s=>s.course_id===courseId&&s.level===level&&
  (s.academic_session==='All Sessions'||s.academic_session===selectedStudent?.session)&&
  s.is_active!==false&&(!enrolledSubjectIds.length||enrolledSubjectIds.includes(s.id)));
 const subject=courseSubjects.find(s=>s.id===subjectId);
 const linked=assessments.filter(a=>a.course_id===courseId&&a.subject_id===subjectId&&a.level===level&&
  a.academic_session===selectedStudent?.session&&a.semester===semester);
 const caCandidates=linked.filter(a=>['test (ca)','classwork','assignment'].includes(String(a.assessment_type||'').toLowerCase())||['CA','CA1','CA2'].includes(String(a.result_component||'').toUpperCase()));
 const examCandidates=linked.filter(a=>String(a.assessment_type||'').toLowerCase()==='semester exam'||String(a.result_component||'').toUpperCase()==='EXAM');
 const caAssessment=caCandidates.find(a=>a.id===caAssessmentId)||caCandidates[0];
 const examAssessment=examCandidates.find(a=>a.id===examAssessmentId)||examCandidates[0];
 const caMaximum=30;
 const examMaximum=70;
 const marksReady=!!caAssessment&&!!examAssessment&&caMark.trim()!==''&&examMark.trim()!==''&&Number.isFinite(Number(caMark))&&Number.isFinite(Number(examMark))&&Number(caMark)>=0&&Number(caMark)<=30&&Number(examMark)>=0&&Number(examMark)<=70;
 const resetScoreFields=()=>{setScoreEntryOpen(false);setCaAssessmentId('');setExamAssessmentId('');setCaMark('');setExamMark('');};
 const chooseStudent=(s:AnyRow)=>{setStudentId(s.id);setSelectedStudentRecord(s);setSearchResults([]);setQuery(String(s.name||s.regNo||''));setCourseId('');setLevel('');setSubjectId('');setSavedSubjects([]);setNotice('');setSemester('');resetScoreFields();};
 const save=async()=>{
  if(!selectedStudent||!courseId||!level||!subjectId||!subject){setNotice('Search and select a student, then choose the correct course, level and subject.');return;}
  if(!scoreEntryOpen){setNotice('Select Add Score to enter both C/A and Examination marks.');return;}
  if(!caAssessment||!examAssessment){setNotice('Both C/A and Semester Exam assessments must be configured for this subject, session and semester before saving.');return;}
  if(!marksReady){setNotice('Enter valid C/A and Examination marks within their displayed maximums.');return;}
  setBusy(true);setNotice('');
  try{
   await cloudRequest('/admin/academic/scores/pair',token,{caAssessmentId:caAssessment.id,examAssessmentId:examAssessment.id,studentId:selectedStudent.id,caScore:Number(caMark),examScore:Number(examMark),remarks:''});
   setSavedSubjects(p=>p.includes(subjectId)?p:[...p,subjectId]);
   setNotice('C/A (30) and Examination (70) scores saved together for '+selectedStudent.name+'.');
   setCaMark('');setExamMark('');
   await onSaved();
  }catch(e){setNotice(e instanceof Error?e.message:'C/A score could not be saved.');}
  finally{setBusy(false);}
 };
 return <article className="srm-panel srm-wide">
  <h2>Student Search & Academic Score Entry</h2>
  <p>Search for a student first. Select the student, then choose the course and level before entering subject marks.</p>
  <div className="srm-form">
   <label>Search Student<input value={query} onChange={e=>{setQuery(e.target.value);setStudentId('');setSelectedStudentRecord(null);setSearchResults([]);setCourseId('');setLevel('');setSubjectId('');setNotice('');}} placeholder="Student name or registration number (full or last digits)"/></label>
  </div>
  {query.trim()&&!studentId&&<div className="srm-table-wrap"><table className="srm-excel-table"><thead><tr><th>Student Name</th><th>Registration Number</th><th>Department</th><th>Select</th></tr></thead><tbody>{matches.map(s=><tr key={s.id}><td>{s.name}</td><td>{s.regNo}</td><td>{s.department||'—'}</td><td><button className="srm-secondary" type="button" onClick={()=>chooseStudent(s)}>Select Student</button></td></tr>)}{searchBusy&&<tr><td colSpan={4}>Searching student records…</td></tr>}{!searchBusy&&query.trim().length>=2&&!matches.length&&<tr><td colSpan={4}>No matching active student found.</td></tr>}{query.trim().length<2&&<tr><td colSpan={4}>Enter at least 2 characters to search.</td></tr>}</tbody></table></div>}
  {selectedStudent&&<div className="srm-sheet">
   <h3>Selected Student</h3>
   <div className="srm-form srm-filter-form">
    <label>Student Name<input value={selectedStudent.name||''} readOnly/></label>
    <label>Registration Number<input value={selectedStudent.regNo||''} readOnly/></label>
    <label>Department<input value={selectedStudent.department||''} readOnly/></label>
    <label>Level<select value={level} onChange={e=>{setLevel(e.target.value);setCourseId('');setSubjectId('');resetScoreFields();setNotice('');}}><option value="">Select level</option>{levelOptions.map(x=><option key={x} value={x}>{x}</option>)}</select></label>
    <label>Course<select value={courseId} disabled={!level} onChange={e=>{setCourseId(e.target.value);setSubjectId('');resetScoreFields();setNotice('');}}><option value="">{level?'Select course for '+level:'Select level first'}</option>{studentCourses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label>Academic Session<input value={selectedStudent.session||'2025/2026'} readOnly/></label>
    <label>Semester<select value={semester} onChange={e=>{setSemester(e.target.value);setSubjectId('');resetScoreFields();}}>{(availableSemesters.length?availableSemesters:['First Semester','Second Semester']).map(x=><option key={x}>{x}</option>)}</select></label>
   </div>
   {courseId&&level&&<div className="srm-form srm-filter-form">
    <label>Subject<select value={subjectId} onChange={e=>{setSubjectId(e.target.value);resetScoreFields();setNotice('');}}><option value="">Select subject</option>{courseSubjects.map(s=><option key={s.id} value={s.id}>{s.subject_code} — {s.subject_name} ({s.credit_units??0} CU)</option>)}</select></label>
    {subject&&<label>Credit Unit<input value={String(subject.credit_units??'')} readOnly/></label>}
   </div>}
   {subject&&!scoreEntryOpen&&<div className="srm-actions"><button type="button" className="srm-primary srm-add-score-button" onClick={()=>{resetScoreFields();setScoreEntryOpen(true);setNotice('Enter both C/A and Semester Examination marks below.');}}>Add Score</button></div>}
   {subject&&scoreEntryOpen&&<section className="srm-score-input-panel" aria-label="C/A and examination score inputs">
    <h3>Enter Student Scores</h3>
    <p>Enter the student's Continuous Assessment (C/A) out of 30 and Semester Examination out of 70.</p>
    {caCandidates.length>1&&<label>C/A Assessment<select value={caAssessment?.id||''} onChange={e=>{setCaAssessmentId(e.target.value);setCaMark('');}}>{caCandidates.map(a=><option key={a.id} value={a.id}>{a.title} — C/A component (30 marks)</option>)}</select></label>}
    {examCandidates.length>1&&<label>Examination Assessment<select value={examAssessment?.id||''} onChange={e=>{setExamAssessmentId(e.target.value);setExamMark('');}}>{examCandidates.map(a=><option key={a.id} value={a.id}>{a.title} — Examination component (70 marks)</option>)}</select></label>}
    <div className="srm-form srm-score-pair">
     <label>C/A Score (Maximum {caAssessment?caMaximum:'—'} / 30)<input type="number" min="0" max={caMaximum} step="0.01" value={caMark} onChange={e=>setCaMark(e.target.value)} placeholder="Enter C/A score" disabled={!caAssessment}/></label>
     <label>Exam Score (Maximum {examAssessment?examMaximum:'—'} / 70)<input type="number" min="0" max={examMaximum} step="0.01" value={examMark} onChange={e=>setExamMark(e.target.value)} placeholder="Enter examination score" disabled={!examAssessment}/></label>
    </div>
    {(!caAssessment||!examAssessment)&&<p className="srm-score-config-warning">Both Official C/A (30) and Semester Exam (70) score records must exist for this subject, course, level, session and semester before score entry can be saved.</p>}
    <div className="srm-sheet-actions srm-score-entry-actions">
     <button type="button" className="srm-primary srm-save-score-button" disabled={busy||!marksReady} onClick={()=>void save()}>{busy?'Saving…':'Save Score'}</button>
     <button type="button" className="srm-secondary" disabled={busy} onClick={resetScoreFields}>Cancel</button>
     <p className="srm-score-save-hint">{!caAssessment||!examAssessment?'Create the missing assessment(s) first.':!caMark.trim()||!examMark.trim()?'Enter both C/A and Exam scores to enable Save Score.':!marksReady?'Check that both marks are within the permitted maximums.':'Both marks are valid. Save Score is ready.'}</p>
    </div>
   </section>}
   {selectedStudent&&<div className="srm-sheet-actions srm-score-entry-actions"><button type="button" className="srm-secondary" disabled={busy} onClick={()=>{setStudentId('');setSelectedStudentRecord(null);setSearchResults([]);setQuery('');setCourseId('');setLevel('');setSubjectId('');setSavedSubjects([]);resetScoreFields();setNotice('');}}>Search Another Student</button></div>}
   {savedSubjects.length>0&&<p className="srm-sheet-footnote">Subjects saved in this entry: {savedSubjects.map(id=>subjects.find(s=>s.id===id)?.subject_code||id).join(', ')}</p>}
  </div>}
  {notice&&<div className="srm-notice" role="status">{notice}</div>}
 </article>;
}
export default function StudentsResultsManagement({token,active=true}:{token:string;active?:boolean}){
 const [view,setView]=useState<View>('overview'),[data,setData]=useState<AnyRow>({students:[],courses:[],assessments:[],scores:[],academicResults:[],teacherAllocations:[]});
 const [subjects,setSubjects]=useState<AnyRow[]>([]),[teachers,setTeachers]=useState<AnyRow[]>([]);
 const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [assessmentId,setAssessmentId]=useState(''),[studentId,setStudentId]=useState(''),[score,setScore]=useState(''),[scoreRemarks,setScoreRemarks]=useState('');
 const [bulkFile,setBulkFile]=useState<File|null>(null),[selectedResults,setSelectedResults]=useState<string[]>([]);
 const [teacherId,setTeacherId]=useState(''),[courseId,setCourseId]=useState(''),[subjectId,setSubjectId]=useState(''),[level,setLevel]=useState('100L'),[session,setSession]=useState('2025/2026'),[semester,setSemester]=useState('First Semester');
 const [studentFilter,setStudentFilter]=useState(''),[resultFilter,setResultFilter]=useState('all'),[selectedStudent,setSelectedStudent]=useState(''),[selectedResult,setSelectedResult]=useState<AnyRow|null>(null),[broadsheetSubjectId,setBroadsheetSubjectId]=useState('');
 const [statementSession,setStatementSession]=useState('2025/2026'),[statementSemester,setStatementSemester]=useState('First Semester');
 const [noticeCourseId,setNoticeCourseId]=useState(''),[noticeLevel,setNoticeLevel]=useState('100L'),[noticeSession,setNoticeSession]=useState('2025/2026'),[noticeSemester,setNoticeSemester]=useState('First Semester'),[noticeSubjectId,setNoticeSubjectId]=useState('');
 const [affective,setAffective]=useState<AnyRow>({}),[psychomotor,setPsychomotor]=useState<AnyRow>({}),[teacherRemarks,setTeacherRemarks]=useState(''),[principalRemarks,setPrincipalRemarks]=useState('');
 const [pinStudentId,setPinStudentId]=useState(''),[pinMaxUses,setPinMaxUses]=useState('1'),[pinRows,setPinRows]=useState<AnyRow[]>([]),[pinSession,setPinSession]=useState('2025/2026'),[pinLevel,setPinLevel]=useState('100L'),[pinCourseId,setPinCourseId]=useState('');
 const loadData=useCallback(async()=>{
  if(!token)return;setLoading(true);
  try{
   const [academic,subjectData,teacherData]=await Promise.all([
    cloudRequest('/admin/academic/bootstrap',token),
    cloudRequest('/admin/academic/subjects',token),
    cloudRequest('/admin/academic/teachers',token).catch(()=>({teachers:[]}))
   ]);
   setData(academic);setSubjects(subjectData.subjects||[]);setTeachers(teacherData.teachers||[]);
   if(academic.courses?.length){setCourseId(current=>current||academic.courses[0].id);setPinCourseId(current=>current||academic.courses[0].id);}
  }catch(e){setNotice(e instanceof Error?e.message:'Could not load Results Management records.');}
  finally{setLoading(false);}
 },[token]);
 useEffect(()=>{if(active)void loadData();},[active,loadData]);
 useEffect(()=>{const current=data.activeAcademicSession;if(!current)return;setSession(v=>v==='2025/2026'?current:v);setStatementSession(v=>v==='2025/2026'?current:v);setNoticeSession(v=>v==='2025/2026'?current:v);setPinSession(v=>v==='2025/2026'?current:v);},[data.activeAcademicSession]);
 const students:AnyRow[]=data.students||[],courses:AnyRow[]=data.courses||[],assessments:AnyRow[]=data.assessments||[],results:AnyRow[]=data.academicResults||[],subjectResults:AnyRow[]=data.subjectResults||[],allocations:AnyRow[]=data.teacherAllocations||[];
 const selectedAssessment=assessments.find(x=>x.id===assessmentId);
 const eligibleStudents=useMemo(()=>students.filter(s=>s.isActive!==false&&(!selectedAssessment||(s.level===selectedAssessment.level&&s.session===selectedAssessment.academic_session&&s.courseOfStudy===courses.find(c=>c.id===selectedAssessment.course_id)?.name))),[students,selectedAssessment,courses]);
 const filteredResults=useMemo(()=>results.filter(r=>resultFilter==='all'||r.status===resultFilter),[results,resultFilter]);
 const resultByStudent=useMemo(()=>results.filter(r=>!selectedStudent||r.student_id===selectedStudent),[results,selectedStudent]);
 const publishedSubjectResults=useMemo(()=>subjectResults.filter(r=>r.status==='Published'&&(!selectedStudent||r.student_id===selectedStudent)),[subjectResults,selectedStudent]);
 const student=(id:string)=>students.find(s=>s.id===id);
 const course=(id:string)=>courses.find(c=>c.id===id);
 const subject=(id:string)=>subjects.find(s=>s.id===id);
 const teacher=(id:string)=>teachers.find(t=>t.user_id===id);
 const selectedIds=selectedResults.filter(id=>filteredResults.some(r=>r.id===id));
 const doWorkflow=async(action:string,ids=selectedIds)=>{
  if(!ids.length)return;setBusy(true);
  try{const r=await cloudRequest('/admin/academic/results/workflow',token,{action,resultIds:ids});setNotice((r.updated||0)+' result(s): '+action+' successful.');setSelectedResults([]);await loadData();}
  catch(e){setNotice(e instanceof Error?e.message:'Workflow action failed.');}finally{setBusy(false);}
 };
 const saveScore=async(e:FormEvent)=>{
  e.preventDefault();if(!assessmentId||!studentId)return;setBusy(true);
  try{await cloudRequest('/admin/academic/scores',token,{assessmentId,studentId,score:Number(score),remarks:scoreRemarks});setNotice('Score saved and aggregate result recalculated.');setScore('');setScoreRemarks('');await loadData();}
  catch(e){setNotice(e instanceof Error?e.message:'Score could not be saved.');}finally{setBusy(false);}
 };
 const uploadBulk=async()=>{
  if(!bulkFile||!assessmentId)return;setBusy(true);
  try{
   const lines=csvRows(await bulkFile.text());if(lines.length<2)throw new Error('CSV must contain a header and at least one result row.');
   const headers=lines[0].map(x=>x.trim().toLowerCase().replace(/[ _-]/g,''));const regIndex=headers.findIndex(x=>['registrationnumber','regno','matricno'].includes(x));const scoreIndex=headers.indexOf('score');const remarksIndex=headers.indexOf('remarks');
   if(regIndex<0||scoreIndex<0)throw new Error('CSV headers must include Registration Number and Score.');
   const rows=lines.slice(1).map(r=>({regNo:r[regIndex],score:Number(r[scoreIndex]),remarks:remarksIndex>=0?r[remarksIndex]:''}));
   const response=await cloudRequest('/admin/academic/scores/bulk',token,{assessmentId,rows});
   setNotice('Bulk upload: '+response.saved+' saved, '+response.rejected+' rejected.');
   if(response.errors?.length)csvDownload('RICHEST-result-upload-errors.csv',[['Row','Registration Number','Error'],...response.errors.map((x:any)=>[x.row,x.regNo,x.error])]);
   await loadData();
  }catch(e){setNotice(e instanceof Error?e.message:'Bulk upload failed.');}finally{setBusy(false);}
 };
 const allocate=async(e:React.FormEvent)=>{
  e.preventDefault();setBusy(true);
  try{await cloudRequest('/admin/academic/allocations',token,{teacherUserId:teacherId,courseId,subjectId,level,academicSession:session,semester});setNotice('Teacher subject allocation saved.');await loadData();}
  catch(e){setNotice(e instanceof Error?e.message:'Allocation failed.');}finally{setBusy(false);}
 };
 const removeAllocation=async(id:string)=>{
  if(!window.confirm('Deactivate this teacher allocation?'))return;setBusy(true);
  try{await cloudRequest('/admin/academic/allocations/'+id,token,undefined,'DELETE');setNotice('Allocation deactivated.');await loadData();}
  catch(e){setNotice(e instanceof Error?e.message:'Could not deactivate allocation.');}finally{setBusy(false);}
 };
 const saveRemarks=async()=>{
  if(!selectedResult)return;setBusy(true);
  try{await cloudRequest('/admin/academic/results/remarks',token,{resultId:selectedResult.id,affectiveRatings:affective,psychomotorRatings:psychomotor,teacherRemarks,principalRemarks});setNotice('Behaviour ratings and remarks saved.');await loadData();}
  catch(e){setNotice(e instanceof Error?e.message:'Remarks could not be saved.');}finally{setBusy(false);}
 };
 const generatePins=async()=>{
  if(!pinStudentId){setNotice('Select the student who will receive this scratch card.');return;}
  setBusy(true);try{const r=await cloudRequest('/admin/academic/result-pins',token,{studentId:pinStudentId,maxUses:Number(pinMaxUses),academicSession:pinSession,level:pinLevel,courseId:pinCourseId});setPinRows(r.issued||[]);setNotice('Student-specific scratch card PIN generated. It is displayed once; download and distribute securely.');}
  catch(e){setNotice(e instanceof Error?e.message:'PIN generation failed.');}finally{setBusy(false);}
 };
 const printReport=()=>window.print();
 const ranked:AnyRow[]=useMemo(()=>{
  const rows=results.filter(r=>r.status==='Published'&&r.level===level&&r.academic_session===session&&(!courseId||r.course_id===courseId));
  const sorted=[...rows].sort((a,b)=>Number(b.total_score||0)-Number(a.total_score||0));
  const ranks=new Map<string,number>();let previous:number|null=null,rank=0;
  sorted.forEach((r,i)=>{const value=Number(r.total_score||0);if(previous===null||value<previous)rank=i+1;ranks.set(r.id,rank);previous=value;});
  return sorted.map(r=>({...r,classPosition:ranks.get(r.id)}));
 },[results,level,session,courseId]);
 const average=ranked.length?ranked.reduce((n,r)=>n+Number(r.total_score||0),0)/ranked.length:0;
 const subjectRanked=useMemo(()=>broadsheetSubjectId?subjectResults.filter(r=>r.status==='Published'&&r.subject_id===broadsheetSubjectId&&r.level===level&&r.academic_session===session&&(!courseId||r.course_id===courseId)).sort((a,b)=>Number(b.total_score||0)-Number(a.total_score||0)):[],[subjectResults,broadsheetSubjectId,level,session,courseId]);
 const subjectAverage=subjectRanked.length?subjectRanked.reduce((n,r)=>n+Number(r.total_score||0),0)/subjectRanked.length:0;
 const subjectPerformance=useMemo(()=>subjects.map(sub=>{const rows=subjectResults.filter(r=>r.status==='Published'&&r.subject_id===sub.id);return {id:sub.id,label:sub.subject_code||sub.subject_name,average:rows.length?rows.reduce((n,r)=>n+Number(r.total_score||0),0)/rows.length:0,count:rows.length};}).filter(x=>x.count>0).sort((a,b)=>b.average-a.average).slice(0,8),[subjects,subjectResults]);
 const visibleResults=filteredResults.filter(r=>{const s=student(r.student_id);const q=studentFilter.trim().toLowerCase();return !q||[s?.name,s?.regNo,course(r.course_id)?.name].some(v=>String(v||'').toLowerCase().includes(q));});
 const role=String(data.profile?.role||'');
 const isLecturer=role==='lecturer'||role==='teacher';
 const isSuperAdmin=role==='super_admin';
 const isAcademicAdmin=['super_admin','admin','exam_officer'].includes(role);
 const visibleViews=VIEWS.filter(v=>!isLecturer||!['allocations','pins'].includes(v.id));
 const downloadBackup=()=>{
  const stamp=new Date().toISOString().replace(/[:.]/g,'-');
  jsonDownload('RICHEST-Results-Backup-'+stamp+'.json',{
   backupType:'RICHEST_STUDENTS_RESULTS_MANAGEMENT',
   schemaVersion:1,
   generatedAt:new Date().toISOString(),
   exportScope:{role,academicSession:session,level,courseId:courseId||null},
   data:{
    courses,subjects,
    students:students.map(x=>({id:x.id,regNo:x.regNo,name:x.name,department:x.department,courseOfStudy:x.courseOfStudy,level:x.level,session:x.session,academicYear:x.academicYear})),
    assessments,scores:data.scores||[],academicResults:results,subjectResults,teacherAllocations:allocations
   },
   securityNote:'This export excludes authentication credentials, password hashes, student PIN hashes and scratch-card PIN hashes.'
  });
 };
 if(!active)return null;
 return <section className="srm-shell">
  <header className="srm-header"><div><span className="srm-kicker">RICHEST • SUPER ADMIN CONTROL PANEL</span><h1>Students Results Management</h1><p>Academic score entry, verification, publication and student report cards.</p></div><div className="srm-inline">{isAcademicAdmin&&<button className="srm-secondary" onClick={downloadBackup}><Download size={15}/> Download Results Backup</button>}<button className="srm-refresh" onClick={()=>void loadData()} disabled={loading}><RefreshCw size={16}/> Refresh</button></div></header>
  <nav className="srm-nav">{visibleViews.map(v=><button key={v.id} className={view===v.id?'active':''} onClick={()=>setView(v.id)}>{v.label}</button>)}</nav>
  {notice&&<div className="srm-notice" role="status">{notice}<button onClick={()=>setNotice('')} aria-label="Dismiss">×</button></div>}
  {loading?<div className="srm-empty">Loading academic records…</div>:<>
  {view==='overview'&&<div className="srm-grid">
   {[['Registered students',students.length,Users],['Academic assessments',assessments.length,ClipboardList],['Result records',results.length,FileSpreadsheet],['Published results',results.filter(r=>r.status==='Published').length,CheckCircle2]].map(([label,value,Icon]:any)=><article className="srm-stat" key={label}><Icon/><span>{label}</span><b>{value}</b></article>)}
   <article className="srm-panel srm-wide"><h2>Results workflow</h2><div className="srm-flow"><span>Draft</span><i>→</i><span>Submitted</span><i>→</i><span>Approved</span><i>→</i><span>Published</span><i>→</i><span>Locked</span></div><p>Teachers submit scores for review. Examination administrators approve; authorised staff publish. Locked results cannot be edited until the Super Admin unlocks them.</p></article>
   <article className="srm-panel srm-wide"><h2>Class performance snapshot</h2><div className="srm-chart">{['100L','200L','300L'].map(l=>{const rows=results.filter(r=>r.level===l&&r.status==='Published');const avg=rows.length?rows.reduce((n,r)=>n+Number(r.total_score||0),0)/rows.length:0;return <div key={l}><span>{l}</span><div><i style={{width:Math.max(0,Math.min(100,avg))+'%'}}/></div><b>{avg.toFixed(1)}%</b></div>;})}</div></article><article className="srm-panel srm-wide"><h2>Subject performance snapshot</h2><div className="srm-chart">{subjectPerformance.map(x=><div key={x.id}><span>{x.label}</span><div><i style={{width:Math.max(0,Math.min(100,x.average))+'%'}}/></div><b>{x.average.toFixed(1)}%</b></div>)}{!subjectPerformance.length&&<p>No published subject results available yet.</p>}</div></article>
  </div>}
  {view==='scores'&&<div className="srm-grid srm-content-grid">
   <StudentResultEntry token={token} students={students} courses={courses} subjects={subjects} assessments={assessments} subjectResults={subjectResults} academicResults={results} onSaved={loadData}/>
   <article className="srm-panel srm-wide"><h2>Bulk result upload</h2><p>CSV columns: Registration Number, Score, Remarks. The server checks student course, level, session, assessment maximum and teacher allocation.</p><div className="srm-form"><label>Assessment<select value={assessmentId} onChange={e=>setAssessmentId(e.target.value)}><option value="">Select assessment for CSV</option>{assessments.map(a=><option key={a.id} value={a.id}>{a.title} · {a.assessment_type} · {a.level}</option>)}</select></label><label>CSV file<input type="file" accept=".csv,text/csv" onChange={e=>setBulkFile(e.target.files?.[0]||null)}/></label></div><div className="srm-inline"><button className="srm-secondary" onClick={()=>csvDownload('RICHEST-results-template.csv',[['Registration Number','Score','Remarks'],['RICHEST/100/001','75','']])}><Download size={15}/> Download CSV template</button><button className="srm-primary" disabled={busy||!bulkFile||!assessmentId} onClick={()=>void uploadBulk()}><Upload size={15}/> Upload CSV</button></div></article>
  </div>}
  {view==='allocations'&&<div className="srm-grid">
   <article className="srm-panel srm-wide"><h2>Allocate subject to teacher</h2><form className="srm-form" onSubmit={allocate}>
    <label>Teacher<select required value={teacherId} onChange={e=>setTeacherId(e.target.value)}><option value="">Select teacher</option>{teachers.map(t=><option key={t.user_id} value={t.user_id}>{t.display_name||t.staff_id||t.user_id} · {t.role}</option>)}</select></label>
    <label>Course<select required value={courseId} onChange={e=>{setCourseId(e.target.value);setSubjectId('');}}><option value="">Select course</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label>Subject<select required value={subjectId} onChange={e=>setSubjectId(e.target.value)}><option value="">Select subject</option>{subjects.filter(s=>s.course_id===courseId&&s.level===level&&(s.academic_session==='All Sessions'||s.academic_session===session)&&s.is_active!==false).map(s=><option key={s.id} value={s.id}>{s.subject_code} — {s.subject_name}</option>)}</select></label>
    <label>Level<select value={level} onChange={e=>setLevel(e.target.value)}>{['100L','200L','300L'].map(x=><option key={x}>{x}</option>)}</select></label>
    <label>Academic session<input required value={session} onChange={e=>setSession(e.target.value)}/></label>
    <label>Semester<select value={semester} onChange={e=>setSemester(e.target.value)}><option>First Semester</option><option>Second Semester</option></select></label>
    <button className="srm-primary" disabled={busy}>Save allocation</button>
   </form></article>
   <article className="srm-panel srm-wide"><h2>Active teacher allocations</h2><div className="srm-table-wrap"><table><thead><tr><th>Teacher</th><th>Subject</th><th>Course</th><th>Class</th><th>Session</th><th>Action</th></tr></thead><tbody>{allocations.filter(a=>a.is_active).map(a=><tr key={a.id}><td>{teacher(a.teacher_user_id)?.display_name||a.teacher_user_id}</td><td>{subject(a.subject_id)?.subject_name||'Subject'}</td><td>{course(a.course_id)?.name||'Course'}</td><td>{a.level}</td><td>{a.academic_session}</td><td><button className="srm-danger" onClick={()=>void removeAllocation(a.id)}>Deactivate</button></td></tr>)}{!allocations.length&&<tr><td colSpan={6}>No subject allocations yet.</td></tr>}</tbody></table></div></article>
  </div>}
  {view==='workflow'&&<article className="srm-panel"><div className="srm-panel-heading"><div><h2>Result verification & approval</h2><p>Draft → Submitted → Approved → Published. Locking is separate from publication.</p></div><select value={resultFilter} onChange={e=>setResultFilter(e.target.value)}><option value="all">All statuses</option>{['Draft','Submitted','Approved','Published'].map(x=><option key={x}>{x}</option>)}</select></div>
   <div className="srm-actions"><button onClick={()=>void doWorkflow('submit')} disabled={busy||!selectedIds.length}>Submit selected</button>{isAcademicAdmin&&<><button onClick={()=>void doWorkflow('approve')} disabled={busy||!selectedIds.length}>Approve</button><button onClick={()=>void doWorkflow('publish')} disabled={busy||!selectedIds.length}>Publish</button><button onClick={()=>void doWorkflow('unpublish')} disabled={busy||!selectedIds.length}>Unpublish</button><button onClick={()=>void doWorkflow('lock')} disabled={busy||!selectedIds.length}><Lock size={14}/> Lock</button></>}{isSuperAdmin&&<button onClick={()=>void doWorkflow('unlock')} disabled={busy||!selectedIds.length}>Unlock (Super Admin)</button>}</div>
   <div className="srm-table-wrap"><table><thead><tr><th><input type="checkbox" checked={visibleResults.length>0&&visibleResults.every(r=>selectedResults.includes(r.id))} onChange={e=>setSelectedResults(e.target.checked?visibleResults.map(r=>r.id):[])}/></th><th>Student</th><th>Course / Level</th><th>Session</th><th>Total</th><th>Grade</th><th>Status</th><th>Lock</th></tr></thead><tbody>{visibleResults.map(r=><tr key={r.id}><td><input type="checkbox" checked={selectedResults.includes(r.id)} onChange={e=>setSelectedResults(p=>e.target.checked?[...p,r.id]:p.filter(x=>x!==r.id))}/></td><td>{student(r.student_id)?.name}<small>{student(r.student_id)?.regNo}</small></td><td>{course(r.course_id)?.name}<small>{r.level}</small></td><td>{r.academic_session}<small>{r.semester}</small></td><td>{Number(r.total_score||0).toFixed(2)}%</td><td>{r.grade||'—'}</td><td><span className={'srm-status '+String(r.status||'Draft').toLowerCase()}>{r.status}</span></td><td>{r.is_locked?'Locked':'Open'}</td></tr>)}{!visibleResults.length&&<tr><td colSpan={8}>No result records found.</td></tr>}</tbody></table></div>
  </article>}
  {view==='notice-board'&&<div className="srm-grid">
   <article className="srm-panel srm-wide"><h2>Notice Board Examination Results</h2><p>Select one subject to generate the official results sheet for all students with published marks. This is the sheet the College places on the notice board.</p>
    <div className="srm-form">
     <label>Department / Programme<select value={noticeCourseId} onChange={e=>{setNoticeCourseId(e.target.value);setNoticeSubjectId('');}}><option value="">Select programme</option>{courses.map(c=><option key={c.id} value={c.id}>{c.department} — {c.name}</option>)}</select></label>
     <label>Level<select value={noticeLevel} onChange={e=>{setNoticeLevel(e.target.value);setNoticeSubjectId('');}}>{['100L','200L','300L'].map(x=><option key={x}>{x}</option>)}</select></label>
     <label>Session<input value={noticeSession} onChange={e=>setNoticeSession(e.target.value)}/></label>
     <label>Semester<select value={noticeSemester} onChange={e=>{setNoticeSemester(e.target.value);setNoticeSubjectId('');}}><option>First Semester</option><option>Second Semester</option></select></label>
     <label>Subject<select value={noticeSubjectId} onChange={e=>setNoticeSubjectId(e.target.value)}><option value="">Select subject</option>{subjects.filter(x=>x.course_id===noticeCourseId&&x.level===noticeLevel&&(x.academic_session==='All Sessions'||x.academic_session===noticeSession)&&x.semester===noticeSemester&&x.is_active!==false).map(x=><option key={x.id} value={x.id}>{x.subject_code} — {x.subject_name}</option>)}</select></label>
    </div>
    {noticeSubjectId&&(()=>{const sub=subject(noticeSubjectId),c=course(noticeCourseId),rows=subjectResults.filter(r=>r.status==='Published'&&r.subject_id===noticeSubjectId&&r.course_id===noticeCourseId&&r.level===noticeLevel&&r.academic_session===noticeSession&&r.semester===noticeSemester).sort((a,b)=>(student(a.student_id)?.name||'').localeCompare(student(b.student_id)?.name||''));const grade=(v:number)=>v>=70?'A':v>=60?'B':v>=50?'C':v>=45?'D':v>=40?'E':'F';const sampleTable='<table><thead><tr><th>S/N</th><th>FULL_NAMES</th><th>REG_NO</th><th>C.A /30</th><th>EXAMS /70</th><th>TOTAL /100</th><th>GRADE</th></tr></thead><tbody>'+rows.map((r,i)=>{const total=Number(r.ca_score||0)+Number(r.exam_score||0);return '<tr><td>'+(i+1)+'</td><td>'+sampleEscape(student(r.student_id)?.name)+'</td><td>'+sampleEscape(student(r.student_id)?.regNo)+'</td><td>'+Number(r.ca_score||0).toFixed(2)+'</td><td>'+Number(r.exam_score||0).toFixed(2)+'</td><td>'+total.toFixed(2)+'</td><td>'+sampleEscape(r.grade||grade(total))+'</td></tr>';}).join('')+'</tbody></table>';return <><CpanelSampleReference token={token} category="students-results" title="Students results reference / dynamic template" fields={{'college.name':'HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY','department':c?.department||c?.name||'','session':noticeSession,'semester':noticeSemester,'course.title':sub?.subject_name||'','course.code':sub?.subject_code||''}} tableHtml={sampleTable}/><div className="srm-notice-board-actions"><span>{rows.length} published student results</span><button className="srm-primary" disabled={!rows.length} onClick={printReport}><Printer size={15}/> Print / Save as PDF</button></div><article className="srm-notice-board-printable" id="srm-notice-board-print"><header><img src={`${import.meta.env.BASE_URL}richest-school-logo.png`} alt="College crest"/><div><h1>HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY</h1><h2>KANO STATE, NIGERIA</h2><strong>EXAMINATION RESULTS AND CONTINUOUS ASSESSMENT FORM</strong></div></header><div className="srm-notice-board-meta"><span>DEPARTMENT: <b>{c?.department||'—'}</b></span><span>SEMESTER: <b>{noticeSemester}</b></span><span>SESSION: <b>{noticeSession}</b></span><span>COURSE TITLE: <b>{sub?.subject_name||'—'}</b></span><span>CODE: <b>{sub?.subject_code||'—'}</b></span></div><div className="srm-notice-board-grade"><b>GRADING SCALE</b><span>70–100 A</span><span>60–69 B</span><span>50–59 C</span><span>45–49 D</span><span>40–44 E</span><span>00–39 F</span></div><table><thead><tr><th>S/N</th><th>FULL_NAMES</th><th>REG_NO</th><th>C.A out of 30%</th><th>EXAMS out of 70%</th><th>TOTAL out of 100%</th><th>GRADE</th></tr></thead><tbody>{rows.map((r,i)=>{const total=Number(r.ca_score||0)+Number(r.exam_score||0);return <tr key={r.id}><td>{i+1}</td><td>{student(r.student_id)?.name||'—'}</td><td>{student(r.student_id)?.regNo||'—'}</td><td>{Number(r.ca_score||0).toFixed(2)}</td><td>{Number(r.exam_score||0).toFixed(2)}</td><td>{total.toFixed(2)}</td><td>{r.grade||grade(total)}</td></tr>;})}{!rows.length&&<tr><td colSpan={7}>No published subject results are available for this selection.</td></tr>}</tbody></table><footer><span>OFFICIAL RESULT SHEET • RICHEST ACADEMIC AFFAIRS</span><span>Generated: {new Date().toLocaleDateString('en-GB')}</span></footer></article></>;})()}
   </article>
  </div>}
  {view==='report-cards'&&<div className="srm-grid">
   <article className="srm-panel srm-wide"><h2>Student report card</h2><label className="srm-single-label">Select student<select value={selectedStudent} onChange={e=>{setSelectedStudent(e.target.value);const chosen=students.find(x=>x.id===e.target.value);if(chosen?.session)setStatementSession(chosen.session);}}><option value="">Select student</option>{students.map(s=><option key={s.id} value={s.id}>{s.regNo} — {s.name}</option>)}</select></label>
    {selectedStudent&&<><div className="srm-report-filters"><label>Academic Session<input value={statementSession} onChange={e=>setStatementSession(e.target.value)}/></label><label>Semester<select value={statementSemester} onChange={e=>setStatementSemester(e.target.value)}><option>First Semester</option><option>Second Semester</option></select></label></div><CpanelSampleReference token={token} category="statement-of-results" title="Statement of results reference / dynamic template" fields={{'college.name':'HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY','student.name':student(selectedStudent)?.name||'','student.reg_no':student(selectedStudent)?.regNo||'','student.department':student(selectedStudent)?.department||'','student.programme':student(selectedStudent)?.courseOfStudy||'','session':statementSession,'semester':statementSemester}} tableHtml={(()=>{const st=student(selectedStudent),courseIdForStudent=courses.find(c=>c.name===st?.courseOfStudy)?.id;const reportSubjects=subjects.filter(x=>x.is_active!==false&&x.course_id===courseIdForStudent&&x.level===st?.level&&(x.academic_session==='All Sessions'||x.academic_session===statementSession)&&x.semester===statementSemester).sort((a,b)=>String(a.subject_code||'').localeCompare(String(b.subject_code||'')));return '<table><thead><tr><th>S/N</th><th>COURSE CODE</th><th>COURSE TITLE</th><th>CU</th><th>SCORE</th><th>GRADE</th><th>REMARKS</th></tr></thead><tbody>'+reportSubjects.map((sub,i)=>{const r=publishedSubjectResults.find(x=>x.subject_id===sub.id&&x.academic_session===statementSession&&x.semester===statementSemester);return '<tr><td>'+(i+1)+'</td><td>'+sampleEscape(sub.subject_code)+'</td><td>'+sampleEscape(sub.subject_name)+'</td><td>'+Number(sub.credit_units||0)+'</td><td>'+(r?Number(r.total_score||0).toFixed(2):'Pending')+'</td><td>'+sampleEscape(r?.grade||'—')+'</td><td>'+(r?(Number(r.total_score||0)>=40?'PASS':'FAIL'):'Pending')+'</td></tr>';}).join('')+'</tbody></table>';})()}/><div className="srm-report" id="srm-print-report"><div className="srm-report-frame"><img className="srm-report-watermark" src={`${import.meta.env.BASE_URL}richest-school-logo.png`} alt=""/><header className="srm-report-header"><img src={`${import.meta.env.BASE_URL}richest-school-logo.png`} alt="College crest"/><div><h1>HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY</h1><h2>KANO STATE, NIGERIA</h2><b>OFFICE OF THE REGISTRAR / ACADEMIC AFFAIRS DIVISION</b><strong>STATEMENT OF RESULTS</strong></div></header><section className="srm-report-student"><h3>STUDENT INFORMATION</h3><div><span>NAME OF STUDENT: <b>{student(selectedStudent)?.name||'—'}</b></span><span>REGISTRATION NO: <b>{student(selectedStudent)?.regNo||'—'}</b></span><span>DEPARTMENT: <b>{student(selectedStudent)?.department||'—'}</b></span><span>PROGRAMME: <b>{student(selectedStudent)?.courseOfStudy||'—'}</b></span><span>SESSION: <b>{statementSession}</b></span><span>SEMESTER: <b>{statementSemester}</b></span></div></section><section className="srm-report-table"><h3>EXAMINATION RESULTS TABLE</h3><div className="srm-table-wrap"><table><thead><tr><th>S/N</th><th>COURSE CODE</th><th>COURSE TITLE</th><th>CREDIT UNITS</th><th>SCORE (%)</th><th>GRADE</th><th>GRADE POINT</th><th>REMARKS</th></tr></thead><tbody>{(()=>{const st=student(selectedStudent),courseIdForStudent=courses.find(c=>c.name===st?.courseOfStudy)?.id;const reportSubjects=subjects.filter(x=>x.is_active!==false&&x.course_id===courseIdForStudent&&x.level===st?.level&&(x.academic_session==='All Sessions'||x.academic_session===statementSession)&&x.semester===statementSemester).sort((a,b)=>String(a.subject_code||'').localeCompare(String(b.subject_code||'')));const rows=reportSubjects.map(sub=>({sub,result:publishedSubjectResults.find(r=>r.subject_id===sub.id&&r.academic_session===statementSession&&r.semester===statementSemester)}));return rows.length?rows.map(({sub,result:r},i)=><tr key={sub.id}><td>{i+1}</td><td>{sub.subject_code||'—'}</td><td>{sub.subject_name||'—'}</td><td>{Number(sub.credit_units||0)}</td><td>{r?Number(r.total_score||0).toFixed(2):'Pending'}</td><td>{r?.grade||'—'}</td><td>{r&&Number(r.grade_point)>0?Number(r.grade_point).toFixed(2):'—'}</td><td>{r?(Number(r.total_score||0)>=40?'PASS':'FAIL'):'Pending'}</td></tr>):<tr><td colSpan={8} className="srm-report-no-results">No subjects are configured for this student’s programme, level and selected semester.</td></tr>;})()}</tbody></table></div></section><section className="srm-report-summary"><h3>SUMMARY OF RESULTS</h3>{(()=>{const st=student(selectedStudent),courseIdForStudent=courses.find(c=>c.name===st?.courseOfStudy)?.id;const reportSubjects=subjects.filter(x=>x.is_active!==false&&x.course_id===courseIdForStudent&&x.level===st?.level&&(x.academic_session==='All Sessions'||x.academic_session===statementSession)&&x.semester===statementSemester);const rows=reportSubjects.map(sub=>publishedSubjectResults.find(r=>r.subject_id===sub.id&&r.academic_session===statementSession&&r.semester===statementSemester)).filter(Boolean) as AnyRow[];const registered=reportSubjects.reduce((n,x)=>n+Number(x.credit_units||0),0),passed=rows.filter(r=>Number(r.total_score||0)>=40).reduce((n,r)=>n+Number(subject(r.subject_id)?.credit_units||0),0);const points=rows.reduce((n,r)=>n+Number(r.grade_point||0)*Number(subject(r.subject_id)?.credit_units||0),0);const hasGradePoints=rows.some(r=>Number(r.grade_point)>0)||rows.length>0&&rows.every(r=>r.grade==='F');const cgpa=hasGradePoints&&registered>0?(points/registered).toFixed(2):'—';return <div><span>TOTAL CREDIT UNITS REGISTERED: <b>{registered||'—'}</b></span><span>TOTAL CREDIT UNITS PASSED: <b>{passed||0}</b></span><span>TOTAL GRADE POINTS (TGP): <b>{hasGradePoints?points.toFixed(2):'—'}</b></span><span>CUMULATIVE GRADE POINT AVERAGE (CGPA): <b>{cgpa}</b></span><span>CLASS OF DIPLOMA / REMARK: <b>—</b></span></div>;})()}</section><section className="srm-report-certification"><b>CERTIFICATION / ATTESTATION:</b><div><span>PREPARED BY: __________________________</span><img src={`${import.meta.env.BASE_URL}richest-school-logo.png`} alt="College seal"/><span>REGISTRAR: __________________________</span></div><small>THIS STATEMENT OF RESULTS IS SUBJECT TO RATIFICATION BY THE COLLEGE ACADEMIC BOARD.</small></section></div></div><button className="srm-primary" onClick={printReport}><Printer size={15}/> Print / Save as PDF</button></>}
   </article>
   {selectedResult&&<article className="srm-panel srm-wide"><h2>Behavioural ratings & remarks</h2><div className="srm-rating-grid">{[...AFFECTIVE.map(x=>({x,type:'affective'})),...PSYCHOMOTOR.map(x=>({x,type:'psychomotor'}))].map(({x,type})=><label key={type+x}>{x}<select value={(type==='affective'?affective:psychomotor)[x]||''} onChange={e=>(type==='affective'?setAffective:setPsychomotor)(p=>({...p,[x]:e.target.value}))}><option value="">Select rating</option>{RATING.map(v=><option key={v}>{v}</option>)}</select></label>)}</div><label>Teacher remarks<textarea value={teacherRemarks} onChange={e=>setTeacherRemarks(e.target.value)}/></label>{isAcademicAdmin&&<label>Principal remarks<textarea value={principalRemarks} onChange={e=>setPrincipalRemarks(e.target.value)}/></label>}<button className="srm-primary" onClick={()=>void saveRemarks()} disabled={busy}>Save ratings & remarks</button></article>}
   <article className="srm-panel srm-wide"><h2>Select result for behavioural assessment</h2><div className="srm-table-wrap"><table><thead><tr><th>Student</th><th>Session</th><th>Semester</th><th>Status</th><th>Action</th></tr></thead><tbody>{results.filter(r=>!selectedStudent||r.student_id===selectedStudent).map(r=><tr key={r.id}><td>{student(r.student_id)?.name}</td><td>{r.academic_session}</td><td>{r.semester}</td><td>{r.status}</td><td><button className="srm-secondary" onClick={()=>{setSelectedResult(r);setAffective(r.affective_ratings||{});setPsychomotor(r.psychomotor_ratings||{});setTeacherRemarks(r.teacher_remarks||'');setPrincipalRemarks(r.principal_remarks||'');}}>Edit remarks</button></td></tr>)}</tbody></table></div></article>
  </div>}
  {view==='broadsheet'&&<article className="srm-panel srm-printable"><div className="srm-panel-heading"><div><h2>Master Broadsheet</h2><p>Published class results and calculated class positions.</p></div><div className="srm-inline"><select value={courseId} onChange={e=>{setCourseId(e.target.value);setBroadsheetSubjectId('');}}><option value="">All courses</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><select value={level} onChange={e=>{setLevel(e.target.value);setBroadsheetSubjectId('');}}>{['100L','200L','300L'].map(x=><option key={x}>{x}</option>)}</select><input value={session} onChange={e=>{setSession(e.target.value);setBroadsheetSubjectId('');}} aria-label="Academic session"/><select value={broadsheetSubjectId} onChange={e=>setBroadsheetSubjectId(e.target.value)}><option value="">Overall class broadsheet</option>{subjects.filter(x=>(!courseId||x.course_id===courseId)&&x.level===level&&x.academic_session===session).map(x=><option key={x.id} value={x.id}>{x.subject_code} — {x.subject_name}</option>)}</select></div></div><div className="srm-average">{broadsheetSubjectId?<>Subject average: <b>{subjectAverage.toFixed(2)}%</b> · Published subject results: <b>{subjectRanked.length}</b></>:<>Class average: <b>{average.toFixed(2)}%</b> · Students with published results: <b>{ranked.length}</b></>}</div><div className="srm-table-wrap">{broadsheetSubjectId?<table><thead><tr><th>Position</th><th>Registration No.</th><th>Student</th><th>C.A /30</th><th>Exam /70</th><th>Total /100</th><th>Grade</th></tr></thead><tbody>{subjectRanked.map(r=><tr key={r.id}><td>{r.subject_position||'—'}</td><td>{student(r.student_id)?.regNo}</td><td>{student(r.student_id)?.name}</td><td>{r.ca_score}/30</td><td>{r.exam_score}/70</td><td>{Number(r.total_score||0).toFixed(2)}</td><td>{r.grade||'—'}</td></tr>)}{!subjectRanked.length&&<tr><td colSpan={7}>No published subject results match this class/session.</td></tr>}</tbody></table>:<table><thead><tr><th>Position</th><th>Registration No.</th><th>Student</th><th>Course</th><th>C.A /30</th><th>Exam /70</th><th>Total /100</th><th>Grade</th></tr></thead><tbody>{ranked.map(r=><tr key={r.id}><td>{r.classPosition}</td><td>{student(r.student_id)?.regNo}</td><td>{student(r.student_id)?.name}</td><td>{course(r.course_id)?.name}</td><td>{r.ca_score}/30</td><td>{r.exam_score}/70</td><td>{Number(r.total_score||0).toFixed(2)}</td><td>{r.grade}</td></tr>)}{!ranked.length&&<tr><td colSpan={8}>No published results match this class/session.</td></tr>}</tbody></table>}</div><button className="srm-primary" onClick={printReport}><Printer size={15}/> Print broadsheet</button></article>}
  {view==='pins'&&<div className="srm-grid"><article className="srm-panel srm-wide"><h2>Result checker scratch cards</h2><p>Generate single-use or limited-use PINs. The server stores only salted PBKDF2 hashes and displays each plaintext PIN once.</p><div className="srm-form"><label>Course<select value={pinCourseId} onChange={e=>{setPinCourseId(e.target.value);setPinStudentId('');}}><option value="">Select course</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Session<input value={pinSession} onChange={e=>{setPinSession(e.target.value);setPinStudentId('');}}/></label><label>Level<select value={pinLevel} onChange={e=>{setPinLevel(e.target.value);setPinStudentId('');}}><option>100L</option><option>200L</option><option>300L</option></select></label><label>Student<select required value={pinStudentId} onChange={e=>setPinStudentId(e.target.value)}><option value="">Select student</option>{students.filter(s=>s.level===pinLevel&&s.session===pinSession&&courses.find(c=>c.name===s.courseOfStudy)?.id===pinCourseId).map(s=><option key={s.id} value={s.id}>{s.regNo} — {s.name}</option>)}</select></label><label>Maximum uses per PIN<input type="number" min="1" max="5" value={pinMaxUses} onChange={e=>setPinMaxUses(e.target.value)}/></label></div><button className="srm-primary" onClick={()=>void generatePins()} disabled={busy||!pinStudentId}>Generate Student PIN</button></article>
   {!!pinRows.length&&<article className="srm-panel srm-wide"><div className="srm-panel-heading"><h2>Newly generated PINs — shown once</h2><button className="srm-secondary" onClick={()=>csvDownload('RICHEST-result-checker-PINs.csv',[['Registration Number','Student','PIN','Session','Level'],...pinRows.map(p=>[p.regNo,p.studentName,p.pin,p.academicSession,p.level])])}><Download size={15}/> Download CSV</button></div><div className="srm-pin-grid">{pinRows.map(p=><div key={p.id}><b>{p.pin}</b><small>{p.regNo} · {p.academicSession} · {p.level}</small></div>)}</div><p className="srm-warning">Store this file securely and distribute it privately. Once you leave this screen, the plaintext PINs cannot be recovered.</p></article>}
  </div>}
  </>}
 </section>;
}
