import {useEffect,useState} from 'react';
import type {FormEvent} from 'react';
import {ArrowLeft,Camera,ShieldCheck} from 'lucide-react';
import {getStaffInvite,staffRequest} from './cloud';
import './academic.css';

const ROLE_LABELS:Record<string,string>={cbt_coordinator:'CBT Coordinator',admissions_officer:'Admissions Officer',lecturer:'Lecturer',department_admin:'Department Admin',provost:'Provost'};
export default function StaffRegistration({token,onBack}:{token:string;onBack:()=>void}){
 const [invite,setInvite]=useState<{role:string;department?:string;expiresAt?:string}|null>(null);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [photo,setPhoto]=useState<File|null>(null),[preview,setPreview]=useState('');
 useEffect(()=>{let live=true;void getStaffInvite(token).then(v=>{if(live)setInvite(v)}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Registration link unavailable.')}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[token]);
 useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview)},[preview]);
 const choosePhoto=(file?:File)=>{if(!file){setPhoto(null);setPreview('');return}if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>4*1024*1024){setError('Choose a JPG, PNG or WebP image up to 4 MB.');return}setPhoto(file);setPreview(URL.createObjectURL(file));setError('')};
 const submit=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();if(!photo){setError('Please choose your profile photo from Gallery.');return}const f=new FormData(e.currentTarget);setBusy(true);setError('');try{
  let photoBase64='';if(photo)photoBase64=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||'').split(',')[1]||'');reader.onerror=()=>reject(new Error('Could not read the selected photo.'));reader.readAsDataURL(photo)});
  const result=await staffRequest('/public/staff-register',{token,displayName:String(f.get('fullName')||'').trim(),email:String(f.get('email')||'').trim(),password:String(f.get('password')||''),phone:String(f.get('phone')||''),staffId:String(f.get('staffId')||''),photoMime:photo?.type||'',photoBase64});
  setMessage(result.message||'Registration submitted. Await Super Admin approval.');
 }catch(e){setError(e instanceof Error?e.message:'Registration could not be submitted.')}finally{setBusy(false)}};
 if(loading)return <main className="login-wrap"><section className="login-card"><h2>Verifying staff invitation…</h2></section></main>;
 return <main className="login-wrap"><div className="school-banner school-banner-login"><img src="./richest-header-banner.jpg" alt="RICHEST official banner"/></div><section className="login-card admin-login-card">
  <button type="button" className="back-home" onClick={onBack}><ArrowLeft size={15}/> Back to Homepage</button><h2 className="login-school-title">HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY, KANO</h2><img className="school-logo-login" src="./richest-school-logo.png" alt="RICHEST crest"/>
  <p className="eyebrow">STAFF SELF-REGISTRATION</p><h1>{invite?ROLE_LABELS[invite.role]||invite.role:'Staff Registration'}</h1>
  {invite&&<p className="muted">This invitation is for the {ROLE_LABELS[invite.role]||invite.role} role. Your account will remain pending until the Super Admin reviews it.</p>}
  {error&&<p role="alert" className="academic-error">{error}</p>}
  {message?<div className="academic-success-panel"><ShieldCheck size={30}/><h2>Registration Submitted</h2><p>{message}</p><p>You cannot access the staff dashboard until your account is approved.</p><button className="academic-primary" type="button" onClick={onBack}>Return to Homepage</button></div>
  :!invite?<div><p>This link cannot be used. Ask the Super Admin to generate a new staff registration link.</p><button className="academic-secondary-button" onClick={onBack}>Return to Homepage</button></div>
  :<form className="academic-form-grid" onSubmit={submit}>
   <label>Full name<input name="fullName" required minLength={3} maxLength={160} autoComplete="name" placeholder="Enter your full legal name"/></label>
   <label>Official email<input name="email" required type="email" autoComplete="email" placeholder="name@example.com"/></label>
   <label>Phone number<input name="phone" required type="tel" autoComplete="tel" placeholder="+234…"/></label>
   <label>Staff ID (if issued)<input name="staffId" placeholder="Enter your staff ID"/></label>
   <label>Create password<input name="password" required type="password" minLength={12} autoComplete="new-password" placeholder="At least 12 characters"/></label>
   <div className="officer-photo-field"><span>Profile photo from Gallery</span><label className="officer-photo-picker"><input type="file" accept="image/jpeg,image/png,image/webp" required={!photo} onChange={e=>choosePhoto(e.target.files?.[0])}/>{preview?<img src={preview} alt="Profile preview"/>:<span className="officer-photo-placeholder"><Camera size={25}/>Choose photo</span>}</label><small>JPG, PNG or WebP · Maximum 4 MB</small></div>
   <button className="academic-primary" disabled={busy}>{busy?'Submitting…':'Submit Registration for Approval'}</button>
  </form>}
 </section></main>
}