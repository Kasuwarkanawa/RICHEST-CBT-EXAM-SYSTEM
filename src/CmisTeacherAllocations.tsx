import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {AlertCircle,CheckCircle,Plus,RefreshCw,Users} from 'lucide-react';
import {cloudRequest} from './cloud';

type Props={token:string};
type Teacher={user_id:string;display_name:string;staff_id:string|null;role:string};
type Course={id:string;code:string;name:string;levels:string[]};
type Subject={id:string;course_id:string;subject_code:string;subject_name:string;level:string;academic_session:string;semester:string;is_active:boolean};
type Allocation={id:string;teacher_user_id:string;subject_id:string;course_id:string;level:string;academic_session:string;semester:string;is_active:boolean};

export default function CmisTeacherAllocations({token}:Props){
 const [teachers,setTeachers]=useState<Teacher[]>([]),[courses,setCourses]=useState<Course[]>([]),[subjects,setSubjects]=useState<Subject[]>([]),[allocations,setAllocations]=useState<Allocation[]>([]);
 const [form,setForm]=useState({teacherUserId:'',courseId:'',level:'100L',subjectId:'',academicSession:'',semester:'First Semester'});
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const refresh=useCallback(async()=>{setLoading(true);setError('');try{const d=await cloudRequest('/admin/cmis/operations',token);setTeachers(d.teachers||[]);setCourses(d.courses||[]);setSubjects(d.subjects||[]);setAllocations(d.teacherAllocations||[]);setForm(v=>({...v,teacherUserId:v.teacherUserId||d.teachers?.[0]?.user_id||'',courseId:v.courseId||d.courses?.[0]?.id||'',academicSession:v.academicSession||d.sessions?.find((s:any)=>s.is_current)?.code||d.sessions?.find((s:any)=>s.status==='ACTIVE')?.code||'2025/2026'}));}catch(e){setError(e instanceof Error?e.message:'Could not load lecturer allocations.');}finally{setLoading(false);}},[token]);
 useEffect(()=>{void refresh();},[refresh]);
 const choices=useMemo(()=>subjects.filter(s=>s.is_active&&s.course_id===form.courseId&&s.level===form.level&&['All Sessions',form.academicSession].includes(s.academic_session)),[subjects,form.courseId,form.level,form.academicSession]);
 const save=async(e:React.FormEvent)=>{e.preventDefault();setSaving(true);setError('');setNotice('');try{const selected=choices.find(s=>s.id===form.subjectId);if(!selected)throw new Error('Select a subject belonging to the chosen course, level and session.');await cloudRequest('/admin/academic/allocations',token,form,'POST');setNotice('Lecturer allocation saved.');await refresh();}catch(e){setError(e instanceof Error?e.message:'Could not save lecturer allocation.');}finally{setSaving(false);}};
 const deactivate=async(id:string)=>{setSaving(true);setError('');setNotice('');try{await cloudRequest('/admin/academic/allocations/'+id,token,{},'DELETE');setNotice('Allocation deactivated.');await refresh();}catch(e){setError(e instanceof Error?e.message:'Could not deactivate allocation.');}finally{setSaving(false);}};
 return <section className="cmis-operations-panel cmis-teacher-allocations">
  <div className="cmis-operations-panel-title"><Users/><div><h3>Lecturer–Subject Allocation</h3><p>Assign active lecturers to approved subjects before creating a weekly timetable.</p></div><button type="button" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={15}/> Refresh</button></div>
  {error&&<div className="cmis-operations-alert error"><AlertCircle size={16}/>{error}</div>}{notice&&<div className="cmis-operations-alert success"><CheckCircle size={16}/>{notice}</div>}
  <form className="cmis-teacher-allocation-form" onSubmit={save}>
   <label>Active Lecturer<select required value={form.teacherUserId} onChange={e=>setForm(v=>({...v,teacherUserId:e.target.value}))}><option value="">Select lecturer</option>{teachers.map(t=><option key={t.user_id} value={t.user_id}>{t.display_name}{t.staff_id?' · '+t.staff_id:''}</option>)}</select></label>
   <label>Course / Programme<select required value={form.courseId} onChange={e=>setForm(v=>({...v,courseId:e.target.value,subjectId:''}))}>{courses.map(c=><option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></label>
   <label>Level<select value={form.level} onChange={e=>setForm(v=>({...v,level:e.target.value,subjectId:''}))}>{(courses.find(c=>c.id===form.courseId)?.levels||['100L','200L','300L']).map(l=><option key={l}>{l}</option>)}</select></label>
   <label>Academic Session<input required value={form.academicSession} onChange={e=>setForm(v=>({...v,academicSession:e.target.value,subjectId:''}))}/></label>
   <label>Subject<select required value={form.subjectId} onChange={e=>{const x=choices.find(s=>s.id===e.target.value);setForm(v=>({...v,subjectId:e.target.value,semester:x?.semester||v.semester}));}}><option value="">Select matching subject</option>{choices.map(s=><option key={s.id} value={s.id}>{s.subject_code} — {s.subject_name} ({s.academic_session})</option>)}</select></label>
   <label>Semester<select value={form.semester} onChange={e=>setForm(v=>({...v,semester:e.target.value}))}><option>First Semester</option><option>Second Semester</option></select></label>
   <button className="cmis-operations-primary" disabled={saving||!teachers.length||!choices.length}><Plus size={16}/> Save Allocation</button>
  </form>
  {!teachers.length&&<div className="cmis-operations-note"><AlertCircle size={16}/><span>No active Lecturer/Teacher accounts. Register and approve staff in Staff Management first.</span></div>}
  {!choices.length&&<div className="cmis-operations-note"><AlertCircle size={16}/><span>No active subject matches this course, level and academic session. No curriculum has been invented.</span></div>}
  <div className="cmis-operations-table-wrap"><table><thead><tr><th>Lecturer</th><th>Subject</th><th>Course / Level</th><th>Session / Semester</th><th>Status</th><th>Action</th></tr></thead><tbody>{allocations.map(a=>{const t=teachers.find(x=>x.user_id===a.teacher_user_id),s=subjects.find(x=>x.id===a.subject_id),c=courses.find(x=>x.id===a.course_id);return <tr key={a.id}><td>{t?.display_name||'Staff account'}</td><td>{s?.subject_code||'—'} — {s?.subject_name||'Subject'}</td><td>{c?.name||'—'} / {a.level}</td><td>{a.academic_session} / {a.semester}</td><td>{a.is_active?'ACTIVE':'INACTIVE'}</td><td>{a.is_active&&<button type="button" disabled={saving} onClick={()=>void deactivate(a.id)}>Deactivate</button>}</td></tr>;})}{!allocations.length&&<tr><td colSpan={6} className="cmis-operations-empty">No lecturer allocations have been created.</td></tr>}</tbody></table></div>
 </section>;
}
