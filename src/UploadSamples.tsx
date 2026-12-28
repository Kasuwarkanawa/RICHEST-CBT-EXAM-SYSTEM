import {useCallback,useEffect,useState} from 'react';
import {Download,FileText,RefreshCw,Upload,CheckCircle2,Clock} from 'lucide-react';
import {getCpanelSamples,uploadCpanelSample} from './cloud';
import type {CpanelSampleCategory} from './cloud';
import './upload-samples.css';

type Sample={category:CpanelSampleCategory;original_filename:string;content_type:string;file_size:number;uploaded_at:string;uploaded_by_name?:string;signed_url?:string};
const TABS:{id:CpanelSampleCategory;label:string;description:string;accept:string}[]=[
 {id:'timetable',label:'Upload Timetable',description:'Replace the default college timetable sample.',accept:'.pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.html,.htm'},
 {id:'admission-letter',label:'Upload Admission Letter',description:'Replace the default admission letter sample/template file.',accept:'.pdf,.doc,.docx,.png,.jpg,.jpeg,.html,.htm'},
 {id:'statement-of-results',label:'Upload Statements of Results',description:'Replace the default statement of results sample.',accept:'.pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.html,.htm'},
 {id:'students-results',label:'Upload Students Results',description:'Replace the default students results sample / result sheet.',accept:'.pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.html,.htm'}
];
const sizeLabel=(n:number)=>n<1024*1024?(n/1024).toFixed(0)+' KB':(n/1024/1024).toFixed(2)+' MB';
export default function UploadSamples({token,active=true}:{token:string;active?:boolean}){
 const [tab,setTab]=useState<CpanelSampleCategory>('timetable');
 const [samples,setSamples]=useState<Sample[]>([]);
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(false);
 const [notice,setNotice]=useState('');
 const refresh=useCallback(async()=>{if(!token)return;setLoading(true);try{const r=await getCpanelSamples(token);setSamples(r.samples||[]);}catch(e){setNotice(e instanceof Error?e.message:'Could not load current samples.');}finally{setLoading(false);}},[token]);
 useEffect(()=>{if(active)void refresh();},[active,refresh]);
 const current=samples.find(x=>x.category===tab);
 const selected=TABS.find(x=>x.id===tab)!;
 const upload=async(file?:File)=>{
  if(!file)return;
  if(file.size>20*1024*1024){setNotice('File size must not exceed 20 MB.');return;}
  setBusy(true);setNotice('');
  try{const r=await uploadCpanelSample(tab,file,token);setSamples(old=>[...old.filter(x=>x.category!==tab),r.sample]);setNotice(selected.label+' uploaded. The previous default sample for this tab has been replaced.');}
  catch(e){setNotice(e instanceof Error?e.message:'Upload failed.');}
  finally{setBusy(false);}
 };
 return <section className="upload-samples-workspace">
  <header className="upload-samples-heading"><div><span className="upload-samples-kicker">CPANEL DOCUMENT CONTROL</span><h2>Upload Samples</h2><p>Manage each workspace sample independently. Upload HTML files with placeholders to create dynamic templates; other formats remain downloadable reference samples.</p></div><button type="button" className="us-refresh" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={16}/> Refresh</button></header>
  <nav className="us-tabs" aria-label="Sample upload categories">{TABS.map(x=><button type="button" key={x.id} className={tab===x.id?'active':''} onClick={()=>{setTab(x.id);setNotice('');}}>{x.label}</button>)}</nav>
  <article className="us-card">
   <div className="us-card-title"><span className="us-file-icon"><FileText size={23}/></span><div><h3>{selected.label}</h3><p>{selected.description}</p></div></div>
   <div className="us-current">
    <div><span className="us-label">CURRENT DEFAULT SAMPLE</span><h4>{current?.original_filename||'No sample uploaded yet'}</h4>{current?<p>{sizeLabel(current.file_size)} · Uploaded {new Date(current.uploaded_at).toLocaleString()}</p>:<p>The system's built-in/default sample remains active until a file is uploaded here.</p>}</div>
    {current?.signed_url&&<a className="us-download" href={current.signed_url} target="_blank" rel="noreferrer"><Download size={16}/> View / Download</a>}
   </div>
   <div className="us-upload-area"><div><Upload size={22}/><b>Upload a replacement sample</b><span>PDF, Word, Excel, CSV, image or HTML template · Maximum 20 MB</span></div><label className={'us-upload-button '+(busy?'disabled':'')}>{busy?'Uploading…':'Choose File & Upload'}<input type="file" accept={selected.accept} disabled={busy} onChange={e=>{const file=e.target.files?.[0];void upload(file);e.currentTarget.value='';}}/></label></div>
   {notice&&<p className="us-notice" role="status">{notice}</p>}
   {current&&<p className="us-footnote"><CheckCircle2 size={15}/> This tab has its own active default sample. Uploading here will not change the other three samples.</p>}
  </article>
  <p className="us-security-note">HTML template placeholders: &#123;&#123;student.name&#125;&#125; · &#123;&#123;student.reg_no&#125;&#125; · &#123;&#123;student.department&#125;&#125; · &#123;&#123;student.programme&#125;&#125; · &#123;&#123;student.duration&#125;&#125; · &#123;&#123;session&#125;&#125; · &#123;&#123;semester&#125;&#125; · &#123;&#123;course.title&#125;&#125; · &#123;&#123;course.code&#125;&#125; · &#123;&#123;college.name&#125;&#125; · &#123;&#123;admission.reference&#125;&#125; · &#123;&#123;admission.date&#125;&#125; · &#123;&#123;results.table&#125;&#125;. Upload a .html file to populate and print a dynamic document; other formats are reference samples only.</p><p className="us-security-note"><Clock size={15}/> Upload access is restricted to active Admin and Exam Officer accounts. Files are stored privately; only authorised CPanel users can view or download them.</p>
 </section>;
}
