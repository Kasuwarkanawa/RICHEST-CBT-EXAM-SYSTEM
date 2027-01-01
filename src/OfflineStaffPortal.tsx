import {useState} from 'react';
import type {FormEvent} from 'react';
import LocalCollegeWorkspace from './LocalCollegeWorkspace';
import OfflineCbtCoordinatorWorkspace from './OfflineCbtCoordinatorWorkspace';
import OfflineLecturerWorkspace from './OfflineLecturerWorkspace';

type StaffRole='ADMIN_OFFICER'|'EXAM_OFFICER'|'CBT_COORDINATOR'|'ADMISSIONS_OFFICER'|'ACCOUNTS_OFFICER'|'CASHIER'|'LECTURER'|'STAFF';
type StaffSession={token:string;email:string;role:StaffRole;forcePasswordChange:boolean;staff:{id:string;name:string;staffNo:string;designation?:string;departmentId?:string}};
const roles:{value:StaffRole;label:string}[]=[
 {value:'ADMIN_OFFICER',label:'Admin Officer'},
 {value:'EXAM_OFFICER',label:'Exam Officer'},
 {value:'CBT_COORDINATOR',label:'CBT Coordinator'},
 {value:'ADMISSIONS_OFFICER',label:'Admissions Officer'},
 {value:'ACCOUNTS_OFFICER',label:'Accounts Officer'},
 {value:'CASHIER',label:'Cashier'},
 {value:'LECTURER',label:'Lecturer'},
 {value:'STAFF',label:'Staff'}
];
type Props={baseUrl:string;onBack:()=>void};
export default function OfflineStaffPortal({baseUrl,onBack}:Props){
 const [role,setRole]=useState<StaffRole>('ADMIN_OFFICER');
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[newPassword,setNewPassword]=useState(''),[confirmPassword,setConfirmPassword]=useState('');
 const [session,setSession]=useState<StaffSession|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[profile,setProfile]=useState<any>(null);
 const [myStaff,setMyStaff]=useState<any>(null);
 const request=async(path:string,token:string,method='GET',body?:any)=>{const response=await fetch(baseUrl.replace(/\/$/,'')+path,{method,headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'Staff portal request failed.');return data;};
 const signIn=async(e:FormEvent)=>{e.preventDefault();setBusy(true);setError('');try{if(!baseUrl)throw new Error('Offline service is not ready. Close and reopen the desktop application.');const response=await fetch(baseUrl.replace(/\/$/,'')+'/api/staff/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:email.trim(),password})});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'Staff sign-in failed.');if(data.role!==role){await fetch(baseUrl.replace(/\/$/,'')+'/api/staff/logout',{method:'POST',headers:{authorization:'Bearer '+data.token}}).catch(()=>{});throw new Error('This account belongs to '+String(data.role||'another role').replace(/_/g,' ')+'. Select the correct staff role.');}setSession(data);setPassword('');if(!data.forcePasswordChange){const records=await request('/api/admin/college-data',data.token);setProfile(records);setMyStaff((records.staff||[]).find((x:any)=>x.id===data.staff.id)||data.staff);}}catch(e){setError(e instanceof Error?e.message:'Staff sign-in failed.');}finally{setBusy(false);}};
 const changePassword=async(e:React.FormEvent)=>{e.preventDefault();setError('');if(newPassword.length<12){setError('New password must contain at least 12 characters.');return;}if(newPassword!==confirmPassword){setError('Password confirmation does not match.');return;}if(!session)return;setBusy(true);try{await request('/api/staff/change-password',session.token,'POST',{newPassword});const next={...session,forcePasswordChange:false};setSession(next);setNewPassword('');setConfirmPassword('');const records=await request('/api/admin/college-data',session.token);setProfile(records);setMyStaff((records.staff||[]).find((x:any)=>x.id===session.staff.id)||session.staff);}catch(e){setError(e instanceof Error?e.message:'Password update failed.');}finally{setBusy(false);}};
 const signOut=async()=>{if(session)await fetch(baseUrl.replace(/\/$/,'')+'/api/staff/logout',{method:'POST',headers:{authorization:'Bearer '+session.token}}).catch(()=>{});setSession(null);setProfile(null);setMyStaff(null);setPassword('');setNewPassword('');setConfirmPassword('');};
 const supported=['ADMIN_OFFICER','EXAM_OFFICER','ADMISSIONS_OFFICER','ACCOUNTS_OFFICER','CASHIER'].includes(session?.role||'');
 return <main style={{minHeight:'100vh',background:'#f4f7f5',padding:'24px 14px',color:'#14251b',fontFamily:'Inter,system-ui,sans-serif'}}>
  <section style={{maxWidth:1080,margin:'0 auto'}}>
   <header style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap',marginBottom:22}}>
    <div><div style={{fontSize:12,fontWeight:800,letterSpacing:1.2,color:'#0f5132'}}>RICHEST · OFFLINE STAFF PORTAL</div><h1 style={{fontSize:24,margin:'6px 0'}}>Staff Access</h1><p style={{margin:0,color:'#52645a',fontSize:13}}>HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY, KANO</p></div>
    <button onClick={session?()=>void signOut():onBack} style={{border:'1px solid #cbd5ce',borderRadius:9,padding:'10px 14px',background:'#fff',fontWeight:650}}>{session?'Sign out':'Back to login'}</button>
   </header>
   {!session?<section style={{maxWidth:480,margin:'38px auto',background:'#fff',border:'1px solid #dce5df',borderRadius:16,padding:22,boxShadow:'0 8px 28px #183b2610'}}>
    <h2 style={{marginTop:0}}>Staff Login</h2><p style={{color:'#5a6b60',fontSize:13}}>Use the staff email and temporary or current password issued by the college administrator.</p>
    <form onSubmit={e=>void signIn(e)} style={{display:'grid',gap:12}}>
     <label style={{fontSize:13,fontWeight:650}}>Staff role<select value={role} onChange={e=>setRole(e.target.value as StaffRole)} style={{display:'block',width:'100%',padding:12,marginTop:5,border:'1px solid #cbd5ce',borderRadius:8,background:'#fff'}}>{roles.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select></label>
     <label style={{fontSize:13,fontWeight:650}}>Official email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@college.edu" autoComplete="username" style={{display:'block',width:'100%',padding:12,marginTop:5,border:'1px solid #cbd5ce',borderRadius:8,boxSizing:'border-box'}}/></label>
     <label style={{fontSize:13,fontWeight:650}}>Password<input type="password" required value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" style={{display:'block',width:'100%',padding:12,marginTop:5,border:'1px solid #cbd5ce',borderRadius:8,boxSizing:'border-box'}}/></label>
     {error&&<p role="alert" style={{color:'#b42318',fontSize:13,margin:0}}>{error}</p>}
     <button disabled={busy} style={{padding:13,border:0,borderRadius:9,background:'#0f5132',color:'#fff',fontWeight:750}}>{busy?'Signing in…':'Sign in to Staff Portal'}</button>
    </form>
   </section>:session.forcePasswordChange?<section style={{maxWidth:480,margin:'38px auto',background:'#fff',border:'1px solid #dce5df',borderRadius:16,padding:22}}>
    <h2 style={{marginTop:0}}>Change temporary password</h2><p style={{fontSize:13,color:'#52645a'}}>A password change is required before any staff records can be accessed.</p>
    <form onSubmit={e=>void changePassword(e)} style={{display:'grid',gap:12}}>
     <label style={{fontSize:13,fontWeight:650}}>New password (12 characters minimum)<input type="password" minLength={12} required value={newPassword} onChange={e=>setNewPassword(e.target.value)} autoComplete="new-password" style={{display:'block',width:'100%',padding:12,marginTop:5,border:'1px solid #cbd5ce',borderRadius:8,boxSizing:'border-box'}}/></label>
     <label style={{fontSize:13,fontWeight:650}}>Confirm new password<input type="password" minLength={12} required value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} autoComplete="new-password" style={{display:'block',width:'100%',padding:12,marginTop:5,border:'1px solid #cbd5ce',borderRadius:8,boxSizing:'border-box'}}/></label>
     {error&&<p role="alert" style={{color:'#b42318',fontSize:13,margin:0}}>{error}</p>}
     <button disabled={busy} style={{padding:13,border:0,borderRadius:9,background:'#0f5132',color:'#fff',fontWeight:750}}>{busy?'Saving…':'Save new password'}</button>
    </form>
   </section>:<>
    <section style={{background:'#fff',border:'1px solid #dce5df',borderRadius:14,padding:18,marginBottom:16}}>
     <div style={{fontSize:12,color:'#0f5132',fontWeight:800}}>{session.role.replace(/_/g,' ')}</div><h2 style={{margin:'6px 0'}}>{session.staff.name}</h2><p style={{margin:0,color:'#58675d',fontSize:13}}>{session.staff.designation||'Staff'} · {session.email} · {session.staff.staffNo}</p>
    </section>
    {session.role==='CBT_COORDINATOR'?<OfflineCbtCoordinatorWorkspace baseUrl={baseUrl} token={session.token}/>:session.role==='LECTURER'?<OfflineLecturerWorkspace baseUrl={baseUrl} token={session.token}/>:supported?<LocalCollegeWorkspace baseUrl={baseUrl} token={session.token} role={session.role}/>:<section style={{background:'#fff',border:'1px solid #dce5df',borderRadius:14,padding:20}}>
      <h2 style={{marginTop:0}}>Staff profile</h2><p>{myStaff?.name||session.staff.name}</p><p style={{color:'#536459',fontSize:13}}>Your staff account is authenticated. The role-specific {session.role.replace(/_/g,' ').toLowerCase()} workspace is not yet connected to the offline desktop navigation. Access to restricted records remains blocked by the local server.</p>
      {session.role==='CBT_COORDINATOR'&&<p>CBT administration navigation integration is pending.</p>}
    </section>}
   </>}
  </section>
 </main>;
}
