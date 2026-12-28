import { useCallback, useEffect, useState } from 'react';
import { Building2, CalendarDays, Users, GraduationCap, RefreshCw, Save, Pencil, X } from 'lucide-react';
import { cloudRequest } from './cloud';
import './cmis-registry.css';
import CmisAcademicSetup from './CmisAcademicSetup';
import CmisStudentVerification from './CmisStudentVerification';
import StudentAdminTools from './StudentAdminTools';


type Faculty = { id:string; code:string; name:string; short_name:string; status:'ACTIVE'|'INACTIVE'; created_at:string; updated_at:string };
type Department = { id:string; code:string; name:string; short_name:string; status:'ACTIVE'|'INACTIVE'; faculty_id:string|null; faculties?:{id:string;code:string;name:string}|null; created_at:string; updated_at:string };
type AcademicSession = { id:string; code:string; label:string; start_date:string|null; end_date:string|null; status:'PLANNED'|'ACTIVE'|'CLOSED'; is_current:boolean; created_at:string; updated_at:string };
type Programme = { id:string; code:string; name:string; short_name:string; degree_type:string; duration_in_semesters:number; department_id:string; status:'ACTIVE'|'INACTIVE'; departments?:{id:string;code:string;name:string}|null };
type Props = { token:string };

export default function CmisRegistry({token}:Props) {
 const [tab,setTab]=useState<'faculties'|'departments'|'programmes'|'sessions'|'curriculum'|'student-records'|'student-readiness'|'student-verification'>('faculties');
 const [studentWorkspaceTab,setStudentWorkspaceTab]=useState<'records'|'verification'|'readiness'>('records');
 const [readiness,setReadiness]=useState<any|null>(null);
 const [faculties,setFaculties]=useState<Faculty[]>([]);
 const [sessions,setSessions]=useState<AcademicSession[]>([]);
 const [departments,setDepartments]=useState<Department[]>([]);
 const [programmes,setProgrammes]=useState<Programme[]>([]);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [editingFaculty,setEditingFaculty]=useState<Faculty|null>(null);
 const [editingSession,setEditingSession]=useState<AcademicSession|null>(null);
 const [editingDepartment,setEditingDepartment]=useState<Department|null>(null);
 const [editingProgramme,setEditingProgramme]=useState<Programme|null>(null);
 const [facultyForm,setFacultyForm]=useState({code:'',name:'',shortName:''});
 const [sessionForm,setSessionForm]=useState({code:'',label:'',startDate:'',endDate:''});
 const [departmentForm,setDepartmentForm]=useState({code:'',name:'',shortName:'',facultyId:''});
 const [programmeForm,setProgrammeForm]=useState({code:'',name:'',shortName:'',degreeType:'ND',durationInSemesters:'6',departmentId:''});

 const refresh=useCallback(async()=>{
  setLoading(true);setError('');
  try {
   const [f,d,p,s,readinessResult]=await Promise.all([
    cloudRequest('/admin/cmis/faculties',token),
    cloudRequest('/admin/cmis/departments',token),
    cloudRequest('/admin/cmis/programmes',token),
    cloudRequest('/admin/cmis/academic-sessions',token),
    cloudRequest('/admin/cmis/student-enrolment-readiness',token)
   ]);
   setFaculties(Array.isArray(f.faculties)?f.faculties:[]);
   setDepartments(Array.isArray(d.departments)?d.departments:[]);
   setProgrammes(Array.isArray(p.programmes)?p.programmes:[]);
   setSessions(Array.isArray(s.sessions)?s.sessions:[]);
   setReadiness(readinessResult.readiness||null);
  } catch(e) { setError(e instanceof Error?e.message:'Could not load the institutional registry.'); }
  finally { setLoading(false); }
 },[token]);
 useEffect(()=>{void refresh();},[refresh]);

 const saveFaculty=async(e:React.FormEvent)=>{
  e.preventDefault();setSaving(true);setError('');setNotice('');
  try {
   const payload={code:facultyForm.code,name:facultyForm.name,shortName:facultyForm.shortName};
   if(editingFaculty) await cloudRequest('/admin/cmis/faculties/'+editingFaculty.id,token,payload,'PUT');
   else await cloudRequest('/admin/cmis/faculties',token,payload,'POST');
   setNotice(editingFaculty?'Faculty updated.':'Faculty created.');
   setEditingFaculty(null);setFacultyForm({code:'',name:'',shortName:''});await refresh();
  } catch(e) {setError(e instanceof Error?e.message:'Could not save faculty.');}
  finally {setSaving(false);}
 };
 const saveProgramme=async(e:React.FormEvent)=>{
  e.preventDefault();setSaving(true);setError('');setNotice('');
  try { const payload={code:programmeForm.code,name:programmeForm.name,shortName:programmeForm.shortName,degreeType:programmeForm.degreeType,durationInSemesters:Number(programmeForm.durationInSemesters),departmentId:programmeForm.departmentId};
   if(editingProgramme) await cloudRequest('/admin/cmis/programmes/'+editingProgramme.id,token,payload,'PUT'); else await cloudRequest('/admin/cmis/programmes',token,payload,'POST');
   setNotice(editingProgramme?'Programme updated.':'Programme created.');setEditingProgramme(null);setProgrammeForm({code:'',name:'',shortName:'',degreeType:'ND',durationInSemesters:'6',departmentId:''});await refresh();
  } catch(e) {setError(e instanceof Error?e.message:'Could not save programme.');} finally {setSaving(false);}
 };
 const editProgramme=(p:Programme)=>{setEditingProgramme(p);setProgrammeForm({code:p.code,name:p.name,shortName:p.short_name,degreeType:p.degree_type,durationInSemesters:String(p.duration_in_semesters),departmentId:p.department_id});setTab('programmes');};
 const updateProgrammeStatus=async(p:Programme)=>{setSaving(true);setError('');try{await cloudRequest('/admin/cmis/programmes/'+p.id,token,{status:p.status==='ACTIVE'?'INACTIVE':'ACTIVE'},'PUT');setNotice('Programme status updated.');await refresh();}catch(e){setError(e instanceof Error?e.message:'Could not update programme status.');}finally{setSaving(false);}};
 const saveDepartment=async(e:React.FormEvent)=>{
  e.preventDefault();setSaving(true);setError('');setNotice('');
  try {
   const payload={code:departmentForm.code,name:departmentForm.name,shortName:departmentForm.shortName,facultyId:departmentForm.facultyId};
   if(editingDepartment) await cloudRequest('/admin/cmis/departments/'+editingDepartment.id,token,payload,'PUT');
   else await cloudRequest('/admin/cmis/departments',token,payload,'POST');
   setNotice(editingDepartment?'Department updated.':'Department created.');
   setEditingDepartment(null);setDepartmentForm({code:'',name:'',shortName:'',facultyId:''});await refresh();
  } catch(e) {setError(e instanceof Error?e.message:'Could not save department.');}
  finally {setSaving(false);}
 };
 const editDepartment=(d:Department)=>{setEditingDepartment(d);setDepartmentForm({code:d.code,name:d.name,shortName:d.short_name,facultyId:d.faculty_id||''});setTab('departments');};
 const updateDepartmentStatus=async(d:Department)=>{setSaving(true);setError('');try{await cloudRequest('/admin/cmis/departments/'+d.id,token,{status:d.status==='ACTIVE'?'INACTIVE':'ACTIVE'},'PUT');setNotice('Department status updated.');await refresh();}catch(e){setError(e instanceof Error?e.message:'Could not update department status.');}finally{setSaving(false);}};
 const saveSession=async(e:React.FormEvent)=>{
  e.preventDefault();setSaving(true);setError('');setNotice('');
  try {
   const payload={code:sessionForm.code,label:sessionForm.label,startDate:sessionForm.startDate||null,endDate:sessionForm.endDate||null};
   if(editingSession) await cloudRequest('/admin/cmis/academic-sessions/'+editingSession.id,token,payload,'PUT');
   else await cloudRequest('/admin/cmis/academic-sessions',token,payload,'POST');
   setNotice(editingSession?'Academic session updated.':'Academic session created.');
   setEditingSession(null);setSessionForm({code:'',label:'',startDate:'',endDate:''});await refresh();
  } catch(e) {setError(e instanceof Error?e.message:'Could not save academic session.');}
  finally {setSaving(false);}
 };
 const editFaculty=(f:Faculty)=>{setEditingFaculty(f);setFacultyForm({code:f.code,name:f.name,shortName:f.short_name||''});setTab('faculties');};
 const editSession=(s:AcademicSession)=>{setEditingSession(s);setSessionForm({code:s.code,label:s.label,startDate:s.start_date||'',endDate:s.end_date||''});setTab('sessions');};
 const updateFacultyStatus=async(f:Faculty)=>{setSaving(true);setError('');try{await cloudRequest('/admin/cmis/faculties/'+f.id,token,{status:f.status==='ACTIVE'?'INACTIVE':'ACTIVE'},'PUT');setNotice('Faculty status updated.');await refresh();}catch(e){setError(e instanceof Error?e.message:'Could not update faculty status.');}finally{setSaving(false);}};
 const updateSession=async(s:AcademicSession,patch:Record<string,unknown>)=>{setSaving(true);setError('');try{await cloudRequest('/admin/cmis/academic-sessions/'+s.id,token,patch,'PUT');setNotice('Academic session updated.');await refresh();}catch(e){setError(e instanceof Error?e.message:'Could not update academic session.');}finally{setSaving(false);}};
 const cancelEdit=()=>{setEditingProgramme(null);setProgrammeForm({code:'',name:'',shortName:'',degreeType:'ND',durationInSemesters:'6',departmentId:''});setEditingDepartment(null);setDepartmentForm({code:'',name:'',shortName:'',facultyId:''});setEditingFaculty(null);setFacultyForm({code:'',name:'',shortName:''});setEditingSession(null);setSessionForm({code:'',label:'',startDate:'',endDate:''});};

 return <section className="cmis-registry">
  <header className="cmis-registry-heading"><div><span className="cmis-eyebrow">SUPER ADMIN CONTROL PANEL / ACADEMIC REGISTRY</span><h2>Institutional Academic Registry</h2><p>Manage official faculties and academic sessions. Existing CBT courses, subjects and student records remain separate until approved mapping is completed.</p></div><button type="button" className="cmis-refresh" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={16}/> Refresh</button></header>
  <div className="cmis-summary"><article><Building2/><span>FACULTIES</span><b>{faculties.length}</b></article><article><Users/><span>DEPARTMENTS</span><b>{departments.length}</b></article><article><CalendarDays/><span>ACADEMIC SESSIONS</span><b>{sessions.length}</b></article><article><span className="cmis-current-dot"/><span>CURRENT SESSION</span><b>{sessions.find(s=>s.is_current)?.label||'Not configured'}</b></article></div>
  <nav className="cmis-tabs cmis-registry-nav" aria-label="Academic registry sections">
   <div className="cmis-tab-group"><span className="cmis-tab-group-label">College Structure</span>
    <button type="button" className={tab==='faculties'?'active':''} onClick={()=>setTab('faculties')}><Building2 size={16}/> Faculties</button>
    <button type="button" className={tab==='departments'?'active':''} onClick={()=>setTab('departments')}><Users size={16}/> Departments</button>
    <button type="button" className={tab==='programmes'?'active':''} onClick={()=>setTab('programmes')}><GraduationCap size={16}/> Programmes</button>
    <button type="button" className={tab==='sessions'?'active':''} onClick={()=>setTab('sessions')}><CalendarDays size={16}/> Academic Sessions</button>
   </div>
   <div className="cmis-tab-group"><span className="cmis-tab-group-label">Academic Setup</span>
    <button type="button" className={tab==='curriculum'?'active':''} onClick={()=>setTab('curriculum')}><GraduationCap size={16}/> Curriculum & Subjects</button>
   </div>
   <div className="cmis-tab-group"><span className="cmis-tab-group-label">Student Administration</span>
    <button type="button" className={tab==='student-records'?'active':''} onClick={()=>{setTab('student-records');setStudentWorkspaceTab('records');}}><Users size={16}/> Student Records Workspace</button>
   </div>
  </nav>
  {error&&<div className="cmis-message error" role="alert">{error}</div>}{notice&&<div className="cmis-message success" role="status">{notice}</div>}
  {tab==='curriculum'?<CmisAcademicSetup token={token}/>:null}
  {tab==='student-records'?<div className="cmis-student-workspace">
   <header className="cmis-registry-heading"><div><span className="cmis-eyebrow">SUPER ADMIN / STUDENT ADMINISTRATION</span><h2>Student Records Workspace</h2><p>One workspace for student profiles, registration review, roster readiness, profile verification and PIN administration. Existing records and permissions remain unchanged.</p></div></header>
   <nav className="cmis-tabs" aria-label="Student records workspace sections">
    <button type="button" className={studentWorkspaceTab==='records'?'active':''} onClick={()=>setStudentWorkspaceTab('records')}><Users size={16}/> Records, Registration & PINs</button>
    <button type="button" className={studentWorkspaceTab==='verification'?'active':''} onClick={()=>setStudentWorkspaceTab('verification')}><Users size={16}/> Profile Verification</button>
    <button type="button" className={studentWorkspaceTab==='readiness'?'active':''} onClick={()=>setStudentWorkspaceTab('readiness')}><GraduationCap size={16}/> Enrolment Readiness</button>
   </nav>
   {studentWorkspaceTab==='records'?<StudentAdminTools token={token} permissions={{students:true,courses:true,assessments:true,admissions:true,admins:true,settings:true,cbt:true}}/>:null}
   {studentWorkspaceTab==='verification'?<CmisStudentVerification token={token}/>:null}
   {studentWorkspaceTab==='readiness'?<section className="cmis-student-readiness"><header className="cmis-registry-heading"><div><span className="cmis-eyebrow">SUPER ADMIN / STUDENT REGISTRY</span><h2>Student Profile Verification & Enrolment Readiness</h2><p>Read-only readiness audit of existing CBT candidates and roster drafts. No student accounts, PINs, scores or results are changed here.</p></div><button type="button" className="cmis-refresh" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={16}/> Refresh audit</button></header>
   {!readiness?<p className="cmis-empty">Readiness data is unavailable. Refresh to try again.</p>:<><div className="cmis-summary"><article><Users/><span>CBT CANDIDATES</span><b>{readiness.candidateCount}</b></article><article><Users/><span>ROSTER DRAFTS</span><b>{readiness.rosterCount}</b></article><article><GraduationCap/><span>NORMALIZED STUDENTS</span><b>{readiness.normalizedStudentCount}</b></article><article><CalendarDays/><span>CURRICULUM MAPPINGS</span><b>{readiness.curriculumMappingCount}</b></article></div>
   <div className="cmis-content-grid"><article className="cmis-table-panel"><h3>Profile information still required</h3><div className="cmis-readiness-list"><p><b>{readiness.missingDateOfBirth}</b><span>Date of birth — not present in the legacy CBT candidate schema</span></p><p><b>{readiness.missingGender}</b><span>Gender — not present in the legacy CBT candidate schema</span></p><p><b>{readiness.missingPhone}</b><span>Phone numbers missing</span></p><p><b>{readiness.missingEmail}</b><span>Email addresses missing</span></p><p><b>{readiness.missingPhoto}</b><span>Passport photographs missing</span></p><p><b>{readiness.missingAddress}</b><span>Address missing from roster drafts</span></p></div></article>
   <article className="cmis-table-panel"><h3>Enrolment prerequisites</h3><div className="cmis-readiness-list"><p><b>{readiness.batchCount}</b><span>Intake batches configured</span></p><p><b>{readiness.regulationCount}</b><span>Academic regulations configured</span></p><p><b>{readiness.semesterCount}</b><span>Semester master records configured</span></p><p><b>{readiness.subjectCount}</b><span>Normalized subject master records</span></p><p><b>{readiness.rosterImported}</b><span>Roster records marked imported</span></p><p><b>{readiness.rosterNeedsReview}</b><span>Roster records needing review</span></p><p><b>{readiness.rosterDraft}</b><span>Roster records still draft</span></p></div></article></div>
   <div className="cmis-message error"><b>Enrolment is intentionally blocked.</b> Create the official intake batch and academic regulation, verify each student's missing profile details, then map approved subjects. The 2025/2026 academic session is not automatically treated as an intake batch.</div></>}
  </section>:null}
  </div>:null}
  {tab==='departments'?<div className="cmis-content-grid">
   <form className="cmis-form" onSubmit={saveDepartment}><h3>{editingDepartment?'Edit Department':'Add Department'}</h3><label>Department Code<input value={departmentForm.code} onChange={e=>setDepartmentForm(v=>({...v,code:e.target.value.toUpperCase()}))} placeholder="e.g. NS" maxLength={20} required/></label><label>Department Name<input value={departmentForm.name} onChange={e=>setDepartmentForm(v=>({...v,name:e.target.value}))} placeholder="Department of Nursing Science" minLength={3} maxLength={160} required/></label><label>Short Name<input value={departmentForm.shortName} onChange={e=>setDepartmentForm(v=>({...v,shortName:e.target.value}))} placeholder="Nursing" minLength={2} maxLength={60} required/></label><label>Faculty<select value={departmentForm.facultyId} onChange={e=>setDepartmentForm(v=>({...v,facultyId:e.target.value}))} required><option value="">Select active faculty</option>{faculties.filter(f=>f.status==='ACTIVE').map(f=><option key={f.id} value={f.id}>{f.code} — {f.name}</option>)}</select></label><div className="cmis-form-actions"><button className="cmis-primary" disabled={saving||!faculties.some(f=>f.status==='ACTIVE')}><Save size={15}/>{saving?'Saving…':editingDepartment?'Update Department':'Create Department'}</button>{editingDepartment&&<button type="button" className="cmis-secondary" onClick={cancelEdit}><X size={15}/> Cancel</button>}</div>{!faculties.some(f=>f.status==='ACTIVE')&&<p className="cmis-empty">Create and activate a Faculty first. Departments must belong to an active Faculty.</p>}</form>
   <div className="cmis-table-panel"><div className="cmis-panel-title"><div><h3>Department Register</h3><p>{departments.length} departments recorded</p></div></div>{loading?<p>Loading departments…</p>:departments.length===0?<p className="cmis-empty">No departments have been created. Add an approved department under an active faculty.</p>:<div className="cmis-table-wrap"><table><thead><tr><th>Code</th><th>Department</th><th>Faculty</th><th>Status</th><th>Actions</th></tr></thead><tbody>{departments.map(d=><tr key={d.id}><td><b>{d.code}</b></td><td>{d.name}<small>{d.short_name}</small></td><td>{d.faculties?d.faculties.code+' — '+d.faculties.name:'Faculty not assigned'}</td><td><span className={'cmis-status '+d.status.toLowerCase()}>{d.status}</span></td><td><div className="cmis-row-actions"><button onClick={()=>editDepartment(d)} aria-label="Edit department"><Pencil size={14}/></button><button disabled={saving} onClick={()=>void updateDepartmentStatus(d)}>{d.status==='ACTIVE'?'Deactivate':'Activate'}</button></div></td></tr>)}</tbody></table></div>}</div>
  </div>:null}
  {tab==='programmes'?<div className="cmis-content-grid">
   <form className="cmis-form" onSubmit={saveProgramme}><h3>{editingProgramme?'Edit Programme':'Add Programme'}</h3>
    <label>Programme Code<input value={programmeForm.code} onChange={e=>setProgrammeForm(v=>({...v,code:e.target.value.toUpperCase()}))} required maxLength={30}/></label>
    <label>Programme Name<input value={programmeForm.name} onChange={e=>setProgrammeForm(v=>({...v,name:e.target.value}))} required minLength={3} maxLength={160}/></label>
    <label>Short Name<input value={programmeForm.shortName} onChange={e=>setProgrammeForm(v=>({...v,shortName:e.target.value}))} required minLength={2} maxLength={60}/></label>
    <label>Qualification<select value={programmeForm.degreeType} onChange={e=>setProgrammeForm(v=>({...v,degreeType:e.target.value}))}><option value="ND">National Diploma (ND)</option><option value="HND">Higher National Diploma (HND)</option><option value="Certificate">Certificate</option><option value="Professional">Professional</option><option value="Other">Other</option></select></label>
    <label>Duration (Semesters)<input type="number" min="1" max="20" step="1" value={programmeForm.durationInSemesters} onChange={e=>setProgrammeForm(v=>({...v,durationInSemesters:e.target.value}))} required/></label>
    <label>Department<select value={programmeForm.departmentId} onChange={e=>setProgrammeForm(v=>({...v,departmentId:e.target.value}))} required><option value="">Select active department</option>{departments.filter(d=>d.status==='ACTIVE').map(d=><option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}</select></label>
    <div className="cmis-form-actions"><button className="cmis-primary" disabled={saving||!departments.some(d=>d.status==='ACTIVE')}><Save size={15}/>{saving?'Saving…':editingProgramme?'Update Programme':'Create Programme'}</button>{editingProgramme&&<button type="button" className="cmis-secondary" onClick={cancelEdit}><X size={15}/> Cancel</button>}</div>
   </form>
   <div className="cmis-table-panel"><div className="cmis-panel-title"><div><h3>Programme Register</h3><p>{programmes.length} programmes recorded</p></div></div>{loading?<p>Loading programmes…</p>:programmes.length===0?<p className="cmis-empty">No programmes recorded. Add only officially approved programmes.</p>:<div className="cmis-table-wrap"><table><thead><tr><th>Code</th><th>Programme</th><th>Department</th><th>Qualification</th><th>Duration</th><th>Status</th><th>Actions</th></tr></thead><tbody>{programmes.map(p=><tr key={p.id}><td><b>{p.code}</b></td><td>{p.name}<small>{p.short_name}</small></td><td>{p.departments?p.departments.code+' — '+p.departments.name:'—'}</td><td>{p.degree_type}</td><td>{p.duration_in_semesters} semesters</td><td><span className={'cmis-status '+p.status.toLowerCase()}>{p.status}</span></td><td><div className="cmis-row-actions"><button onClick={()=>editProgramme(p)}><Pencil size={14}/></button><button disabled={saving} onClick={()=>void updateProgrammeStatus(p)}>{p.status==='ACTIVE'?'Deactivate':'Activate'}</button></div></td></tr>)}</tbody></table></div>}</div>
  </div>:null}
  {tab==='faculties'?<div className="cmis-content-grid">
   <form className="cmis-form" onSubmit={saveFaculty}><h3>{editingFaculty?'Edit Faculty':'Add Faculty'}</h3><label>Faculty Code<input value={facultyForm.code} onChange={e=>setFacultyForm(v=>({...v,code:e.target.value.toUpperCase()}))} placeholder="e.g. FNS" maxLength={20} required/></label><label>Faculty Name<input value={facultyForm.name} onChange={e=>setFacultyForm(v=>({...v,name:e.target.value}))} placeholder="Faculty of Nursing and Midwifery" minLength={3} maxLength={160} required/></label><label>Short Name (optional)<input value={facultyForm.shortName} onChange={e=>setFacultyForm(v=>({...v,shortName:e.target.value}))} placeholder="Nursing" maxLength={60}/></label><div className="cmis-form-actions"><button className="cmis-primary" disabled={saving}><Save size={15}/>{saving?'Saving…':editingFaculty?'Update Faculty':'Create Faculty'}</button>{editingFaculty&&<button type="button" className="cmis-secondary" onClick={cancelEdit}><X size={15}/> Cancel</button>}</div></form>
   <div className="cmis-table-panel"><div className="cmis-panel-title"><div><h3>Faculty Register</h3><p>{faculties.length} registered faculties</p></div></div>{loading?<p>Loading faculty records…</p>:faculties.length===0?<p className="cmis-empty">No faculties have been created. Add approved faculty records using the form.</p>:<div className="cmis-table-wrap"><table><thead><tr><th>Code</th><th>Faculty</th><th>Short Name</th><th>Status</th><th>Action</th></tr></thead><tbody>{faculties.map(f=><tr key={f.id}><td><b>{f.code}</b></td><td>{f.name}</td><td>{f.short_name||'—'}</td><td><span className={'cmis-status '+f.status.toLowerCase()}>{f.status}</span></td><td><div className="cmis-row-actions"><button onClick={()=>editFaculty(f)} aria-label="Edit faculty"><Pencil size={14}/></button><button disabled={saving} onClick={()=>void updateFacultyStatus(f)}>{f.status==='ACTIVE'?'Deactivate':'Activate'}</button></div></td></tr>)}</tbody></table></div>}</div>
  </div>:<div className="cmis-content-grid">
   <form className="cmis-form" onSubmit={saveSession}><h3>{editingSession?'Edit Academic Session':'Add Academic Session'}</h3><label>Session Code<input value={sessionForm.code} onChange={e=>setSessionForm(v=>({...v,code:e.target.value}))} placeholder="2025/2026" pattern="[0-9]{4}/[0-9]{4}" required disabled={Boolean(editingSession)}/></label><label>Display Label<input value={sessionForm.label} onChange={e=>setSessionForm(v=>({...v,label:e.target.value}))} placeholder="2025/2026 Academic Session" minLength={4} maxLength={80} required/></label><label>Start Date<input type="date" value={sessionForm.startDate} onChange={e=>setSessionForm(v=>({...v,startDate:e.target.value}))}/></label><label>End Date<input type="date" value={sessionForm.endDate} min={sessionForm.startDate||undefined} onChange={e=>setSessionForm(v=>({...v,endDate:e.target.value}))}/></label><div className="cmis-form-actions"><button className="cmis-primary" disabled={saving}><Save size={15}/>{saving?'Saving…':editingSession?'Update Session':'Create Session'}</button>{editingSession&&<button type="button" className="cmis-secondary" onClick={cancelEdit}><X size={15}/> Cancel</button>}</div></form>
   <div className="cmis-table-panel"><div className="cmis-panel-title"><div><h3>Academic Session Register</h3><p>{sessions.length} sessions recorded</p></div></div>{loading?<p>Loading academic sessions…</p>:sessions.length===0?<p className="cmis-empty">No academic sessions have been created. The existing 2025/2026 CBT session is not changed automatically.</p>:<div className="cmis-table-wrap"><table><thead><tr><th>Session</th><th>Dates</th><th>Status</th><th>Current</th><th>Actions</th></tr></thead><tbody>{sessions.map(s=><tr key={s.id}><td><b>{s.code}</b><small>{s.label}</small></td><td>{s.start_date||'—'} to {s.end_date||'—'}</td><td><span className={'cmis-status '+s.status.toLowerCase()}>{s.status}</span></td><td>{s.is_current?'YES':'NO'}</td><td><div className="cmis-row-actions"><button onClick={()=>editSession(s)} aria-label="Edit session"><Pencil size={14}/></button>{s.status==='PLANNED'&&<button disabled={saving} onClick={()=>void updateSession(s,{status:'ACTIVE'})}>Activate</button>}{s.status==='ACTIVE'&&<button disabled={saving} onClick={()=>void updateSession(s,{status:'CLOSED',isCurrent:false})}>Close</button>}{s.status==='ACTIVE'&&!s.is_current&&<button disabled={saving} onClick={()=>void updateSession(s,{isCurrent:true})}>Set Current</button>}</div></td></tr>)}</tbody></table></div>}</div>
  </div>}
  <p className="cmis-footnote">Security: all registry operations use the authenticated Super Admin API. Every successful create/update is written to the institutional audit log. No bulk migration or student reassignment is performed here.</p>
 </section>;
}
