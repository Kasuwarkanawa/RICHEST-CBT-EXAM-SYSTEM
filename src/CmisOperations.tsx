import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {CalendarDays,ClipboardCheck,DoorOpen,RefreshCw,Plus,CheckCircle,AlertCircle,Users,Clock,Lock,Unlock,Save} from 'lucide-react';
import {cloudRequest} from './cloud';
import CmisTeacherAllocations from './CmisTeacherAllocations';
import './cmis-operations.css';
type Props={token:string};
type Venue={id:string;code:string;name:string;venue_type:string;capacity:number|null;location:string|null;status:'ACTIVE'|'INACTIVE'};
type Course={id:string;code:string;name:string;levels:string[];is_active:boolean};
type AcademicSession={id:string;code:string;label:string;status:string;is_current:boolean};
type AttendanceSession={id:string;academic_session_id:string;course_id:string;level:string;semester:string|null;roster_type:string;attendance_date:string;starts_at:string|null;ends_at:string|null;status:string;created_at:string};
type RosterStudent={id:string;regNo:string;fullName:string;level:string;mark:{attendance_status:string;notes?:string}|null};
const STATUSES=['PRESENT','ABSENT','LATE','EXCUSED'];
const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
export default function CmisOperations({token}:Props){
 const [venues,setVenues]=useState<Venue[]>([]),[courses,setCourses]=useState<Course[]>([]),[sessions,setSessions]=useState<AcademicSession[]>([]);
 const [attendance,setAttendance]=useState<AttendanceSession[]>([]),[timetable,setTimetable]=useState<any[]>([]);
 const [activeAllocations,setActiveAllocations]=useState(0),[subjectEnrolments,setSubjectEnrolments]=useState(0);
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [venueForm,setVenueForm]=useState({code:'',name:'',venueType:'CLASSROOM',capacity:'',location:''});
 const [attendanceForm,setAttendanceForm]=useState({academicSessionId:'',courseId:'',level:'100L',semester:'',attendanceDate:new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10),startsAt:'',endsAt:''});
 const [selectedId,setSelectedId]=useState(''),[roster,setRoster]=useState<RosterStudent[]>([]),[marks,setMarks]=useState<Record<string,string>>({}),[correctionReason,setCorrectionReason]=useState('');
 const refresh=useCallback(async()=>{setLoading(true);setError('');try{
  const d=await cloudRequest('/admin/cmis/operations',token);
  setVenues(d.venues||[]);setCourses(d.courses||[]);setSessions(d.sessions||[]);setAttendance(d.attendanceSessions||[]);setTimetable(d.timetableEntries||[]);
  setActiveAllocations(Number(d.activeTeacherAllocations||0));setSubjectEnrolments(Number(d.studentSubjectEnrolments||0));
  if(d.sessions?.length){const current=d.sessions.find((x:AcademicSession)=>x.is_current)||d.sessions.find((x:AcademicSession)=>x.status==='ACTIVE')||d.sessions[0];setAttendanceForm(v=>({...v,academicSessionId:v.academicSessionId||current.id}));}
  if(d.courses?.length)setAttendanceForm(v=>({...v,courseId:v.courseId||d.courses[0].id}));
 }catch(e){setError(e instanceof Error?e.message:'Could not load College Operations.');}finally{setLoading(false);}},[token]);
 useEffect(()=>{void refresh();},[refresh]);
 const selectedSession=attendance.find(x=>x.id===selectedId);
 const courseName=(id:string)=>courses.find(x=>x.id===id)?.name||'—';
 const sessionCode=(id:string)=>sessions.find(x=>x.id===id)?.code||'—';
 const loadRoster=async(id:string)=>{setError('');setNotice('');try{const d=await cloudRequest('/admin/cmis/attendance/sessions/'+id+'/roster',token);setSelectedId(id);setRoster(d.students||[]);setMarks(Object.fromEntries((d.students||[]).map((x:RosterStudent)=>[x.id,x.mark?.attendance_status||''])));}catch(e){setError(e instanceof Error?e.message:'Could not load class roster.');}};
 const post=async(path:string,data:any,message:string)=>{setSaving(true);setError('');setNotice('');try{await cloudRequest(path,token,data,'POST');setNotice(message);await refresh();if(selectedId)await loadRoster(selectedId);}catch(e){setError(e instanceof Error?e.message:'Operation failed.');}finally{setSaving(false);}};
 const createVenue=async(e:React.FormEvent)=>{e.preventDefault();setSaving(true);setError('');setNotice('');try{await cloudRequest('/admin/cmis/venues',token,{...venueForm,capacity:venueForm.capacity===''?null:Number(venueForm.capacity)},'POST');setVenueForm({code:'',name:'',venueType:'CLASSROOM',capacity:'',location:''});setNotice('Venue created.');await refresh();}catch(e){setError(e instanceof Error?e.message:'Could not create venue.');}finally{setSaving(false);}};
 const changeVenue=async(v:Venue)=>{setSaving(true);setError('');try{await cloudRequest('/admin/cmis/venues/'+v.id,token,{status:v.status==='ACTIVE'?'INACTIVE':'ACTIVE'},'PUT');setNotice('Venue status updated.');await refresh();}catch(e){setError(e instanceof Error?e.message:'Could not update venue.');}finally{setSaving(false);}};
 const createAttendance=async(e:React.FormEvent)=>{e.preventDefault();await post('/admin/cmis/attendance/sessions',attendanceForm,'Class attendance session created. Open it to mark the register.');};
 const saveMarks=async()=>{const rows=roster.map(s=>({candidateId:s.id,status:marks[s.id]||'',reason:correctionReason}));if(rows.some(x=>!x.status)){setError('Select an attendance status for every student before saving.');return;}if(roster.some(s=>s.mark&&s.mark.attendance_status!==marks[s.id])&&correctionReason.trim().length<5){setError('Enter a correction reason (at least five characters) for changed marks.');return;}await post('/admin/cmis/attendance/sessions/'+selectedId+'/marks',{rows},'Attendance marks saved with correction history.');};
 const counts=useMemo(()=>STATUSES.reduce((o,s)=>({...o,[s]:Object.values(marks).filter(x=>x===s).length}),{} as Record<string,number>),[marks]);
 const canSubmit=roster.length>0&&roster.every(s=>Boolean(s.mark)&&s.mark?.attendance_status===marks[s.id]);
 return <section className="cmis-operations">
  <header className="cmis-operations-head"><div><span>SUPER ADMIN CONTROL PANEL / COLLEGE OPERATIONS</span><h2>Attendance & Timetable</h2><p>Manage class attendance, venues and teaching timetable readiness.</p></div><button type="button" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={16}/> Refresh</button></header>
  {error&&<div className="cmis-operations-alert error"><AlertCircle size={17}/>{error}</div>}{notice&&<div className="cmis-operations-alert success"><CheckCircle size={17}/>{notice}</div>}
  <div className="cmis-operations-stats"><article><Users/><span>ACTIVE CLASS ROSTER</span><b>Live</b><small>Verified active CBT candidates</small></article><article><DoorOpen/><span>VENUES</span><b>{venues.length}</b><small>{venues.filter(v=>v.status==='ACTIVE').length} active</small></article><article><ClipboardCheck/><span>ATTENDANCE SESSIONS</span><b>{attendance.length}</b><small>{attendance.filter(x=>x.status==='SUBMITTED').length} awaiting approval</small></article><article><CalendarDays/><span>TIMETABLE ENTRIES</span><b>{timetable.length}</b><small>{timetable.filter(x=>x.status==='PUBLISHED').length} published</small></article></div>
  <CmisTeacherAllocations token={token}/>
  <div className="cmis-operations-grid">
   <form className="cmis-operations-panel" onSubmit={createVenue}>
    <div className="cmis-operations-panel-title"><DoorOpen/><div><h3>Venue Register</h3><p>Create classrooms, lecture halls, labs and clinical venues.</p></div></div>
    <label>Venue Code<input required maxLength={20} value={venueForm.code} onChange={e=>setVenueForm(v=>({...v,code:e.target.value.toUpperCase()}))} placeholder="e.g. LH-01"/></label>
    <label>Venue Name<input required maxLength={100} value={venueForm.name} onChange={e=>setVenueForm(v=>({...v,name:e.target.value}))} placeholder="e.g. Main Lecture Hall"/></label>
    <div className="cmis-operations-form-row"><label>Venue Type<select value={venueForm.venueType} onChange={e=>setVenueForm(v=>({...v,venueType:e.target.value}))}><option value="CLASSROOM">Classroom</option><option value="LECTURE_HALL">Lecture Hall</option><option value="LABORATORY">Laboratory</option><option value="CLINICAL">Clinical</option><option value="OTHER">Other</option></select></label><label>Capacity<input type="number" min="1" max="5000" value={venueForm.capacity} onChange={e=>setVenueForm(v=>({...v,capacity:e.target.value}))} placeholder="Optional"/></label></div>
    <label>Location<input value={venueForm.location} onChange={e=>setVenueForm(v=>({...v,location:e.target.value}))} placeholder="Block / floor (optional)"/></label>
    <button className="cmis-operations-primary" disabled={saving}><Plus size={16}/> Create Venue</button>
    <div className="cmis-operations-list">{venues.map(v=><div className="cmis-operations-list-row" key={v.id}><span><b>{v.name}</b><small>{v.code} · {v.venue_type.replace('_',' ')}{v.capacity?' · '+v.capacity+' seats':''}</small></span><button type="button" onClick={()=>void changeVenue(v)} disabled={saving}>{v.status==='ACTIVE'?'Deactivate':'Activate'}</button></div>)}{!venues.length&&<p className="cmis-operations-empty">No venues registered yet.</p>}</div>
   </form>
   <form className="cmis-operations-panel" onSubmit={createAttendance}>
    <div className="cmis-operations-panel-title"><ClipboardCheck/><div><h3>Create Class Attendance</h3><p>Creates a register from active students in the selected class.</p></div></div>
    <label>Academic Session<select required value={attendanceForm.academicSessionId} onChange={e=>setAttendanceForm(v=>({...v,academicSessionId:e.target.value}))}>{sessions.map(s=><option key={s.id} value={s.id}>{s.code} — {s.status}</option>)}</select></label>
    <label>Programme / Course<select required value={attendanceForm.courseId} onChange={e=>setAttendanceForm(v=>({...v,courseId:e.target.value}))}>{courses.map(c=><option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></label>
    <div className="cmis-operations-form-row"><label>Level<select value={attendanceForm.level} onChange={e=>setAttendanceForm(v=>({...v,level:e.target.value}))}>{(courses.find(c=>c.id===attendanceForm.courseId)?.levels||['100L','200L','300L']).map(l=><option key={l}>{l}</option>)}</select></label><label>Semester<input value={attendanceForm.semester} onChange={e=>setAttendanceForm(v=>({...v,semester:e.target.value}))} placeholder="Optional"/></label></div>
    <label>Attendance Date<input required type="date" value={attendanceForm.attendanceDate} onChange={e=>setAttendanceForm(v=>({...v,attendanceDate:e.target.value}))}/></label>
    <div className="cmis-operations-form-row"><label>Start Time<input type="time" value={attendanceForm.startsAt} onChange={e=>setAttendanceForm(v=>({...v,startsAt:e.target.value}))}/></label><label>End Time<input type="time" value={attendanceForm.endsAt} onChange={e=>setAttendanceForm(v=>({...v,endsAt:e.target.value}))}/></label></div>
    <button className="cmis-operations-primary" disabled={saving||!sessions.length||!courses.length}><Plus size={16}/> Create Attendance Session</button>
    <div className="cmis-operations-note"><AlertCircle size={16}/><span>Subject attendance is paused until student-subject enrolment is verified. Current subject enrolment links: <b>{subjectEnrolments}</b>. Active teacher allocations: <b>{activeAllocations}</b>.</span></div>
   </form>
  </div>
  <section className="cmis-operations-panel"><div className="cmis-operations-panel-title"><CalendarDays/><div><h3>Attendance Register</h3><p>Open a class register, mark every student, then submit for approval.</p></div></div>
   <div className="cmis-operations-table-wrap"><table><thead><tr><th>Date</th><th>Class</th><th>Level</th><th>Session</th><th>Status</th><th>Action</th></tr></thead><tbody>{attendance.map(a=><tr key={a.id}><td>{a.attendance_date}</td><td>{courseName(a.course_id)}</td><td>{a.level}</td><td>{sessionCode(a.academic_session_id)}</td><td><span className={'cmis-operations-status '+a.status.toLowerCase()}>{a.status}</span></td><td><button type="button" onClick={()=>void loadRoster(a.id)}>Open Register</button></td></tr>)}{!attendance.length&&<tr><td colSpan={6} className="cmis-operations-empty">No attendance sessions created.</td></tr>}</tbody></table></div>
  </section>
  {selectedSession&&<section className="cmis-operations-panel"><div className="cmis-operations-panel-title"><Users/><div><h3>Class Register — {courseName(selectedSession.course_id)} / {selectedSession.level}</h3><p>{selectedSession.attendance_date} · {sessionCode(selectedSession.academic_session_id)} · {selectedSession.status}</p></div></div>
   <div className="cmis-operations-counts">{STATUSES.map(s=><span key={s}>{s}: <b>{counts[s]||0}</b></span>)}</div>
   {selectedSession.status==='DRAFT'&&<button type="button" className="cmis-operations-primary" onClick={()=>void post('/admin/cmis/attendance/sessions/'+selectedId+'/open',{},'Attendance session opened.')} disabled={saving}><Unlock size={16}/> Open Register</button>}
   {selectedSession.status==='OPEN'&&<><div className="cmis-operations-table-wrap"><table><thead><tr><th>S/N</th><th>Registration No.</th><th>Student Name</th><th>Attendance Status</th></tr></thead><tbody>{roster.map((s,i)=><tr key={s.id}><td>{i+1}</td><td>{s.regNo}</td><td>{s.fullName}</td><td><select value={marks[s.id]||''} onChange={e=>setMarks(v=>({...v,[s.id]:e.target.value}))}><option value="">Select status</option>{STATUSES.map(x=><option key={x} value={x}>{x}</option>)}</select></td></tr>)}{!roster.length&&<tr><td colSpan={4}>No active students in this class.</td></tr>}</tbody></table></div>
    <label className="cmis-operations-reason">Correction Reason (required only when changing a saved mark)<textarea value={correctionReason} onChange={e=>setCorrectionReason(e.target.value)} placeholder="Explain why a previously saved attendance mark is being changed."/></label>
    <div className="cmis-operations-actions"><button type="button" onClick={()=>void saveMarks()} disabled={saving||!roster.length}><Save size={16}/> Save Marks</button><button type="button" className="cmis-operations-primary" onClick={()=>void post('/admin/cmis/attendance/sessions/'+selectedId+'/submit',{},'Attendance submitted for approval.')} disabled={saving||!canSubmit}><CheckCircle size={16}/> Submit for Approval</button></div>
   </>}
   {selectedSession.status==='SUBMITTED'&&<button type="button" className="cmis-operations-primary" onClick={()=>void post('/admin/cmis/attendance/sessions/'+selectedId+'/approve',{},'Attendance approved.')} disabled={saving}><CheckCircle size={16}/> Approve Attendance</button>}
   {selectedSession.status==='APPROVED'&&<button type="button" className="cmis-operations-primary" onClick={()=>void post('/admin/cmis/attendance/sessions/'+selectedId+'/lock',{},'Attendance register locked.')} disabled={saving}><Lock size={16}/> Lock Register</button>}
  </section>}
  <section className="cmis-operations-panel"><div className="cmis-operations-panel-title"><Clock/><div><h3>Teaching Timetable</h3><p>Venue and timetable registers are prepared. Publication and clash validation are the next implementation stage.</p></div></div>
   <div className="cmis-operations-note"><AlertCircle size={16}/><span>Weekly timetable publishing will remain blocked until valid lecturer-subject allocations exist. Current active allocations: <b>{activeAllocations}</b>. No timetable entries have been generated automatically.</span></div>
   <div className="cmis-operations-table-wrap"><table><thead><tr><th>Day</th><th>Subject ID</th><th>Venue</th><th>Time</th><th>Status</th></tr></thead><tbody>{timetable.map(t=><tr key={t.id}><td>{days[Number(t.day_of_week)-1]||'—'}</td><td>{t.subject_id}</td><td>{venues.find(v=>v.id===t.venue_id)?.name||'—'}</td><td>{t.starts_at}–{t.ends_at}</td><td>{t.status}</td></tr>)}{!timetable.length&&<tr><td colSpan={5} className="cmis-operations-empty">No teaching timetable entries yet.</td></tr>}</tbody></table></div>
  </section>
 </section>;
}
