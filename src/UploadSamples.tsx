import {useCallback,useEffect,useMemo,useState} from 'react';
import {Download,FileText,RefreshCw,Upload,CheckCircle2,Clock,CalendarDays,Check,Send,Eye,ShieldCheck} from 'lucide-react';
import {getCpanelSamples,uploadCpanelSample,cloudRequest,CBT_API,SUPABASE_KEY} from './cloud';
import type {CpanelSampleCategory} from './cloud';
import './upload-samples.css';

type Sample={category:CpanelSampleCategory;original_filename:string;content_type:string;file_size:number;uploaded_at:string;uploaded_by_name?:string;signed_url?:string};
type Course={id:string;code:string;name:string;department:string;levels:string[];is_active:boolean};
type Session={id:string;code:string;label:string;is_current:boolean;status:string};
type TimetableUpload={id:string;department:string;course_id:string;levels:string[];academic_session_id:string;original_filename:string;content_type:string;file_size:number;status:'PENDING'|'APPROVED'|'REJECTED'|'ISSUED';uploaded_at:string;review_note?:string|null;preview_url?:string;download_url?:string;course?:{name:string;code:string}|null;session?:{code:string;label:string}|null};
const TABS:{id:CpanelSampleCategory;label:string;description:string;accept:string}[]=[
 {id:'timetable',label:'Default Timetable Sample',description:'Manage the legacy default timetable reference file.',accept:'.pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.html,.htm'},
 {id:'admission-letter',label:'Upload Admission Letter',description:'Replace the default admission letter sample/template file.',accept:'.pdf,.doc,.docx,.png,.jpg,.jpeg,.html,.htm'},
 {id:'statement-of-results',label:'Upload Statements of Results',description:'Replace the default statement of results sample.',accept:'.pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.html,.htm'},
 {id:'students-results',label:'Upload Students Results',description:'Replace the default students results sample / result sheet.',accept:'.pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.html,.htm'}
];
const sizeLabel=(n:number)=>n<1024*1024?(n/1024).toFixed(0)+' KB':(n/1024/1024).toFixed(2)+' MB';
const levelsFor=(course?:Course)=>course?.levels?.length?course.levels:['100L','200L','300L'];
export default function UploadSamples({token,active=true}:{token:string;active?:boolean}){
 const [tab,setTab]=useState<CpanelSampleCategory>('timetable'),[workspace,setWorkspace]=useState<'distribution'|'samples'>('distribution');
 const [samples,setSamples]=useState<Sample[]>([]),[uploads,setUploads]=useState<TimetableUpload[]>([]);
 const [courses,setCourses]=useState<Course[]>([]),[sessions,setSessions]=useState<Session[]>([]);
 const [department,setDepartment]=useState(''),[courseId,setCourseId]=useState(''),[sessionId,setSessionId]=useState('');
 const [selectedLevels,setSelectedLevels]=useState<string[]>([]),[selectedFile,setSelectedFile]=useState<File|null>(null);
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [filter,setFilter]=useState<'ALL'|'PENDING'|'APPROVED'|'ISSUED'|'REJECTED'>('ALL');
 const departments=useMemo(()=>Array.from(new Set(courses.map(c=>c.department).filter(Boolean))).sort(),[courses]);
 const departmentCourses=useMemo(()=>courses.filter(c=>c.department===department),[courses,department]);
 const selectedCourse=courses.find(c=>c.id===courseId);
 const current=samples.find(x=>x.category===tab),selected=TABS.find(x=>x.id===tab)!;
 const refresh=useCallback(async()=>{
  if(!token)return;setLoading(true);setError('');
  try{
   const [sampleData,registry]=await Promise.all([
    getCpanelSamples(token),cloudRequest('/admin/cmis/timetable-uploads',token)
   ]);
   setSamples(sampleData.samples||[]);setCourses(registry.courses||[]);setSessions(registry.sessions||[]);setUploads(registry.uploads||[]);
   const currentSession=(registry.sessions||[]).find((x:Session)=>x.is_current)||registry.sessions?.[0];
   if(currentSession)setSessionId(v=>v||currentSession.id);
   const firstCourse=(registry.courses||[])[0];
   if(firstCourse){setDepartment(v=>v||firstCourse.department||'');setCourseId(v=>v||firstCourse.id);}
  }catch(e){setError(e instanceof Error?e.message:'Could not load timetable and sample records.');}
  finally{setLoading(false);}
 },[token]);
 useEffect(()=>{if(active)void refresh();},[active,refresh]);
 useEffect(()=>{if(!departmentCourses.some(c=>c.id===courseId)){setCourseId(departmentCourses[0]?.id||'');setSelectedLevels([]);}},[department,departmentCourses,courseId]);
 useEffect(()=>{setSelectedLevels(levelsFor(selectedCourse));},[courseId]);
 const uploadTimetable=async()=>{
  if(!selectedFile||!department||!courseId||!sessionId||!selectedLevels.length){setError('Select Department, Course, Academic Session, at least one Level and a timetable file.');return;}
  if(selectedFile.size>20*1024*1024){setError('File size must not exceed 20 MB.');return;}
  setBusy(true);setError('');setNotice('');
  try{
   const response=await fetch(CBT_API+'/admin/cmis/timetable-uploads',{
    method:'POST',headers:{apikey:SUPABASE_KEY,Authorization:'Bearer '+token,'Content-Type':selectedFile.type,'x-timetable-department':encodeURIComponent(department),'x-timetable-course':courseId,'x-timetable-levels':encodeURIComponent(JSON.stringify(selectedLevels)),'x-timetable-session':sessionId,'x-timetable-name':encodeURIComponent(selectedFile.name)},
    body:selectedFile,cache:'no-store'
   });
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(result.error||'Timetable upload failed.');
   setSelectedFile(null);setNotice('Timetable uploaded successfully and sent to Timetable Dashboard for approval.');await refresh();
  }catch(e){setError(e instanceof Error?e.message:'Timetable upload failed.');}
  finally{setBusy(false);}
 };
 const review=async(item:TimetableUpload,action:'approve'|'reject')=>{
  const reviewNote=action==='reject'?window.prompt('Enter the reason for rejecting this timetable (minimum 5 characters):'):null;
  if(action==='reject'&&reviewNote===null)return;
  if(action==='reject'&&String(reviewNote).trim().length<5){setError('Enter a rejection reason of at least five characters.');return;}
  setBusy(true);setError('');setNotice('');
  try{await cloudRequest('/admin/cmis/timetable-uploads/'+item.id+'/'+action,token,{reviewNote});setNotice(action==='approve'?'Timetable approved. You can now issue it to the selected student group.':'Timetable rejected.');await refresh();}
  catch(e){setError(e instanceof Error?e.message:'Could not update timetable approval.');}
  finally{setBusy(false);}
 };
 const issue=async(item:TimetableUpload)=>{
  if(!window.confirm('Issue this approved timetable to all students in '+item.department+' · '+(item.course?.name||'selected course')+' · '+(item.levels||[]).join(', ')+'?'))return;
  setBusy(true);setError('');setNotice('');
  try{await cloudRequest('/admin/cmis/timetable-uploads/'+item.id+'/issue',token,{});setNotice('Timetable issued. Matching students can now preview, print and download it in their Student Dashboard.');await refresh();}
  catch(e){setError(e instanceof Error?e.message:'Could not issue timetable.');}
  finally{setBusy(false);}
 };
 const upload=async(file?:File)=>{
  if(!file)return;if(file.size>20*1024*1024){setError('File size must not exceed 20 MB.');return;}
  setBusy(true);setError('');setNotice('');
  try{const r=await uploadCpanelSample(tab,file,token);setSamples(old=>[...old.filter(x=>x.category!==tab),r.sample]);setNotice(selected.label+' uploaded. The previous default sample has been replaced.');}
  catch(e){setError(e instanceof Error?e.message:'Upload failed.');}finally{setBusy(false);}
 };
 const visibleUploads=uploads.filter(x=>filter==='ALL'||x.status===filter);
 return <section className="upload-samples-workspace">
  <header className="upload-samples-heading"><div><span className="upload-samples-kicker">CPANEL DOCUMENT CONTROL</span><h2>Upload Samples & Timetable Distribution</h2><p>Upload a timetable for a selected Department, Course and Level. Approve it before issuing it to matching students.</p></div><button type="button" className="us-refresh" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={16}/> Refresh</button></header>
  <nav className="us-workspace-tabs"><button type="button" className={workspace==='distribution'?'active':''} onClick={()=>setWorkspace('distribution')}><CalendarDays size={16}/> Timetable Upload & Distribution</button><button type="button" className={workspace==='samples'?'active':''} onClick={()=>setWorkspace('samples')}><FileText size={16}/> Other Document Samples</button></nav>
  {error&&<p className="us-notice us-error" role="alert">{error}</p>}{notice&&<p className="us-notice" role="status">{notice}</p>}
  {workspace==='distribution'?<>
   <article className="us-card">
    <div className="us-card-title"><span className="us-file-icon"><Upload size={23}/></span><div><h3>Upload Timetable to Selected Students</h3><p>Every upload remains pending until an authorised administrator approves it.</p></div></div>
    <div className="us-target-grid">
     <label>Department<select value={department} onChange={e=>{setDepartment(e.target.value);setCourseId('');}}><option value="">Select Department</option>{departments.map(d=><option key={d} value={d}>{d}</option>)}</select></label>
     <label>Course / Programme<select value={courseId} onChange={e=>setCourseId(e.target.value)} disabled={!department}><option value="">Select Course</option>{departmentCourses.map(c=><option key={c.id} value={c.id}>{c.code?c.code+' · ':''}{c.name}</option>)}</select></label>
     <label>Academic Session<select value={sessionId} onChange={e=>setSessionId(e.target.value)}><option value="">Select Session</option>{sessions.map(x=><option key={x.id} value={x.id}>{x.code} {x.is_current?'(Current)':''}</option>)}</select></label>
    </div>
    <div className="us-level-picker"><b>Select Level(s)</b><div>{levelsFor(selectedCourse).map(level=><label key={level}><input type="checkbox" checked={selectedLevels.includes(level)} onChange={e=>setSelectedLevels(old=>e.target.checked?[...old,level]:old.filter(x=>x!==level))}/>{level}</label>)}</div></div>
    <div className="us-upload-area"><div><Upload size={22}/><b>{selectedFile?.name||'Choose timetable document'}</b><span>PDF, Word, Excel, CSV or image · Maximum 20 MB</span></div><label className={'us-upload-button '+(busy?'disabled':'')}>Choose File<input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg" disabled={busy} onChange={e=>setSelectedFile(e.target.files?.[0]||null)}/></label></div>
    <button type="button" className="us-primary-action" disabled={busy||!selectedFile||!department||!courseId||!sessionId||!selectedLevels.length} onClick={()=>void uploadTimetable()}>{busy?'Uploading…':'Upload to Selected Department / Course / Level'}</button>
   </article>
   <article className="us-card us-dashboard-card">
    <div className="us-card-title"><span className="us-file-icon"><ShieldCheck size={23}/></span><div><h3>Timetable Dashboard</h3><p>Review uploaded schedules, approve them, then issue to their selected student groups.</p></div></div>
    <div className="us-status-filters">{(['ALL','PENDING','APPROVED','ISSUED','REJECTED'] as const).map(x=><button key={x} type="button" className={filter===x?'active':''} onClick={()=>setFilter(x)}>{x==='ALL'?'All':x}</button>)}</div>
    {visibleUploads.length?visibleUploads.map(item=><article className="us-upload-record" key={item.id}>
     <div className="us-upload-record-main"><div><b>{item.original_filename}</b><small>{item.department} · {item.course?.code?item.course.code+' · ':''}{item.course?.name||'Course'} · {(item.levels||[]).join(', ')}</small><small>{item.session?.code||'Academic session'} · {sizeLabel(item.file_size)} · {new Date(item.uploaded_at).toLocaleString()}</small></div><span className={'us-status '+item.status.toLowerCase()}>{item.status}</span></div>
     <div className="us-record-actions">{item.preview_url&&<a href={item.preview_url} target="_blank" rel="noreferrer"><Eye size={15}/> Preview</a>}{item.download_url&&<a href={item.download_url} target="_blank" rel="noreferrer" download><Download size={15}/> Download</a>}
      {item.status==='PENDING'&&<><button type="button" disabled={busy} onClick={()=>void review(item,'approve')}><Check size={15}/> Approve</button><button type="button" className="reject" disabled={busy} onClick={()=>void review(item,'reject')}>Reject</button></>}
      {item.status==='APPROVED'&&<button type="button" className="issue" disabled={busy} onClick={()=>void issue(item)}><Send size={15}/> Issue to Selected Students</button>}
      {item.status==='ISSUED'&&<span className="us-issued-note"><CheckCircle2 size={15}/> Issued to matching student accounts</span>}
     </div>
     {item.review_note&&<small className="us-review-note">Review note: {item.review_note}</small>}
    </article>):<p className="us-empty">No timetable uploads in this category yet.</p>}
   </article>
  </>:<>
   <nav className="us-tabs" aria-label="Sample upload categories">{TABS.map(x=><button type="button" key={x.id} className={tab===x.id?'active':''} onClick={()=>{setTab(x.id);setNotice('');setError('');}}>{x.label}</button>)}</nav>
   <article className="us-card">
    <div className="us-card-title"><span className="us-file-icon"><FileText size={23}/></span><div><h3>{selected.label}</h3><p>{selected.description}</p></div></div>
    <div className="us-current"><div><span className="us-label">CURRENT DEFAULT SAMPLE</span><h4>{current?.original_filename||'No sample uploaded yet'}</h4>{current?<p>{sizeLabel(current.file_size)} · Uploaded {new Date(current.uploaded_at).toLocaleString()}</p>:<p>The system's built-in/default sample remains active until a file is uploaded here.</p>}</div>{current?.signed_url&&<a className="us-download" href={current.signed_url} target="_blank" rel="noreferrer"><Download size={16}/> View / Download</a>}</div>
    <div className="us-upload-area"><div><Upload size={22}/><b>Upload a replacement sample</b><span>PDF, Word, Excel, CSV, image or HTML template · Maximum 20 MB</span></div><label className={'us-upload-button '+(busy?'disabled':'')}>{busy?'Uploading…':'Choose File & Upload'}<input type="file" accept={selected.accept} disabled={busy} onChange={e=>{const file=e.target.files?.[0];void upload(file);e.currentTarget.value='';}}/></label></div>
   </article>
   <p className="us-security-note">HTML template placeholders: &#123;&#123;student.name&#125;&#125; · &#123;&#123;student.reg_no&#125;&#125; · &#123;&#123;student.department&#125;&#125; · &#123;&#123;student.programme&#125;&#125; · &#123;&#123;student.duration&#125;&#125; · &#123;&#123;session&#125;&#125; · &#123;&#123;semester&#125;&#125; · &#123;&#123;course.title&#125;&#125; · &#123;&#123;course.code&#125;&#125; · &#123;&#123;college.name&#125;&#125; · &#123;&#123;admission.reference&#125;&#125; · &#123;&#123;admission.date&#125;&#125; · &#123;&#123;results.table&#125;&#125;.</p>
  </>}
  <p className="us-security-note"><Clock size={15}/> Uploaded files are private. Only authorised CPanel users can manage timetable approval and issue workflows.</p>
 </section>;
}
