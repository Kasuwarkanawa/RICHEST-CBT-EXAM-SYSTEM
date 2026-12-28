import { useState } from 'react';
import { cloudRequest } from './cloud';
import { AlertTriangle, RotateCcw, Trash2, Download, ShieldCheck, Database, Loader2 } from 'lucide-react';

type Props={token:string;role:string;localAdminMode?:boolean};
export default function DangerZone({token,role,localAdminMode=false}:Props){
 const [busy,setBusy]=useState(''),[message,setMessage]=useState(''),[confirmText,setConfirmText]=useState('');
 const isSuperAdmin=role==='super_admin'&&!localAdminMode;
 const run=async(action:'backup'|'reset-settings'|'delete-all')=>{
  if(!isSuperAdmin||!token)return;
  if(action==='delete-all'&&confirmText!=='DELETE ALL RECORDS')return;
  if(action==='reset-settings'&&!window.confirm('Reset system settings to their initial defaults? Existing student, staff, course and result records will remain.'))return;
  if(action==='delete-all'&&!window.confirm('FINAL WARNING: This permanently clears all school data. A backup will be created first. Continue?'))return;
  setBusy(action);setMessage('');
  try{
   const data=await cloudRequest('/admin/danger-zone/'+action,token,action==='delete-all'?{confirmation:confirmText}:undefined,action==='backup'?'POST':'POST');
   if(action==='backup'){
    const blob=new Blob([JSON.stringify(data.backup||data,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download='richest-full-backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';link.click();URL.revokeObjectURL(url);
    setMessage('Database snapshot downloaded; uploaded files and full backup manifest are also saved in private storage. Keep the JSON file securely.');
   }else if(action==='reset-settings'){
    setMessage('System settings have been restored to their default values. School records were not deleted.');
   }else{
    setMessage('All school records have been cleared. The current Super Admin account remains available for the new owner setup.');
    setConfirmText('');
    window.setTimeout(()=>window.location.reload(),1200);
   }
  }catch(error){setMessage(error instanceof Error?error.message:'The requested operation failed. No success was confirmed.');}
  finally{setBusy('');}
 };
 if(!isSuperAdmin)return <section className="panel"><h3>Danger Zone</h3><p className="muted">Only the cloud Super Admin can access these controls. Offline/local administration is not supported for destructive cloud operations.</p></section>;
 return <section className="danger-zone-workspace">
  <header className="danger-zone-header"><div className="danger-zone-icon"><AlertTriangle size={25}/></div><div><span>SUPER ADMIN ONLY</span><h2>Danger Zone</h2><p>Critical system operations. Read each description before continuing.</p></div></header>
  <article className="danger-action-card"><div className="danger-action-symbol neutral"><RotateCcw size={21}/></div><div className="danger-action-copy"><h3>Reset System Settings</h3><p>Restore configurable system settings to their initial defaults. This does not delete students, staff, courses, admissions, examinations or results.</p><button className="danger-secondary" disabled={!!busy} onClick={()=>void run('reset-settings')}>{busy==='reset-settings'?<Loader2 className="spin" size={16}/>:<RotateCcw size={16}/>} Reset System Settings</button></div></article>
  <article className="danger-action-card"><div className="danger-action-symbol safe"><Database size={21}/></div><div className="danger-action-copy"><h3>Backup All Data</h3><p>Create a downloadable JSON snapshot of all database tables and Auth account metadata. Uploaded files are copied separately into private backup storage. Password hashes cannot be exported by Supabase Auth.</p><button className="danger-backup" disabled={!!busy} onClick={()=>void run('backup')}>{busy==='backup'?<Loader2 className="spin" size={16}/>:<Download size={16}/>} Backup All Data</button></div></article>
  <article className="danger-action-card destructive"><div className="danger-action-symbol destructive"><Trash2 size={21}/></div><div className="danger-action-copy"><h3>Delete All Records</h3><p>This is a permanent school-data wipe for preparing the portal for resale or a new institution. It clears students, staff accounts (except the active Super Admin), courses, subjects, admissions, academic sessions, exams, packages, attempts, scores, results, finance, attendance, timetable, notices, comments, uploaded school files and other school records. The backup retains account metadata, but Supabase password credentials cannot be exported. A database backup is created before deletion. The Super Admin login is retained so the portal remains accessible.</p><label className="danger-confirm-label">Type <b>DELETE ALL RECORDS</b> to enable this operation<input value={confirmText} onChange={e=>setConfirmText(e.target.value)} placeholder="DELETE ALL RECORDS" autoComplete="off"/></label><button className="danger-delete" disabled={!!busy||confirmText!=='DELETE ALL RECORDS'} onClick={()=>void run('delete-all')}>{busy==='delete-all'?<Loader2 className="spin" size={16}/>:<Trash2 size={16}/>} Delete All Records</button></div></article>
  {message&&<p className="danger-zone-message" role="status">{message}</p>}
  <p className="danger-zone-footnote"><ShieldCheck size={15}/> All operations are authenticated and restricted to the Super Admin. Delete All Records must create a backup before the wipe is allowed to proceed.</p>
 </section>;
}
