import {useCallback,useEffect,useState} from 'react';
import {cloudRequest} from './cloud';
import {Save,RefreshCw} from 'lucide-react';
type Props={token:string};
type Tab='semesters'|'regulations'|'batches'|'subjects';
export default function CmisAcademicSetup({token}:Props){
 const [tab,setTab]=useState<Tab>('semesters'),[rows,setRows]=useState<any[]>([]),[loading,setLoading]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [form,setForm]=useState<any>({number:'1',displayOrder:'1',label:'First Semester',code:'',name:'',effectiveFromBatchYear:'2025',effectiveToBatchYear:'',startYear:'2025',endYear:'2026',shortName:'',subjectType:'Theory',credits:'3',internalMax:'20',externalMax:'80',totalMax:'100'});
 const refresh=useCallback(async()=>{setLoading(true);setError('');try{const r=await cloudRequest('/admin/cmis/'+tab,token);setRows(Array.isArray(r[tab])?r[tab]:[]);}catch(e){setError(e instanceof Error?e.message:'Could not load register.');}finally{setLoading(false);}},[tab,token]);
 useEffect(()=>{void refresh();},[refresh]);
 const change=(k:string,v:string)=>setForm((old:any)=>({...old,[k]:v}));
 const save=async(e:React.FormEvent)=>{e.preventDefault();setSaving(true);setError('');setNotice('');try{let p:any={};
  if(tab==='semesters')p={number:Number(form.number),displayOrder:Number(form.displayOrder),label:form.label};
  if(tab==='regulations')p={code:form.code,name:form.name,effectiveFromBatchYear:Number(form.effectiveFromBatchYear),effectiveToBatchYear:form.effectiveToBatchYear===''?null:Number(form.effectiveToBatchYear)};
  if(tab==='batches')p={label:form.label,startYear:Number(form.startYear),endYear:Number(form.endYear)};
  if(tab==='subjects')p={code:form.code,name:form.name,shortName:form.shortName,subjectType:form.subjectType,credits:Number(form.credits),internalMax:Number(form.internalMax),externalMax:Number(form.externalMax),totalMax:Number(form.totalMax)};
  await cloudRequest('/admin/cmis/'+tab,token,p,'POST');setNotice('Record created successfully.');await refresh();
 }catch(e){setError(e instanceof Error?e.message:'Could not save record.');}finally{setSaving(false);}};
 const toggle=async(r:any)=>{setSaving(true);setError('');try{await cloudRequest('/admin/cmis/'+tab+'/'+r.id,{token} as any,{isActive:!r.is_active},'PUT');setNotice('Record status updated.');await refresh();}catch(e){setError(e instanceof Error?e.message:'Could not update status.');}finally{setSaving(false);}};
 const field=(label:string,key:string,opts:any={})=><label>{label}<input value={form[key]} onChange={e=>change(key,e.target.value)} required={opts.required!==false} type={opts.type||'text'} min={opts.min} max={opts.max} step={opts.step} maxLength={opts.maxLength}/></label>;
 return <section className="cmis-registry">
  <header className="cmis-registry-heading"><div><span className="cmis-eyebrow">SUPER ADMIN / ACADEMIC STRUCTURE</span><h2>Curriculum & Subject Setup</h2><p>Manage approved semesters, regulations, intake batches and subject master records. Existing CBT subjects remain unchanged.</p></div><button type="button" className="cmis-refresh" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={16}/> Refresh</button></header>
  <nav className="cmis-tabs" aria-label="Academic setup registers">{(['semesters','regulations','batches','subjects'] as Tab[]).map(t=><button type="button" key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{t==='semesters'?'Semesters':t==='regulations'?'Regulations':t==='batches'?'Intake Batches':'Subject Master'}</button>)}</nav>
  {error&&<div className="cmis-message error" role="alert">{error}</div>}{notice&&<div className="cmis-message success" role="status">{notice}</div>}
  <div className="cmis-content-grid"><form className="cmis-form" onSubmit={save}><h3>Add {tab==='semesters'?'Semester':tab==='regulations'?'Regulation':tab==='batches'?'Intake Batch':'Subject'}</h3>
   {tab==='semesters'&&<>{field('Semester Number','number',{type:'number',min:1,max:20})}{field('Display Order','displayOrder',{type:'number',min:1,max:20})}{field('Semester Label','label',{maxLength:60})}</>}
   {tab==='regulations'&&<>{field('Regulation Code','code',{maxLength:30})}{field('Regulation Name','name',{maxLength:160})}{field('Effective From Batch Year','effectiveFromBatchYear',{type:'number',min:2000,max:2200})}{field('Effective To Batch Year (optional)','effectiveToBatchYear',{type:'number',min:2000,max:2200,required:false})}</>}
   {tab==='batches'&&<>{field('Intake Batch Label','label',{maxLength:80})}{field('Start Year','startYear',{type:'number',min:2000,max:2200})}{field('End Year','endYear',{type:'number',min:2000,max:2200})}</>}
   {tab==='subjects'&&<>{field('Subject Code','code',{maxLength:30})}{field('Subject Name','name',{maxLength:160})}{field('Short Name (optional)','shortName',{maxLength:60,required:false})}{field('Subject Type','subjectType',{maxLength:40})}{field('Credit Units','credits',{type:'number',min:0,max:20,step:'0.5'})}<div className="cmis-two-fields">{field('Internal Maximum','internalMax',{type:'number',min:0,max:100})}{field('External Maximum','externalMax',{type:'number',min:0,max:100})}</div>{field('Total Maximum','totalMax',{type:'number',min:0,max:200})}<p className="cmis-footnote">Default maxima: Internal 20 + External 80 = Total 100. The values must add up.</p></>}
   <div className="cmis-form-actions"><button className="cmis-primary" disabled={saving}><Save size={15}/>{saving?'Saving…':'Create Record'}</button></div>
  </form><div className="cmis-table-panel"><div className="cmis-panel-title"><div><h3>{tab==='semesters'?'Semester':tab==='regulations'?'Regulation':tab==='batches'?'Intake Batch':'Subject'} Register</h3><p>{rows.length} records</p></div></div>
   {loading?<p>Loading records…</p>:rows.length===0?<p className="cmis-empty">No records created. Add only officially approved details.</p>:<div className="cmis-table-wrap"><table><thead><tr>{tab==='semesters'?<><th>No.</th><th>Semester</th><th>Order</th></>:tab==='regulations'?<><th>Code</th><th>Regulation</th><th>Effective Years</th></>:tab==='batches'?<><th>Batch</th><th>Years</th></>:<><th>Code</th><th>Subject</th><th>Type</th><th>Credits</th><th>Marks</th></>}<th>Status</th><th>Action</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}>
    {tab==='semesters'?<><td>{r.number}</td><td>{r.label}</td><td>{r.display_order}</td></>:tab==='regulations'?<><td><b>{r.code}</b></td><td>{r.name}</td><td>{r.effective_from_batch_year} – {r.effective_to_batch_year??'Open'}</td></>:tab==='batches'?<><td><b>{r.label}</b></td><td>{r.start_year} – {r.end_year}</td></>:<><td><b>{r.code}</b></td><td>{r.name}<small>{r.short_name||'—'}</small></td><td>{r.subject_type}</td><td>{r.credits}</td><td>{r.internal_max}+{r.external_max}={r.total_max}</td></>}
    <td><span className={'cmis-status '+(r.is_active?'active':'inactive')}>{r.is_active?'ACTIVE':'INACTIVE'}</span></td><td><div className="cmis-row-actions"><button type="button" disabled={saving} onClick={()=>void toggle(r)}>{r.is_active?'Deactivate':'Activate'}</button></div></td>
   </tr>)}</tbody></table></div>}
  </div></div>
  <p className="cmis-footnote">Super Admin-only operations are recorded in the audit log. Existing CBT subject IDs, assessments, student records and results are not modified. Curriculum mapping is a separate controlled step.</p>
 </section>;
}
