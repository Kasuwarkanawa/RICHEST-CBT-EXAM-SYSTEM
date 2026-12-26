import {useCallback,useEffect,useState} from 'react';
import {cloudRequest} from './cloud';
import {Save,RefreshCw} from 'lucide-react';
type Props={token:string};
type Tab='semesters'|'regulations'|'batches'|'subjects'|'mappings';
type Options={programmes:any[];batches:any[];regulations:any[];semesters:any[];subjects:any[]};
const emptyOptions:Options={programmes:[],batches:[],regulations:[],semesters:[],subjects:[]};
export default function CmisAcademicSetup({token}:Props){
 const [tab,setTab]=useState<Tab>('semesters'),[rows,setRows]=useState<any[]>([]),[options,setOptions]=useState<Options>(emptyOptions),[loading,setLoading]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [form,setForm]=useState<any>({number:'1',displayOrder:'1',label:'First Semester',code:'',name:'',effectiveFromBatchYear:'2025',effectiveToBatchYear:'',startYear:'2025',endYear:'2026',shortName:'',subjectType:'Theory',credits:'3',internalMax:'20',externalMax:'80',totalMax:'100',programId:'',batchId:'',regulationId:'',semesterId:'',subjectId:'',sequenceNo:'1',isElective:false});
 const refresh=useCallback(async()=>{
  setLoading(true);setError('');
  try{
   if(tab==='mappings'){
    const r=await cloudRequest('/admin/cmis/curriculum-mappings',token);
    setRows(Array.isArray(r.mappings)?r.mappings:[]);
    setOptions(r.options||emptyOptions);
   }else{
    const r=await cloudRequest('/admin/cmis/'+tab,token);
    setRows(Array.isArray(r[tab])?r[tab]:[]);
   }
  }catch(e){setError(e instanceof Error?e.message:'Could not load register.');}
  finally{setLoading(false);}
 },[tab,token]);
 useEffect(()=>{void refresh();},[refresh]);
 const change=(k:string,v:string|boolean)=>setForm((old:any)=>({...old,[k]:v}));
 const save=async(e:React.FormEvent)=>{
  e.preventDefault();setSaving(true);setError('');setNotice('');
  try{
   let p:any={};
   if(tab==='semesters')p={number:Number(form.number),displayOrder:Number(form.displayOrder),label:form.label};
   if(tab==='regulations')p={code:form.code,name:form.name,effectiveFromBatchYear:Number(form.effectiveFromBatchYear),effectiveToBatchYear:form.effectiveToBatchYear===''?null:Number(form.effectiveToBatchYear)};
   if(tab==='batches')p={label:form.label,startYear:Number(form.startYear),endYear:Number(form.endYear)};
   if(tab==='subjects')p={code:form.code,name:form.name,shortName:form.shortName,subjectType:form.subjectType,credits:Number(form.credits),internalMax:Number(form.internalMax),externalMax:Number(form.externalMax),totalMax:Number(form.totalMax)};
   if(tab==='mappings'){
    p={programId:form.programId,batchId:form.batchId,regulationId:form.regulationId,semesterId:form.semesterId,subjectId:form.subjectId,sequenceNo:Number(form.sequenceNo),isElective:form.isElective};
    await cloudRequest('/admin/cmis/curriculum-mappings',token,p,'POST');
    setNotice('Subject mapped to the selected programme curriculum.');
   }else{
    await cloudRequest('/admin/cmis/'+tab,token,p,'POST');
    setNotice('Record created successfully.');
   }
   await refresh();
  }catch(e){setError(e instanceof Error?e.message:'Could not save record.');}
  finally{setSaving(false);}
 };
 const toggle=async(r:any)=>{
  setSaving(true);setError('');setNotice('');
  try{
   const path=tab==='mappings'?'/admin/cmis/curriculum-mappings/':'/admin/cmis/'+tab+'/';
   await cloudRequest(path+r.id,token,{isActive:!r.is_active},'PUT');
   setNotice('Record status updated.');await refresh();
  }catch(e){setError(e instanceof Error?e.message:'Could not update status.');}
  finally{setSaving(false);}
 };
 const field=(label:string,key:string,opts:any={})=><label>{label}<input value={form[key]} onChange={e=>change(key,e.target.value)} required={opts.required!==false} type={opts.type||'text'} min={opts.min} max={opts.max} step={opts.step} maxLength={opts.maxLength}/></label>;
 const selectField=(label:string,key:string,items:any[],render:(item:any)=>string)=><label>{label}<select value={form[key]} onChange={e=>change(key,e.target.value)} required><option value="">Select {label.toLowerCase()}</option>{items.map(item=><option key={item.id} value={item.id}>{render(item)}</option>)}</select></label>;
 const tabLabel=(t:Tab)=>t==='semesters'?'Semesters':t==='regulations'?'Regulations':t==='batches'?'Intake Batches':t==='subjects'?'Subject Master':'Curriculum Mapping';
 return <section className="cmis-registry">
  <header className="cmis-registry-heading"><div><span className="cmis-eyebrow">SUPER ADMIN / ACADEMIC STRUCTURE</span><h2>Curriculum & Subject Setup</h2><p>Manage approved academic master records and map subjects to each programme, intake batch, regulation and semester. Existing CBT subjects remain unchanged.</p></div><button type="button" className="cmis-refresh" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={16}/> Refresh</button></header>
  <nav className="cmis-tabs" aria-label="Academic setup registers">{(['semesters','regulations','batches','subjects','mappings'] as Tab[]).map(t=><button type="button" key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{tabLabel(t)}</button>)}</nav>
  {error&&<div className="cmis-message error" role="alert">{error}</div>}{notice&&<div className="cmis-message success" role="status">{notice}</div>}
  <div className="cmis-content-grid">
   <form className="cmis-form" onSubmit={save}>
    <h3>{tab==='mappings'?'Map Subject to Curriculum':'Add '+(tab==='semesters'?'Semester':tab==='regulations'?'Regulation':tab==='batches'?'Intake Batch':'Subject')}</h3>
    {tab==='semesters'&&<>{field('Semester Number','number',{type:'number',min:1,max:20})}{field('Display Order','displayOrder',{type:'number',min:1,max:20})}{field('Semester Label','label',{maxLength:60})}</>}
    {tab==='regulations'&&<>{field('Regulation Code','code',{maxLength:30})}{field('Regulation Name','name',{maxLength:160})}{field('Effective From Batch Year','effectiveFromBatchYear',{type:'number',min:2000,max:2200})}{field('Effective To Batch Year (optional)','effectiveToBatchYear',{type:'number',min:2000,max:2200,required:false})}</>}
    {tab==='batches'&&<>{field('Intake Batch Label','label',{maxLength:80})}{field('Start Year','startYear',{type:'number',min:2000,max:2200})}{field('End Year','endYear',{type:'number',min:2000,max:2200})}</>}
    {tab==='subjects'&&<>{field('Subject Code','code',{maxLength:30})}{field('Subject Name','name',{maxLength:160})}{field('Short Name (optional)','shortName',{maxLength:60,required:false})}{field('Subject Type','subjectType',{maxLength:40})}{field('Credit Units','credits',{type:'number',min:0,max:20,step:'0.5'})}<div className="cmis-two-fields">{field('Internal Maximum','internalMax',{type:'number',min:0,max:100})}{field('External Maximum','externalMax',{type:'number',min:0,max:100})}</div>{field('Total Maximum','totalMax',{type:'number',min:0,max:200})}<p className="cmis-footnote">Default maxima: Internal 20 + External 80 = Total 100. The values must add up.</p></>}
    {tab==='mappings'&&<>
     {selectField('Programme','programId',options.programmes,(x)=>x.code+' — '+x.name)}
     {selectField('Intake Batch','batchId',options.batches,(x)=>x.label+' ('+x.start_year+'–'+x.end_year+')')}
     {selectField('Regulation','regulationId',options.regulations,(x)=>x.code+' — '+x.name+' ('+x.effective_from_batch_year+'–'+(x.effective_to_batch_year??'Open')+')')}
     {selectField('Semester','semesterId',options.semesters,(x)=>'Semester '+x.number+' — '+x.label)}
     {selectField('Subject','subjectId',options.subjects,(x)=>x.code+' — '+x.name+' ('+x.credits+' CU)')}
     {field('Sequence Number','sequenceNo',{type:'number',min:1,max:500})}
     <label className="cmis-inline-check"><input type="checkbox" checked={form.isElective} onChange={e=>change('isElective',e.target.checked)}/> Elective Subject</label>
     <p className="cmis-footnote">Only active master records are selectable. The intake year must fall within the regulation range, and the semester cannot exceed programme duration. Duplicate subject mappings are blocked.</p>
    </>}
    <div className="cmis-form-actions"><button className="cmis-primary" disabled={saving||(tab==='mappings'&&(!options.programmes.length||!options.batches.length||!options.regulations.length||!options.semesters.length||!options.subjects.length))}><Save size={15}/>{saving?'Saving…':tab==='mappings'?'Create Mapping':'Create Record'}</button></div>
   </form>
   <div className="cmis-table-panel">
    <div className="cmis-panel-title"><div><h3>{tabLabel(tab)} Register</h3><p>{rows.length} records</p></div></div>
    {loading?<p>Loading records…</p>:rows.length===0?<p className="cmis-empty">No records found. Add only officially approved details.</p>:<div className="cmis-table-wrap"><table>
     <thead><tr>{tab==='semesters'?<><th>No.</th><th>Semester</th><th>Order</th></>:tab==='regulations'?<><th>Code</th><th>Regulation</th><th>Effective Years</th></>:tab==='batches'?<><th>Batch</th><th>Years</th></>:tab==='subjects'?<><th>Code</th><th>Subject</th><th>Type</th><th>Credits</th><th>Marks</th></>:<><th>Programme</th><th>Batch / Regulation</th><th>Semester</th><th>Subject</th><th>Sequence</th><th>Elective</th></>}<th>Status</th><th>Action</th></tr></thead>
     <tbody>{rows.map(r=><tr key={r.id}>
      {tab==='semesters'?<><td>{r.number}</td><td>{r.label}</td><td>{r.display_order}</td></>:tab==='regulations'?<><td><b>{r.code}</b></td><td>{r.name}</td><td>{r.effective_from_batch_year} – {r.effective_to_batch_year??'Open'}</td></>:tab==='batches'?<><td><b>{r.label}</b></td><td>{r.start_year} – {r.end_year}</td></>:tab==='subjects'?<><td><b>{r.code}</b></td><td>{r.name}<small>{r.short_name||'—'}</small></td><td>{r.subject_type}</td><td>{r.credits}</td><td>{r.internal_max}+{r.external_max}={r.total_max}</td></>:<>
       <td><b>{r.programs?.code||'—'}</b><small>{r.programs?.name||'Programme unavailable'}</small></td>
       <td>{r.batches?.label||'—'}<small>{r.regulations?.code||'—'}</small></td>
       <td>{r.semesters?'Semester '+r.semesters.number+' — '+r.semesters.label:'—'}</td>
       <td><b>{r.subjects?.code||'—'}</b><small>{r.subjects?.name||'Subject unavailable'}</small></td>
       <td>{r.sequence_no}</td><td>{r.is_elective?'Yes':'No'}</td>
      </>}
      <td><span className={'cmis-status '+(r.is_active?'active':'inactive')}>{r.is_active?'ACTIVE':'INACTIVE'}</span></td>
      <td><div className="cmis-row-actions"><button type="button" disabled={saving} onClick={()=>void toggle(r)}>{r.is_active?'Deactivate':'Activate'}</button></div></td>
     </tr>)}</tbody>
    </table></div>}
   </div>
  </div>
  <p className="cmis-footnote">Super Admin-only operations are recorded in the audit log. Existing CBT subject IDs, assessments, student records, scores and results are not modified. Curriculum mappings use the normalized academic registry only.</p>
 </section>;
}
