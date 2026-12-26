import { useEffect, useMemo, useState } from 'react';
import { studentRequest } from './cloud';

type Course={id:string;code:string;official_programme_code?:string|null;name:string;levels:string[]};
type Subject={id:string;subject_code:string;subject_name:string;credit_units:number;semester:string};
const SCHOOL='HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY, KANO';
type Props={onBack:()=>void};
export default function StudentRegistration({onBack}:Props){
 const [courses,setCourses]=useState<Course[]>([]);
 const [courseId,setCourseId]=useState('');
 const [registrationNumber,setRegistrationNumber]=useState('');
 const [firstName,setFirstName]=useState('');
 const [lastName,setLastName]=useState('');
 const [session,setSession]=useState('2025/2026');
 const [academicYear,setAcademicYear]=useState('2025/2026');
 const [level,setLevel]=useState('100L');
 const [semester,setSemester]=useState('First Semester');
 const [phoneNumber,setPhoneNumber]=useState('');
 const [email,setEmail]=useState('');
 const [studentPin,setStudentPin]=useState('');
 const [currentPin,setCurrentPin]=useState('');
 const [confirmPin,setConfirmPin]=useState('');
 const [photo,setPhoto]=useState<File|null>(null);
 const [photoPreview,setPhotoPreview]=useState('');
 const [subjects,setSubjects]=useState<Subject[]>([]);
 const [selected,setSelected]=useState<string[]>([]);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const course=courses.find(x=>x.id===courseId);
 const levels=useMemo(()=>course?.levels?.length?course.levels:['100L','200L','300L'],[course]);
 useEffect(()=>{if(levels.length&&!levels.includes(level))setLevel(levels[0])},[levels,level]);
 useEffect(()=>{let live=true;void studentRequest('/public/courses').then(x=>{if(live){setCourses(x.courses||[]);if(x.activeAcademicSession){setSession(x.activeAcademicSession);setAcademicYear(x.activeAcademicSession)}}}).catch(e=>{if(live)setMessage(e.message||'Could not load courses.')});return()=>{live=false}},[]);
 useEffect(()=>{setSelected([]);setSubjects([]);if(!courseId||!session.trim())return;let live=true;void studentRequest('/public/subjects?'+new URLSearchParams({courseId,level,session}).toString()).then(x=>{if(live)setSubjects(x.subjects||[])}).catch(e=>{if(live)setMessage(e.message||'Could not load subjects.')});return()=>{live=false}},[courseId,level,session]);
 useEffect(()=>{if(!photo){setPhotoPreview('');return}const u=URL.createObjectURL(photo);setPhotoPreview(u);return()=>URL.revokeObjectURL(u)},[photo]);
 const toggle=(id:string)=>setSelected(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id]);
 const submit=async(e:React.FormEvent)=>{e.preventDefault();setMessage('');if(!/^\d{4}$/.test(studentPin)){setMessage('Create a PIN using exactly 4 digits.');return}if(studentPin!==confirmPin){setMessage('The PIN entries do not match.');return}setBusy(true);try{
  const accountUpdate=await studentRequest('/public/student-account/pin-update',{registrationNumber,currentPin,newPin:studentPin});
  if(accountUpdate.accountUpdated){setMessage(accountUpdate.message);setStudentPin('');setConfirmPin('');setCurrentPin('');setBusy(false);return}
  if(!photo)throw new Error('Select your passport photograph from Gallery.');
  if(!selected.length)throw new Error('Select at least one registered subject.');
  if(!['image/jpeg','image/png','image/webp'].includes(photo.type)||photo.size>3*1024*1024)throw new Error('Choose a JPG, PNG or WebP passport photo up to 3 MB.');
  const photoBase64=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||'').split(',')[1]||'');reader.onerror=()=>reject(new Error('Could not read the selected passport photo.'));reader.readAsDataURL(photo);});
  const result=await studentRequest('/public/student-registration',{registrationNumber,firstName:firstName.trim(),lastName:lastName.trim(),session,academicYear,level,courseId,semester,phoneNumber,email,pin:studentPin,photoMime:photo.type,photoBase64,subjectIds:selected});
  setMessage(result.message||'Registration submitted. Await admin approval.');setPhoto(null);setSelected([]);setStudentPin('');setConfirmPin('');setCurrentPin('');
 }catch(err){setMessage(err instanceof Error?err.message:'Registration failed. Check your details and try again.')}finally{setBusy(false)}};
 const updateExistingAccountPin=async()=>{setMessage('');if(!/^\d{4}$/.test(registrationNumber.trim())){setMessage('Enter your Registration Number first.');return}if(!/^\d{4}$/.test(currentPin)){setMessage('Existing students must enter their current 4-digit PIN.');return}if(!/^\d{4}$/.test(studentPin)||studentPin!==confirmPin){setMessage('Enter and confirm the same new 4-digit PIN.');return}setBusy(true);try{const result=await studentRequest('/public/student-account/pin-update',{registrationNumber,currentPin,newPin:studentPin});if(!result.accountUpdated)throw new Error('No active existing student account was found. Use the new student registration form below.');setMessage(result.message);setStudentPin('');setConfirmPin('');setCurrentPin('')}catch(err){setMessage(err instanceof Error?err.message:'Could not update existing student account.')}finally{setBusy(false)}};
 return <main className="student-register-page"><header className="student-register-header"><button type="button" className="back-home" onClick={onBack}>← Back to Homepage</button><img src="./richest-school-logo.png" alt="RICHEST crest"/><div><h2 className="registration-school-title">{SCHOOL}</h2><b>RICHEST STUDENT REGISTRATION</b><small>Official student subject enrolment</small></div></header><section className="student-register-card"><p className="eyebrow">SELF-SERVICE REGISTRATION</p><h1>Student Registration</h1><p className="muted">Use the registration number already issued by the College. Your information will be checked against the official student register.</p><form onSubmit={submit}>
 <div className="student-register-grid">
  <label>First name<input required autoComplete="given-name" value={firstName} onChange={e=>setFirstName(e.target.value)} placeholder="Enter your first name"/></label>
  <label>Last name<input required autoComplete="family-name" value={lastName} onChange={e=>setLastName(e.target.value)} placeholder="Enter your last name"/></label>
  <label>Registration number<input required value={registrationNumber} onChange={e=>setRegistrationNumber(e.target.value.toUpperCase())} placeholder="Enter official registration number"/></label>
  <label>Academic session<input required value={session} onChange={e=>setSession(e.target.value)} placeholder="2025/2026"/></label>
  <label>Academic year<input required value={academicYear} onChange={e=>setAcademicYear(e.target.value)} placeholder="2025/2026"/></label>
  <label>Level<select value={levels.includes(level)?level:(levels[0]||'100L')} onChange={e=>setLevel(e.target.value)}>{levels.map(x=><option key={x}>{x}</option>)}</select></label>
  <label>Course of study<select required value={courseId} onChange={e=>setCourseId(e.target.value)}><option value="">Select your course</option>{courses.map(x=><option key={x.id} value={x.id}>{x.name} ({x.official_programme_code||x.code})</option>)}</select></label>
  <label>Semester<select value={semester} onChange={e=>setSemester(e.target.value)}><option>First Semester</option><option>Second Semester</option></select></label>
  <label>Phone number<input required type="tel" value={phoneNumber} onChange={e=>setPhoneNumber(e.target.value)} placeholder="080..."/></label>
  <label>Email address<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="student@example.com"/></label>
 </div>
 <section className="student-pin-setup"><h3>Create or update your 4-digit PIN</h3><p>Already registered? Enter your current PIN below. Only your login PIN will change; your existing student account, results and subject records will be preserved. New students can leave the current PIN field blank.</p><div className="student-register-grid"><label>Current PIN (existing students only)<input type="password" inputMode="numeric" autoComplete="current-password" maxLength={4} value={currentPin} onChange={e=>setCurrentPin(e.target.value.replace(/\D/g,'').slice(0,4))} placeholder="Enter current PIN"/></label><label>Create 4-digit PIN<input required type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} pattern="[0-9]{4}" value={studentPin} onChange={e=>setStudentPin(e.target.value.replace(/\D/g,'').slice(0,4))} placeholder="Enter 4 digits"/></label><label>Confirm 4-digit PIN<input required type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} pattern="[0-9]{4}" value={confirmPin} onChange={e=>setConfirmPin(e.target.value.replace(/\D/g,'').slice(0,4))} placeholder="Re-enter your PIN"/></label></div><button type="button" className="secondary full" disabled={busy} onClick={updateExistingAccountPin}>{busy?'Updating account…':'Update Existing Student Account PIN'}</button></section>\n <div className="student-photo-field"><div><b>Student passport photograph</b><small>Choose a clear photo from your phone Gallery. JPG, PNG or WEBP; maximum 3 MB. The photo is stored privately and is only shown to authorised school staff.</small><input required type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const f=e.target.files?.[0]||null;if(f&&f.size>3*1024*1024){setMessage('Photo must not exceed 3 MB.');e.target.value='';return}setPhoto(f)}}/></div>{photoPreview&&<img src={photoPreview} alt="Student photo preview"/>}</div>
 <div className="student-subject-picker"><div><b>Subjects available for your course</b><small>The same course subject list is available for both First and Second Semester. Choose your semester for registration.</small></div>{subjects.length?subjects.map(x=><label key={x.id} className="student-subject-option"><input type="checkbox" checked={selected.includes(x.id)} onChange={()=>toggle(x.id)}/><span><b>{x.subject_code} — {x.subject_name}</b><small>{x.credit_units} credit units</small></span></label>):<p className="muted small">No subjects are currently listed for this selection. Contact the school if you think this is incorrect.</p>}</div>
 <button className="primary full" disabled={busy||!subjects.length}>{busy?'Submitting registration…':'Submit Student Registration'}</button>
 </form>{message&&<p className="student-register-message" role="status">{message}</p>}<p className="muted small">Existing accounts require the current PIN before login details can be updated. New registrations remain locked until administrator approval.</p></section></main>
}
