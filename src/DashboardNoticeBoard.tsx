import {useEffect,useMemo,useState} from 'react';
import {AlertTriangle,Bell,RefreshCw} from 'lucide-react';
import {studentRequest} from './cloud';
import './dashboard-notice-board.css';

type BoardContent={
 broadcast?:string;
 noticeBoard?:Array<{id:string;category?:string;title:string;body:string;session?:string;admissionStatus?:string;publishedAt?:string}>;
 news?:Array<{id?:string;tag?:string;title:string;body:string;publishedAt?:string}>;
 notifications?:Array<{id?:string;title:string;body:string;date?:string}>;
};
type FeedItem={id:string;kind:'NOTICE'|'NEWS'|'UPDATE';category:string;title:string;body:string;date:string;session?:string;admissionStatus?:string};

export default function DashboardNoticeBoard({audience}:{audience:'student'|'staff'}){
 const [content,setContent]=useState<BoardContent>({});
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const load=async()=>{
  setError('');
  try{const result=await studentRequest('/public/site-content');setContent(result.content||{});}
  catch(e){setError(e instanceof Error?e.message:'Could not load College notices.');}
  finally{setLoading(false);}
 };
 useEffect(()=>{
  let active=true;
  const refresh=async()=>{
   try{const result=await studentRequest('/public/site-content');if(active){setContent(result.content||{});setError('');}}
   catch(e){if(active)setError(e instanceof Error?e.message:'Could not load College notices.');}
   finally{if(active)setLoading(false);}
  };
  void refresh();
  const timer=window.setInterval(()=>void refresh(),60000);
  return()=>{active=false;window.clearInterval(timer);};
 },[]);
 const feed=useMemo<FeedItem[]>(()=>[
  ...(content.noticeBoard||[]).map(item=>({id:item.id,kind:'NOTICE' as const,category:item.category||'GENERAL',title:item.title,body:item.body,date:item.publishedAt||'',session:item.session,admissionStatus:item.admissionStatus})),
  ...(content.news||[]).map(item=>({id:item.id||'news-'+item.title,kind:'NEWS' as const,category:'NEWS',title:item.title,body:item.body,date:item.publishedAt||''})),
  ...(content.notifications||[]).map(item=>({id:item.id||'update-'+item.title,kind:'UPDATE' as const,category:'GENERAL',title:item.title,body:item.body,date:item.date||''}))
 ].sort((a,b)=>String(b.date).localeCompare(String(a.date))),[content]);
 return <section className="dashboard-notice-board" aria-label="College Notice Board">
  <header className="dashboard-notice-head"><div><span className="dashboard-notice-kicker">RICHEST · OFFICIAL UPDATES</span><h2><Bell size={21}/> College Notice Board</h2><p>{audience==='student'?'Important college announcements for students.':'Official college announcements for staff and administration.'} New posts appear here automatically.</p></div><button type="button" onClick={()=>void load()} disabled={loading} aria-label="Refresh College Notice Board"><RefreshCw size={16}/> Refresh</button></header>
  {content.broadcast?.trim()&&<article className="dashboard-notice-warning" role="alert"><div><AlertTriangle className="dashboard-notice-blink" size={19}/><strong className="dashboard-notice-blink">WARNING ⚠️ · OFFICIAL BROADCAST</strong></div><p>{content.broadcast}</p></article>}
  {loading?<p className="dashboard-notice-empty">Loading College notices…</p>:error?<p className="dashboard-notice-error" role="alert">{error}</p>:feed.length?<div className="dashboard-notice-grid">{feed.map(item=><article key={item.kind+'-'+item.id} className={'dashboard-notice-card dashboard-notice-'+item.category.toLowerCase()}><div className="dashboard-notice-meta"><span>{item.kind==='NOTICE'?item.category:item.kind==='NEWS'?'SCHOOL NEWS':'COLLEGE UPDATE'}</span>{item.category==='ADMISSION'&&<b className={'dashboard-notice-admission '+String(item.admissionStatus||'IN_PROGRESS').toLowerCase()}>{item.admissionStatus==='OPEN'?'ADMISSION OPEN':item.admissionStatus==='CLOSED'?'ADMISSION CLOSED':'ADMISSION IN PROGRESS'}</b>}</div><h3>{item.title}</h3><p>{item.body}</p>{item.session&&<small>Session: {item.session}</small>}<time>{item.date?new Date(item.date).toLocaleDateString():''}</time></article>)}</div>:<p className="dashboard-notice-empty">There are no published College notices at the moment.</p>}
 </section>;
}
