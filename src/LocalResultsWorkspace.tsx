import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Printer, RefreshCw, Send, Save } from 'lucide-react';

type Row = { id:string; name:string; regNo?:string; courseId?:string; level?:string; code?:string; creditUnits?:number; [key:string]:any };
type Result = { id:string; regNo:string; studentName:string; courseId:string; courseName:string; subjectId:string; subjectCode:string; subjectTitle:string; level:string; semester:string; session:string; ca:number; exam:number; total:number; grade:string; gradePoint:number; creditUnits:number; remark:string; status:string };
type Props = { baseUrl:string; token:string };

export default function LocalResultsWorkspace({baseUrl,token}:Props) {
  const [college,setCollege]=useState<Record<string,Row[]>>({});
  const [results,setResults]=useState<Result[]>([]);
  const [regNo,setRegNo]=useState('');
  const [courseId,setCourseId]=useState('');
  const [subjectId,setSubjectId]=useState('');
  const [level,setLevel]=useState('100L');
  const [semester,setSemester]=useState('First');
  const [session,setSession]=useState('2025/2026');
  const [ca,setCa]=useState('');
  const [exam,setExam]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [statement,setStatement]=useState<{results:Result[];summary:{approvedCourses:number;totalCreditUnits:number;gpa:number;cumulativeApprovedCourses:number;cumulativeCreditUnits:number;cgpa:number}}|null>(null);
  const base=baseUrl.replace(/\/$/,'');
  const request=useCallback(async(path:string,method='GET',body?:any)=>{
    const response=await fetch(base+path,{method,headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||'Offline academic results request failed.');
    return data;
  },[base,token]);
  const refresh=useCallback(async()=>{
    setBusy(true);setError('');
    try { const [records,academic]=await Promise.all([request('/api/admin/college-data'),request('/api/admin/academic-results')]);setCollege(records);setResults(academic.results||[]); }
    catch(e){setError(e instanceof Error?e.message:'Could not load offline academic results.');}
    finally{setBusy(false);}
  },[request]);
  useEffect(()=>{void refresh();},[refresh]);
  const students=college.students||[],courses=college.courses||[],subjects=college.subjects||[];
  const selectedStudent=students.find(x=>x.regNo===regNo);
  const availableCourses=useMemo(()=>courses.filter(c=>!selectedStudent?.courseId||c.id===selectedStudent.courseId),[courses,selectedStudent]);
  const availableSubjects=subjects.filter(s=>!s.courseId||s.courseId===courseId);
  const visibleResults=results.filter(r=>!regNo||r.regNo===regNo);
  const save=async()=>{
    setError('');setNotice('');
    if(!regNo||!courseId||!subjectId||ca===''||exam===''){setError('Select student, course, subject and enter both scores.');return;}
    setBusy(true);
    try{
      await request('/api/admin/academic-results','POST',{regNo,courseId,subjectId,ca:Number(ca),exam:Number(exam),level,semester,session});
      setCa('');setExam('');await refresh();setNotice('Result saved as DRAFT. Submit it for approval when ready.');
    }catch(e){setError(e instanceof Error?e.message:'Could not save result.');}
    finally{setBusy(false);}
  };
  const act=async(id:string,action:'submit'|'approve'|'reject')=>{
    setBusy(true);setError('');setNotice('');
    try{await request('/api/admin/academic-results/'+encodeURIComponent(id)+'/'+action,'POST',{});await refresh();setNotice(action==='submit'?'Result submitted for approval.':action==='approve'?'Result approved.':'Result rejected.');}
    catch(e){setError(e instanceof Error?e.message:'Could not update result status.');}
    finally{setBusy(false);}
  };
  const openStatement=async()=>{
    if(!regNo){setError('Select a student before opening a statement.');return;}
    setBusy(true);setError('');
    try{const query=new URLSearchParams({regNo,level,semester,session});setStatement(await request('/api/admin/academic-results?'+query.toString()));}catch(e){setError(e instanceof Error?e.message:'Could not prepare statement.');}
    finally{setBusy(false);}
  };
  return <main className="local-results-workspace">
    <header className="local-results-header"><div><small>OFFLINE ACADEMIC RECORDS</small><h2>Academic Results Management</h2><p>Official score policy: C/A 30 + Semester Examination 70 = Total 100.</p></div><button type="button" onClick={()=>void refresh()} disabled={busy}><RefreshCw size={16}/> Refresh</button></header>
    <section className="local-results-card">
      <h3>Enter student result</h3>
      <div className="local-results-grid">
        <label>Student<select value={regNo} onChange={e=>{setRegNo(e.target.value);setCourseId('');setSubjectId('');setStatement(null);}}><option value="">Select student</option>{students.map(s=><option key={s.id} value={s.regNo}>{s.regNo} — {s.name}</option>)}</select></label>
        <label>Course<select value={courseId} onChange={e=>{setCourseId(e.target.value);setSubjectId('');}}><option value="">Select course</option>{availableCourses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>Subject<select value={subjectId} onChange={e=>setSubjectId(e.target.value)}><option value="">Select subject</option>{availableSubjects.map(s=><option key={s.id} value={s.id}>{s.code||''} {s.name}</option>)}</select></label>
        <label>Level<select value={level} onChange={e=>setLevel(e.target.value)}>{['100L','200L','300L','400L','500L'].map(x=><option key={x}>{x}</option>)}</select></label>
        <label>Semester<select value={semester} onChange={e=>setSemester(e.target.value)}>{['First','Second'].map(x=><option key={x}>{x}</option>)}</select></label>
        <label>Academic session<input value={session} onChange={e=>setSession(e.target.value)} placeholder="2025/2026"/></label>
        <label>C/A score (0–30)<input type="number" min="0" max="30" step="0.5" value={ca} onChange={e=>setCa(e.target.value)}/></label>
        <label>Semester Exam (0–70)<input type="number" min="0" max="70" step="0.5" value={exam} onChange={e=>setExam(e.target.value)}/></label>
      </div>
      <div className="local-results-preview"><b>Live total: {ca!==''&&exam!==''&&Number.isFinite(Number(ca))&&Number.isFinite(Number(exam))?Number(ca)+Number(exam):'—'} / 100</b><span>Grade is calculated and validated by the local server.</span></div>
      <button type="button" onClick={()=>void save()} disabled={busy}><Save size={16}/> Save result</button>
    </section>
    <section className="local-results-card">
      <div className="local-results-title"><h3>Result register ({visibleResults.length})</h3><div><button type="button" onClick={()=>void openStatement()} disabled={busy||!regNo}><Printer size={16}/> Student statement</button></div></div>
      <div className="local-results-table-wrap"><table><thead><tr><th>Student / Reg. No.</th><th>Subject</th><th>Level / Semester</th><th>C/A</th><th>Exam</th><th>Total</th><th>Grade</th><th>Status</th><th>Action</th></tr></thead><tbody>
      {visibleResults.map(r=><tr key={r.id}><td>{r.studentName}<small>{r.regNo}</small></td><td>{r.subjectTitle}<small>{r.subjectCode}</small></td><td>{r.level}<small>{r.semester} · {r.session}</small></td><td>{r.ca}/30</td><td>{r.exam}/70</td><td>{r.total}/100</td><td>{r.grade}</td><td>{r.status}</td><td>{r.status==='DRAFT'||r.status==='REJECTED'?<button type="button" disabled={busy} onClick={()=>void act(r.id,'submit')}><Send size={14}/> Submit</button>:r.status==='PENDING_APPROVAL'?<><button type="button" disabled={busy} onClick={()=>void act(r.id,'approve')}><CheckCircle2 size={14}/> Approve</button><button type="button" disabled={busy} onClick={()=>void act(r.id,'reject')}>Reject</button></>:<span>Approved</span>}</td></tr>)}
      {!visibleResults.length&&<tr><td colSpan={9}>No academic results recorded.</td></tr>}
      </tbody></table></div>
    </section>
    {statement&&<section className="local-results-card local-statement" id="local-statement">
      <div className="local-results-title"><div><small>HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE & TECHNOLOGY, KANO</small><h2>STATEMENT OF RESULTS</h2><p>{statement.results[0]?.studentName||selectedStudent?.name} · {regNo}</p></div><button type="button" onClick={()=>window.print()}><Printer size={16}/> Print statement</button></div>
      <div className="local-results-table-wrap"><table><thead><tr><th>Course / Subject</th><th>Session</th><th>Level</th><th>Semester</th><th>C/A / 30</th><th>Exam / 70</th><th>Total / 100</th><th>Grade</th><th>Remark</th></tr></thead><tbody>{statement.results.filter(r=>r.status==='APPROVED').map(r=><tr key={r.id}><td>{r.subjectTitle}<small>{r.subjectCode}</small></td><td>{r.session}</td><td>{r.level}</td><td>{r.semester}</td><td>{r.ca}</td><td>{r.exam}</td><td>{r.total}</td><td>{r.grade}</td><td>{r.remark}</td></tr>)}</tbody></table></div>
      <p><b>Semester GPA (5-point):</b> {statement.summary.gpa.toFixed(2)} · <b>Semester credit units:</b> {statement.summary.totalCreditUnits} · <b>Approved subjects:</b> {statement.summary.approvedCourses}</p><p><b>CGPA (5-point):</b> {statement.summary.cgpa.toFixed(2)} · <b>Cumulative credit units:</b> {statement.summary.cumulativeCreditUnits} · <b>Cumulative approved subjects:</b> {statement.summary.cumulativeApprovedCourses}</p>
      <small>Only approved results appear on this statement.</small>
    </section>}
    {error&&<p role="alert" className="local-results-error">{error}</p>}{notice&&<p role="status" className="local-results-notice">{notice}</p>}
    <style>{`.local-results-workspace{display:grid;gap:16px;color:#172b22}.local-results-header,.local-results-title{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap}.local-results-header small,.local-results-title small{color:#0f5132;font-weight:700;letter-spacing:.08em}.local-results-header h2{margin:5px 0}.local-results-header p{margin:0;color:#64748b}.local-results-card{background:#fff;border:1px solid #dce6df;border-radius:14px;padding:18px;min-width:0}.local-results-card h3{margin:0 0 14px}.local-results-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}.local-results-grid label{display:grid;gap:6px;font-size:13px;font-weight:600}.local-results-grid input,.local-results-grid select{width:100%;min-width:0;padding:10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#172b22}.local-results-card button,.local-results-header button{display:inline-flex;align-items:center;gap:6px;border:1px solid #0f5132;border-radius:8px;padding:9px 12px;background:#0f5132;color:#fff;cursor:pointer;margin:4px}.local-results-card button:disabled{opacity:.5}.local-results-preview{display:flex;gap:18px;flex-wrap:wrap;margin:14px 0;color:#475569}.local-results-table-wrap{overflow:auto}.local-results-table-wrap table{width:100%;border-collapse:collapse;font-size:13px}.local-results-table-wrap th,.local-results-table-wrap td{padding:10px;border-bottom:1px solid #e2e8f0;text-align:left;white-space:nowrap}.local-results-table-wrap small{display:block;color:#64748b}.local-results-error{color:#b91c1c}.local-results-notice{color:#166534}.local-statement{break-inside:avoid}.local-statement h2{margin:5px 0}.local-statement p{margin:6px 0}@media print{body *{visibility:hidden!important}.local-statement,.local-statement *{visibility:visible!important}.local-statement{position:absolute;left:0;top:0;width:100%;border:0;padding:0}.local-statement button{display:none!important}.local-results-table-wrap{overflow:visible}.local-results-table-wrap table{font-size:10px}.local-results-table-wrap th,.local-results-table-wrap td{padding:5px}}`}</style>
  </main>;
}
