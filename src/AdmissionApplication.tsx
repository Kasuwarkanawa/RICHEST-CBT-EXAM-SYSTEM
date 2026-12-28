import {useEffect,useState} from 'react';
import type {FormEvent} from 'react';
import {studentRequest} from './cloud';
import {ArrowLeft,FileUp,GraduationCap,Search,Send} from 'lucide-react';
import './admission-application.css';
type Course={id:string;code:string;name:string;department?:string;qualification?:string|null;duration_years?:number|null};
type Props={onBack:()=>void};
const documentTypes=['Passport photograph','Birth certificate / age declaration','O’Level result','Indigene certificate','Other supporting document'];
export default function AdmissionApplication({onBack}:Props){
 const [courses,setCourses]=useState<Course[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const [reference,setReference]=useState(''),[trackingEmail,setTrackingEmail]=useState(''),[trackingNo,setTrackingNo]=useState(''),[tracking,setTracking]=useState<any>(null);
 const [form,setForm]=useState({firstName:'',middleName:'',lastName:'',dob:'',gender:'',phone:'',email:'',state:'',lga:'',address:'',courseId:'',qualification:'',examDetails:'',note:''});
 const [files,setFiles]=useState<File[]>([]);
 useEffect(()=>{let live=true;studentRequest('/public/courses').then(r=>{if(live)setCourses(r.courses||[])}).catch(e=>{if(live)setError(e.message||'Could not load programmes.')}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[]);
 const set=(key:string,value:string)=>setForm(old=>({...old,[key]:value}));
 const submit=async(e:FormEvent)=>{e.preventDefault();setError('');setMessage('');setBusy(true);try{
  if(!form.courseId)throw new Error('Select your programme.');
  if(files.some(f=>f.size>3*1024*1024))throw new Error('Each document must be 3 MB or smaller.');
  const documents=await Promise.all(files.map(file=>new Promise<any>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve({name:file.name,mime:file.type,base64:String(reader.result||'').split(',')[1]||''});reader.onerror=()=>reject(new Error('Could not read an uploaded document.'));reader.readAsDataURL(file)})));
  const result=await studentRequest('/public/admission-applications',{...form,documents});
  setReference(result.applicationNo||'');setMessage(result.message||'Application submitted.');setForm({firstName:'',middleName:'',lastName:'',dob:'',gender:'',phone:'',email:'',state:'',lga:'',address:'',courseId:'',qualification:'',examDetails:'',note:''});setFiles([]);
 }catch(e){setError(e instanceof Error?e.message:'Application could not be submitted.')}finally{setBusy(false)}};
 const track=async(e:FormEvent)=>{e.preventDefault();setError('');setTracking(null);try{const r=await studentRequest('/public/admission-applications/status',{applicationNo:trackingNo,email:trackingEmail});setTracking(r.application)}catch(e){setError(e instanceof Error?e.message:'Application status could not be found.')}};
 return <main className="new-admission-page"><header><button className="back-home" onClick={onBack}><ArrowLeft size={16}/> Back to Homepage</button><img src="./richest-school-logo.png" alt="RICHEST crest"/><p className="eyebrow">NEW STUDENT ADMISSIONS</p><h1>Online Admission Application</h1><p>Apply for a place at { 'HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY, KANO' }. This form is for new applicants only.</p></header>
 {reference&&<section className="admission-reference"><b>Application received</b><strong>{reference}</strong><span>Keep this application number. You will need it to check your application status.</span></section>}
 <form className="admission-form" onSubmit={submit}><h2>Applicant information</h2><div className="admission-grid">
 {([['firstName','First name'],['middleName','Middle name'],['lastName','Surname'],['dob','Date of birth'],['phone','Phone number'],['email','Email address'],['state','State of origin'],['lga','Local Government Area']] as const).map(([k,label])=><label key={k}>{label}<input required={!['middleName','dob','state','lga'].includes(k)} type={k==='dob'?'date':k==='email'?'email':'text'} value={form[k]} onChange={e=>set(k,e.target.value)} /></label>)}
 <label>Gender<select value={form.gender} onChange={e=>set('gender',e.target.value)}><option value="">Select (optional)</option><option>Female</option><option>Male</option><option>Prefer not to say</option></select></label>
 <label>Programme<select required value={form.courseId} onChange={e=>set('courseId',e.target.value)}><option value="">Select programme</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}</select></label>
 <label>Highest qualification<input value={form.qualification} onChange={e=>set('qualification',e.target.value)} placeholder="e.g. SSCE, NECO, NABTEB"/></label>
 <label>Examination details<textarea value={form.examDetails} onChange={e=>set('examDetails',e.target.value)} placeholder="Exam body, sitting year and candidate number (if applicable)"/></label>
 <label className="admission-wide">Residential address<textarea value={form.address} onChange={e=>set('address',e.target.value)} rows={2}/></label>
 </div><h2>Supporting documents</h2><p className="muted">Upload any available supporting documents. The College will confirm which documents are required during screening. PDF, JPG, PNG or WEBP; maximum 3 MB each.</p><label className="admission-upload"><FileUp size={18}/> Choose documents<input type="file" multiple accept=".pdf,image/jpeg,image/png,image/webp" onChange={e=>setFiles(Array.from(e.target.files||[]).slice(0,5))}/></label>{files.map(f=><small key={f.name}>{f.name} · {(f.size/1024).toFixed(0)} KB</small>)}<label>Additional note (optional)<textarea value={form.note} onChange={e=>set('note',e.target.value)} maxLength={1000}/></label><button className="primary" disabled={busy||loading||!courses.length}><Send size={16}/>{busy?'Submitting application…':'Submit admission application'}</button></form>
 <form className="admission-form admission-track" onSubmit={track}><h2><Search size={18}/> Check application status</h2><div className="admission-grid"><label>Application number<input required value={trackingNo} onChange={e=>setTrackingNo(e.target.value.toUpperCase())}/></label><label>Email used in application<input required type="email" value={trackingEmail} onChange={e=>setTrackingEmail(e.target.value)}/></label></div><button className="secondary">Check status</button>{tracking&&<div className="admission-status"><b>{tracking.applicationNo}</b><strong>{String(tracking.status).replace(/_/g,' ').toUpperCase()}</strong><p>{tracking.reviewNote||'Your application is being processed by the Admissions Office.'}</p></div>}</form>
 {error&&<p role="alert" className="admission-error">{error}</p>}{message&&<p role="status" className="admission-message">{message}</p>}</main>;
}
