import {useCallback,useEffect,useMemo,useState} from 'react';
import {cloudRequest,uploadStudentPassportPhoto} from './cloud';
import {RefreshCw,Search,Save,X,UserCheck,AlertCircle,CheckCircle2,Upload} from 'lucide-react';
import './cmis-student-verification.css';

type Student={
 id:string;reg_no:string;full_name:string;department:string;course_of_study:string;level:string;
 session:string;academic_year:string;phone_number:string;email:string;photo_url:string;
 date_of_birth:string|null;gender:string|null;is_active:boolean;
};
type Props={token:string};

export default function CmisStudentVerification({token}:Props){
 const [rows,setRows]=useState<Student[]>([]);
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[uploadingPhoto,setUploadingPhoto]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[search,setSearch]=useState('');
 const [selected,setSelected]=useState<Student|null>(null);
 const [form,setForm]=useState({dateOfBirth:'',gender:'',phoneNumber:'',email:''});
 const refresh=useCallback(async()=>{
  setLoading(true);setError('');
  try{const r=await cloudRequest('/admin/cmis/student-profiles',token);setRows(Array.isArray(r.students)?r.students:[]);}
  catch(e){setError(e instanceof Error?e.message:'Could not load student profiles.');}
  finally{setLoading(false);}
 },[token]);
 useEffect(()=>{void refresh();},[refresh]);
 const filtered=useMemo(()=>{
  const q=search.trim().toLowerCase();if(!q)return rows;
  return rows.filter(s=>[s.reg_no,s.full_name,s.department,s.course_of_study,s.level].some(v=>String(v||'').toLowerCase().includes(q)));
 },[rows,search]);
 const complete=(s:Student)=>Boolean(s.date_of_birth&&s.gender&&s.phone_number&&s.email&&s.photo_url);
 const edit=(s:Student)=>{setSelected(s);setForm({dateOfBirth:s.date_of_birth||'',gender:s.gender||'',phoneNumber:s.phone_number||'',email:s.email||''});setError('');setNotice('');};
 const save=async(e:React.FormEvent)=>{
  e.preventDefault();if(!selected)return;setSaving(true);setError('');setNotice('');
  try{
   const r=await cloudRequest('/admin/cmis/student-profiles/'+selected.id,token,{dateOfBirth:form.dateOfBirth||null,gender:form.gender||null,phoneNumber:form.phoneNumber,email:form.email},'PUT');
   setRows(old=>old.map(x=>x.id===selected.id?r.student:x));setSelected(r.student);setNotice('Student profile details saved and audit logged.');
  }catch(e){setError(e instanceof Error?e.message:'Could not save student profile.');}
  finally{setSaving(false);}
 };
 const uploadPhoto=async(file?:File)=>{
  if(!file||!selected)return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)){setError('Choose a JPG, PNG or WebP passport photo.');return;}
  if(file.size<1||file.size>5*1024*1024){setError('Passport photo must be 5 MB or smaller.');return;}
  setUploadingPhoto(true);setError('');setNotice('');
  try{
   const r=await uploadStudentPassportPhoto(selected.id,file,token);
   setRows(old=>old.map(x=>x.id===selected.id?r.student:x));setSelected(r.student);setNotice('Passport photo uploaded privately and audit logged.');
  }catch(e){setError(e instanceof Error?e.message:'Could not upload passport photo.');}
  finally{setUploadingPhoto(false);}
 };
 const completeCount=rows.filter(complete).length;
 return <section className="cmis-student-verify">
  <header className="cmis-registry-heading"><div><span className="cmis-eyebrow">SUPER ADMIN / STUDENT REGISTRY</span><h2>Student Profile Verification</h2><p>Verify date of birth, gender and contact details against official student documents. This updates profile fields only; it does not change PINs, accounts, scores or results.</p></div><button type="button" className="cmis-refresh" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={16}/> Refresh</button></header>
  <div className="cmis-verify-summary"><article><span>CBT STUDENTS</span><b>{rows.length}</b></article><article><span>PROFILE DETAILS COMPLETE</span><b>{completeCount}</b></article><article><span>NEEDS VERIFICATION</span><b>{rows.length-completeCount}</b></article></div>
  {error&&<div className="cmis-message error" role="alert">{error}</div>}{notice&&<div className="cmis-message success" role="status">{notice}</div>}
  <div className="cmis-verify-layout">
   <div className="cmis-table-panel">
    <div className="cmis-verify-toolbar"><label className="cmis-verify-search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search name, registration number, programme or level"/></label><span>{filtered.length} records</span></div>
    {loading?<p className="cmis-empty">Loading student records…</p>:filtered.length===0?<p className="cmis-empty">No matching student records.</p>:<div className="cmis-table-wrap"><table><thead><tr><th>Student</th><th>Programme / Level</th><th>Session</th><th>Profile</th><th>Action</th></tr></thead><tbody>{filtered.map(s=><tr key={s.id}><td><b>{s.full_name}</b><small>{s.reg_no}</small></td><td>{s.course_of_study}<small>{s.department} · {s.level}</small></td><td>{s.session||s.academic_year}</td><td><span className={'cmis-verify-state '+(complete(s)?'complete':'pending')}>{complete(s)?<CheckCircle2 size={13}/>:<AlertCircle size={13}/>} {complete(s)?'Complete':'Incomplete'}</span><small>{[s.date_of_birth?'DOB':'DOB missing',s.gender?'Gender':'Gender missing',s.phone_number?'Phone':'Phone missing',s.email?'Email':'Email missing',s.photo_url?'Photo':'Photo missing'].join(' · ')}</small></td><td><button type="button" className="cmis-verify-edit" onClick={()=>edit(s)}><UserCheck size={14}/> Verify</button></td></tr>)}</tbody></table></div>}
   </div>
   <form className="cmis-form cmis-verify-form" onSubmit={save}>
    <h3>{selected?'Verify Student Profile':'Select a student'}</h3>
    {!selected?<p className="cmis-empty">Choose a student from the list to review and update verified details.</p>:<>
     <div className="cmis-verify-student"><div className="cmis-verify-photo">{selected.photo_url?<img src={selected.photo_url} alt={selected.full_name+' passport photograph'}/>:<span>No passport photo</span>}</div><label className="cmis-photo-upload"><Upload size={14}/>{uploadingPhoto?'Uploading…':selected.photo_url?'Replace Passport Photo':'Upload Passport Photo'}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingPhoto} onChange={e=>{void uploadPhoto(e.target.files?.[0]);e.currentTarget.value='';}}/></label><small className="cmis-footnote">JPG, PNG or WebP · maximum 5 MB. Stored privately.</small><b>{selected.full_name}</b><span>{selected.reg_no}</span><small>{selected.course_of_study} · {selected.level}</small></div>
     <label>Date of Birth<input type="date" value={form.dateOfBirth} onChange={e=>setForm(v=>({...v,dateOfBirth:e.target.value}))} max={new Date().toISOString().slice(0,10)}/></label>
     <label>Gender<select value={form.gender} onChange={e=>setForm(v=>({...v,gender:e.target.value}))}><option value="">Select gender</option><option>Male</option><option>Female</option><option>Other</option></select></label>
     <label>Phone Number<input type="tel" value={form.phoneNumber} onChange={e=>setForm(v=>({...v,phoneNumber:e.target.value}))} maxLength={30} placeholder="+234…"/></label>
     <label>Email Address<input type="email" value={form.email} onChange={e=>setForm(v=>({...v,email:e.target.value}))} maxLength={160} placeholder="student@example.com"/></label>
     <div className="cmis-form-actions"><button className="cmis-primary" disabled={saving}><Save size={15}/>{saving?'Saving…':'Save Verified Details'}</button><button type="button" className="cmis-secondary" onClick={()=>setSelected(null)}><X size={15}/> Close</button></div>
     <p className="cmis-footnote">Only enter details confirmed by an official admission form or student record. Blank fields remain unverified.</p>
    </>}
   </form>
  </div>
 </section>;
}
