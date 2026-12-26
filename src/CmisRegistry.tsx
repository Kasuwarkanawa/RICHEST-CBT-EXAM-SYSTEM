import { useCallback, useEffect, useState } from 'react';
import { Building2, CalendarDays, Plus, RefreshCw, Save, Pencil, X } from 'lucide-react';
import { cloudRequest } from './cloud';
import './cmis-registry.css';

type Faculty = { id:string; code:string; name:string; short_name:string|null; status:'ACTIVE'|'INACTIVE'; created_at:string; updated_at:string };
type AcademicSession = { id:string; code:string; label:string; start_date:string|null; end_date:string|null; status:'PLANNED'|'ACTIVE'|'CLOSED'; is_current:boolean; created_at:string; updated_at:string };
type Props = { token:string };

export default function CmisRegistry({token}:Props) {
 const [tab,setTab]=useState<'faculties'|'sessions'>('faculties');
 const [faculties,setFaculties]=useState<Faculty[]>([]);
 const [sessions,setSessions]=useState<AcademicSession[]>([]);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [editingFaculty,setEditingFaculty]=useState<Faculty|null>(null);
 const [editingSession,setEditingSession]=useState<AcademicSession|null>(null);
 const [facultyForm,setFacultyForm]=useState({code:'',name:'',shortName:''});
 const [sessionForm,setSessionForm]=useState({code:'2025/2026',label:'2025/2026 Academic Session',startDate:'',endDate:''});

 const refresh=useCallback(async()=>{
  setLoading(true);setError('');
  try {
   const [f,s]=await Promise.all([
    cloudRequest('/admin/cmis/faculties',token),
    cloudRequest('/admin/cmis/academic-sessions',token)
   ]);
   setFaculties(Array.isArray(f.faculties)?f.faculties:[]);
   setSessions(Array.isArray(s.sessions)?s.sessions:[]);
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
 const cancelEdit=()=>{setEditingFaculty(null);setFacultyForm({code:'',name:'',shortName:''});setEditingSession(null);setSessionForm({code:'',label:'',startDate:'',endDate:''});};

 return <section className="cmis-registry">
  <header className="cmis-registry-heading"><div><span className="cmis-eyebrow">SUPER ADMIN CONTROL PANEL / ACADEMIC REGISTRY</span><h2>Institutional Academic Registry</h2><p>Manage official faculties and academic sessions. Existing CBT courses, subjects and student records remain separate until approved mapping is completed.</p></div><button type="button" className="cmis-refresh" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={16}/> Refresh</button></header>
  <div className="cmis-summary"><article><Building2/><span>FACULTIES</span><b>{faculties.length}</b></article><article><CalendarDays/><span>ACADEMIC SESSIONS</span><b>{sessions.length}</b></article><article><span className="cmis-current-dot"/><span>CURRENT SESSION</span><b>{sessions.find(s=>s.is_current)?.label||'Not configured'}</b></article></div>
  <nav className="cmis-tabs" aria-label="Academic registry sections"><button className={tab==='faculties'?'active':''} onClick={()=>setTab('faculties')}><Building2 size={16}/> Faculties</button><button className={tab==='sessions'?'active':''} onClick={()=>setTab('sessions')}><CalendarDays size={16}/> Academic Sessions</button></nav>
  {error&&<div className="cmis-message error" role="alert">{error}</div>}{notice&&<div className="cmis-message success" role="status">{notice}</div>}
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
