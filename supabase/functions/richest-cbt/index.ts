import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import JSZip from "npm:jszip@3.10.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cbt-access, x-sample-name, x-timetable-department, x-timetable-course, x-timetable-levels, x-timetable-session, x-timetable-name",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
};
const out = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const body = async (req: Request) => await req.json().catch(() => ({}));
const cleanReg = (v: unknown) => String(v || "").trim().toUpperCase().slice(0, 80);
const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const publicCandidate = (x: any) => ({
  regNo: x.reg_no, name: x.full_name, department: x.department, courseOfStudy: x.course_of_study,
  level: x.level, session: x.session, academicYear: x.academic_year, photo: String(x.photo_url||'').startsWith('http')?x.photo_url:'',
});
async function passwordDigest(password: string, saltHex: string) {
 const salt=Uint8Array.from(saltHex.match(/.{2}/g)||[],x=>parseInt(x,16));
 const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
 const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt,iterations:210000},material,256);
 return Array.from(new Uint8Array(bits)).map(x=>x.toString(16).padStart(2,"0")).join("");
}
async function makeStudentPassword(password:string) {
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const saltHex=Array.from(salt).map(x=>x.toString(16).padStart(2,"0")).join("");
 return {salt:saltHex,hash:await passwordDigest(password,saltHex)};
}
async function verifyStudentPassword(candidate:any,password:string) {
 return Boolean(candidate.password_hash&&candidate.password_salt&&(await passwordDigest(password,candidate.password_salt))===candidate.password_hash);
}
function studentPhotoPath(value: unknown): string | null {
 const raw=String(value||'').trim();
 if(!raw)return null;
 let objectPath=raw;
 if(raw.startsWith('http://')||raw.startsWith('https://')){
  try{
   const url=new URL(raw);
   if(url.origin!==new URL(SUPABASE_URL).origin)return null;
   const markers=['/storage/v1/object/public/cbt-student-photos/','/storage/v1/object/sign/cbt-student-photos/'];
   const marker=markers.find(item=>url.pathname.includes(item));
   if(!marker)return null;
   objectPath=decodeURIComponent(url.pathname.slice(url.pathname.indexOf(marker)+marker.length));
  }catch{return null;}
 }
 if(!objectPath||objectPath.startsWith('/')||objectPath.split('/').some(part=>!part||part==='.'||part==='..'))return null;
 return objectPath;
}
async function signedStudentPhoto(value:unknown):Promise<string> {
 const objectPath=studentPhotoPath(value);
 if(!objectPath)return '';
 const {data,error}=await db.storage.from('cbt-student-photos').createSignedUrl(objectPath,300);
 return error?'':data?.signedUrl||'';
}


async function enforceStudentPortalIpLimit(req: Request) {
  const forwarded = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || (req.headers.get("x-forwarded-for") || "").split(",").pop();
  const ip = String(forwarded || "unknown").trim().slice(0, 128);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  const ipHash = Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, "0")).join("");
  const { data, error } = await db.rpc("record_student_portal_ip_attempt", { p_ip_hash: ipHash });
  if (error || !data || typeof data.allowed !== "boolean") return { unavailable: true, blocked: false };
  return { unavailable: false, blocked: !data.allowed, retryAfterSeconds: Number(data.retry_after_seconds) || 900 };
}

async function recordStudentPinFailure(studentId: string) {
  const { data, error } = await db.rpc("record_student_portal_pin_failure", { p_student_id: studentId });
  if (error || !data) return null;
  return { attempts: Number(data.attempts) || 0, lockedUntil: data.locked_until || null, locked: Boolean(data.locked) };
}

async function resetStudentPinFailures(studentId: string) {
  const { error } = await db.rpc("reset_student_portal_pin_failures", { p_student_id: studentId });
  return !error;
}

async function recalculateAcademicAggregate(assessment: any, student: any, actorId: string) {
  const [{ data: assessments }, { data: scores }, { data: current }, { data: gradeSetting }] = await Promise.all([
    db.from("cbt_assessments").select("id,subject_id,title,assessment_type,result_component,max_marks").eq("course_id", assessment.course_id).eq("level", assessment.level).eq("academic_session", assessment.academic_session).eq("semester", assessment.semester).not("subject_id","is",null),
    db.from("cbt_assessment_scores").select("assessment_id,score").eq("student_id", student.id),
    db.from("cbt_academic_results").select("id,status,is_locked").eq("student_id", student.id).eq("course_id", assessment.course_id).eq("level", assessment.level).eq("academic_session", assessment.academic_session).eq("semester", assessment.semester).maybeSingle(),
    db.from("cbt_settings").select("value").eq("key","grade_bands").maybeSingle(),
  ]);
  if (current?.is_locked || (current && current.status !== "Draft")) return { error: "This result has been submitted, approved, published or locked. An authorised administrator must reopen it before editing." };
  const relevant = assessments || [];
  const scoreMap = new Map((scores || []).map((x: any) => [x.assessment_id, Number(x.score)]));
  const componentOf = (x:any) => {
    if(x.result_component)return x.result_component;
    const title=String(x.title||"").toLowerCase().replace(/[\s_-]/g,"");
    if(title.includes("ca1")||title.includes("firstca"))return "CA1";
    if(title.includes("ca2")||title.includes("secondca"))return "CA2";
    if(title.includes("classwork")||x.assessment_type==="Classwork")return "CLASSWORK";
    if(title.includes("exam")||x.assessment_type==="Semester Exam")return "EXAM";
    return null;
  };
  const gradeBands=Array.isArray(gradeSetting?.value)?[...gradeSetting.value].sort((a:any,b:any)=>Number(b.minimum)-Number(a.minimum)):[];
  const groupRows = (rows:any[], component:string, fallback:number, legacyType?:string) => {
    const matches=rows.filter((x:any)=>componentOf(x)===component||(component==="LEGACY_CA"&&!componentOf(x)&&x.assessment_type==="Test (CA)")||(!componentOf(x)&&legacyType&&x.assessment_type===legacyType));
    return {score:matches.reduce((n:number,x:any)=>n+(scoreMap.get(x.id)||0),0),max:matches.reduce((n:number,x:any)=>n+Number(x.max_marks),0)||fallback,count:matches.length};
  };
  const calculate=(rows:any[])=>{
    // Official RICHEST format: C/A is one 30-mark budget shared by Test, Assignment and Classwork; semester examination is 70 marks.
    const cw=groupRows(rows,"CLASSWORK",0,"Classwork");
    const ca1=groupRows(rows,"CA1",0),ca2=groupRows(rows,"CA2",0);
    const caRows=rows.filter((x:any)=>["Test (CA)","Assignment","Classwork"].includes(x.assessment_type)||["CA1","CA2"].includes(componentOf(x)));
    const caScore=caRows.reduce((n:number,x:any)=>n+(scoreMap.get(x.id)||0),0);
    const caMax=30;
    const ex=groupRows(rows,"EXAM",70,"Semester Exam");
    const totalScore=Number((caScore+ex.score).toFixed(2));
    const band=gradeBands.find((x:any)=>totalScore>=Number(x.minimum));
    return {cw,ca1,ca2,caScore,caMax,ex,totalScore,grade:band?.grade||null,gradePoint:Number(band?.gradePoint??band?.grade_point??0),remarks:String(band?.remark||band?.remarks||"")};
  };
  const subjectIds=[...new Set(relevant.filter((x:any)=>scoreMap.has(x.id)).map((x:any)=>x.subject_id).filter(Boolean))];
  let subjectRows:any[]=[];
  if(subjectIds.length){
    const [{data:subjects,error:subjectError},{data:existingSubjectResults,error:existingSubjectError}]=await Promise.all([
      db.from("cbt_subjects").select("id,credit_units").in("id",subjectIds),
      db.from("cbt_subject_results").select("id,subject_id,status,is_locked").eq("student_id",student.id).eq("academic_session",assessment.academic_session).eq("semester",assessment.semester).in("subject_id",subjectIds),
    ]);
    if(subjectError||existingSubjectError)return {error:"Could not validate subject result records."};
    if((existingSubjectResults||[]).some((x:any)=>x.is_locked||(x.status!=="Draft")))return {error:"A subject result is already submitted, approved, published or locked. An authorised administrator must reopen it before editing."};
    subjectRows=subjects||[];
  }
  const overall=calculate(relevant);
  const { data: result, error } = await db.from("cbt_academic_results").upsert({
    student_id: student.id, course_id: assessment.course_id, level: assessment.level,
    academic_session: assessment.academic_session, semester: assessment.semester,
    classwork_score: 0, classwork_max: 10,
    total_score: overall.totalScore,
    ca1_score: overall.ca1.score, ca1_max: overall.ca1.max, ca2_score: overall.ca2.score, ca2_max: overall.ca2.max,
    ca_score: overall.caScore, ca_max: overall.caMax, exam_score: overall.ex.score, exam_max: overall.ex.max,
    grade: overall.grade, status: "Draft", updated_by: actorId, updated_at: new Date().toISOString(),
  }, { onConflict: "student_id,course_id,level,academic_session,semester" }).select("*").single();
  if(error)return {error:"Score saved, but the academic result could not be recalculated."};

  for(const subjectId of subjectIds){
    const subjectCalc=calculate(relevant.filter((x:any)=>x.subject_id===subjectId));
    const subjectMeta=subjectRows.find((x:any)=>x.id===subjectId);
    const {error:subjectUpsertError}=await db.from("cbt_subject_results").upsert({
      student_id:student.id,subject_id:subjectId,course_id:assessment.course_id,level:assessment.level,
      academic_session:assessment.academic_session,semester:assessment.semester,
      classwork_score:0,classwork_max:10,
      ca1_score:subjectCalc.ca1.score,ca1_max:subjectCalc.ca1.max,ca2_score:subjectCalc.ca2.score,ca2_max:subjectCalc.ca2.max,
      ca_score:subjectCalc.caScore,ca_max:subjectCalc.caMax,exam_score:subjectCalc.ex.score,exam_max:subjectCalc.ex.max,
      total_score:subjectCalc.totalScore,grade:subjectCalc.grade,grade_point:subjectCalc.gradePoint,
      credit_units:Number(subjectMeta?.credit_units||1),remarks:subjectCalc.remarks||null,status:"Draft",updated_by:actorId,updated_at:new Date().toISOString(),
    },{onConflict:"student_id,subject_id,academic_session,semester"});
    if(subjectUpsertError)return {error:"Overall result saved, but a subject result could not be recalculated."};
  }
  return {result,subjectResultsCreated:subjectIds.length};
}


async function validateStudentSubjectScores(record:any) {
  const {data:assessments,error}=await db.from("cbt_assessments").select("id,assessment_type,result_component,subject_id")
    .eq("course_id",record.course_id).eq("level",record.level).eq("academic_session",record.academic_session).eq("semester",record.semester).not("subject_id","is",null);
  if(error)return {error:"Could not verify subject assessment completeness."};
  const required=(assessments||[]).filter((a:any)=>a.result_component||["Classwork","Assignment","Test (CA)","Semester Exam"].includes(a.assessment_type));
  if(!required.length)return {missing:0};
  const {data:scores,error:scoreError}=await db.from("cbt_assessment_scores").select("assessment_id").eq("student_id",record.student_id).in("assessment_id",required.map((a:any)=>a.id));
  if(scoreError)return {error:"Could not verify student subject scores."};
  const completed=new Set((scores||[]).map((x:any)=>x.assessment_id));
  const missing=required.filter((a:any)=>!completed.has(a.id));
  return {missing:missing.length,subjects:[...new Set(missing.map((a:any)=>a.subject_id))]};
}

async function recalculateClassPositions(scope: any) {
  const {data: rows, error} = await db.from("cbt_academic_results")
    .select("id,total_score")
    .eq("course_id",scope.course_id)
    .eq("level",scope.level)
    .eq("academic_session",scope.academic_session)
    .eq("semester",scope.semester)
    .eq("status","Published")
    .order("total_score",{ascending:false});
  if(error) return {error:"Could not calculate class positions."};
  let previous:number|null=null, rank=0;
  const updates=(rows||[]).map((row:any,index:number)=>{
    const score=Number(row.total_score||0);
    if(previous===null||score<previous)rank=index+1;
    previous=score;
    return db.from("cbt_academic_results").update({class_position:rank}).eq("id",row.id);
  });
  const results=await Promise.all(updates);
  if(results.some((x:any)=>x.error))return {error:"Could not save all class positions."};
  return {count:updates.length};
}


async function recalculateSubjectPositions(scope: any) {
  const {data: rows,error}=await db.from("cbt_subject_results").select("id,total_score")
    .eq("subject_id",scope.subject_id).eq("course_id",scope.course_id).eq("level",scope.level)
    .eq("academic_session",scope.academic_session).eq("semester",scope.semester).eq("status","Published")
    .order("total_score",{ascending:false});
  if(error)return {error:"Could not calculate subject positions."};
  let previous:number|null=null,rank=0;
  const updates=(rows||[]).map((row:any,index:number)=>{
    const score=Number(row.total_score||0);
    if(previous===null||score<previous)rank=index+1;
    previous=score;
    return db.from("cbt_subject_results").update({subject_position:rank}).eq("id",row.id);
  });
  const results=await Promise.all(updates);
  if(results.some((x:any)=>x.error))return {error:"Could not save all subject positions."};
  return {count:updates.length};
}

async function ensureCbtAttemptResult(attempt: any): Promise<{ result: any | null; error: any | null }> {
  if (!attempt || attempt.status !== "submitted" || !attempt.submitted_at) {
    return { result: null, error: new Error("Attempt has not been submitted.") };
  }
  const { data, error } = await db.from("cbt_results").upsert({
    attempt_id: attempt.id,
    candidate_id: attempt.candidate_id,
    exam_id: attempt.exam_id,
    reg_no: attempt.reg_no,
    score: Number(attempt.score) || 0,
    total: Number(attempt.total) || 0,
    percentage: Number(attempt.percentage) || 0,
    source: "online",
    submitted_at: attempt.submitted_at,
  }, { onConflict: "attempt_id" }).select("*").single();
  return { result: data || null, error: error || null };
}
async function syncOnlineCbtResult(result: any): Promise<boolean> {
  try {
    const [{ data: assessment }, { data: student }] = await Promise.all([
      db.from("cbt_assessments").select("*").eq("id", result.exam_id).maybeSingle(),
      db.from("cbt_candidates").select("id,reg_no,course_of_study,level,session").eq("id", result.candidate_id).maybeSingle(),
    ]);
    if (!assessment || assessment.cbt_package_status !== "generated" || !student) return false;
    if (assessment.level !== student.level || assessment.academic_session !== student.session) return false;
    const { data: course } = await db.from("cbt_courses").select("id,name").eq("id", assessment.course_id).maybeSingle();
    if (!course || course.name !== student.course_of_study) return false;
    const rawTotal = Number(result.total), rawScore = Number(result.score);
    if (!Number.isFinite(rawTotal) || rawTotal <= 0 || !Number.isFinite(rawScore) || rawScore < 0 || rawScore > rawTotal) return false;
    const scaledScore = Math.round((rawScore / rawTotal) * Number(assessment.max_marks) * 100) / 100;
    const { error: scoreError } = await db.from("cbt_assessment_scores").upsert({
      assessment_id: assessment.id, student_id: student.id, score: scaledScore,
      remarks: "Automatically synced from the Windows CBT application", entered_by: null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "assessment_id,student_id" });
    if (scoreError) return false;
    const [{ data: related }, { data: scores }] = await Promise.all([
      db.from("cbt_assessments").select("id,subject_id,assessment_type,result_component,max_marks").eq("course_id", assessment.course_id).eq("level", assessment.level).eq("academic_session", assessment.academic_session).eq("semester", assessment.semester).not("subject_id","is",null),
      db.from("cbt_assessment_scores").select("assessment_id,score").eq("student_id", student.id),
    ]);
    const relevant = (related || []).filter((x: any) => x.subject_id && ["Classwork", "Assignment", "Test (CA)", "Semester Exam"].includes(x.assessment_type));
    const scoreMap = new Map((scores || []).map((x: any) => [x.assessment_id, Number(x.score)]));
    const caRows = relevant.filter((x: any) => ["Classwork", "Assignment", "Test (CA)"].includes(x.assessment_type) || ["CA1","CA2"].includes(String(x.result_component||"").toUpperCase()));
    const ca = { score: caRows.reduce((n: number, x: any) => n + (scoreMap.get(x.id) || 0), 0), max: 30 };
    const ex = { score: relevant.filter((x:any) => x.assessment_type === "Semester Exam").reduce((n:number,x:any) => n + (scoreMap.get(x.id)||0),0), max: 70 };
    const cw = { score: 0, max: 10 };
    const { error: aggregateError } = await db.from("cbt_academic_results").upsert({
      student_id: student.id, course_id: assessment.course_id, level: assessment.level,
      academic_session: assessment.academic_session, semester: assessment.semester,
      classwork_score: cw.score, classwork_max: cw.max, ca_score: ca.score, ca_max: ca.max,
      exam_score: ex.score, exam_max: ex.max, status: "Draft", updated_by: null,
    }, { onConflict: "student_id,course_id,level,academic_session,semester" });
    return !aggregateError;
  } catch {
    return false;
  }
}
async function identify(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  return error || !data.user ? null : data.user;
}
async function admin(req: Request) {
  const user = await identify(req);
  if (!user) return null;
  const { data } = await db.from("cbt_admin_profiles").select("*").eq("user_id", user.id).eq("status", "active").maybeSingle();
  return data ? { ...user, cbtProfile: data } : null;
}
const ROLE_PERMISSIONS: Record<string, string[]> = {
  admin: ["students", "courses", "assessments", "results", "admissions", "cbt"],
  exam_officer: ["students", "assessments", "results", "cbt"],
  cbt_coordinator: ["students", "assessments", "results", "cbt"],
  admissions_officer: ["students", "admissions", "finance_view"],
  lecturer: ["students", "assessments", "results"],
  department_admin: ["students", "courses", "assessments", "results", "admissions"],
  finance_officer: ["students", "finance"],
  provost: ["students","courses","assessments","results","admissions"],
};
const can = (user: any, permission: string) => {
  if (user?.cbtProfile?.role === "super_admin") return true;
  const permissions = user?.cbtProfile?.permissions || {};
  if (typeof permissions[permission] === "boolean") return permissions[permission];
  return (ROLE_PERMISSIONS[user?.cbtProfile?.role] || []).includes(permission);
};
const forbidden = (user: any, permission: string) => !can(user, permission);
const canManageFinance = (user:any) => Boolean(user?.cbtProfile?.role === "super_admin" || user?.cbtProfile?.role === "finance_officer" || user?.cbtProfile?.permissions?.finance === true);
const canViewFinance = (user:any) => canManageFinance(user) || Boolean(user?.cbtProfile?.role === "admissions_officer" && can(user,"admissions"));
async function inCourseScope(user: any, courseText: string) {
  const p = user.cbtProfile || {};
  if (p.role === "super_admin") return true;
  const value = String(courseText || "").trim().toLowerCase();
  const { data: assignments } = await db.from("cbt_exam_officer_assignments").select("course_id").eq("user_id", user.id);
  const assignedIds = [...new Set((assignments || []).map((x: any) => x.course_id))];
  if(p.role==="exam_officer"&&!assignedIds.length)return false;
  let query = db.from("cbt_courses").select("id,name,code,department");
  if (assignedIds.length) query = query.in("id", assignedIds);
  else if (p.assigned_course_id) query = query.eq("id", p.assigned_course_id);
  else if (p.assigned_department) query = query.eq("department", p.assigned_department);
  const { data } = await query;
  return (data || []).some((c: any) =>
    (!p.assigned_department || c.department === p.assigned_department || assignedIds.includes(c.id)) &&
    [c.name,c.code].some((x: string) => String(x).trim().toLowerCase() === value)
  );
}
async function inCourseLevelScope(user: any, courseId: string, level: string) {
  const p=user.cbtProfile||{};
  if(p.role==="super_admin")return true;
  const levels=Array.isArray(p.assigned_levels)?p.assigned_levels:["100L","200L","300L"];
  if(levels.length&&!levels.includes(level))return false;
  const {data:assignments}=await db.from("cbt_exam_officer_assignments").select("course_id,level").eq("user_id",user.id);
  if(p.role==="exam_officer"&&!assignments?.length)return false;
  if(assignments?.length)return assignments.some((x:any)=>x.course_id===courseId&&x.level===level);
  if(p.assigned_course_id&&p.assigned_course_id!==courseId)return false;
  if(p.assigned_department){
    const {data:course}=await db.from("cbt_courses").select("department").eq("id",courseId).maybeSingle();
    if(course?.department!==p.assigned_department)return false;
  }
  return true;
}
async function inStudentScope(user: any, student: any) {
  const p = user.cbtProfile || {};
  if (p.role === "super_admin") return true;
  const levels = Array.isArray(p.assigned_levels) ? p.assigned_levels : ["100L","200L","300L"];
  if (levels.length && !levels.includes(student.level)) return false;
  let studentCourse: any = null;
  const { data: byName } = await db.from("cbt_courses").select("id,name,code,department").eq("name",student.course_of_study).maybeSingle();
  if (byName) studentCourse = byName;
  else {
    const { data: byCode } = await db.from("cbt_courses").select("id,name,code,department").eq("code",String(student.course_of_study||"").toUpperCase()).maybeSingle();
    studentCourse = byCode;
  }
  const { data: assignments } = await db.from("cbt_exam_officer_assignments").select("course_id,level").eq("user_id",user.id);
  if(p.role==="exam_officer"&&!assignments?.length)return false;
  if (assignments?.length) return assignments.some((x: any) => x.course_id === studentCourse?.id && x.level === student.level);
  if (p.assigned_department && student.department !== p.assigned_department && studentCourse?.department !== p.assigned_department) return false;
  if (p.assigned_course_id) return p.assigned_course_id === studentCourse?.id;
  return true;
}
async function hashAccessToken(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function newAccessToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function studentExam(exam: any) {
  return {
    id: exam.id, title: exam.title, course: exam.course, kind: exam.kind,
    duration: exam.duration_minutes, passMark:Number(exam.pass_mark)||50, questionCount: Array.isArray(exam.questions) ? exam.questions.length : 0,
    malpracticeGuards:Array.isArray(exam.malpractice_guards)?exam.malpractice_guards:['tab_hidden','window_blur','fullscreen_exit','copy_attempt','paste_attempt','context_menu','developer_tools_shortcut'],
    malpracticeNotifications:exam.malpractice_notifications!==false,
    autoSubmission:exam.auto_submission!==false,
    autoLogout:exam.auto_logout!==false,
  };
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const parts = new URL(req.url).pathname.split("/").filter(Boolean);
  const route = parts.slice(parts.indexOf("richest-cbt") + 1).join("/");
  if (req.method === "GET" && route === "public/staff-invite") {
    const token=String(new URL(req.url).searchParams.get("token")||"").trim();
    if(token.length<32||token.length>160)return out({valid:false},400);
    const {data:invite}=await db.from("cbt_staff_invites").select("role,assigned_department,expires_at,used_at,revoked_at").eq("token_hash",await hashAccessToken(token)).maybeSingle();
    const valid=Boolean(invite&&!invite.used_at&&!invite.revoked_at&&new Date(invite.expires_at).getTime()>Date.now());
    return out({valid,role:valid?invite.role:null,department:valid?invite.assigned_department:null,expiresAt:valid?invite.expires_at:null});
  }
  if (req.method === "POST" && route === "public/staff-register") {
    const b=await body(req),token=String(b.token||"").trim(),email=String(b.email||"").trim().toLowerCase(),password=String(b.password||""),displayName=String(b.displayName||"").trim(),phone=String(b.phone||"").trim(),staffId=String(b.staffId||"").trim().toUpperCase();
    if(token.length<32||token.length>160||!/^\S+@\S+\.\S+$/.test(email)||password.length<12||displayName.length<3||displayName.length>160)return out({error:"Enter your full name, valid email and a password of at least 12 characters."},400);
    const {data:invite}=await db.from("cbt_staff_invites").select("*").eq("token_hash",await hashAccessToken(token)).maybeSingle();
    if(!invite||invite.used_at||invite.revoked_at||new Date(invite.expires_at).getTime()<=Date.now())return out({error:"This staff registration link is invalid, expired, or already used."},410);
    const roles=["cbt_coordinator","admissions_officer","finance_officer","lecturer","department_admin","provost"];
    if(!roles.includes(invite.role))return out({error:"This registration role is not allowed."},400);
    const {data:created,error:createError}=await db.auth.admin.createUser({email,password,email_confirm:true});
    if(createError||!created.user)return out({error:createError?.message||"Could not create the staff login."},400);
    const roleCode:Record<string,string>={cbt_coordinator:"CBC",admissions_officer:"ADM",lecturer:"LEC",department_admin:"DPA",provost:"PRV"};
    const generatedStaffId=staffId||("RICHEST/"+(roleCode[invite.role]||"STF")+"/"+new Date().getFullYear()+"/"+created.user.id.replace(/-/g,"").slice(0,8).toUpperCase());
    let photoPath:string|null=null;
    try{
      const mime=String(b.photoMime||""),encoded=String(b.photoBase64||"");
      if(!encoded)throw new Error("A profile photo is required. Choose a photo from your Gallery.");
      if(encoded){
        if(!["image/jpeg","image/png","image/webp"].includes(mime)||encoded.length>5_500_000)throw new Error("Choose a JPG, PNG or WebP photo up to 4 MB.");
        const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
        const ext=mime==="image/png"?"png":mime==="image/webp"?"webp":"jpg";
        photoPath=created.user.id+"/profile."+ext;
        const {error:uploadError}=await db.storage.from("officer-avatars").upload(photoPath,bytes,{contentType:mime,upsert:true});
        if(uploadError)throw new Error("Profile photo could not be saved. Please try again.");
      }
      const permissions=Object.fromEntries(["students","courses","assessments","results","admissions","admins","settings","cbt"].map(k=>[k,(ROLE_PERMISSIONS[invite.role]||[]).includes(k)]));
      const {error:profileError}=await db.from("cbt_admin_profiles").insert({
        user_id:created.user.id,role:invite.role,status:"pending",display_name:displayName,
        assigned_department:invite.assigned_department||"",assigned_course_id:invite.assigned_course_id,
        assigned_levels:invite.assigned_levels||["100L","200L","300L"],permissions,
        staff_id:generatedStaffId,phone:phone.slice(0,40),photo_path:photoPath
      });
      if(profileError)throw new Error(profileError.code==="23505"?"This staff ID or email is already registered.":"Staff registration could not be saved.");
      const {data:claimedInvite,error:usedError}=await db.from("cbt_staff_invites").update({used_at:new Date().toISOString()}).eq("id",invite.id).is("used_at",null).select("id").maybeSingle();
      if(usedError||!claimedInvite)throw new Error("This registration link has already been used. Contact the Super Admin for a new link.");
      await db.from("cbt_audit_logs").insert({actor_id:created.user.id,action:"staff_self_registration_submitted",entity_type:"staff_profile",metadata:{role:invite.role,staffId:generatedStaffId}});
      return out({ok:true,status:"pending",staffId:generatedStaffId,message:"Your staff registration has been submitted. Your generated Staff ID is "+generatedStaffId+". You can log in after the Super Admin approves your account."},201);
    }catch(error){
      // Roll back every resource created during an incomplete registration.
      await db.from("cbt_admin_profiles").delete().eq("user_id",created.user.id);
      if(photoPath)await db.storage.from("officer-avatars").remove([photoPath]);
      await db.auth.admin.deleteUser(created.user.id);
      return out({error:error instanceof Error?error.message:"Staff registration failed."},400);
    }
  }
  if (req.method === "GET" && route === "public/courses") {
    const [courseRes,activeSessionRes]=await Promise.all([
      db.from("cbt_courses").select("id,code,name,levels,faculty_name,department_code,official_programme_code,qualification,duration_years").eq("is_active",true).order("name"),
      db.from("academic_sessions").select("code").eq("status","ACTIVE").eq("is_current",true).maybeSingle(),
    ]);
    if(courseRes.error||activeSessionRes.error)return out({error:"Could not load available courses and academic session."},500);
    return out({courses:courseRes.data||[],activeAcademicSession:activeSessionRes.data?.code||null});
  }
  if (req.method === "POST" && route === "public/exam-officer-login") {
    const b=await body(req),identifier=String(b.identifier||"").trim(),password=String(b.password||"");
    if(!identifier||identifier.includes("@")||password.length<1)return out({error:"Enter your Staff/Officer ID and password."},400);
    const {data:profile}=await db.from("cbt_admin_profiles").select("user_id,role,status").eq("staff_id",identifier.toUpperCase()).maybeSingle();
    if(!profile||profile.role!=="exam_officer"||profile.status!=="active")return out({error:"Officer account was not found, is pending approval, or is suspended."},403);
    const {data:authData,error:userError}=await db.auth.admin.getUserById(profile.user_id);
    const email=authData?.user?.email||"";
    if(userError||!email)return out({error:"Officer authentication record is unavailable."},401);
    const anonKey=Deno.env.get("SUPABASE_ANON_KEY")||Deno.env.get("SUPABASE_PUBLISHABLE_KEY")||"";
    if(!anonKey)return out({error:"Secure Officer ID sign-in is not configured. Use your official email address."},503);
    const authClient=createClient(SUPABASE_URL,anonKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const {data:session,error:signInError}=await authClient.auth.signInWithPassword({email,password});
    if(signInError||!session.session)return out({error:"Officer ID or password is incorrect."},401);
    return out({access_token:session.session.access_token,refresh_token:session.session.refresh_token,expires_in:session.session.expires_in,token_type:session.session.token_type,user:session.user});
  }
  if (req.method === "GET" && route === "public/exam-officer-preview") {
    const identifier=String(new URL(req.url).searchParams.get("identifier")||"").trim();
    if(!identifier || identifier.length>160)return out({matched:false});
    let targetUserId="";
    if(identifier.includes("@")){
      const {data:listed,error}=await db.auth.admin.listUsers({page:1,perPage:1000});
      if(!error){const found=(listed.users||[]).find((x:any)=>String(x.email||"").toLowerCase()===identifier.toLowerCase());targetUserId=found?.id||"";}
    }else{
      const {data:profile}=await db.from("cbt_admin_profiles").select("user_id").eq("staff_id",identifier.toUpperCase()).maybeSingle();
      targetUserId=profile?.user_id||"";
    }
    if(!targetUserId)return out({matched:false});
    const {data:profile}=await db.from("cbt_admin_profiles").select("user_id,role,display_name,staff_id,photo_path,status").eq("user_id",targetUserId).maybeSingle();
    if(!profile||profile.role!=="exam_officer"||profile.status!=="active")return out({matched:false});
    const {data:signed}=profile.photo_path?await db.storage.from("officer-avatars").createSignedUrl(profile.photo_path,300):{data:null};
    return out({matched:true,fullName:profile.display_name,staffId:profile.staff_id,photoUrl:signed?.signedUrl||null,status:profile.status,role:profile.role});
  }
  if (req.method === "GET" && route === "public/subjects") {
    const p=new URL(req.url).searchParams,courseId=p.get("courseId")||"",level=p.get("level")||"",session=p.get("session")||"",semester=p.get("semester")||"First Semester";
    if(!uuid(courseId)||!["100L","200L","300L"].includes(level)||!session.trim())return out({error:"Choose a valid course, level and academic session."},400);
    const {data,error}=await db.from("cbt_subjects").select("id,subject_code,subject_name,credit_units,duration_hours,semester,academic_session,subject_type").eq("course_id",courseId).eq("level",level).in("academic_session",[session,"All Sessions"]).eq("is_active",true).order("subject_code");
    if(error)return out({error:"Could not load subjects."},500);
    // Session-specific curriculum overrides the shared "All Sessions" row when both exist.
    const preferred=new Map<string,any>();
    for(const subject of data||[]){
      const current=preferred.get(subject.subject_code);
      if(!current||subject.academic_session===session)preferred.set(subject.subject_code,subject);
    }
    return out({subjects:[...preferred.values()].map(({academic_session,...subject})=>subject)});
  }
  if(req.method==="POST"&&route==="public/student-account/pin-update"){
    const ipLimit=await enforceStudentPortalIpLimit(req);
    if(ipLimit.unavailable)return out({error:"Student portal sign-in is temporarily unavailable. Try again shortly."},503);
    if(ipLimit.blocked)return out({error:"Too many requests from this network. Try again later."},429);
    const b=await body(req),reg=cleanReg(b.registrationNumber),currentPin=String(b.currentPin||""),newPin=String(b.newPin||"");
    if(!reg||!/^[0-9]{4}$/.test(newPin))return out({error:"Enter your Registration Number and a new 4-digit PIN."},400);
    const {data:student,error}=await db.from("cbt_candidates").select("id,reg_no,password_hash,password_salt,pin_failed_attempts,pin_locked_until,is_active").eq("reg_no",reg).maybeSingle();
    if(error)return out({error:"Could not verify the existing student account."},500);
    if(!student||!student.is_active)return out({accountUpdated:false});
    if(!/^[0-9]{4}$/.test(currentPin))return out({error:"This Registration Number already has an account. Enter the current 4-digit PIN to update its login PIN."},400);
    if(student.pin_locked_until&&new Date(student.pin_locked_until).getTime()>Date.now())return out({error:"Current PIN is incorrect. Existing account was not changed."},401);
    if(!await verifyStudentPassword(student,currentPin)){
      const failure=await recordStudentPinFailure(student.id);
      if(!failure)return out({error:"PIN verification is temporarily unavailable. Try again shortly."},503);
      return out({error:"Current PIN is incorrect. Existing account was not changed."},401);
    }
    if(currentPin===newPin)return out({error:"Choose a new PIN different from your current PIN."},400);
    const secured=await makeStudentPassword(newPin);
    const {data:updated,error:updateError}=await db.from("cbt_candidates").update({password_hash:secured.hash,password_salt:secured.salt,pin_reset_required:false,pin_failed_attempts:0,pin_locked_until:null,updated_at:new Date().toISOString()}).eq("id",student.id).eq("is_active",true).select("id").maybeSingle();
    if(updateError||!updated)return out({error:"Could not update the existing student login PIN. No profile or academic records were changed."},500);
    await db.from("cbt_audit_logs").insert({action:"student_existing_account_pin_updated",entity_type:"student",entity_id:student.id,metadata:{regNo:reg}});
    return out({accountUpdated:true,message:"Existing student account PIN updated successfully. Your student ID, results, subjects and other records were preserved. Sign in using your Registration Number and new PIN."});
  }
  if (req.method === "POST" && route === "public/student-registration") {
    const b=await body(req),reg=cleanReg(b.registrationNumber),firstName=String(b.firstName||"").trim(),lastName=String(b.lastName||"").trim(),session=String(b.session||"").trim(),academicYear=String(b.academicYear||"").trim(),level=String(b.level||"").trim(),courseId=String(b.courseId||""),semester=String(b.semester||"First Semester").trim(),phone=String(b.phoneNumber||"").trim(),email=String(b.email||"").trim().toLowerCase(),pin=String(b.pin||""),photoMime=String(b.photoMime||""),photoBase64=String(b.photoBase64||""),ids=Array.isArray(b.subjectIds)?[...new Set(b.subjectIds.filter(uuid))]:[];
    if(!/^\d{4}$/.test(pin)||!reg||!firstName||firstName.length>80||!lastName||lastName.length>80||!session||session.length>40||!academicYear||academicYear.length>40||!["100L","200L","300L"].includes(level)||!uuid(courseId)||phone.length<7||phone.length>40||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||!["image/jpeg","image/png","image/webp"].includes(photoMime)||!photoBase64||photoBase64.length>4194304||!ids.length)return out({error:"Enter valid student details, a 4-digit PIN, a JPG/PNG/WebP passport photo up to 3 MB, and at least one subject."},400);
    let photoBytes:Uint8Array;
    try{const binary=atob(photoBase64);if(binary.length>3*1024*1024)return out({error:"Passport photo exceeds the 3 MB limit."},413);photoBytes=Uint8Array.from(binary,(c)=>c.charCodeAt(0));}catch{return out({error:"The selected passport photo could not be decoded."},400);}
    const validImage=photoMime==="image/jpeg"?photoBytes[0]===0xff&&photoBytes[1]===0xd8&&photoBytes[2]===0xff:photoMime==="image/png"?[137,80,78,71,13,10,26,10].every((v,i)=>photoBytes[i]===v):String.fromCharCode(...photoBytes.slice(0,4))==="RIFF"&&String.fromCharCode(...photoBytes.slice(8,12))==="WEBP";
    if(!validImage)return out({error:"The photo content does not match its selected image format."},400);
    const {data:official,error:officialError}=await db.from("cbt_candidates").select("id,reg_no,full_name,course_of_study,level,session,academic_year,is_active").eq("reg_no",reg).maybeSingle();
    if(officialError)return out({error:"Could not verify your school registration record."},500);
    if(!official||!official.is_active||official.session!==session||official.academic_year!==academicYear||official.level!==level)return out({error:"Registration number or academic details do not match an active school record. Contact the registry."},404);
    const officialNameParts=String(official.full_name||"").trim().split(/\s+/).filter(Boolean);
    if(firstName.toLocaleLowerCase()!==String(officialNameParts[0]||"").toLocaleLowerCase()||lastName.toLocaleLowerCase()!==String(officialNameParts[officialNameParts.length-1]||"").toLocaleLowerCase())return out({error:"First name or last name does not match the official student register. Check the spelling or contact the registry."},400);
    const {data:course}=await db.from("cbt_courses").select("id,name,levels").eq("id",courseId).maybeSingle();
    if(!course||course.name!==official.course_of_study||(Array.isArray(course.levels)&&course.levels.length&&!course.levels.includes(level)))return out({error:"Selected course does not match your official record."},400);
    const {data:subjects,error:subjectError}=await db.from("cbt_subjects").select("id,academic_session").eq("course_id",courseId).eq("level",level).in("academic_session",[session,"All Sessions"]).eq("is_active",true).in("id",ids);
    if(subjectError||(subjects||[]).length!==ids.length)return out({error:"One or more selected subjects are not available for your course and level."},400);
    // Reject selecting both a shared and a session-specific copy of the same subject.
    const selectedCodes=await db.from("cbt_subjects").select("subject_code").in("id",ids);
    if(selectedCodes.error||new Set((selectedCodes.data||[]).map((x:any)=>x.subject_code)).size!==ids.length)return out({error:"Duplicate curriculum subjects were selected. Refresh the subject list and try again."},400);
    const {data:existing}=await db.from("cbt_student_registrations").select("id,status").eq("reg_no",reg).eq("session",session).eq("academic_year",academicYear).maybeSingle();
    if(existing)return out({error:existing.status==="pending"?"Registration is awaiting approval.":"A registration has already been submitted for this session."},409);
    const securedPin=await makeStudentPassword(pin);
    const photoExt=photoMime==="image/jpeg"?"jpg":photoMime==="image/png"?"png":"webp";
    const photoPath=reg.replace(/[^A-Z0-9_-]/g,"_")+"/"+crypto.randomUUID()+"."+photoExt;
    const {error:uploadError}=await db.storage.from("cbt-student-photos").upload(photoPath,photoBytes,{contentType:photoMime,upsert:false});
    if(uploadError)return out({error:"Passport photo could not be saved privately. Please try again."},400);
    const {error}=await db.from("cbt_student_registrations").insert({reg_no:reg,full_name:official.full_name,course_id:courseId,level,session,academic_year:academicYear,semester,phone_number:phone,email,photo_url:photoPath,selected_subject_ids:ids,pin_hash:securedPin.hash,pin_salt:securedPin.salt,status:"pending"});
    if(error){await db.storage.from("cbt-student-photos").remove([photoPath]);return out({error:"Registration could not be submitted."},400);}
    await db.from("cbt_audit_logs").insert({action:"student_self_registration_submitted",entity_type:"student_registration",metadata:{regNo:reg,courseId,level,session,subjectCount:ids.length}});
    return out({ok:true,status:"pending",message:"Registration submitted. Wait for administrator approval."},201);
  }

  if (req.method === "GET" && route === "public/comments") {
    const { data, error } = await db.from("cbt_public_comments").select("id,display_name,comment_text,created_at").eq("status", "approved").order("created_at", { ascending: false }).limit(50);
    if (error) return out({ error: "Could not load College community comments." }, 500);
    return out({ comments: data || [] });
  }
  if (req.method === "POST" && route === "public/comments") {
    const b = await body(req);
    if (String(b.website || "").trim()) return out({ ok: true, message: "Your comment has been received for review." }, 201);
    const displayName = String(b.name || "").trim().replace(/\s+/g, " ");
    const commentText = String(b.comment || "").trim();
    if (displayName.length < 2 || displayName.length > 60) return out({ error: "Enter a display name between 2 and 60 characters." }, 400);
    if (commentText.length < 10 || commentText.length > 1200) return out({ error: "Comment must be between 10 and 1,200 characters." }, 400);
    const address = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const fingerprintBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(address + "|" + (req.headers.get("user-agent") || "browser")));
    const fingerprint = Array.from(new Uint8Array(fingerprintBytes)).map(x => x.toString(16).padStart(2, "0")).join("");
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count, error: rateError } = await db.from("cbt_public_comments").select("id", { count: "exact", head: true }).eq("client_fingerprint", fingerprint).gte("created_at", since);
    if (rateError) return out({ error: "Comment service is temporarily unavailable." }, 503);
    if ((count || 0) >= 3) return out({ error: "You have reached the comment limit. Please try again later." }, 429);
    const { error } = await db.from("cbt_public_comments").insert({ display_name: displayName, comment_text: commentText, client_fingerprint: fingerprint, status: "pending" });
    if (error) return out({ error: "Your comment could not be submitted. Please try again later." }, 500);
    return out({ ok: true, status: "pending", message: "Thank you. Your comment has been sent for administrator review before publication." }, 201);
  }
  if (req.method === "GET" && route === "public/site-content") {
    const { data, error } = await db.from("cbt_settings").select("value").eq("key", "public_site_content").maybeSingle();
    if (error) return out({ error: "Could not load College website updates." }, 500);
    const value = data?.value && typeof data.value === "object" ? data.value : {};
    const news = Array.isArray(value.news) ? value.news.filter((x:any) => x.status === "published").slice(0, 20) : [];
    const noticeBoard = Array.isArray(value.noticeBoard) ? value.noticeBoard.filter((x:any) => x.status === "published").slice(0, 100) : [];
    const notifications = Array.isArray(value.notifications) ? value.notifications.filter((x:any) => x.status === "published" && x.audience === "all").slice(0, 20) : [];
    return out({ content: { broadcast: value.broadcast || "", news, noticeBoard, notifications, portal: value.portal || {}, maintenance: value.maintenance || { enabled:false } } });
  }
  if (req.method === "GET" && route === "health") return out({ ok: true, service: "RICHEST CBT Cloud API" });
  if (req.method === "GET" && route === "status") {
    const { count, error } = await db.from("cbt_admin_profiles").select("user_id", { count: "exact", head: true });
    if (error) return out({ error: "Could not check administrator status." }, 500);
    return out({ adminConfigured: (count || 0) > 0 });
  }
  if (req.method === "POST" && route === "setup") {
    const b = await body(req);
    const email = String(b.email || "").trim().toLowerCase();
    const password = String(b.password || "");
    if (email !== "wizardmaster979@gmail.com") return out({ error: "Use the authorised RICHEST administrator email." }, 403);
    if (password.length < 12) return out({ error: "Create an administrator password with at least 12 characters." }, 400);
    const { count, error: countError } = await db.from("cbt_admin_profiles").select("user_id", { count: "exact", head: true });
    if (countError) return out({ error: "Could not verify administrator setup." }, 500);
    if ((count || 0) > 0) return out({ error: "Administrator setup has already been completed. Sign in with the existing administrator account." }, 409);
    const { data: listed, error: listError } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (listError) return out({ error: "Could not check the authorised administrator account." }, 500);
    let authUser: any = listed.users.find((u: any) => (u.email || "").toLowerCase() === email) || null;
    if (authUser) {
      const { data: updated, error: updateError } = await db.auth.admin.updateUserById(authUser.id, { password, email_confirm: true });
      if (updateError || !updated.user) return out({ error: "Could not complete the authorised administrator account. Check the password and try again." }, 400);
      authUser = updated.user;
    } else {
      const { data: created, error: createError } = await db.auth.admin.createUser({ email, password, email_confirm: true });
      if (createError || !created.user) return out({ error: createError?.message || "Could not create the authorised administrator account." }, 400);
      authUser = created.user;
    }
    const { error: insertError } = await db.from("cbt_admin_profiles").insert({
      user_id: authUser.id, role: "super_admin", status: "active", display_name: "RICHEST Super Administrator",
      permissions: { students: true, courses: true, assessments: true, results: true, admissions: true, admins: true, settings: true, cbt: true },
    });
    if (insertError) return out({ error: "The administrator account was created but its secure profile could not be registered. Contact the system maintainer." }, 409);
    await db.from("cbt_audit_logs").insert({ actor_id: authUser.id, action: "initial_admin_setup", entity_type: "administrator" });
    return out({ ok: true, admin: true });
  }

  // Student routes use registration-number lookup; no answer keys are ever sent to clients.
  if (req.method === "POST" && route === "student/lookup") {
    const params = await body(req);
    const reg = cleanReg(params.registrationNumber);
    if (!reg) return out({ error: "Enter your registration number." }, 400);
    const password=String(params.password||"");
    const { data: candidate, error } = await db.from("cbt_candidates").select("*").eq("reg_no", reg).eq("is_active", true).maybeSingle();
    if(error)return out({error:"Candidate lookup failed."},500);
    if(!candidate)return out({error:"Candidate record was not found or is inactive."},404);
    if(candidate.pin_reset_required)return out({error:"First sign in to the Student Portal with default PIN 0000 and create your private PIN before starting CBT."},403);
    if(!password)return out({error:"Enter your 4-digit Student Portal PIN."},401);
    if(!await verifyStudentPassword(candidate,password))return out({error:"Registration Number and 4-digit Student Portal PIN do not match an active student account."},401);
    const { data: exams, error: examError } = await db.from("cbt_exams").select("*").eq("status", "Published").contains("assigned_reg_nos", [reg]).order("created_at", { ascending: false });
    if (examError) return out({ error: "Could not load assigned examinations." }, 500);
    const candidateView=publicCandidate(candidate);candidateView.photo=await signedStudentPhoto(String(candidate.photo_url||''));
    return out({ candidate: candidateView, exams: (exams || []).map(studentExam) });
  }
  if (req.method === "POST" && route === "student/attempt/start") {
    const b = await body(req), reg = cleanReg(b.registrationNumber);
    if (!reg || !uuid(b.examId) || !b.session || !b.academicYear || !b.level || !b.courseOfStudy) return out({ error: "Candidate identity details and examination are required." }, 400);
    const { data: candidate } = await db.from("cbt_candidates").select("*").eq("reg_no", reg).eq("session", String(b.session).trim()).eq("academic_year", String(b.academicYear).trim()).eq("level", String(b.level).trim()).eq("course_of_study", String(b.courseOfStudy).trim()).eq("is_active", true).maybeSingle();
    if (!candidate) return out({ error: "Candidate record was not found or is inactive." }, 404);
    const password=String(b.password||"");
    if(candidate.pin_reset_required)return out({error:"First sign in to the Student Portal with default PIN 0000 and create your private PIN before starting CBT."},403);
    if(!password)return out({error:"Enter your 4-digit Student Portal PIN."},401);
    if(!await verifyStudentPassword(candidate,password))return out({error:"Registration Number and 4-digit Student Portal PIN do not match an active student account."},401);
    const { data: exam } = await db.from("cbt_exams").select("*").eq("id", b.examId).eq("status", "Published").contains("assigned_reg_nos", [reg]).maybeSingle();
    if (!exam || !Array.isArray(exam.questions) || exam.questions.length < 1) return out({ error: "This examination is unavailable or has no questions." }, 404);
    const scheduleNow=Date.now();
    if(exam.starts_at&&scheduleNow<new Date(exam.starts_at).getTime())return out({error:"This examination has not opened yet."},409);
    if(exam.ends_at&&scheduleNow>new Date(exam.ends_at).getTime())return out({error:"The examination closing time has passed."},409);
    const { data: existing } = await db.from("cbt_attempts").select("*").eq("exam_id", exam.id).eq("reg_no", reg).in("status", ["active", "paused", "suspended"]).maybeSingle();
    const accessToken = newAccessToken();
    if (existing) {
      const snap = existing.exam_snapshot;
      const { error: tokenError } = await db.from("cbt_attempts").update({ access_token_hash: await hashAccessToken(accessToken), updated_at: new Date().toISOString() }).eq("id", existing.id);
      if (tokenError) return out({ error: "Could not securely restore the active examination." }, 500);
      return out({ attemptId: existing.id, accessToken, endsAt: existing.ends_at, status: existing.status, exam: { ...studentExam(snap), questions: (snap.questions || []).map((q: any) => ({ text: q.text, options: q.options })) }, answers: existing.answers || [] });
    }
    const { count: completedAttempts, error: attemptCountError } = await db.from("cbt_attempts").select("id",{count:"exact",head:true}).eq("exam_id",exam.id).eq("reg_no",reg);
    if(attemptCountError)return out({error:"Could not verify the permitted attempt count."},500);
    const maxAttempts=Math.max(1,Math.min(10,Number(exam.max_attempts)||1));
    if((completedAttempts||0)>=maxAttempts)return out({error:"You have used all permitted attempts for this examination."},409);
    const now = Date.now(), duration = Math.max(1, Math.min(600, Number(exam.duration_minutes) || 1));
    const endsAt = new Date(now + duration * 60000).toISOString();
    let questionSet=(Array.isArray(exam.questions)?exam.questions:[]).map((q:any)=>({...q,options:[...(q.options||[])]}));
    const shuffle=(items:any[])=>{for(let i=items.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[items[i],items[j]]=[items[j],items[i]];}return items;};
    if(exam.shuffle_options)questionSet=questionSet.map((q:any)=>{const options=q.options.map((value:string,index:number)=>({value,index}));shuffle(options);return {...q,options:options.map((x:any)=>x.value),answer:options.findIndex((x:any)=>x.index===q.answer)};});
    if(exam.shuffle_questions)shuffle(questionSet);
    const snapshot = { id: exam.id, title: exam.title, course: exam.course, kind: exam.kind, duration_minutes: duration, pass_mark: Number(exam.pass_mark), max_attempts:maxAttempts,malpractice_guards:Array.isArray(exam.malpractice_guards)?exam.malpractice_guards:['tab_hidden','window_blur','fullscreen_exit','copy_attempt','paste_attempt','context_menu','developer_tools_shortcut'],malpractice_notifications:exam.malpractice_notifications!==false,auto_submission:exam.auto_submission!==false,auto_logout:exam.auto_logout!==false,questions: questionSet };
    const { data: attempt, error } = await db.from("cbt_attempts").insert({
      candidate_id: candidate.id, exam_id: exam.id, reg_no: reg, exam_snapshot: snapshot,
      answers: [], ends_at: endsAt, status: "active", activity: [], access_token_hash: await hashAccessToken(accessToken),
    }).select("*").single();
    if (error) return out({ error: "Could not start examination. An existing attempt may already be active." }, 409);
    await db.from("cbt_audit_logs").insert({ action: "student_attempt_started", entity_type: "attempt", entity_id: attempt.id, metadata: { regNo: reg, examId: exam.id } });
    return out({ attemptId: attempt.id, accessToken, endsAt, status: "active", exam: { ...studentExam(snapshot), questions: snapshot.questions.map((q: any) => ({ text: q.text, options: q.options })) }, answers: [] });
  }
  const studentAttempt = route.match(/^student\/attempt\/([0-9a-f-]+)(?:\/(answer|submit|activity))?$/i);
  if (studentAttempt) {
    const attemptId = studentAttempt[1], action = studentAttempt[2] || "";
    if (!uuid(attemptId)) return out({ error: "Invalid examination attempt." }, 400);
    const accessToken = req.headers.get("x-cbt-access") || "";
    if (accessToken.length < 32) return out({ error: "Secure examination session expired. Verify your candidate details and recover the examination." }, 401);
    const accessHash = await hashAccessToken(accessToken);
    if (req.method === "GET" && !action) {
      const reg = cleanReg(new URL(req.url).searchParams.get("registrationNumber"));
      const { data: a } = await db.from("cbt_attempts").select("*").eq("id", attemptId).eq("reg_no", reg).eq("access_token_hash", accessHash).maybeSingle();
      if (!a) return out({ error: "Saved examination was not found." }, 404);
      const snap = a.exam_snapshot;
      if (a.status === "submitted") {
        const { result: savedResult, error: saveError } = await ensureCbtAttemptResult(a);
        if (saveError || !savedResult) return out({ error: "Your exam is submitted, but result recovery needs administrator review." }, 500);
        await syncOnlineCbtResult(savedResult);
      }
      const { data: candidateRecord } = await db.from("cbt_candidates").select("reg_no,full_name,department,course_of_study,level,session,academic_year,photo_url").eq("id", a.candidate_id).maybeSingle();
      const candidate = candidateRecord ? { ...publicCandidate(candidateRecord), photo: await signedStudentPhoto(candidateRecord.photo_url) } : null;
      return out({ attemptId: a.id, endsAt: a.ends_at, status: a.status, submitted: a.status === "submitted", answers: a.answers || [], candidate, result: a.status === "submitted" ? { id: a.id, regNo: a.reg_no, examId: a.exam_id, score: a.score, total: a.total, percentage: a.percentage, date: a.submitted_at } : null, exam: { ...studentExam(snap), questions: (snap.questions || []).map((q: any) => ({ text: q.text, options: q.options })) } });
    }
    if (req.method === "POST" && action === "answer") {
      const b = await body(req), reg = cleanReg(b.registrationNumber), qi = Number(b.questionIndex), oi = Number(b.optionIndex);
      const { data: a } = await db.from("cbt_attempts").select("*").eq("id", attemptId).eq("reg_no", reg).eq("access_token_hash", accessHash).maybeSingle();
      if (!a || a.status !== "active") return out({ error: "This examination is not active." }, 409);
      if (Date.now() > new Date(a.ends_at).getTime()) return out({ error: "Examination time has expired." }, 409);
      const qs = a.exam_snapshot.questions || [];
      if (!Number.isInteger(qi) || qi < 0 || qi >= qs.length || !Number.isInteger(oi) || oi < 0 || oi >= qs[qi].options.length) return out({ error: "Invalid answer selection." }, 400);
      const answers = Array.isArray(a.answers) ? [...a.answers] : [];
      answers[qi] = oi;
      const { error } = await db.from("cbt_attempts").update({ answers, updated_at: new Date().toISOString() }).eq("id", attemptId);
      if (error) return out({ error: "Could not save your answer." }, 500);
      return out({ ok: true, saved: true });
    }
    if (req.method === "POST" && action === "activity") {
      const b = await body(req), reg = cleanReg(b.registrationNumber);
      const { data: a } = await db.from("cbt_attempts").select("*").eq("id", attemptId).eq("reg_no", reg).eq("access_token_hash", accessHash).maybeSingle();
      if (!a || !["active", "paused", "suspended"].includes(a.status)) return out({ error: "This examination is not active." }, 409);
      const nowMs=Date.now(),now = new Date(nowMs).toISOString();
      if(a.status==="active"&&nowMs>=new Date(a.ends_at).getTime()&&a.exam_snapshot?.auto_submission===false){
        const {error:expireError}=await db.from("cbt_attempts").update({status:"expired",updated_at:now}).eq("id",attemptId).eq("status","active");
        if(expireError)return out({error:"Examination time expired, but the attempt status could not be saved. Please contact the Exam Officer."},500);
        await db.from("cbt_audit_logs").insert({action:"student_attempt_expired",entity_type:"attempt",entity_id:attemptId,metadata:{regNo:reg,autoSubmission:false}});
        return out({ok:true,status:"expired",endsAt:a.ends_at,activeAlerts:[]});
      }
      if(a.status==="active"&&nowMs>=new Date(a.ends_at).getTime()&&a.exam_snapshot?.auto_submission!==false){
        const qs=Array.isArray(a.exam_snapshot?.questions)?a.exam_snapshot.questions:[],answers=Array.isArray(a.answers)?a.answers:[];
        const score=qs.reduce((n:number,q:any,i:number)=>n+(Number.isInteger(answers[i])&&answers[i]===q.answer?1:0),0),total=qs.length,percentage=total?Math.round(score/total*10000)/100:0;
        const {error:updateError}=await db.from("cbt_attempts").update({status:"submitted",submitted_at:now,score,total,percentage,updated_at:now}).eq("id",attemptId).eq("status","active");
        if(updateError)return out({error:"Time expired, but automatic submission could not be saved. Please contact the Exam Officer."},500);
        const {data:result,error:resultError}=await db.from("cbt_results").upsert({attempt_id:attemptId,candidate_id:a.candidate_id,exam_id:a.exam_id,reg_no:reg,score,total,percentage,source:"online",submitted_at:now},{onConflict:"attempt_id"}).select("*").single();
        if(resultError)return out({error:"Exam was scored but result recording needs administrator review."},500);
        const academicSynced=await syncOnlineCbtResult(result);
        await db.from("cbt_audit_logs").insert({action:"student_attempt_auto_submitted",entity_type:"attempt",entity_id:attemptId,metadata:{regNo:reg,score,total,academicSynced}});
        return out({ok:true,status:"submitted",endsAt:a.ends_at,activeAlerts:[],autoSubmitted:true,result:{id:result.id,regNo:reg,examId:a.exam_id,score,total,percentage,date:now}});
      }
      const type = String(b.type || "heartbeat").slice(0, 60);
      const activity = [...(Array.isArray(a.activity) ? a.activity : []), ...(type === "heartbeat" ? [] : [{ type, at: now }])].slice(-100);
      const { error } = await db.from("cbt_attempts").update({ activity, updated_at: now }).eq("id", attemptId);
      if (error) return out({ error: "Could not record examination activity." }, 500);
      const alerts = activity.map((v: any, i: number) => ({ id: attemptId + ":" + i, type: v.type, at: v.at })).filter((v: any) => v.type !== "heartbeat" && !String(v.type).startsWith("supervisor_"));
      return out({ ok: true, status: a.status, endsAt: a.ends_at, activeAlerts: alerts });
    }
    if (req.method === "POST" && action === "submit") {
      const b = await body(req), reg = cleanReg(b.registrationNumber);
      const { data: a } = await db.from("cbt_attempts").select("*").eq("id", attemptId).eq("reg_no", reg).eq("access_token_hash", accessHash).maybeSingle();
      if (!a) return out({ error: "Examination attempt was not found." }, 404);
      if (a.status === "submitted") {
        const { result: savedResult, error: saveError } = await ensureCbtAttemptResult(a);
        if (saveError || !savedResult) return out({ error: "Exam is submitted, but its result could not be recovered. Please contact the Exam Officer." }, 500);
        const academicSynced = await syncOnlineCbtResult(savedResult);
        return out({ ok: true, academicSynced, result: { id: savedResult.id, regNo: a.reg_no, examId: a.exam_id, score: savedResult.score, total: savedResult.total, percentage: savedResult.percentage, date: savedResult.submitted_at } });
      }
      if (a.status !== "active" && a.status !== "paused" && a.status !== "expired") return out({ error: "This examination cannot be submitted." }, 409);
      const snapshot = a.exam_snapshot, qs = snapshot.questions || [], answers = Array.isArray(a.answers) ? a.answers : [];
      const score = qs.reduce((n: number, q: any, i: number) => n + (Number.isInteger(answers[i]) && answers[i] === q.answer ? 1 : 0), 0);
      const total = qs.length, percentage = total ? Math.round(score / total * 10000) / 100 : 0;
      const submittedAt = new Date().toISOString();
      const { error: updateError } = await db.from("cbt_attempts").update({ status: "submitted", submitted_at: submittedAt, score, total, percentage, updated_at: submittedAt }).eq("id", attemptId).neq("status", "submitted");
      if (updateError) return out({ error: "Could not submit examination." }, 500);
      const { data: result, error: resultError } = await db.from("cbt_results").upsert({ attempt_id: attemptId, candidate_id: a.candidate_id, exam_id: a.exam_id, reg_no: reg, score, total, percentage, source: "online", submitted_at: submittedAt }, { onConflict: "attempt_id" }).select("*").single();
      if (resultError) return out({ error: "Exam was scored but result recording needs administrator review." }, 500);
      const academicSynced = await syncOnlineCbtResult(result);
      await db.from("cbt_audit_logs").insert({ action: "student_attempt_submitted", entity_type: "attempt", entity_id: attemptId, metadata: { regNo: reg, score, total, academicSynced } });
      return out({ ok: true, academicSynced, result: { id: result.id, regNo: reg, examId: a.exam_id, score, total, percentage, date: submittedAt } });
    }
  }

  if(req.method==="POST"&&route==="student/portal-set-pin"){
    const ipLimit=await enforceStudentPortalIpLimit(req);
    if(ipLimit.unavailable)return out({error:"Student portal sign-in is temporarily unavailable. Try again shortly."},503);
    if(ipLimit.blocked)return out({error:"Too many requests from this network. Try again later."},429);
    const b=await body(req),reg=cleanReg(b.registrationNumber),temporaryPin=String(b.temporaryPin||""),newPin=String(b.newPin||"");
    if(!reg||!/^\d{4}$/.test(temporaryPin)||!/^\d{4}$/.test(newPin))return out({error:"Enter your Registration Number and both 4-digit PINs."},400);
    if(temporaryPin===newPin)return out({error:"Choose a new PIN different from the temporary PIN."},400);
    const {data:student,error}=await db.from("cbt_candidates").select("id,password_hash,password_salt,pin_reset_required,pin_failed_attempts,pin_locked_until,is_active").eq("reg_no",reg).maybeSingle();
    if(error)return out({error:"Could not verify the student record."},500);
    if(!student||!student.is_active)return out({error:"Registration Number or PIN is incorrect."},401);
    if(student.pin_locked_until&&new Date(student.pin_locked_until).getTime()>Date.now())return out({error:"Registration Number or PIN is incorrect."},401);
    if(!student.pin_reset_required)return out({error:"Registration Number or PIN is incorrect."},401);
    if(newPin==="0000")return out({error:"Your new PIN must be different from the default PIN 0000."},400);
    if(temporaryPin!=="0000"){const failure=await recordStudentPinFailure(student.id);if(!failure)return out({error:"PIN verification is temporarily unavailable. Try again shortly."},503);return out({error:"The default student PIN is 0000. Enter it to create your private PIN."},401);}
    const secured=await makeStudentPassword(newPin);
    const {error:updateError}=await db.from("cbt_candidates").update({password_hash:secured.hash,password_salt:secured.salt,pin_reset_required:false,pin_failed_attempts:0,pin_locked_until:null,updated_at:new Date().toISOString()}).eq("id",student.id).eq("pin_reset_required",true);
    if(updateError)return out({error:"Could not save your new student PIN."},500);
    await db.from("cbt_audit_logs").insert({action:"student_portal_pin_created",entity_type:"student",entity_id:student.id});
    return out({ok:true,message:"Your private PIN has been created."});
  }
  if(req.method==="POST"&&route==="student/portal-profile-update"){
    const ipLimit=await enforceStudentPortalIpLimit(req);
    if(ipLimit.unavailable)return out({error:"Student profile updates are temporarily unavailable. Try again shortly."},503);
    if(ipLimit.blocked)return out({error:"Too many requests from this network. Try again later."},429);
    const b=await body(req),reg=cleanReg(b.registrationNumber),pin=String(b.pin||""),phone=String(b.phoneNumber||"").trim(),email=String(b.email||"").trim().toLowerCase();
    if(!reg||!/^\d{4}$/.test(pin)||phone.length>40||email.length>254||(email&&!/^\S+@\S+\.\S+$/.test(email)))return out({error:"Enter a valid registration number, current 4-digit PIN, phone number and email address."},400);
    const {data:student,error}=await db.from("cbt_candidates").select("id,reg_no,password_hash,password_salt,pin_reset_required,pin_failed_attempts,pin_locked_until,is_active").eq("reg_no",reg).maybeSingle();
    if(error)return out({error:"Could not verify the student account."},500);
    if(!student||!student.is_active||student.pin_reset_required||(student.pin_locked_until&&new Date(student.pin_locked_until).getTime()>Date.now()))return out({error:"Registration Number or PIN is incorrect."},401);
    if(!await verifyStudentPassword(student,pin)){
      const failure=await recordStudentPinFailure(student.id);
      if(!failure)return out({error:"PIN verification is temporarily unavailable. Try again shortly."},503);
      return out({error:"Registration Number or PIN is incorrect."},401);
    }
    if(!await resetStudentPinFailures(student.id))return out({error:"Student profile update is temporarily unavailable. Try again shortly."},503);
    const {data:updated,error:updateError}=await db.from("cbt_candidates").update({phone_number:phone||null,email:email||null,updated_at:new Date().toISOString()}).eq("id",student.id).eq("is_active",true).select("id").maybeSingle();
    if(updateError||!updated)return out({error:"Could not save your profile changes."},500);
    await db.from("cbt_audit_logs").insert({action:"student_portal_contact_profile_updated",entity_type:"student",entity_id:student.id,metadata:{phoneNumberUpdated:!!phone,emailUpdated:!!email}});
    return out({profileUpdated:true,message:"Student contact details updated successfully."});
  }
  if(req.method==="POST"&&route==="student/portal-login"){
    const ipLimit=await enforceStudentPortalIpLimit(req);
    if(ipLimit.unavailable)return out({error:"Student portal sign-in is temporarily unavailable. Try again shortly."},503);
    if(ipLimit.blocked)return out({error:"Too many requests from this network. Try again later."},429);
    const b=await body(req),reg=cleanReg(b.registrationNumber),pin=String(b.pin||"");
    if(!reg||!pin||!/^\d{4}$|^\d{8}$/.test(pin))return out({error:"Enter your Registration Number and a valid 4-digit student PIN or 8-digit result scratch-card PIN."},400);
    const {data:student,error:studentError}=await db.from("cbt_candidates").select("id,reg_no,full_name,department,course_of_study,level,session,academic_year,photo_url,phone_number,email,password_hash,password_salt,pin_reset_required,pin_failed_attempts,pin_locked_until,is_active").eq("reg_no",reg).maybeSingle();
    if(studentError)return out({error:"Could not verify the student record."},500);
    if(!student||!student.is_active)return out({error:"Registration Number or PIN is incorrect."},401);

    let accessType="student_pin";
    let matchedScratchCard:any=null;
    if(pin.length===4){
      if(student.pin_locked_until&&new Date(student.pin_locked_until).getTime()>Date.now())return out({error:"Registration Number or PIN is incorrect."},401);
      if(student.pin_reset_required){
        if(pin!=="0000"){
          const failure=await recordStudentPinFailure(student.id);
          if(!failure)return out({error:"PIN verification is temporarily unavailable. Try again shortly."},503);
          return out({error:"Use the default student PIN 0000 for your first sign-in."},401);
        }
        if(!await resetStudentPinFailures(student.id))return out({error:"Student sign-in is temporarily unavailable. Try again shortly."},503);
        return out({requiresPinSetup:true,message:"Your default PIN is 0000. Create a new private 4-digit PIN before accessing your dashboard."});
      }
      if(!await verifyStudentPassword(student,pin)){
        const failure=await recordStudentPinFailure(student.id);
        if(!failure)return out({error:"PIN verification is temporarily unavailable. Try again shortly."},503);
        return out({error:"Registration Number or PIN is incorrect."},401);
      }
      if(!await resetStudentPinFailures(student.id))return out({error:"Student sign-in is temporarily unavailable. Try again shortly."},503);
    } else {
      accessType="scratch_card";
      const {data:course}=await db.from("cbt_courses").select("id").eq("name",student.course_of_study).maybeSingle();
      if(!course)return out({error:"The student's official course record could not be matched."},404);
      const {data:pins,error:pinError}=await db.from("cbt_result_checker_pins").select("id,student_id,pin_hash,pin_salt,academic_session,level,course_id,max_uses,use_count,expires_at").eq("pin_last4",pin.slice(-4)).eq("is_active",true).limit(100);
      if(pinError)return out({error:"Could not verify the result scratch card."},500);
      for(const candidatePin of pins||[]){
        if(candidatePin.student_id!==student.id||candidatePin.course_id!==course.id||candidatePin.level!==student.level||candidatePin.academic_session!==student.session||Number(candidatePin.use_count)>=Number(candidatePin.max_uses)||(candidatePin.expires_at&&new Date(candidatePin.expires_at).getTime()<=Date.now()))continue;
        if(await passwordDigest(pin,candidatePin.pin_salt)===candidatePin.pin_hash){matchedScratchCard=candidatePin;break;}
      }
      if(!matchedScratchCard)return out({error:"Scratch card PIN is invalid, expired, already used or not assigned to this student's course/session."},401);
    }

    const {data:enrolledRows,error:enrolledError}=await db.from("cbt_candidate_subjects").select("subject_id,academic_session,semester,cbt_subjects(id,subject_code,subject_name,credit_units,level,subject_type)").eq("candidate_id",student.id).eq("academic_session",student.session);

    // Load the complete published transcript in bounded pages. A fixed .limit()
    // silently truncated long-running student histories after 300/100 rows.
    const transcriptPageSize=500;
    const subjectResults:any[]=[];
    const overallResults:any[]=[];
    let subjectResultError:any=null;
    let overallResultError:any=null;
    for(let offset=0;;offset+=transcriptPageSize){
      const page=await db.from("cbt_subject_results").select("id,subject_id,course_id,level,academic_session,semester,classwork_score,classwork_max,ca1_score,ca1_max,ca2_score,ca2_max,ca_score,ca_max,exam_score,exam_max,total_score,grade,grade_point,credit_units,subject_position,affective_ratings,psychomotor_ratings,teacher_remarks,principal_remarks,status,published_at,cbt_subjects(subject_code,subject_name)").eq("student_id",student.id).eq("status","Published").order("academic_session",{ascending:false}).order("id",{ascending:true}).range(offset,offset+transcriptPageSize-1);
      if(page.error){subjectResultError=page.error;break;}
      subjectResults.push(...(page.data||[]));
      if((page.data||[]).length<transcriptPageSize)break;
    }
    for(let offset=0;;offset+=transcriptPageSize){
      const page=await db.from("cbt_academic_results").select("id,course_id,level,academic_session,semester,classwork_score,classwork_max,ca1_score,ca1_max,ca2_score,ca2_max,ca_score,ca_max,exam_score,exam_max,total_score,grade,class_position,affective_ratings,psychomotor_ratings,teacher_remarks,principal_remarks,status,published_at,cbt_courses(name,code)").eq("student_id",student.id).eq("status","Published").order("academic_session",{ascending:false}).order("id",{ascending:true}).range(offset,offset+transcriptPageSize-1);
      if(page.error){overallResultError=page.error;break;}
      overallResults.push(...(page.data||[]));
      if((page.data||[]).length<transcriptPageSize)break;
    }
    if(enrolledError)return out({error:"Registered subject enrolments could not be loaded. Contact the Registry."},500);
    if(subjectResultError||overallResultError)return out({error:"Published result records could not be loaded. Contact the Registry."},500);
    if(accessType==="scratch_card"){
      if(!(subjectResults||[]).length&&!(overallResults||[]).length)return out({error:"No published statement of results is available for this student yet."},404);
      const {data:consumed,error:consumeError}=await db.rpc("consume_result_checker_pin",{p_pin_id:matchedScratchCard.id});
      if(consumeError||consumed!==true)return out({error:"This scratch card has already been used or has expired."},409);
    }
    const lettersResult=accessType==="student_pin"
      ? await db.from("cbt_admission_letters").select("id,reference_no,letter_date,entry_level,academic_session,signatory_name,signatory_title,template_data,created_at,cbt_courses(name,code,department)").eq("student_id",student.id).eq("status","Issued").order("created_at",{ascending:false}).limit(20)
      : {data:[],error:null};
    if(lettersResult.error)return out({error:"Student dashboard records could not be loaded. Contact the Registry."},500);
    const photo=accessType==="student_pin"?await signedStudentPhoto(student.photo_url):"";
    const [financeInvoicesResult,financePaymentsResult,financeBankAccountsResult]=accessType==="student_pin"?await Promise.all([
      db.from("cmis_student_invoices").select("id,invoice_number,academic_session_id,currency,subtotal,discount_total,total_due,status,issued_at,due_date,cmis_student_invoice_items(item_code,item_name,quantity,unit_amount,line_total),cmis_payment_allocations(amount,reversed_amount,payment_id)").eq("student_id",student.id).order("created_at",{ascending:false}).limit(100),
      db.from("cmis_finance_payments").select("id,payment_reference,amount,currency,payment_method,status,paid_at,confirmed_at,receipt_file_name,rejection_reason,cmis_payment_allocations(amount,reversed_amount,invoice_id,cmis_student_invoices(invoice_number))").eq("student_id",student.id).order("created_at",{ascending:false}).limit(100),
      db.from("cmis_finance_bank_accounts").select("id,bank_name,account_name,account_number,bank_code,is_active").eq("is_active",true).order("created_at",{ascending:false})
    ]):[{data:[],error:null},{data:[],error:null},{data:[],error:null}];
    if(financeInvoicesResult.error||financePaymentsResult.error||financeBankAccountsResult.error)return out({error:"Your financial account could not be loaded. Contact the Bursary."},500);
    let attendanceRecords:any[]=[];
    let publishedTimetable:any[]=[];
    let publishedNotices:any[]=[];
    let noticesSafeUploadedTimetables:any[]=[];
    if(accessType==="student_pin"){
      const [{data:course,error:courseError},{data:academicSession,error:sessionError}]=await Promise.all([
        db.from("cbt_courses").select("id").eq("name",student.course_of_study).maybeSingle(),
        db.from("academic_sessions").select("id").eq("code",student.session).maybeSingle()
      ]);
      if(courseError||sessionError)return out({error:"Your academic programme or session could not be verified. Contact the Registry."},500);
      const [attendanceResult,timetableResult,uploadedTimetableResult]=await Promise.all([
        db.from("cmis_attendance_records").select("id,attendance_status,marked_at,cmis_attendance_sessions!inner(attendance_date,starts_at,ends_at,semester,status,academic_sessions(code))").eq("candidate_id",student.id).in("cmis_attendance_sessions.status",["APPROVED","LOCKED"]).order("marked_at",{ascending:false}).limit(500),
        course&&academicSession
          ? db.from("cmis_timetable_entries").select("id,day_of_week,starts_at,ends_at,semester,effective_from,effective_to,cbt_subjects(subject_code,subject_name),cmis_venues(code,name)").eq("course_id",course.id).eq("level",student.level).eq("academic_session_id",academicSession.id).eq("status","PUBLISHED").lte("effective_from",new Date().toISOString().slice(0,10)).or("effective_to.is.null,effective_to.gte."+new Date().toISOString().slice(0,10)).order("day_of_week").order("starts_at").limit(100)
          : Promise.resolve({data:[],error:null}),
        course&&academicSession
          ? db.from("cmis_timetable_uploads").select("id,department,course_id,levels,original_filename,content_type,file_size,issued_at,storage_path,academic_sessions(code)").eq("department",student.department).eq("course_id",course.id).contains("levels",[student.level]).eq("academic_session_id",academicSession.id).eq("status","ISSUED").order("issued_at",{ascending:false}).limit(20)
          : Promise.resolve({data:[],error:null})
      ]);
      if(attendanceResult.error||timetableResult.error||uploadedTimetableResult.error)return out({error:"Your attendance or teaching timetable could not be loaded. Contact the Registry."},500);
      attendanceRecords=attendanceResult.data||[];
      publishedTimetable=timetableResult.data||[];
      noticesSafeUploadedTimetables=await Promise.all((uploadedTimetableResult.data||[]).map(async(row:any)=>{
        const [preview,download]=await Promise.all([
          db.storage.from("cmis-timetables").createSignedUrl(row.storage_path,28800),
          db.storage.from("cmis-timetables").createSignedUrl(row.storage_path,28800,{download:row.original_filename})
        ]);
        return {...row,session:row.academic_sessions?.code||"",academic_sessions:undefined,storage_path:undefined,preview_url:preview.data?.signedUrl||"",download_url:download.data?.signedUrl||""};
      }));
      const nowIso=new Date().toISOString();
      const {data:notices,error:noticeError}=await db.from("cmis_student_notices").select("id,title,body,audience_course_id,audience_level,starts_at,ends_at,created_at").eq("status","PUBLISHED").lte("starts_at",nowIso).or("ends_at.is.null,ends_at.gt."+nowIso).order("starts_at",{ascending:false}).limit(100);
      if(noticeError)return out({error:"Student notices could not be loaded. Contact the Registry."},500);
      publishedNotices=(notices||[]).filter((n:any)=>(!n.audience_course_id||n.audience_course_id===course?.id)&&(!n.audience_level||n.audience_level===student.level));
    }
    const studentSummary=accessType==="scratch_card"
      ? {regNo:student.reg_no,name:student.full_name,department:student.department,courseOfStudy:student.course_of_study,level:student.level,session:student.session,academicYear:student.academic_year}
      : {regNo:student.reg_no,name:student.full_name,department:student.department,courseOfStudy:student.course_of_study,level:student.level,session:student.session,academicYear:student.academic_year,phoneNumber:student.phone_number||"",email:student.email||"",photo};
    const enrolledSubjects=(enrolledRows||[]).filter((row:any)=>row.cbt_subjects).map((row:any)=>({...row.cbt_subjects,academic_session:row.academic_session,semester:row.semester}));
    // CBT attempt results are private to the authenticated student PIN session.
    // Parent/guardian scratch-card sessions receive an empty array.
    const cbtResultsResult=accessType==="student_pin"
      ? await db.from("cbt_results").select("id,score,total,percentage,source,submitted_at,cbt_exams(title,course,kind)").eq("candidate_id",student.id).order("submitted_at",{ascending:false}).limit(100)
      : {data:[],error:null};
    if(cbtResultsResult.error)return out({error:"Your CBT examination results could not be loaded. Contact the Exam Officer."},500);
    const cbtResults=(cbtResultsResult.data||[]).map((x:any)=>({...x,exam:x.cbt_exams||null,cbt_exams:undefined}));
    return out({accessType,student:studentSummary,enrolledSubjects,scores:cbtResults,letters:(lettersResult.data||[]).map((x:any)=>({...x,course:x.cbt_courses||null,cbt_courses:undefined})),results:(subjectResults||[]).map((x:any)=>({...x,subject:x.cbt_subjects||null,cbt_subjects:undefined})),overallResults:(overallResults||[]).map((x:any)=>({...x,course:x.cbt_courses||null,cbt_courses:undefined})),attendance:attendanceRecords.map((x:any)=>({...x,session:x.cmis_attendance_sessions||null,cmis_attendance_sessions:undefined})),timetable:publishedTimetable.map((x:any)=>({...x,subject:x.cbt_subjects||null,venue:x.cmis_venues||null,cbt_subjects:undefined,cmis_venues:undefined})),uploadedTimetables:noticesSafeUploadedTimetables,notices:publishedNotices,finance:{invoices:financeInvoicesResult.data||[],payments:financePaymentsResult.data||[],bankAccounts:financeBankAccountsResult.data||[]}});
  }

  if(req.method==="POST"&&route==="student/finance/payment-submit"){
    let form:FormData;
    try{form=await req.formData();}catch{return out({error:"Invalid payment submission."},400);}
    const reg=cleanReg(form.get("registrationNumber")),pin=String(form.get("pin")||""),invoiceId=String(form.get("invoiceId")||""),amount=Number(form.get("amount")),externalReference=String(form.get("externalReference")||"").trim().slice(0,100),file=form.get("receipt");
    if(!reg||!/^[0-9]{4}$/.test(pin)||!uuid(invoiceId)||!Number.isFinite(amount)||amount<=0||amount>100000000||Math.round(amount*100)!==amount*100||!(file instanceof File))return out({error:"Enter a valid invoice, payment amount, PIN and upload your transfer receipt."},400);
    if(file.size<1||file.size>5242880||!["application/pdf","image/jpeg","image/png"].includes(file.type))return out({error:"Receipt must be a PDF, JPG or PNG file not larger than 5 MB."},400);
    const signature=new Uint8Array(await file.slice(0,8).arrayBuffer());
    const validPdf=file.type==="application/pdf"&&new TextDecoder().decode(signature.slice(0,5))==="%PDF-";
    const validJpeg=file.type==="image/jpeg"&&signature[0]===0xff&&signature[1]===0xd8&&signature[2]===0xff;
    const validPng=file.type==="image/png"&&signature[0]===0x89&&signature[1]===0x50&&signature[2]===0x4e&&signature[3]===0x47;
    if(!validPdf&&!validJpeg&&!validPng)return out({error:"The uploaded file content does not match a valid PDF, JPG or PNG receipt."},400);
    const {data:student,error:studentError}=await db.from("cbt_candidates").select("id,reg_no,password_hash,password_salt,pin_reset_required,pin_locked_until,is_active").eq("reg_no",reg).maybeSingle();
    if(studentError||!student||!student.is_active||student.pin_reset_required||student.pin_locked_until&&new Date(student.pin_locked_until).getTime()>Date.now())return out({error:"Student account could not be verified. Sign in again and retry."},401);
    if(!await verifyStudentPassword(student,pin)){
      await recordStudentPinFailure(student.id);
      return out({error:"Your Registration Number or PIN is incorrect."},401);
    }
    await resetStudentPinFailures(student.id);
    const {data:invoice,error:invoiceError}=await db.from("cmis_student_invoices").select("id,invoice_number,total_due,status,student_id,cmis_payment_allocations(amount,reversed_amount)").eq("id",invoiceId).eq("student_id",student.id).maybeSingle();
    if(invoiceError||!invoice||!["ISSUED","PARTIALLY_PAID"].includes(invoice.status))return out({error:"The selected invoice is not available for payment."},404);
    const allocated=(invoice.cmis_payment_allocations||[]).reduce((n:any,a:any)=>n+Math.max(0,Number(a.amount||0)-Number(a.reversed_amount||0)),0);
    const balance=Math.max(0,Number(invoice.total_due)-allocated);
    if(amount>balance)return out({error:"Payment amount cannot exceed the outstanding invoice balance of NGN "+balance.toFixed(2)+"."},409);
    const paymentId=crypto.randomUUID(),reference="TRF-"+student.reg_no.replace(/[^A-Z0-9]/g,"").slice(-12)+"-"+Date.now().toString(36).toUpperCase();
    const safeName=file.name.replace(/[^A-Za-z0-9._-]/g,"_").slice(-100)||"payment-receipt";
    const evidencePath=student.id+"/"+paymentId+"/"+safeName;
    const {error:uploadError}=await db.storage.from("cmis-payment-evidence").upload(evidencePath,file,{contentType:file.type,upsert:false});
    if(uploadError)return out({error:"Could not securely upload your receipt. Please retry."},500);
    const {data:payment,error:paymentError}=await db.from("cmis_finance_payments").insert({
      id:paymentId,payment_reference:reference,student_id:student.id,invoice_id:invoice.id,amount,currency:"NGN",
      payment_method:"BANK_TRANSFER",status:"PENDING",paid_at:new Date().toISOString(),external_reference:externalReference||null,
      evidence_path:evidencePath,receipt_file_name:safeName,receipt_mime_type:file.type,created_by:null
    }).select("id,payment_reference,amount,status,paid_at,external_reference,receipt_file_name").single();
    if(paymentError){await db.storage.from("cmis-payment-evidence").remove([evidencePath]);return out({error:paymentError.code==="23505"?"Payment reference conflict. Please retry.":"Could not save your payment submission."},500);}
    await db.from("cbt_audit_logs").insert({action:"cmis_student_transfer_submitted",entity_type:"finance_payment",entity_id:payment.id,metadata:{studentId:student.id,invoiceId:invoice.id,amount,reference}});
    return out({submitted:true,payment,invoiceNumber:invoice.invoice_number},201);
  }
  if(req.method==="GET"&&route==="student/admission-letter"){
    const studentUser=await identify(req);
    if(!studentUser)return out({error:"Student sign-in required. Verify your registered email address."},401);
    const {data:portalProfile,error:profileError}=await db.from("cbt_student_portal_profiles").select("student_id,email,status").eq("user_id",studentUser.id).maybeSingle();
    if(profileError)return out({error:"Student portal access is not configured. Contact the Admissions Office."},500);
    if(!portalProfile||portalProfile.status!=="active")return out({error:"This student portal account is not active. Contact the Admissions Office."},403);
    if(String(studentUser.email||"").toLowerCase()!==String(portalProfile.email||"").toLowerCase())return out({error:"The verified email does not match the College student account."},403);
    const {data:student,error:studentError}=await db.from("cbt_candidates").select("id,reg_no,full_name,department,course_of_study,level,session,academic_year").eq("id",portalProfile.student_id).eq("is_active",true).maybeSingle();
    if(studentError||!student)return out({error:"The active student record could not be found."},404);
    const {data:letters,error:letterError}=await db.from("cbt_admission_letters").select("id,reference_no,letter_date,entry_level,academic_session,signatory_name,signatory_title,template_data,created_at,cbt_courses(name,code,department)").eq("student_id",student.id).eq("status","Issued").order("created_at",{ascending:false}).limit(20);
    if(letterError)return out({error:"Could not load the official admission letter."},500);
    return out({student:{regNo:student.reg_no,name:student.full_name,department:student.department,courseOfStudy:student.course_of_study,level:student.level,session:student.session,academicYear:student.academic_year},letters:(letters||[]).map((x:any)=>({...x,course:x.cbt_courses||null,cbt_courses:undefined}))});
  }

  const user = await admin(req);
  if (!user) return out({ error: "Administrator sign-in required." }, 401);
  if (route.startsWith("admin/system/")) {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can use Danger Zone controls." }, 403);

    // Fresh password verification is required for every Danger Zone operation.
    // The password is checked by Supabase Auth and is never persisted or logged.
    const dangerBody = await body(req);
    const adminPassword = String(dangerBody.adminPassword || "");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
    if (!adminPassword || adminPassword.length > 1024 || !user.email || !anonKey) {
      return out({ error: "Enter your current Super Admin password to authorize this action." }, 401);
    }
    const reauthClient = createClient(SUPABASE_URL, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
    const { data: reauth, error: reauthError } = await reauthClient.auth.signInWithPassword({
      email: user.email, password: adminPassword
    });
    await reauthClient.auth.signOut().catch(() => ({ error: null }));
    if (reauthError || !reauth.user || reauth.user.id !== user.id) {
      return out({ error: "The Super Admin password is incorrect. No action was executed." }, 401);
    }

    if (route === "admin/system/backup" && req.method === "POST") {
      const { data: databaseBackup, error: backupError } = await db.rpc("richest_export_all_public_data");
      if (backupError || !databaseBackup) return out({ error: "Database backup could not be prepared: " + (backupError?.message || "unknown error") }, 500);

      const zip = new JSZip();
      zip.file("database.json", JSON.stringify(databaseBackup, null, 2));
      const authUsers: any[] = [];
      for (let page = 1; page <= 100; page++) {
        const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) return out({ error: "Could not include account metadata in the backup." }, 500);
        const batch = data.users || [];
        authUsers.push(...batch.map((account: any) => ({
          id: account.id, email: account.email || null, phone: account.phone || null,
          created_at: account.created_at || null, last_sign_in_at: account.last_sign_in_at || null,
          user_metadata: account.user_metadata || {}, app_metadata: account.app_metadata || {}
        })));
        if (batch.length < 1000) break;
      }
      zip.file("auth-accounts.json", JSON.stringify(authUsers, null, 2));

      const storageManifest: any[] = [];
      const { data: buckets, error: bucketsError } = await db.storage.listBuckets();
      if (bucketsError) return out({ error: "Could not list uploaded files for backup." }, 500);
      const addFolder = async (bucket: string, folder: string): Promise<void> => {
        let offset = 0;
        while (true) {
          const { data: entries, error } = await db.storage.from(bucket).list(folder, {
            limit: 100, offset, sortBy: { column: "name", order: "asc" }
          });
          if (error) throw new Error("Storage backup failed for " + bucket + "/" + folder + ": " + error.message);
          for (const entry of entries || []) {
            const objectPath = folder ? folder + "/" + entry.name : entry.name;
            if (!entry.id && !entry.metadata) {
              await addFolder(bucket, objectPath);
              continue;
            }
            const { data: file, error: downloadError } = await db.storage.from(bucket).download(objectPath);
            if (downloadError || !file) throw new Error("Could not back up file " + bucket + "/" + objectPath);
            const bytes = new Uint8Array(await file.arrayBuffer());
            zip.file("storage/" + bucket + "/" + objectPath, bytes);
            storageManifest.push({ bucket, path: objectPath, size: bytes.byteLength, contentType: entry.metadata?.mimetype || file.type || "application/octet-stream" });
          }
          if (!entries || entries.length < 100) break;
          offset += entries.length;
        }
      };
      try {
        for (const bucket of buckets || []) {
          if (bucket.name === "system-backups") continue;
          await addFolder(bucket.name, "");
        }
      } catch (error) {
        return out({ error: error instanceof Error ? error.message : "Could not include all uploaded files in the backup." }, 500);
      }
      zip.file("storage-manifest.json", JSON.stringify(storageManifest, null, 2));
      zip.file("RESTORE-NOTES.txt",
        "RICHEST CBT full backup. database.json contains all public-schema records. auth-accounts.json contains account metadata only; passwords and active sessions are never exported. The storage/ directory contains uploaded file bytes. Restore using a compatible RICHEST CBT schema and review account access before reopening the portal.\n");
      const archive = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 5 } });
      const filename = "richest-full-backup-" + new Date().toISOString().replace(/[:.]/g, "-") + ".zip";
      const { error: uploadError } = await db.storage.from("system-backups").upload(filename, archive, {
        contentType: "application/zip", upsert: false, cacheControl: "0"
      });
      if (uploadError) return out({ error: "Backup archive could not be saved: " + uploadError.message }, 500);
      const { data: signed, error: signedError } = await db.storage.from("system-backups").createSignedUrl(filename, 86400, { download: filename });
      if (signedError || !signed?.signedUrl) return out({ error: "Backup was created, but a download link could not be generated." }, 500);
      return out({ success: true, filename, downloadUrl: signed.signedUrl, size: archive.byteLength, databaseTables: Object.keys(databaseBackup.database || {}).length, storageFiles: storageManifest.length, authAccounts: authUsers.length });
    }

    if (route === "admin/system/reset-settings" && req.method === "POST") {
      const { data, error } = await db.rpc("richest_reset_system_settings");
      if (error) return out({ error: "System settings could not be reset: " + error.message }, 500);
      await db.from("cbt_audit_logs").insert({
        actor_id: user.id, action: "system_settings_reset", entity_type: "system_settings",
        metadata: { source: "CPanel Danger Zone" }
      });
      return out({ success: true, result: data });
    }

    if (route === "admin/system/delete-all-records" && req.method === "POST") {
      const b = dangerBody;
      if (String(b.confirmPhrase || "") !== "DELETE ALL RECORDS" || b.backupConfirmed !== true) {
        return out({ error: "A completed backup acknowledgement and exact DELETE ALL RECORDS confirmation are required." }, 400);
      }
      const backupFilename=String(b.backupFilename||"");
      if(!/^richest-full-backup-[0-9TZ-]+\\.zip$/.test(backupFilename))return out({error:"A valid completed backup filename is required. No records were deleted."},400);
      const {data:backupFiles,error:backupLookupError}=await db.storage.from("system-backups").list("",{limit:100,search:backupFilename});
      if(backupLookupError||!(backupFiles||[]).some((item:any)=>item.name===backupFilename))return out({error:"The named backup archive could not be verified in private storage. No records were deleted."},409);
      const { data: retainedProfiles } = await db.from("cbt_admin_profiles")
        .select("user_id,photo_path").eq("role", "super_admin");
      if (!retainedProfiles?.length) return out({ error: "No Super Admin account is available to preserve. Deletion was cancelled." }, 409);
      const retainedAvatarPaths = new Set((retainedProfiles || []).map((p: any) => p.photo_path).filter(Boolean));

      const authAccounts:any[]=[];
      for(let page=1;page<=100;page++){
        const {data:listed,error:listError}=await db.auth.admin.listUsers({page,perPage:1000});
        if(listError)return out({error:"Could not enumerate Auth accounts; no records were cleared."},500);
        const batch=listed?.users||[];
        authAccounts.push(...batch);
        if(batch.length<1000)break;
      }
      const retainedIds=new Set((retainedProfiles||[]).map((profile:any)=>profile.user_id));
      const { data: deletionResult, error: deletionError } = await db.rpc("richest_delete_all_records");
      if (deletionError || !deletionResult?.success) {
        return out({ error: "Database records were not cleared: " + (deletionError?.message || "database rejected the operation") }, 500);
      }
      const authDeleteErrors:string[]=[];
      let authUsersDeleted=0;
      for(const account of authAccounts){
        if(retainedIds.has(account.id))continue;
        const {error:deleteError}=await db.auth.admin.deleteUser(account.id);
        if(deleteError)authDeleteErrors.push(String(account.email||account.id)+": "+deleteError.message);
        else authUsersDeleted++;
      }
      await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"danger_zone_all_records_deleted",entity_type:"system",metadata:{backupFilename,authUsersDeleted}});
      const storageFailures: string[] = [];
      let deletedFiles = 0;
      const { data: buckets, error: bucketsError } = await db.storage.listBuckets();
      if (bucketsError) storageFailures.push("Could not list storage buckets: " + bucketsError.message);
      const collectFolder = async (bucket: string, folder: string): Promise<string[]> => {
        const collected: string[] = [];
        let offset = 0;
        while (true) {
          const { data: entries, error } = await db.storage.from(bucket).list(folder, { limit: 100, offset });
          if (error) throw new Error(error.message);
          for (const entry of entries || []) {
            const objectPath = folder ? folder + "/" + entry.name : entry.name;
            if (!entry.id && !entry.metadata) {
              collected.push(...await collectFolder(bucket, objectPath));
            } else if (!(bucket === "officer-avatars" && retainedAvatarPaths.has(objectPath))) {
              collected.push(objectPath);
            }
          }
          if (!entries || entries.length < 100) break;
          offset += entries.length;
        }
        return collected;
      };
      for (const bucket of buckets || []) {
        if (bucket.name === "system-backups") continue;
        try {
          const paths = await collectFolder(bucket.name, "");
          for (let i = 0; i < paths.length; i += 100) {
            const batch = paths.slice(i, i + 100);
            const { error: removeError } = await db.storage.from(bucket.name).remove(batch);
            if (removeError) throw new Error(removeError.message);
            deletedFiles += batch.length;
          }
        } catch (error) { storageFailures.push(bucket.name + ": " + (error instanceof Error ? error.message : "cleanup failed")); }
      }
      return out({
        success: true,
        result: deletionResult,
        deletedStorageFiles: deletedFiles,
        storageWarnings: storageFailures,
        authUsersDeleted,
        authDeleteErrors,
        complete: storageFailures.length===0&&authDeleteErrors.length===0,
        backupFilename,
        preserved: "Super Admin account(s), database schema and private backup archives"
      });
    }
    return out({ error: "Unknown Danger Zone action." }, 404);
  }

  // Department / course / level scoped timetable document workflow.
  const timetableUploadRoute=route.match(/^admin\/cmis\/timetable-uploads(?:\/([0-9a-f-]+)\/(approve|reject|issue))?$/i);
  if(timetableUploadRoute){
    const role=user.cbtProfile.role;
    if(!["super_admin","admin","exam_officer"].includes(role))return out({error:"You do not have permission to manage timetable uploads."},403);
    const uploadId=timetableUploadRoute[1],action=timetableUploadRoute[2];
    if(req.method==="GET"&&!uploadId){
      const [{data,error},{data:courses,error:courseError},{data:sessions,error:sessionError}]=await Promise.all([
        db.from("cmis_timetable_uploads").select("id,department,course_id,levels,academic_session_id,storage_path,original_filename,content_type,file_size,status,uploaded_at,review_note,cbt_courses(name,code),academic_sessions(code,label)").order("uploaded_at",{ascending:false}).limit(200),
        db.from("cbt_courses").select("id,code,name,department,levels,is_active").eq("is_active",true).order("name"),
        db.from("academic_sessions").select("id,code,label,status,is_current").order("code",{ascending:false})
      ]);
      if(error||courseError||sessionError)return out({error:"Could not load timetable upload dashboard and academic selections."},500);
      const uploads=await Promise.all((data||[]).map(async(row:any)=>{
        const [preview,download]=await Promise.all([
          db.storage.from("cmis-timetables").createSignedUrl(row.storage_path,3600),
          db.storage.from("cmis-timetables").createSignedUrl(row.storage_path,3600,{download:row.original_filename})
        ]);
        return {...row,course:row.cbt_courses||null,session:row.academic_sessions||null,cbt_courses:undefined,academic_sessions:undefined,storage_path:undefined,preview_url:preview.data?.signedUrl||"",download_url:download.data?.signedUrl||""};
      }));
      return out({uploads,courses:courses||[],sessions:sessions||[]});
    }
    if(req.method==="POST"&&!uploadId){
      const department=decodeURIComponent(req.headers.get("x-timetable-department")||"").trim();
      const courseId=req.headers.get("x-timetable-course")||"";
      const sessionId=req.headers.get("x-timetable-session")||"";
      let levels:string[]=[];try{levels=JSON.parse(decodeURIComponent(req.headers.get("x-timetable-levels")||"[]"));}catch{}
      if(!department||department.length>160||!uuid(courseId)||!uuid(sessionId)||!Array.isArray(levels)||!levels.length||levels.some((x:string)=>!["100L","200L","300L"].includes(x)))return out({error:"Select a valid Department, Course, Academic Session and at least one Level."},400);
      const [{data:course,error:courseError},{data:session,error:sessionError}]=await Promise.all([
        db.from("cbt_courses").select("id,name,code,department,levels,is_active").eq("id",courseId).maybeSingle(),
        db.from("academic_sessions").select("id,code").eq("id",sessionId).maybeSingle()
      ]);
      if(courseError||sessionError)return out({error:"Could not verify the selected course and academic session."},500);
      if(!course||course.is_active!==true||course.department!==department)return out({error:"The selected course does not belong to the selected Department or is inactive."},400);
      const allowedLevels=Array.isArray(course.levels)&&course.levels.length?course.levels:["100L","200L","300L"];
      if(levels.some((level:string)=>!allowedLevels.includes(level)))return out({error:"One or more selected Levels do not belong to this Course."},400);
      const contentType=(req.headers.get("content-type")||"").toLowerCase().split(";")[0].trim();
      const allowed=["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","text/csv","image/png","image/jpeg"];
      if(!allowed.includes(contentType))return out({error:"Upload a PDF, Word, Excel, CSV, PNG or JPG timetable file."},415);
      const bytes=await req.arrayBuffer();if(!bytes.byteLength||bytes.byteLength>20*1024*1024)return out({error:"Timetable file must be between 1 byte and 20 MB."},413);
      let filename="timetable";try{filename=decodeURIComponent(req.headers.get("x-timetable-name")||"timetable");}catch{}
      filename=filename.replace(/[\/\\]/g,"_").replace(/[\u0000-\u001f]/g,"_").slice(0,180)||"timetable";
      const path=crypto.randomUUID()+"/"+filename;
      const {error:storageError}=await db.storage.from("cmis-timetables").upload(path,bytes,{contentType,upsert:false,cacheControl:"0"});
      if(storageError)return out({error:"Could not securely store the timetable file."},500);
      const {data:record,error:insertError}=await db.from("cmis_timetable_uploads").insert({department,course_id:courseId,levels,academic_session_id:sessionId,storage_path:path,original_filename:filename,content_type:contentType,file_size:bytes.byteLength,status:"PENDING",uploaded_by:user.id}).select("id,status,department,course_id,levels,original_filename,uploaded_at").single();
      if(insertError){await db.storage.from("cmis-timetables").remove([path]);return out({error:"Timetable upload could not be registered. Please retry."},500);}
      await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"cmis_timetable_file_uploaded",entity_type:"timetable_upload",entity_id:record.id,metadata:{department,courseId,levels,sessionId,filename}});
      return out({upload:record,message:"Timetable uploaded and submitted for approval."},201);
    }
    if(uploadId&&uuid(uploadId)&&action&&req.method==="POST"){
      if(role!=="super_admin")return out({error:"Only the Super Admin can approve, reject or issue official timetables."},403);
      const {data:record,error:readError}=await db.from("cmis_timetable_uploads").select("id,status,department,course_id,levels,original_filename").eq("id",uploadId).maybeSingle();
      if(readError||!record)return out({error:"Timetable upload was not found."},404);
      const b=await body(req),now=new Date().toISOString();
      if(action==="approve"){
        if(record.status!=="PENDING")return out({error:"Only a pending timetable can be approved."},409);
        const {data,error}=await db.from("cmis_timetable_uploads").update({status:"APPROVED",approved_by:user.id,approved_at:now,review_note:null,updated_at:now}).eq("id",uploadId).eq("status","PENDING").select("id,status").maybeSingle();
        if(error)return out({error:"Could not approve timetable."},500);if(!data)return out({error:"Timetable status changed. Refresh and retry."},409);
      }else if(action==="reject"){
        if(record.status!=="PENDING")return out({error:"Only a pending timetable can be rejected."},409);
        const note=String(b.reviewNote||"").trim().slice(0,1000);if(note.length<5)return out({error:"Enter a rejection reason of at least five characters."},400);
        const {data,error}=await db.from("cmis_timetable_uploads").update({status:"REJECTED",review_note:note,updated_at:now}).eq("id",uploadId).eq("status","PENDING").select("id,status").maybeSingle();
        if(error)return out({error:"Could not reject timetable."},500);if(!data)return out({error:"Timetable status changed. Refresh and retry."},409);
      }else if(action==="issue"){
        if(record.status!=="APPROVED")return out({error:"Approve the timetable before issuing it to students."},409);
        const {data,error}=await db.from("cmis_timetable_uploads").update({status:"ISSUED",issued_by:user.id,issued_at:now,updated_at:now}).eq("id",uploadId).eq("status","APPROVED").select("id,status").maybeSingle();
        if(error)return out({error:"Could not issue timetable."},500);if(!data)return out({error:"Timetable status changed. Refresh and retry."},409);
      }
      await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"cmis_timetable_file_"+action,entity_type:"timetable_upload",entity_id:uploadId,metadata:{department:record.department,courseId:record.course_id,levels:record.levels,filename:record.original_filename}});
      return out({ok:true,status:action==="approve"?"APPROVED":action==="reject"?"REJECTED":"ISSUED"});
    }
    return out({error:"Unsupported timetable upload operation."},405);
  }

  const sampleCategories = ["timetable","admission-letter","statement-of-results","students-results"];
  const sampleRoute = route.match(/^admin\/samples(?:\/([a-z-]+))?$/);
  if (sampleRoute && (req.method === "GET" || req.method === "POST")) {
    if (!["super_admin","admin","exam_officer"].includes(user.cbtProfile.role)) return out({error:"Only active Admin and Exam Officer accounts can manage default samples."},403);
    if (req.method === "GET" && !sampleRoute[1]) {
      const {data,error}=await db.from("cbt_admin_samples").select("category,storage_path,original_filename,content_type,file_size,uploaded_by,uploaded_at").order("category");
      if(error)return out({error:"Could not load uploaded samples."},500);
      const samples=await Promise.all((data||[]).map(async (sample:any)=>{
        const {data:signed}=await db.storage.from("cpanel-samples").createSignedUrl(sample.storage_path,3600,{download:sample.content_type==="text/html"});
        return {...sample,signed_url:signed?.signedUrl||null};
      }));
      return out({samples});
    }
    if(req.method === "POST" && sampleRoute[1]) {
      const category=sampleRoute[1];
      if(!sampleCategories.includes(category))return out({error:"Choose a valid sample tab."},400);
      const contentType=(req.headers.get("content-type")||"").toLowerCase().split(";")[0].trim();
      const allowedByCategory:Record<string,string[]> = {
        timetable:["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","text/csv","image/png","image/jpeg","text/html"],
        "admission-letter":["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","image/png","image/jpeg","text/html"],
        "statement-of-results":["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","image/png","image/jpeg","text/html"],
        "students-results":["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","text/csv","image/png","image/jpeg","text/html"],
      };
      if(!(allowedByCategory[category]||[]).includes(contentType))return out({error:"This file type is not allowed for the selected sample tab."},415);
      const bytes=await req.arrayBuffer();
      if(!bytes.byteLength||bytes.byteLength>20*1024*1024)return out({error:"Choose a file smaller than or equal to 20 MB."},413);
      let filename="sample";
      try{filename=decodeURIComponent(req.headers.get("x-sample-name")||"sample");}catch{filename="sample";}
      filename=filename.replace(/[\\/\\\\\\x00-\\x1f]/g,"_").slice(0,180)||"sample";
      const path="current/"+category+"/sample";
      const {error:uploadError}=await db.storage.from("cpanel-samples").upload(path,bytes,{contentType,upsert:true,cacheControl:"0"});
      if(uploadError)return out({error:"Could not replace the selected default sample in private storage."},400);
      const {data:sample,error:saveError}=await db.from("cbt_admin_samples").upsert({
        category,storage_path:path,original_filename:filename,content_type:contentType,file_size:bytes.byteLength,uploaded_by:user.id,uploaded_at:new Date().toISOString()
      },{onConflict:"category"}).select("category,storage_path,original_filename,content_type,file_size,uploaded_by,uploaded_at").single();
      if(saveError)return out({error:"File uploaded but the sample register could not be updated. Contact the system administrator."},500);
      const {data:signed}=await db.storage.from("cpanel-samples").createSignedUrl(path,3600,{download:contentType==="text/html"});
      await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"cpanel_default_sample_replaced",entity_type:"cpanel_sample",metadata:{category,filename,file_size:bytes.byteLength}});
      return out({sample:{...sample,signed_url:signed?.signedUrl||null}});
    }
  }
  if (route === "admin/public-comments") {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can moderate public comments." }, 403);
    if (req.method === "GET") {
      const { data, error } = await db.from("cbt_public_comments").select("id,display_name,comment_text,status,created_at,reviewed_at").order("created_at", { ascending: false }).limit(100);
      if (error) return out({ error: "Could not load public comments for moderation." }, 500);
      return out({ comments: data || [] });
    }
    if (req.method === "POST") {
      const b = await body(req);
      const id = String(b.id || "");
      const status = String(b.status || "");
      if (!/^[0-9a-f-]{36}$/i.test(id) || !["approved","rejected","hidden"].includes(status)) return out({ error: "Choose a valid comment and moderation action." }, 400);
      const { data, error } = await db.from("cbt_public_comments").update({ status, reviewed_at: new Date().toISOString(), reviewed_by: user.id }).eq("id", id).select("id,status").maybeSingle();
      if (error) return out({ error: "Could not update the comment status." }, 500);
      if (!data) return out({ error: "Comment was not found." }, 404);
      await db.from("cbt_audit_logs").insert({ actor_id:user.id, action:"public_comment_moderated", entity_type:"public_comment", entity_id:id, metadata:{ status } });
      return out({ ok:true, comment:data });
    }
    return out({ error: "Method not allowed." }, 405);
  }
  if(req.method==="GET"&&route==="admin/student-pins"){
    if(forbidden(user,"students"))return out({error:"You do not have permission to manage student PINs."},403);
    const {data:students,error}=await db.from("cbt_candidates").select("id,reg_no,full_name,department,course_of_study,level,session,pin_reset_required,is_active").order("full_name").limit(1000);
    if(error)return out({error:"Could not load student PIN management records."},500);
    const scoped=[]; for(const student of students||[])if(await inStudentScope(user,student))scoped.push({id:student.id,regNo:student.reg_no,name:student.full_name,department:student.department,course:student.course_of_study,level:student.level,session:student.session,pinStatus:student.pin_reset_required?"Reset required":"Active",isActive:student.is_active});
    return out({students:scoped});
  }
  const pinReset=route.match(/^admin\/student-pins\/([0-9a-f-]+)\/reset$/i);
  if(req.method==="POST"&&pinReset&&uuid(pinReset[1])){
    if(forbidden(user,"students"))return out({error:"You do not have permission to reset student PINs."},403);
    const {data:student,error:studentError}=await db.from("cbt_candidates").select("id,reg_no,full_name,department,course_of_study,level").eq("id",pinReset[1]).maybeSingle();
    if(studentError||!student)return out({error:"Student record not found."},404);
    if(!await inStudentScope(user,student))return out({error:"This student is outside your assigned course or department."},403);
    const bytes=crypto.getRandomValues(new Uint32Array(1)),temporaryPin=String(1000+(bytes[0]%9000)),secured=await makeStudentPassword(temporaryPin);
    const {error:updateError}=await db.from("cbt_candidates").update({password_hash:secured.hash,password_salt:secured.salt,pin_reset_required:true,pin_failed_attempts:0,pin_locked_until:null,updated_at:new Date().toISOString()}).eq("id",student.id);
    if(updateError)return out({error:"Could not reset this student PIN."},500);
    await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"student_portal_pin_reset",entity_type:"student",entity_id:student.id,metadata:{regNo:student.reg_no}});
    return out({ok:true,regNo:student.reg_no,name:student.full_name,temporaryPin,message:"Share this temporary PIN privately. The student must replace it with a new 4-digit PIN."});
  }
  if(req.method==="POST"&&route==="admin/student-pins/bulk-issue"){
    if(forbidden(user,"students"))return out({error:"You do not have permission to issue student PINs."},403);
    const {data:students,error}=await db.from("cbt_candidates").select("id,reg_no,full_name,department,course_of_study,level").eq("is_active",true).eq("pin_reset_required",true).order("department").order("course_of_study").order("level").order("full_name").limit(1000);
    if(error)return out({error:"Could not load students awaiting PIN activation."},500);
    const scoped=[]; for(const student of students||[])if(await inStudentScope(user,student))scoped.push(student);
    if(!scoped.length)return out({issued:[],count:0,message:"No active students are awaiting initial PIN activation."});
    const issued:any[]=[];
    for(const student of scoped){
      const bytes=crypto.getRandomValues(new Uint32Array(1));
      const temporaryPin=String(1000+(bytes[0]%9000));
      const secured=await makeStudentPassword(temporaryPin);
      const {data:updated,error:updateError}=await db.from("cbt_candidates").update({password_hash:secured.hash,password_salt:secured.salt,pin_reset_required:true,pin_failed_attempts:0,pin_locked_until:null,updated_at:new Date().toISOString()}).eq("id",student.id).eq("is_active",true).eq("pin_reset_required",true).select("id").maybeSingle();
      if(updateError||!updated)continue;
      issued.push({regNo:student.reg_no,name:student.full_name,department:student.department,course:student.course_of_study,level:student.level,temporaryPin});
      await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"student_portal_bulk_pin_issued",entity_type:"student",entity_id:student.id,metadata:{regNo:student.reg_no}});
    }
    return out({issued,count:issued.length,requested:scoped.length,message:"Temporary PINs were generated. Download the one-time credential sheet and share each PIN privately."});
  }
  if(req.method==="GET"&&route==="admin/academic/departments"){
    if(forbidden(user,"courses"))return out({error:"You do not have permission to manage departments."},403);
    const {data,error}=await db.from("cbt_settings").select("value").eq("key","departments").maybeSingle();
    if(error)return out({error:"Could not load departments."},500);
    return out({departments:Array.isArray(data?.value)?data.value:[]});
  }
  if(req.method==="POST"&&route==="admin/academic/departments"){
    if(forbidden(user,"courses"))return out({error:"You do not have permission to add departments."},403);
    const b=await body(req),name=String(b.name||"").trim().replace(/\s+/g," ");
    if(name.length<3||name.length>120)return out({error:"Enter a department name between 3 and 120 characters."},400);
    const {data:current,error:readError}=await db.from("cbt_settings").select("value").eq("key","departments").maybeSingle();
    if(readError)return out({error:"Could not check existing departments."},500);
    const existing=Array.isArray(current?.value)?current.value.filter((x:any)=>typeof x==="string"):[];
    if(existing.some((x:string)=>x.toLocaleLowerCase()===name.toLocaleLowerCase()))return out({error:"This department already exists."},409);
    const departments=[...existing,name].sort((a,b)=>a.localeCompare(b));
    const {error}=await db.from("cbt_settings").upsert({key:"departments",value:departments,updated_by:user.id,updated_at:new Date().toISOString()},{onConflict:"key"});
    if(error)return out({error:"Could not save department."},500);
    await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"academic_department_created",entity_type:"department",metadata:{name}});
    return out({departments},201);
  }

  if(req.method==="GET"&&route==="admin/academic/subjects"){
    if(forbidden(user,"courses")&&forbidden(user,"assessments")&&forbidden(user,"students")&&forbidden(user,"admissions"))return out({error:"You do not have permission to view subjects."},403);
    const {data,error}=await db.from("cbt_subjects").select("*,cbt_courses(name,code)").order("academic_session",{ascending:false}).order("subject_code");
    if(error)return out({error:"Could not load subject catalogue."},500);
    const visible=await Promise.all((data||[]).map(async(subject:any)=>await inCourseLevelScope(user,subject.course_id,subject.level)?subject:null));
    return out({subjects:visible.filter(Boolean)});
  }
  if(req.method==="POST"&&route==="admin/academic/subjects"){
    if(forbidden(user,"courses"))return out({error:"You do not have permission to manage subjects."},403);
    const b=await body(req),courseId=String(b.courseId||""),code=String(b.subjectCode||"").trim().toUpperCase(),name=String(b.subjectName||"").trim(),level=String(b.level||""),session=String(b.session||"").trim(),semester=String(b.semester||"First Semester"),credit=Number(b.creditUnits||3),duration=Number(b.durationHours);
    if(!uuid(courseId)||!code||!name||!["100L","200L","300L"].includes(level)||!session||!Number.isFinite(credit)||credit<=0||credit>20||!Number.isInteger(duration)||duration<1||duration>500)return out({error:"Enter a valid course, subject code/name, level, session, duration hours and credit units."},400);
    const {data,error}=await db.from("cbt_subjects").insert({course_id:courseId,subject_code:code,subject_name:name,level,academic_session:session,semester,credit_units:credit,duration_hours:duration,is_active:true}).select("*").single();
    if(error)return out({error:"Subject could not be saved. Check for a duplicate subject code in this course and semester."},400);
    await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"academic_subject_created",entity_type:"subject",entity_id:data.id,metadata:{code,name,level,session}});
    return out({subject:data},201);
  }
  const subjectRoute=route.match(/^admin\/academic\/subjects\/([0-9a-f-]+)$/i);
  if(req.method==="PUT"&&subjectRoute&&uuid(subjectRoute[1])){
    if(forbidden(user,"courses"))return out({error:"You do not have permission to edit subjects."},403);
    const b=await body(req),patch:any={};
    if(b.subjectCode!==undefined)patch.subject_code=String(b.subjectCode).trim().toUpperCase();
    if(b.subjectName!==undefined)patch.subject_name=String(b.subjectName).trim();
    if(b.creditUnits!==undefined)patch.credit_units=Number(b.creditUnits);
    if(b.durationHours!==undefined){const duration=Number(b.durationHours);if(!Number.isInteger(duration)||duration<1||duration>500)return out({error:"Duration must be a whole number from 1 to 500 hours."},400);patch.duration_hours=duration;}
    if(b.isActive!==undefined)patch.is_active=Boolean(b.isActive);
    const {data,error}=await db.from("cbt_subjects").update({...patch,updated_at:new Date().toISOString()}).eq("id",subjectRoute[1]).select("*").single();
    if(error)return out({error:"Could not update this subject."},400);
    return out({subject:data});
  }

  if(req.method==="GET"&&route==="admin/academic/student-roster-drafts"){
    if(forbidden(user,"students"))return out({error:"You do not have permission to view student roster drafts."},403);
    const [{data,error},{data:candidates,error:candidateError}]=await Promise.all([
      db.from("cbt_student_roster_drafts").select("*,cbt_courses(name,code)").order("source_serial",{ascending:true}).limit(1000),
      db.from("cbt_candidates").select("reg_no,full_name,course_of_study,level,session,academic_year,is_active").limit(5000)
    ]);
    if(error||candidateError)return out({error:"Could not load roster reconciliation checks."},500);
    const visible=(await Promise.all((data||[]).map(async(r:any)=>await inCourseLevelScope(user,r.course_id,r.level)?r:null))).filter(Boolean);
    const draftCounts=new Map<string,number>();
    for(const r of visible){const key=cleanReg(r.reg_no);if(key)draftCounts.set(key,(draftCounts.get(key)||0)+1);}
    const candidateCounts=new Map<string,number>();
    const candidateByReg=new Map<string,any[]>();
    for(const c of candidates||[]){const key=cleanReg(c.reg_no);if(key){candidateCounts.set(key,(candidateCounts.get(key)||0)+1);candidateByReg.set(key,[...(candidateByReg.get(key)||[]),c]);}}
    const {data:reviewLogs,error:reviewLogError}=visible.length?await db.from("cbt_audit_logs").select("entity_id,actor_id,action,metadata,created_at").eq("entity_type","student_roster_draft").in("entity_id",visible.map((r:any)=>r.id)).in("action",["student_roster_match_confirmed","student_roster_match_rejected"]).order("created_at",{ascending:false}).limit(5000):{data:[],error:null};
    if(reviewLogError)return out({error:"Could not load manual roster review history."},500);
    const historyById=new Map<string,any[]>();
    for(const log of reviewLogs||[])historyById.set(log.entity_id,[...(historyById.get(log.entity_id)||[]),{action:log.action,actorId:log.actor_id,metadata:log.metadata,createdAt:log.created_at}]);
    const records=visible.map((r:any)=>{const key=cleanReg(r.reg_no),matches=key?(candidateByReg.get(key)||[]):[];const match=matches.length===1?matches[0]:null;return {...r,draftDuplicateCount:key?(draftCounts.get(key)||0):0,candidateMatchCount:key?(candidateCounts.get(key)||0):0,candidateMatch:match?{regNo:match.reg_no,fullName:match.full_name,courseOfStudy:match.course_of_study,level:match.level,session:match.session,academicYear:match.academic_year,isActive:Boolean(match.is_active)}:null,reviewHistory:historyById.get(r.id)||[]};});
    const duplicateGroups=[...draftCounts.values()].filter(n=>n>1).length;
    const duplicateRows=records.filter((r:any)=>r.draftDuplicateCount>1).length;
    return out({records,summary:{total:records.length,duplicateGroups,duplicateRows,candidateMatched:records.filter((r:any)=>r.candidateMatchCount>0).length,unmatched:records.filter((r:any)=>r.candidateMatchCount===0).length,needsReview:records.filter((r:any)=>r.status==="needs_review").length,draft:records.filter((r:any)=>r.status==="draft").length,imported:records.filter((r:any)=>r.status==="imported").length}});
  }
  const draftReviewRoute=route.match(/^admin\/academic\/student-roster-drafts\/([0-9a-f-]+)\/review$/i);
  if(req.method==="POST"&&draftReviewRoute&&uuid(draftReviewRoute[1])){
    if(forbidden(user,"students"))return out({error:"You do not have permission to review student identity matches."},403);
    const b=await body(req),id=draftReviewRoute[1],decision=String(b.decision||""),reason=String(b.reason||"").trim();
    if(!["confirmed","rejected"].includes(decision))return out({error:"Choose Confirm Match or Reject Match."},400);
    if(reason.length<8||reason.length>1000)return out({error:"Enter a review reason between 8 and 1000 characters."},400);
    const {data:current,error:readError}=await db.from("cbt_student_roster_drafts").select("id,full_name,reg_no,course_id,level,status,review_decision").eq("id",id).maybeSingle();
    if(readError||!current)return out({error:"Draft roster record was not found."},404);
    if(current.status==="imported")return out({error:"Imported roster records cannot be reviewed again."},409);
    if(!await inCourseLevelScope(user,current.course_id,current.level))return out({error:"This draft record is outside your assigned course or level scope."},403);
    let candidateId:string|null=null,candidateSnapshot:any=null;
    if(decision==="confirmed"){
      const [{data:candidates,error:candidateError},{data:duplicates,error:duplicateError},{data:course,error:courseError}]=await Promise.all([
        db.from("cbt_candidates").select("id,reg_no,full_name,course_of_study,level,session,academic_year,is_active").limit(5000),
        db.from("cbt_student_roster_drafts").select("id,reg_no").neq("id",id).limit(1000),
        db.from("cbt_courses").select("id,name").eq("id",current.course_id).maybeSingle()
      ]);
      if(candidateError||duplicateError||courseError)return out({error:"Could not verify candidate identity. No review decision was saved."},500);
      const matches=(candidates||[]).filter((candidate:any)=>cleanReg(candidate.reg_no)===cleanReg(current.reg_no));
      if(matches.length!==1)return out({error:matches.length>1?"Multiple CBT candidates share this registration number. Resolve the ambiguity before confirming.":"No existing CBT candidate matches this registration number. You may reject the match, but cannot confirm it."},409);
      const candidate=matches[0];
      if((duplicates||[]).some((r:any)=>cleanReg(r.reg_no)===cleanReg(current.reg_no)))return out({error:"This registration number is duplicated in the imported roster. Correct the duplicate records before confirming a match."},409);
      if(!course||String(candidate.course_of_study||"").trim().toLowerCase()!==String(course.name||"").trim().toLowerCase()||candidate.level!==current.level)
        return out({error:"Candidate course or level does not match this roster record. Resolve the discrepancy before confirming."},409);
      candidateId=candidate.id;
      candidateSnapshot={regNo:candidate.reg_no,fullName:candidate.full_name,courseOfStudy:candidate.course_of_study,level:candidate.level,session:candidate.session,academicYear:candidate.academic_year,isActive:Boolean(candidate.is_active)};
    }
    const {data:record,error}=await db.rpc("review_student_roster_draft",{p_draft_id:id,p_decision:decision,p_reason:reason,p_actor_id:user.id,p_candidate_id:candidateId,p_candidate_snapshot:candidateSnapshot});
    if(error)return out({error:error.message?.includes("already imported")?"This roster record is no longer eligible for review.":"Could not save the audited review decision."},409);
    return out({record,review:{decision,reviewedAt:record.reviewed_at,reviewedBy:record.reviewed_by}});
  }
  const draftRosterRoute=route.match(/^admin\/academic\/student-roster-drafts\/([0-9a-f-]+)$/i);
  if(req.method==="PUT"&&draftRosterRoute&&uuid(draftRosterRoute[1])){
    if(forbidden(user,"students"))return out({error:"You do not have permission to edit student roster drafts."},403);
    const b=await body(req),id=draftRosterRoute[1];
    const {data:current,error:readError}=await db.from("cbt_student_roster_drafts").select("*").eq("id",id).maybeSingle();
    if(readError||!current)return out({error:"Draft student record was not found."},404);
    if(!await inCourseLevelScope(user,current.course_id,current.level))return out({error:"This draft record is outside your assigned course or level scope."},403);
    const fullName=String(b.fullName??current.full_name).trim().slice(0,200);
    const regNo=cleanReg(b.regNo??current.reg_no);
    const address=String(b.address??current.address).trim().slice(0,240);
    const courseId=uuid(b.courseId)?b.courseId:current.course_id;
    const level=String(b.level??current.level);
    const status=String(b.status??current.status);
    if(fullName.length<2||!regNo||!["100L","200L","300L"].includes(level)||!["draft","ready","imported","needs_review"].includes(status))return out({error:"Enter a valid name, registration number, level and status."},400);
    if(!await inCourseLevelScope(user,courseId,level))return out({error:"This student is outside your assigned course or level scope."},403);
    const {data:course}=await db.from("cbt_courses").select("id").eq("id",courseId).maybeSingle();
    if(!course)return out({error:"Choose a valid course."},400);
    const {data:otherDrafts,error:duplicateError}=await db.from("cbt_student_roster_drafts").select("id,reg_no").neq("id",id).limit(1000);
    if(duplicateError)return out({error:"Could not validate the registration number."},500);
    const duplicateCount=(otherDrafts||[]).filter((r:any)=>cleanReg(r.reg_no)===regNo).length;
    if(status==="ready"&&duplicateCount>0)return out({error:"This registration number is duplicated in the draft roster (case and surrounding spaces ignored). Correct all matching records before marking it Ready."},409);
    const identityChanged=fullName!==current.full_name||regNo!==cleanReg(current.reg_no)||courseId!==current.course_id||level!==current.level;
    const patch:any={full_name:fullName,reg_no:regNo,address,course_id:courseId,level,status,updated_at:new Date().toISOString()};
    if(identityChanged){patch.review_decision=null;patch.review_reason=null;patch.reviewed_by=null;patch.reviewed_at=null;}
    const {data,error}=await db.from("cbt_student_roster_drafts").update(patch).eq("id",id).select("*,cbt_courses(name,code)").single();
    if(error)return out({error:"Could not save the draft student record."},400);
    await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"student_roster_draft_updated",entity_type:"student_roster_draft",entity_id:id,metadata:{regNo,level,courseId,status,reviewDecisionReset:identityChanged}});
    return out({record:data});
  }

  if(req.method==="GET"&&route==="admin/academic/student-registrations"){
    if(forbidden(user,"students"))return out({error:"You do not have permission to review registrations."},403);
    const {data,error}=await db.from("cbt_student_registrations").select("id,reg_no,full_name,course_id,level,session,academic_year,semester,phone_number,email,photo_url,selected_subject_ids,status,review_note,reviewed_by,reviewed_at,created_at,updated_at,cbt_courses(name,code)").order("created_at",{ascending:false}).limit(1000);
    if(error)return out({error:"Could not load student registrations."},500);
    const scoped=await Promise.all((data||[]).map(async(r:any)=>await inCourseLevelScope(user,r.course_id,r.level)?r:null));
    const registrations=await Promise.all(scoped.filter(Boolean).map(async(r:any)=>({...r,photo_url:await signedStudentPhoto(String(r.photo_url||''))})));
    return out({registrations});
  }
  const registrationRoute=route.match(/^admin\/academic\/student-registrations\/([0-9a-f-]+)$/i);
  if(req.method==="PUT"&&registrationRoute&&uuid(registrationRoute[1])){
    if(forbidden(user,"students"))return out({error:"You do not have permission to approve registrations."},403);
    const b=await body(req),id=registrationRoute[1];
    const {data:request,error:requestError}=await db.from("cbt_student_registrations").select("*").eq("id",id).maybeSingle();
    if(requestError||!request)return out({error:"Registration request not found."},404);
    if(!await inCourseLevelScope(user,request.course_id,request.level))return out({error:"This registration is outside your assigned course or level scope."},403);
    if(!["approved","rejected"].includes(String(b.status)))return out({error:"Choose approve or reject."},400);
    const now=new Date().toISOString();
    if(b.status==="approved"){
      const {data:course}=await db.from("cbt_courses").select("name,department").eq("id",request.course_id).maybeSingle();
      const email=String(request.email||"").trim().toLowerCase();
      if(!/^\S+@\S+\.\S+$/.test(email))return out({error:"A valid student email is required before portal access can be activated."},400);
      const {data:priorCandidate}=await db.from("cbt_candidates").select("id,is_active").eq("reg_no",request.reg_no).maybeSingle();
      // Recover an earlier approval attempt that created the portal link but failed while enrolling subjects.
      // Never attach an existing Auth identity to a different candidate or silently reactivate a suspended profile.
      const {data:portalProfiles,error:portalProfileError}=await db.from("cbt_student_portal_profiles").select("user_id,student_id,email,status").eq("email",email).limit(2);
      if(portalProfileError)return out({error:"Could not check for an existing student portal link. No new account was created."},500);
      if((portalProfiles||[]).length>1)return out({error:"More than one portal profile uses this email. Ask the Super Admin to reconcile the duplicate before approval."},409);
      const existingPortal=(portalProfiles||[])[0]||null;
      if(existingPortal&&(existingPortal.status!=="active"||!priorCandidate||existingPortal.student_id!==priorCandidate.id))return out({error:"This email is already linked to a different or suspended student portal profile. Ask the Super Admin to reconcile it before approval."},409);
      let portalUserId:string;
      let newlyCreatedAuthUserId:string|null=null;
      if(existingPortal){
        portalUserId=existingPortal.user_id;
      }else{
        const {data:portalAuth,error:portalAuthError}=await db.auth.admin.createUser({email,password:newAccessToken(),email_confirm:false});
        if(portalAuthError||!portalAuth.user)return out({error:"Could not create the secure student portal account. The email may already belong to another account; contact the Super Admin to resolve it."},409);
        portalUserId=portalAuth.user.id;
        newlyCreatedAuthUserId=portalAuth.user.id;
      }
      const initial=await makeStudentPassword(request.reg_no);
      const {data:candidate,error:candidateError}=await db.from("cbt_candidates").upsert({reg_no:request.reg_no,full_name:request.full_name,department:course?.department||"",course_of_study:course?.name||"",level:request.level,session:request.session,academic_year:request.academic_year,photo_url:request.photo_url,phone_number:request.phone_number,email:email,password_hash:request.pin_hash&&request.pin_salt?request.pin_hash:initial.hash,password_salt:request.pin_hash&&request.pin_salt?request.pin_salt:initial.salt,pin_reset_required:!(request.pin_hash&&request.pin_salt),pin_failed_attempts:0,pin_locked_until:null,is_active:true,updated_at:now},{onConflict:"reg_no"}).select("id").single();
      if(candidateError||!candidate){if(newlyCreatedAuthUserId)await db.auth.admin.deleteUser(newlyCreatedAuthUserId);return out({error:"Could not activate the student CBT account."},400);}
      if(existingPortal&&candidate.id!==existingPortal.student_id)return out({error:"The existing portal account does not match the activated student record. Ask the Super Admin to reconcile it."},409);
      if(!existingPortal){
        const {error:portalLinkError}=await db.from("cbt_student_portal_profiles").insert({user_id:portalUserId,student_id:candidate.id,email,status:"active"});
        if(portalLinkError){if(newlyCreatedAuthUserId)await db.auth.admin.deleteUser(newlyCreatedAuthUserId);if(!priorCandidate)await db.from("cbt_candidates").update({is_active:false,updated_at:now}).eq("id",candidate.id);return out({error:"The student CBT account was prepared, but secure portal linking failed. No approval was completed; contact the Super Admin before retrying."},500);}
      }
      const rows=(request.selected_subject_ids||[]).map((subjectId:string)=>({candidate_id:candidate.id,subject_id:subjectId,academic_session:request.session,semester:request.semester||"First Semester"}));
      if(rows.length){const {error:subjectError}=await db.from("cbt_candidate_subjects").upsert(rows,{onConflict:"candidate_id,subject_id,academic_session,semester"});if(subjectError)return out({error:"Portal account created, but subject enrolment needs administrator review."},500);}
    }
    const {data,error}=await db.from("cbt_student_registrations").update({status:b.status,pin_hash:null,pin_salt:null,review_note:String(b.note||"").slice(0,500),reviewed_by:user.id,reviewed_at:now,updated_at:now}).eq("id",id).select("*").single();
    if(error)return out({error:"Could not update registration status."},400);
    await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"student_registration_"+b.status,entity_type:"student_registration",entity_id:id,metadata:{regNo:request.reg_no}});
    return out({registration:data});
  }

  if (req.method === "POST" && route === "admin/academic/staff-invites") {
    const actor=await admin(req);
    if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can generate staff registration links."},403);
    const b=await body(req),role=String(b.role||"");
    const roles=["cbt_coordinator","admissions_officer","lecturer","department_admin","provost"];
    if(!roles.includes(role))return out({error:"Choose a valid staff role."},400);
    const token=newAccessToken(),days=Math.min(30,Math.max(1,Number(b.validDays)||7));
    const levels=Array.isArray(b.assignedLevels)?[...new Set(b.assignedLevels.filter((x:string)=>["100L","200L","300L"].includes(x)))]:["100L","200L","300L"];
    const permissions=Object.fromEntries(["students","courses","assessments","results","admissions","admins","settings","cbt","finance"].map(k=>[k,(ROLE_PERMISSIONS[role]||[]).includes(k)]));
    const {data,error}=await db.from("cbt_staff_invites").insert({token_hash:await hashAccessToken(token),role,assigned_department:String(b.assignedDepartment||"").slice(0,160),assigned_course_id:uuid(b.assignedCourseId)?b.assignedCourseId:null,assigned_levels:levels,permissions,created_by:actor.id,expires_at:new Date(Date.now()+days*86400000).toISOString()}).select("id,role,expires_at").single();
    if(error)return out({error:"Could not create the staff registration link."},500);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"staff_invite_created",entity_type:"staff_invite",entity_id:data.id,metadata:{role,expiresAt:data.expires_at}});
    return out({invite:{...data,token}},201);
  }
  if (req.method === "GET" && route === "admin/academic/students/search") {
    if (forbidden(user, "students")) return out({ error: "You do not have permission to view student profiles." }, 403);
    const term = String(new URL(req.url).searchParams.get("q") || "").trim().slice(0,80);
    if (term.length < 2) return out({ students: [] });
    const escaped = term.replace(/[,%()]/g, " ").replace(/\s+/g, " ").trim();
    if (escaped.length < 2) return out({ students: [] });
    const pattern = `%${escaped}%`;
    const [{ data: byName, error: nameError }, { data: byReg, error: regError }] = await Promise.all([
      db.from("cbt_candidates").select("*").ilike("full_name",pattern).limit(30),
      db.from("cbt_candidates").select("*").ilike("reg_no",pattern).limit(30),
    ]);
    if (nameError || regError) return out({ error: "Could not search student records." }, 500);
    const unique = [...new Map([...(byName||[]),...(byReg||[])].map((s:any)=>[s.id,s])).values()];
    const profile = user.cbtProfile || {};
    const [{ data: courses }, { data: officerAssignments }, { data: teacherAllocations }] = await Promise.all([
      db.from("cbt_courses").select("id,name,code,department"),
      db.from("cbt_exam_officer_assignments").select("course_id,level").eq("user_id",user.id),
      profile.role === "lecturer"
        ? db.from("cbt_subject_teacher_allocations").select("course_id,level,academic_session").eq("teacher_user_id",user.id).eq("is_active",true)
        : Promise.resolve({data:[]}),
    ]);
    const allowedLevels = Array.isArray(profile.assigned_levels) ? profile.assigned_levels : ["100L","200L","300L"];
    const enrolmentRes = unique.length
      ? await db.from("cbt_candidate_subjects").select("candidate_id,subject_id,academic_session,semester").in("candidate_id",unique.map((s:any)=>s.id))
      : {data:[],error:null};
    if(enrolmentRes.error)return out({error:"Could not load student subject enrolments."},500);
    const enrolmentsByStudent = new Map<string,string[]>();
    for(const row of enrolmentRes.data||[]){
      const existing=enrolmentsByStudent.get(row.candidate_id)||[];
      if(!existing.includes(row.subject_id))existing.push(row.subject_id);
      enrolmentsByStudent.set(row.candidate_id,existing);
    }
    const scoped = unique.filter((s:any)=>{
      if (profile.role === "super_admin") return true;
      if (allowedLevels.length && !allowedLevels.includes(s.level)) return false;
      const course = (courses||[]).find((c:any)=>c.name===s.course_of_study || String(c.code||"").toUpperCase()===String(s.course_of_study||"").toUpperCase());
      if (profile.role === "exam_officer" && !(officerAssignments||[]).length) return false;
      if ((officerAssignments||[]).length && !(officerAssignments||[]).some((a:any)=>a.course_id===course?.id&&a.level===s.level)) return false;
      if (profile.assigned_department && s.department!==profile.assigned_department && course?.department!==profile.assigned_department) return false;
      if (profile.assigned_course_id && profile.assigned_course_id!==course?.id) return false;
      if (profile.role === "lecturer" && !(teacherAllocations||[]).some((a:any)=>a.course_id===course?.id&&a.level===s.level&&a.academic_session===s.session)) return false;
      return true;
    });
    const profileRows = await Promise.all(scoped.slice(0,30).map(async (s:any)=>({...publicCandidate(s),id:s.id,isActive:s.is_active,phoneNumber:s.phone_number||"",email:s.email||"",photo:await signedStudentPhoto(s.photo_url),enrolledSubjectIds:enrolmentsByStudent.get(s.id)||[]})));
    return out({ students: profileRows });
  }

  if (route === "admin/public-site-content" && req.method === "GET") {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can manage public website content and maintenance mode." }, 403);
    const { data, error } = await db.from("cbt_settings").select("value").eq("key", "public_site_content").maybeSingle();
    if (error) return out({ error: "Could not load public website content." }, 500);
    return out({ content: data?.value || {} });
  }
  if (route === "admin/public-site-content" && req.method === "PUT") {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can manage public website content and maintenance mode." }, 403);
    const b = await body(req);
    const broadcast = String(b.broadcast || "").trim().slice(0, 500);
    const news = Array.isArray(b.news) ? b.news.slice(0, 30).map((x:any) => ({
      id: String(x.id || crypto.randomUUID()).slice(0, 80),
      tag: String(x.tag || "COLLEGE NEWS").trim().slice(0, 60),
      title: String(x.title || "").trim().slice(0, 180),
      body: String(x.body || "").trim().slice(0, 2500),
      imageUrl: /^https:\/\//i.test(String(x.imageUrl || "")) ? String(x.imageUrl).slice(0, 1000) : "",
      status: x.status === "published" ? "published" : "draft",
      publishedAt: x.status === "published" ? String(x.publishedAt || new Date().toISOString()).slice(0, 40) : null
    })).filter((x:any) => x.title && x.body) : [];
    const noticeBoard = Array.isArray(b.noticeBoard) ? b.noticeBoard.slice(0, 100).map((x:any) => ({
      id: String(x.id || crypto.randomUUID()).slice(0, 80),
      category: ["ADMISSION","RESULTS","NEWS","GENERAL"].includes(x.category) ? x.category : "GENERAL",
      title: String(x.title || "").trim().slice(0, 180),
      body: String(x.body || "").trim().slice(0, 2500),
      session: String(x.session || "").trim().slice(0, 30),
      courses: Array.isArray(x.courses) ? x.courses.slice(0, 30).map((c:any) => String(c).trim().slice(0, 100)).filter(Boolean) : [],
      admissionStatus: ["OPEN","IN_PROGRESS","CLOSED"].includes(x.admissionStatus) ? x.admissionStatus : "IN_PROGRESS",
      status: x.status === "published" ? "published" : "draft",
      publishedAt: x.status === "published" ? String(x.publishedAt || new Date().toISOString()).slice(0, 40) : null
    })).filter((x:any) => x.title && x.body) : [];
    const notifications = Array.isArray(b.notifications) ? b.notifications.slice(0, 50).map((x:any) => ({
      id: String(x.id || crypto.randomUUID()).slice(0, 80),
      title: String(x.title || "").trim().slice(0, 140),
      body: String(x.body || "").trim().slice(0, 1000),
      date: String(x.date || new Date().toISOString().slice(0,10)).slice(0, 20),
      audience: ["all","students","staff","applicants"].includes(x.audience) ? x.audience : "all",
      status: x.status === "published" ? "published" : "draft"
    })).filter((x:any) => x.title && x.body) : [];
    const portalInput = b.portal && typeof b.portal === "object" ? b.portal : {};
    const portal = {
      heroTitle: String(portalInput.heroTitle || "").trim().slice(0, 180),
      heroDescription: String(portalInput.heroDescription || "").trim().slice(0, 500),
      aboutIntro: String(portalInput.aboutIntro || "").trim().slice(0, 1000),
      vision: String(portalInput.vision || "").trim().slice(0, 500),
      mission: String(portalInput.mission || "").trim().slice(0, 500),
      broadcastLabel: String(portalInput.broadcastLabel || "COLLEGE BROADCAST").trim().slice(0, 80)
    };
    const maintenanceInput = b.maintenance && typeof b.maintenance === "object" ? b.maintenance : {};
    const maintenance = {
      enabled: maintenanceInput.enabled === true,
      message: String(maintenanceInput.message || "The RICHEST portal is temporarily unavailable while scheduled maintenance is in progress.").trim().slice(0, 500),
      until: String(maintenanceInput.until || "").slice(0, 40)
    };
    const content = { broadcast, news, noticeBoard, notifications, portal, maintenance, updatedAt: new Date().toISOString() };
    const { error } = await db.from("cbt_settings").upsert({ key:"public_site_content", value:content, updated_by:user.id, updated_at:content.updatedAt }, { onConflict:"key" });
    if (error) return out({ error: "Could not save public website content." }, 500);
    await db.from("cbt_audit_logs").insert({ actor_id:user.id, action:"public_site_content_updated", entity_type:"public_site_content", metadata:{ newsCount:news.length, noticeBoardCount:noticeBoard.length, notificationCount:notifications.length, maintenanceEnabled:maintenance.enabled } });
    return out({ content });
  }

  if (req.method === "GET" && route === "admin/academic/bootstrap") {
    const profile = user.cbtProfile;
    const [courseRes, studentRes, assessmentRes, scoreRes, resultRes, subjectResultRes, letterRes, settingsRes, packageRes, activeSessionRes] = await Promise.all([
      db.from("cbt_courses").select("*").order("name"),
      db.from("cbt_candidates").select("*").order("created_at", { ascending: false }).limit(2000),
      db.from("cbt_assessments").select("*").order("created_at", { ascending: false }).limit(2000),
      db.from("cbt_assessment_scores").select("*").limit(5000),
      db.from("cbt_academic_results").select("*").order("updated_at", { ascending: false }).limit(5000),
      db.from("cbt_subject_results").select("*,cbt_subjects(subject_name,subject_code)").order("updated_at", { ascending: false }).limit(10000),
      db.from("cbt_admission_letters").select("*").order("created_at", { ascending: false }).limit(2000),
      db.from("cbt_settings").select("key,value").in("key", ["grade_bands","admission_template"]),
      db.from("cbt_packages").select("id,assessment_id,windows_versions,mode,status,created_at").order("created_at",{ascending:false}).limit(500),
      db.from("academic_sessions").select("code").eq("status","ACTIVE").eq("is_current",true).maybeSingle(),
    ]);
    if (courseRes.error || studentRes.error || assessmentRes.error || scoreRes.error || resultRes.error || subjectResultRes.error || letterRes.error || settingsRes.error || packageRes.error || activeSessionRes.error) {
      return out({ error: "Could not load academic workspace records." }, 500);
    }
    const course = (courseRes.data || []).find((x: any) => x.id === profile.assigned_course_id);
    const [{ data: officerAssignments }, { data: teacherSubjectAllocations }] = await Promise.all([
      db.from("cbt_exam_officer_assignments").select("course_id,level").eq("user_id",user.id),
      db.from("cbt_subject_teacher_allocations").select("course_id,subject_id,level,academic_session,semester").eq("teacher_user_id",user.id).eq("is_active",true),
    ]);
    const assignedCourseIds = [...new Set((officerAssignments || []).map((x:any)=>x.course_id))];
    const assignedLevels = Array.isArray(profile.assigned_levels) ? profile.assigned_levels : ["100L","200L","300L"];
    const students = (studentRes.data || []).filter((x: any) =>
      (!profile.assigned_course_id || x.course_of_study === course?.name) &&
      (!profile.assigned_department || x.department === profile.assigned_department || assignedCourseIds.length>0) &&
      (!assignedLevels.length || assignedLevels.includes(x.level)) &&
      (!assignedCourseIds.length || officerAssignments.some((a:any)=>a.course_id===courseRes.data?.find((c:any)=>c.name===x.course_of_study)?.id && a.level===x.level)) &&
      (profile.role !== "lecturer" || (teacherSubjectAllocations || []).some((a:any)=>a.course_id===courseRes.data?.find((c:any)=>c.name===x.course_of_study)?.id && a.level===x.level && a.academic_session===x.session))
    );
    const scopedIds = new Set(students.map((x: any) => x.id));
    const allowedCourseIds = new Set((courseRes.data || []).filter((x: any) => !profile.assigned_department || x.department === profile.assigned_department).map((x: any) => x.id));
    const assessments = (assessmentRes.data || []).filter((x: any) =>
      (!profile.assigned_course_id || x.course_id === profile.assigned_course_id) &&
      (!profile.assigned_department || allowedCourseIds.has(x.course_id) || assignedCourseIds.includes(x.course_id)) &&
      (!assignedLevels.length || assignedLevels.includes(x.level)) &&
      (!assignedCourseIds.length || officerAssignments.some((a:any)=>a.course_id===x.course_id && a.level===x.level)) &&
      (profile.role !== "lecturer" || (teacherSubjectAllocations || []).some((a:any)=>a.course_id===x.course_id && a.subject_id===x.subject_id && a.level===x.level && a.academic_session===x.academic_session && a.semester===x.semester))
    );
    const assessmentIds = new Set(assessments.map((x: any) => x.id));
    const packages = (packageRes.data || []).filter((x: any) => assessmentIds.has(x.assessment_id));
    const scores = (scoreRes.data || []).filter((x: any) => scopedIds.has(x.student_id) && assessmentIds.has(x.assessment_id));
    const academicResults = (resultRes.data || []).filter((x: any) => scopedIds.has(x.student_id));
    const subjectResults = (subjectResultRes.data || []).filter((x:any)=>scopedIds.has(x.student_id)&&(!profile.assigned_course_id||x.course_id===profile.assigned_course_id)&&(!assignedCourseIds.length||officerAssignments.some((a:any)=>a.course_id===x.course_id&&a.level===x.level))&&(profile.role!=="lecturer"||(teacherSubjectAllocations||[]).some((a:any)=>a.course_id===x.course_id&&a.subject_id===x.subject_id&&a.level===x.level&&a.academic_session===x.academic_session&&a.semester===x.semester)));
    const admissionLetters = (letterRes.data || []).filter((x: any) => scopedIds.has(x.student_id));
    const { count: adminCount } = await db.from("cbt_admin_profiles").select("user_id", { count: "exact", head: true }).eq("status", "active");
    let adminAccounts: any[] = [];
    if (profile.role === "super_admin") {
      const { data: profiles, error: profilesError } = await db.from("cbt_admin_profiles").select("*").order("created_at", { ascending: false });
      if (profilesError) return out({ error: "Could not load administrator accounts." }, 500);
      adminAccounts = await Promise.all((profiles || []).map(async (p: any) => {
        const [{ data: authData }, { data: assignments }] = await Promise.all([
          db.auth.admin.getUserById(p.user_id),
          db.from("cbt_exam_officer_assignments").select("course_id,level").eq("user_id",p.user_id),
        ]);
        const { data: signed } = p.photo_path ? await db.storage.from("officer-avatars").createSignedUrl(p.photo_path,3600) : {data:null};
        return { ...p, email: authData?.user?.email || "", photo_url: signed?.signedUrl || null, assignments: assignments || [] };
      }));
    }
    const { data: allTeacherAllocations } = await db.from("cbt_subject_teacher_allocations").select("id,teacher_user_id,subject_id,course_id,level,academic_session,semester,is_active,created_at").order("created_at",{ascending:false}).limit(1000);
    const teacherAllocations = (allTeacherAllocations || []).filter((x:any) => profile.role === "super_admin" || profile.role === "admin" || profile.role === "exam_officer" ? true : x.teacher_user_id === user.id);
    const { data: profilePhoto } = profile.photo_path ? await db.storage.from("officer-avatars").createSignedUrl(profile.photo_path, 3600) : { data: null };
    return out({
      profile: { userId: user.id, email: user.email, role: profile.role, displayName: profile.display_name, staffId: profile.staff_id || null, phone: profile.phone || '', photoUrl: profilePhoto?.signedUrl || null, status: profile.status, assignedDepartment: profile.assigned_department, assignedCourseId: profile.assigned_course_id, assignedLevels, permissions: profile.permissions },
      courses: (courseRes.data || []).filter((x:any)=>profile.role==="super_admin" || (assignedCourseIds.length ? assignedCourseIds.includes(x.id) : ((!profile.assigned_course_id && !profile.assigned_department) || x.id===profile.assigned_course_id || x.department===profile.assigned_department))), students: students.map((x: any) => ({ ...publicCandidate(x), id: x.id, isActive: x.is_active })),
      studentIds: students.map((x: any) => ({ regNo: x.reg_no, id: x.id })), adminCount: adminCount || 0,
      assessments, scores, academicResults, subjectResults, admissionLetters, packages, adminAccounts, teacherAllocations,
      activeAcademicSession: activeSessionRes.data?.code || null,
      settings: {
        gradeBands: settingsRes.data?.find((x: any) => x.key === "grade_bands")?.value || [],
        admissionTemplate: settingsRes.data?.find((x: any) => x.key === "admission_template")?.value || {},
      },
      permissions: Object.fromEntries(["students","courses","assessments","results","admissions","admins","settings","cbt"].map((k) => [k, can(user,k)])),
    });
  }

  if (req.method === "POST" && route === "admin/academic/courses") {
    if (forbidden(user, "courses")) return out({ error: "You do not have permission to manage courses." }, 403);
    const b = await body(req), code = String(b.code || "").trim().toUpperCase().slice(0, 16), name = String(b.name || "").trim().slice(0, 160);
    if (!code || !name) return out({ error: "Course code and course name are required." }, 400);
    if (user.cbtProfile.assigned_department && String(b.department || "") !== user.cbtProfile.assigned_department) return out({ error: "This account is restricted to its assigned department." }, 403);
    if (user.cbtProfile.assigned_course_id) return out({ error: "Course creation is not available to course-scoped administrators." }, 403);
    const durationYears = b.durationYears === undefined || b.durationYears === null || b.durationYears === "" ? null : Number(b.durationYears);
    if (durationYears !== null && (!Number.isInteger(durationYears) || durationYears < 1 || durationYears > 10)) return out({ error: "Programme duration must be a whole number from 1 to 10 years." }, 400);
    const { data, error } = await db.from("cbt_courses").insert({ code, name, department: String(b.department || "Health Science and Technology").slice(0,160), description: String(b.description || "").slice(0,1000), faculty_name: String(b.facultyName || "").trim().slice(0,160) || null, department_code: String(b.departmentCode || "").trim().toUpperCase().slice(0,16) || null, official_programme_code: String(b.officialProgrammeCode || "").trim().toUpperCase().slice(0,32) || null, qualification: String(b.qualification || "").trim().slice(0,80) || null, duration_years: durationYears, levels: Array.isArray(b.levels) ? b.levels.filter((x: string) => ["100L","200L","300L"].includes(x)) : ["100L","200L","300L"] }).select("*").single();
    if (error) return out({ error: error.code === "23505" ? "That course code or name already exists." : "Could not create course." }, 400);
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "academic_course_created", entity_type: "course", entity_id: data.id });
    return out({ course: data });
  }
  const courseRoute = route.match(/^admin\/academic\/courses\/([0-9a-f-]+)$/i);
  if (req.method === "PUT" && courseRoute && uuid(courseRoute[1])) {
    if (forbidden(user, "courses")) return out({ error: "You do not have permission to manage courses." }, 403);
    const b = await body(req), patch: any = { updated_at: new Date().toISOString() };
    const { data: currentCourse } = await db.from("cbt_courses").select("id,department").eq("id", courseRoute[1]).maybeSingle();
    if (!currentCourse) return out({ error: "Course was not found." }, 404);
    if (user.cbtProfile.assigned_course_id && currentCourse.id !== user.cbtProfile.assigned_course_id) return out({ error: "This account is restricted to its assigned course." }, 403);
    if (user.cbtProfile.assigned_department && currentCourse.department !== user.cbtProfile.assigned_department) return out({ error: "This account is restricted to its assigned department." }, 403);
    if (b.department !== undefined && user.cbtProfile.assigned_department && b.department !== user.cbtProfile.assigned_department) return out({ error: "You cannot move a course outside your assigned department." }, 403);
    if (b.code !== undefined) patch.code = String(b.code).trim().toUpperCase().slice(0,16);
    if (b.name !== undefined) patch.name = String(b.name).trim().slice(0,160);
    if (b.department !== undefined) patch.department = String(b.department).slice(0,160);
    if (b.description !== undefined) patch.description = String(b.description).slice(0,1000);
    if (b.facultyName !== undefined) patch.faculty_name = String(b.facultyName || "").trim().slice(0,160) || null;
    if (b.departmentCode !== undefined) patch.department_code = String(b.departmentCode || "").trim().toUpperCase().slice(0,16) || null;
    if (b.officialProgrammeCode !== undefined) patch.official_programme_code = String(b.officialProgrammeCode || "").trim().toUpperCase().slice(0,32) || null;
    if (b.qualification !== undefined) patch.qualification = String(b.qualification || "").trim().slice(0,80) || null;
    if (b.durationYears !== undefined) {
      const durationYears = b.durationYears === null || b.durationYears === "" ? null : Number(b.durationYears);
      if (durationYears !== null && (!Number.isInteger(durationYears) || durationYears < 1 || durationYears > 10)) return out({ error: "Programme duration must be a whole number from 1 to 10 years." }, 400);
      patch.duration_years = durationYears;
    }
    if (b.isActive !== undefined) patch.is_active = Boolean(b.isActive);
    const { data, error } = await db.from("cbt_courses").update(patch).eq("id", courseRoute[1]).select("*").single();
    if (error) return out({ error: "Could not update course." }, 400);
    return out({ course: data });
  }

  if (req.method === "POST" && route === "admin/academic/students/import") {
    if (forbidden(user, "students")) return out({ error: "You do not have permission to import student records." }, 403);
    const b = await body(req), rows = Array.isArray(b.rows) ? b.rows : [];
    if (!rows.length) return out({ error: "Upload a CSV file containing student rows." }, 400);
    if (rows.length > 500) return out({ error: "Import is limited to 500 students per batch. Split the CSV into smaller files." }, 400);
    const { data: courseRows, error: courseError } = await db.from("cbt_courses").select("id,name,code,department,is_active");
    if (courseError) return out({ error: "Could not load the official course register." }, 500);
    const courseMap = new Map<string, any>();
    for (const c of courseRows || []) {
      if (c.is_active !== false) {
        courseMap.set(String(c.name || "").trim().toLowerCase(), c);
        courseMap.set(String(c.code || "").trim().toLowerCase(), c);
      }
    }
    const seen = new Set<string>(), validRows: any[] = [], rowErrors: any[] = [];
    for (let i = 0; i < rows.length; i++) {
      const item = rows[i] || {}, reg = cleanReg(item.regNo || item.registrationNumber || item.reg_no || item.matricNo);
      const name = String(item.name || item.fullName || item.full_name || "").trim().slice(0, 200);
      const level = String(item.level || "").trim();
      const session = String(item.session || item.academicSession || item.academic_session || "").trim().slice(0, 80);
      const courseText = String(item.course || item.courseOfStudy || item.course_of_study || item.courseCode || item.course_code || "").trim().toLowerCase();
      const course = courseMap.get(courseText);
      let issue = "";
      if (!reg) issue = "Registration number is missing.";
      else if (seen.has(reg)) issue = "Duplicate registration number in this CSV.";
      else if (!name) issue = "Student full name is missing.";
      else if (!course) issue = "Course name/code does not match an active course.";
      else if (!["100L", "200L", "300L"].includes(level)) issue = "Level must be 100L, 200L or 300L.";
      else if (!session) issue = "Academic session is missing.";
      else if (!await inCourseLevelScope(user, course.id, level)) issue = "Student is outside this account's assigned course/level.";
      if (reg) seen.add(reg);
      if (issue) {
        rowErrors.push({ row: i + 2, regNo: reg || "", error: issue });
        continue;
      }
      const photo = String(item.photoUrl || item.photo_url || "").trim();
      validRows.push({
        reg_no: reg, full_name: name, department: course.department || course.name,
        course_of_study: course.name, level, session,
        academic_year: String(item.academicYear || item.academic_year || session).trim().slice(0, 80),
        photo_url: /^https?:\/\//i.test(photo) ? photo.slice(0, 2000) : "",
        is_active: item.isActive === false || String(item.isActive).toLowerCase() === "false" ? false : true,
        updated_at: new Date().toISOString(),
      });
    }
    let imported: any[] = [];
    if (validRows.length) {
      const { data, error } = await db.from("cbt_candidates").upsert(validRows, { onConflict: "reg_no" }).select("id,reg_no");
      if (error) return out({ error: "Student import failed. No rows were confirmed as imported. Check duplicate registration numbers and database constraints." }, 400);
      imported = data || [];
      await db.from("cbt_audit_logs").insert({
        actor_id: user.id, action: "academic_students_csv_imported", entity_type: "student_import",
        metadata: { submitted: rows.length, imported: imported.length, rejected: rowErrors.length },
      });
    }
    return out({ ok: true, submitted: rows.length, imported: imported.length, rejected: rowErrors.length, rowErrors });
  }

  if (req.method === "POST" && route === "admin/academic/students") {
    if (forbidden(user, "students")) return out({ error: "You do not have permission to manage student records." }, 403);
    const b = await body(req), reg = cleanReg(b.regNo), name = String(b.name || "").trim().slice(0,200), level = String(b.level || "");
    if (!reg || !name || !uuid(b.courseId) || !["100L","200L","300L"].includes(level) || !String(b.session || "").trim()) return out({ error: "Registration number, name, valid course, level and session are required." }, 400);
    const { data: course } = await db.from("cbt_courses").select("id,name,department").eq("id", b.courseId).maybeSingle();
    if (!course) return out({ error: "Selected Health Science course was not found." }, 404);
    const courseName = course.name;
    if (user.cbtProfile.assigned_course_id && user.cbtProfile.assigned_course_id !== course?.id) return out({ error: "This account is restricted to its assigned course." }, 403);
    if (user.cbtProfile.assigned_department && course?.department !== user.cbtProfile.assigned_department) return out({ error: "This account is restricted to its assigned department." }, 403);
    const row = { reg_no: reg, full_name: name, department: course?.department || String(b.department || courseName).slice(0,160), course_of_study: courseName, level, session: String(b.session).slice(0,80), academic_year: String(b.academicYear || b.session).slice(0,80), photo_url: String(b.photo || "").slice(0,2000), is_active: b.isActive !== false, updated_at: new Date().toISOString() };
    const { data, error } = await db.from("cbt_candidates").upsert(row, { onConflict: "reg_no" }).select("*").single();
    if (error) return out({ error: "Could not save student record. Check that the registration number is unique." }, 400);
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "academic_student_saved", entity_type: "student", entity_id: data.id, metadata: { regNo: reg } });
    return out({ student: { ...publicCandidate(data), id: data.id, isActive: data.is_active }, studentId: data.id });
  }
  const studentRoute = route.match(/^admin\/academic\/students\/([^/]+)$/);
  if (studentRoute && req.method === "DELETE") {
    if (forbidden(user, "students")) return out({ error: "You do not have permission to deactivate students." }, 403);
    const reg = cleanReg(decodeURIComponent(studentRoute[1]));
    const { data: student } = await db.from("cbt_candidates").select("id,course_of_study,department").eq("reg_no",reg).maybeSingle();
    if (!student) return out({ error: "Student record was not found." }, 404);
    const { data: studentCourse } = await db.from("cbt_courses").select("id,department,name").eq("name",student.course_of_study).maybeSingle();
    if (user.cbtProfile.assigned_course_id && studentCourse?.id !== user.cbtProfile.assigned_course_id) return out({ error: "This account is restricted to its assigned course." }, 403);
    if (user.cbtProfile.assigned_department && student.department !== user.cbtProfile.assigned_department) return out({ error: "This account is restricted to its assigned department." }, 403);
    const { data: candidate } = await db.from("cbt_candidates").select("course_of_study,department").eq("reg_no",reg).maybeSingle();
    if (!candidate || !await inStudentScope(user,candidate)) return out({ error: "Student is outside your assigned course or department." }, 403);
    const { error } = await db.from("cbt_candidates").update({ is_active: false, updated_at: new Date().toISOString() }).eq("reg_no", reg);
    if (error) return out({ error: "Could not deactivate student record." }, 400);
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "academic_student_deactivated", entity_type: "student", entity_id: reg });
    return out({ ok: true });
  }

  if (req.method === "POST" && route === "admin/academic/assessments") {
    if (forbidden(user, "assessments")) return out({ error: "You do not have permission to manage assessments." }, 403);
    const b = await body(req);
    if (!String(b.title || "").trim() || !uuid(b.courseId) || !["Classwork","Assignment","Test (CA)","Semester Exam"].includes(b.assessmentType) || !["100L","200L","300L"].includes(b.level) || !String(b.academicSession || "").trim() || !(Number(b.maxMarks) > 0)) return out({ error: "Enter a title, course, level, session, assessment type and valid maximum marks." }, 400);
    if (user.cbtProfile.assigned_course_id && user.cbtProfile.assigned_course_id !== b.courseId) return out({ error: "This account is restricted to its assigned course." }, 403);
    const { data: assessmentCourse } = await db.from("cbt_courses").select("department").eq("id", b.courseId).maybeSingle();
    if (!assessmentCourse) return out({ error: "Selected course was not found." }, 404);
    if (!uuid(b.subjectId)) return out({error:"Select the official subject for this assessment."},400);
    if (b.subjectId) {
      const {data: linkedSubject} = await db.from("cbt_subjects").select("id,course_id,level,academic_session,semester").eq("id",b.subjectId).maybeSingle();
      if (!linkedSubject || linkedSubject.course_id !== b.courseId || linkedSubject.level !== b.level || linkedSubject.academic_session !== String(b.academicSession).trim() || linkedSubject.semester !== String(b.semester || "First Semester")) return out({error:"Selected subject must match the assessment course, level, session and semester."},400);
    }
    if (user.cbtProfile.assigned_department && assessmentCourse.department !== user.cbtProfile.assigned_department) return out({ error: "This account is restricted to its assigned department." }, 403);
    if (!await inCourseLevelScope(user,b.courseId,b.level)) return out({ error: "This assessment level is outside your assigned course/level scope." }, 403);
    const questions = Array.isArray(b.questions) ? b.questions : [];
    const allowedTypes = ["Classwork", "Assignment", "Test (CA)", "Semester Exam"];
    if (!allowedTypes.includes(String(b.assessmentType || ""))) return out({ error: "Assessment type must be Classwork, Assignment, Test (CA), or Semester Exam." }, 400);
    if (questions.length > 200 || questions.some((q: any) => !q || typeof q.text !== "string" || !q.text.trim() || !Array.isArray(q.options) || q.options.length !== 5 || !q.options.every((v: any) => typeof v === "string" && v.trim()) || !Number.isInteger(q.answer) || q.answer < 0 || q.answer > 4)) return out({ error: "Each objective question must contain exactly five complete options A–E and one valid correct answer." }, 400);
    if (b.assessmentType === "Semester Exam" && !questions.length) return out({ error: "A Semester Exam requires at least one objective A–E question." }, 400);
    if (b.subjectId && ["Classwork","Assignment","Test (CA)"].includes(b.assessmentType)) {
      if (Number(b.maxMarks) > 30) return out({error:"A subject-linked C/A assessment cannot exceed 30 marks."},400);
      const {data:caAssessments,error:caReadError}=await db.from("cbt_assessments").select("max_marks").eq("subject_id",b.subjectId).eq("course_id",b.courseId).eq("level",b.level).eq("academic_session",String(b.academicSession).trim()).eq("semester",String(b.semester || "First Semester")).in("assessment_type",["Classwork","Assignment","Test (CA)"]);
      if(caReadError)return out({error:"Could not verify the subject's C/A mark allocation."},500);
      const allocated=(caAssessments||[]).reduce((sum:number,row:any)=>sum+Number(row.max_marks||0),0);
      if(allocated+Number(b.maxMarks)>30)return out({error:"Combined C/A allocation cannot exceed 30 marks across Test, Assignment and Classwork."},400);
    } else if (b.subjectId && b.assessmentType==="Semester Exam" && Number(b.maxMarks)!==70) return out({error:"A subject-linked Semester Exam maximum must be exactly 70."},400);
    const assessmentTitle = String(b.title).trim().slice(0,200);
    const inferredComponent = String(b.resultComponent || (/\\bca[ _-]*1\\b|first ca/i.test(assessmentTitle) ? "CA1" : /\\bca[ _-]*2\\b|second ca/i.test(assessmentTitle) ? "CA2" : /exam/i.test(assessmentTitle) ? "EXAM" : /classwork/i.test(assessmentTitle) ? "CLASSWORK" : ""));
    const row: any = { title: assessmentTitle, result_component: ["CLASSWORK","CA1","CA2","EXAM"].includes(inferredComponent) ? inferredComponent : null, subject_id: uuid(b.subjectId) ? b.subjectId : null, course_id: b.courseId, assessment_type: b.assessmentType, level: b.level, academic_session: String(b.academicSession).slice(0,80), semester: String(b.semester || "First Semester").slice(0,40), duration_minutes: b.durationMinutes ? Math.max(1,Math.min(600,Number(b.durationMinutes))) : null, max_marks: Number(b.maxMarks), shuffle_questions: Boolean(b.shuffleQuestions), shuffle_options: Boolean(b.shuffleOptions), max_attempts: Math.max(1,Math.min(10,Number(b.maxAttempts)||1)), status: ["Active","Scheduled","Closed"].includes(b.status) ? b.status : "Scheduled", starts_at: b.startsAt || null, ends_at: b.endsAt || null, instructions: String(b.instructions || "").slice(0,2000), cbt_questions: questions, cbt_package_status: questions.length ? "pending_approval" : "not_required", created_by: user.id, updated_at: new Date().toISOString() };
    const { data, error } = await db.from("cbt_assessments").insert(row).select("*").single();
    if (error) return out({ error: "Could not create assessment." }, 400);
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "academic_assessment_created", entity_type: "assessment", entity_id: data.id });
    return out({ assessment: data });
  }
  const assessmentRoute = route.match(/^admin\/academic\/assessments\/([0-9a-f-]+)$/i);
  if (assessmentRoute && req.method === "PUT" && uuid(assessmentRoute[1])) {
    if (forbidden(user, "assessments")) return out({ error: "You do not have permission to edit assessments." }, 403);
    const b = await body(req), patch: any = { updated_at: new Date().toISOString() };
    const { data: currentAssessment } = await db.from("cbt_assessments").select("course_id,level,subject_id,academic_session,semester,assessment_type").eq("id",assessmentRoute[1]).maybeSingle();
    if (!currentAssessment) return out({ error: "Assessment was not found." }, 404);
    if (!await inCourseLevelScope(user,currentAssessment.course_id,currentAssessment.level)) return out({ error: "This assessment is outside your assigned course/level scope." }, 403);
    if (user.cbtProfile.assigned_course_id && currentAssessment.course_id !== user.cbtProfile.assigned_course_id) return out({ error: "This account is restricted to its assigned course." }, 403);
    if (user.cbtProfile.assigned_department) {
      const { data: scopeCourse } = await db.from("cbt_courses").select("department").eq("id",currentAssessment.course_id).maybeSingle();
      if (scopeCourse?.department !== user.cbtProfile.assigned_department) return out({ error: "This account is restricted to its assigned department." }, 403);
    }
    if (b.title !== undefined) patch.title = String(b.title).trim().slice(0,200);
    if (b.status !== undefined && ["Active","Scheduled","Closed"].includes(b.status)) patch.status = b.status;
    if (b.durationMinutes !== undefined) patch.duration_minutes = b.durationMinutes ? Math.max(1,Math.min(600,Number(b.durationMinutes))) : null;
    if (b.maxMarks !== undefined) {
      if (user.cbtProfile.role !== "super_admin") return out({error:"Only the Super Admin can change assessment mark allocations."},403);
      const proposed=Number(b.maxMarks);
      if(!Number.isFinite(proposed)||proposed<=0)return out({error:"Enter a valid maximum mark."},400);
      if(currentAssessment.subject_id && ["Classwork","Assignment","Test (CA)"].includes(currentAssessment.assessment_type)){
        if(proposed>30)return out({error:"A subject-linked C/A assessment cannot exceed 30 marks."},400);
        const {data:otherCa,error:otherCaError}=await db.from("cbt_assessments").select("max_marks").eq("subject_id",currentAssessment.subject_id).eq("course_id",currentAssessment.course_id).eq("level",currentAssessment.level).eq("academic_session",currentAssessment.academic_session).eq("semester",currentAssessment.semester).in("assessment_type",["Classwork","Assignment","Test (CA)"]).neq("id",assessmentRoute[1]);
        if(otherCaError)return out({error:"Could not verify the subject's C/A allocation."},500);
        const allocated=(otherCa||[]).reduce((sum:number,row:any)=>sum+Number(row.max_marks||0),0);
        if(allocated+proposed>30)return out({error:"Combined C/A allocation cannot exceed 30 marks across Test, Assignment and Classwork."},400);
      } else if(currentAssessment.subject_id && currentAssessment.assessment_type==="Semester Exam"&&proposed!==70)return out({error:"A subject-linked Semester Exam maximum must remain 70."},400);
      patch.max_marks=proposed;
    }
    const { data, error } = await db.from("cbt_assessments").update(patch).eq("id", assessmentRoute[1]).select("*").single();
    if (error) return out({ error: "Could not update assessment." }, 400);
    return out({ assessment: data });
  }

  const packageApprovalRoute = route.match(/^admin\/academic\/assessments\/([0-9a-f-]+)\/approve-package$/i);
  if (req.method === "POST" && packageApprovalRoute && uuid(packageApprovalRoute[1])) {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can approve CBT packages." }, 403);
    const { data: assessment, error } = await db.from("cbt_assessments").select("id,cbt_package_status").eq("id",packageApprovalRoute[1]).maybeSingle();
    if (error || !assessment) return out({ error: "Assessment was not found." }, 404);
    if (assessment.cbt_package_status !== "pending_approval") return out({ error: "Only assessments awaiting approval can be approved." }, 409);
    const { data: approvalDetails } = await db.from("cbt_assessments").select("cbt_questions").eq("id",assessment.id).single();
    if (!Array.isArray(approvalDetails?.cbt_questions) || !approvalDetails.cbt_questions.length) return out({ error: "Add at least one valid CBT question before requesting approval." }, 409);
    const { error: updateError } = await db.from("cbt_assessments").update({ cbt_package_status: "approved", cbt_approved_by: user.id, cbt_approved_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id",assessment.id);
    if (updateError) return out({ error: "Could not approve this CBT package request." }, 400);
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "cbt_package_approved", entity_type: "assessment", entity_id: assessment.id });
    return out({ ok: true, status: "approved" });
  }

  const packageDownloadRoute = route.match(/^admin\/academic\/packages\/([0-9a-f-]+)$/i);
  if (req.method === "GET" && packageDownloadRoute && uuid(packageDownloadRoute[1])) {
    if (forbidden(user, "cbt")) return out({ error: "You do not have permission to download CBT packages." }, 403);
    const { data: saved } = await db.from("cbt_packages").select("id,assessment_id,package_payload").eq("id",packageDownloadRoute[1]).maybeSingle();
    if (!saved) return out({ error: "CBT package was not found." }, 404);
    const { data: assessment } = await db.from("cbt_assessments").select("course_id,level,cbt_courses(department)").eq("id",saved.assessment_id).maybeSingle();
    const packageCourse = Array.isArray(assessment?.cbt_courses) ? assessment.cbt_courses[0] : assessment?.cbt_courses;
    if (!assessment || !await inCourseLevelScope(user,assessment.course_id,assessment.level) || (user.cbtProfile.assigned_course_id && user.cbtProfile.assigned_course_id !== assessment.course_id) || (user.cbtProfile.assigned_department && user.cbtProfile.assigned_department !== packageCourse?.department)) return out({ error: "This package is outside your assigned course or department." }, 403);
    return out({ payload: saved.package_payload });
  }

  const packageGenerateRoute = route.match(/^admin\/academic\/assessments\/([0-9a-f-]+)\/generate-package$/i);
  if (req.method === "POST" && packageGenerateRoute && uuid(packageGenerateRoute[1])) {
    if (forbidden(user, "cbt")) return out({ error: "You do not have permission to generate CBT packages." }, 403);
    const b = await body(req);
    const versions = Array.isArray(b.windowsVersions) ? [...new Set(b.windowsVersions.map((v: any) => String(v)))] : [];
    const allowedVersions = ["Windows 7","Windows 8","Windows 8.1","Windows 10","Windows 11"];
    if (!versions.length || versions.some((v: string) => !allowedVersions.includes(v)) || !["online","offline","both"].includes(b.mode)) return out({ error: "Choose supported Windows versions and Online, Offline or Both mode." }, 400);
    const { data: assessment } = await db.from("cbt_assessments").select("*,cbt_courses(name,code,department)").eq("id",packageGenerateRoute[1]).maybeSingle();
    if (!assessment) return out({ error: "Assessment was not found." }, 404);
    if (!await inCourseLevelScope(user,assessment.course_id,assessment.level)) return out({error:"This package is outside your assigned course/level scope."},403);
    if (assessment.cbt_package_status !== "approved" && assessment.cbt_package_status !== "generated") return out({ error: "The Super Admin must approve this assessment before a Windows package can be generated." }, 409);
    if (!Array.isArray(assessment.cbt_questions) || !assessment.cbt_questions.length) return out({ error: "Add CBT questions and correct answer keys before generating the package." }, 400);
    if (assessment.cbt_questions.some((q: any) => !q || typeof q.text !== "string" || !Array.isArray(q.options) || q.options.length < 2 || !Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length)) return out({ error: "The saved CBT question set is invalid." }, 400);
    const course = Array.isArray(assessment.cbt_courses) ? assessment.cbt_courses[0] : assessment.cbt_courses;
    if (!course) return out({ error: "Course details could not be loaded." }, 400);
    if (user.cbtProfile.assigned_course_id && user.cbtProfile.assigned_course_id !== assessment.course_id) return out({ error: "This account is restricted to its assigned course." }, 403);
    if (user.cbtProfile.assigned_department && user.cbtProfile.assigned_department !== course.department) return out({ error: "This account is restricted to its assigned department." }, 403);
    const { data: enrolled, error: studentError } = await db.from("cbt_candidates").select("reg_no,full_name,department,course_of_study,level,session,academic_year,photo_url").eq("course_of_study",course.name).eq("level",assessment.level).eq("session",assessment.academic_session).eq("is_active",true).order("reg_no").limit(2000);
    if (studentError) return out({ error: "Could not load the enrolled students for this assessment." }, 500);
    const settings=b.packageSettings&&typeof b.packageSettings==="object"?b.packageSettings:{};
    const duration=Math.max(1,Math.min(600,Number(settings.duration)||assessment.duration_minutes||30));
    const selectedLevels=Array.isArray(settings.levels)?[...new Set(settings.levels.map((v:any)=>String(v)))]:[assessment.level];
    const allowedLevels=["100L","200L","300L"];
    if(!selectedLevels.length||selectedLevels.some((v:string)=>!allowedLevels.includes(v)))return out({error:"Select valid student levels."},400);
    if(settings.department&&settings.department!==course.department)return out({error:"The selected department does not match the assessment course."},400);
    const requestedRegNos = Array.isArray(b.studentRegNos) ? [...new Set(b.studentRegNos.map((v: any) => String(v || "").trim().toUpperCase()).filter(Boolean))] : null;
    if (!requestedRegNos?.length) return out({ error: "Select at least one eligible student for this CBT package." }, 400);
    const {data:eligibleRows,error:eligibleError}=await db.from("cbt_candidates").select("reg_no,full_name,department,course_of_study,level,session,academic_year,photo_url").eq("course_of_study",course.name).eq("department",course.department).in("level",selectedLevels).eq("session",assessment.academic_session).eq("is_active",true).order("reg_no").limit(2000);
    if(eligibleError)return out({error:"Could not load students in the selected department and levels."},500);
    const selectedRows = (eligibleRows||[]).filter((s:any)=>requestedRegNos.includes(String(s.reg_no).toUpperCase()));
    if (selectedRows.length !== requestedRegNos.length) return out({ error: "One or more selected students are not active in this department, level and academic session." }, 400);
    const candidates = selectedRows.map((s: any) => ({ regNo: s.reg_no, name: s.full_name, department: s.department, courseOfStudy: s.course_of_study, level: s.level, session: s.session, academicYear: s.academic_year, photoUrl: s.photo_url || null }));
    if (!candidates.length) return out({ error: "No active students are registered for this course and level. Register students before generating the package." }, 409);
    const exam = { id: assessment.id, title: assessment.title, course: course.name, department:course.department, levels:selectedLevels, kind: assessment.assessment_type === "Semester Exam" ? "Examination" : "Test", duration, passMark: 50, maxAttempts:assessment.max_attempts||1, shuffleQuestions:Boolean(assessment.shuffle_questions), shuffleOptions:Boolean(assessment.shuffle_options), startsAt:assessment.starts_at||null, endsAt:assessment.ends_at||null, malpracticeGuards:Array.isArray(settings.guards)?settings.guards.filter((x:any)=>["tab_hidden","window_blur","fullscreen_exit","copy_attempt","paste_attempt","context_menu","developer_tools_shortcut"].includes(x)):[], malpracticeNotifications:settings.notifications!==false, autoSubmission:settings.autoSubmit!==false, autoLogout:settings.autoLogout!==false, questions: assessment.cbt_questions, assigned: candidates.map((s: any) => s.regNo), status: "Published" };
    const runtimeTargets = { legacyElectron22: versions.some((v: string) => ["Windows 7","Windows 8","Windows 8.1"].includes(v)), modernElectron: versions.some((v: string) => ["Windows 10","Windows 11"].includes(v)) };
    const compatibility = runtimeTargets.legacyElectron22 && runtimeTargets.modernElectron ? "legacy-and-modern-installers-required" : runtimeTargets.legacyElectron22 ? "legacy-electron-22-required" : "modern-electron";
    if (b.mode === "online" || b.mode === "both") {
      const { error: cloudExamError } = await db.from("cbt_exams").upsert({
        id: assessment.id, title: assessment.title, course: course.name, kind: exam.kind,
        duration_minutes: exam.duration, pass_mark: exam.passMark, questions: exam.questions,
        shuffle_questions:exam.shuffleQuestions, shuffle_options:exam.shuffleOptions, max_attempts:exam.maxAttempts,
        starts_at:exam.startsAt, ends_at:exam.endsAt,
        malpractice_guards:exam.malpracticeGuards,malpractice_notifications:exam.malpracticeNotifications,
        auto_submission:exam.autoSubmission,auto_logout:exam.autoLogout,
        assigned_reg_nos: exam.assigned, status: "Published", created_by: user.id, updated_at: new Date().toISOString()
      }, { onConflict: "id" });
      if (cloudExamError) return out({ error: "Could not publish this approved assessment to the secure online CBT service." }, 400);
    }
    const payload = b.mode === "online"
      ? { format: "RICHEST_CBT_ONLINE_PACKAGE", version: 1, school: "HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY, KANO", exportedAt: new Date().toISOString(), windowsVersions: versions, mode: b.mode, compatibility, runtimeTargets, examId: exam.id, assignedStudentCount: candidates.length, delivery: "secure-cloud" }
      : { format: "RICHEST_CBT_EXAM_PACKAGE", version: 1, school: "HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY, KANO", exportedAt: new Date().toISOString(), windowsVersions: versions, mode: b.mode, compatibility, runtimeTargets, exam, candidates };
    const { data: saved, error: saveError } = await db.from("cbt_packages").insert({ assessment_id: assessment.id, windows_versions: versions, mode: b.mode, package_payload: payload, created_by: user.id, approved_by: assessment.cbt_approved_by }).select("id,assessment_id,windows_versions,mode,status,created_at").single();
    if (saveError) return out({ error: "Could not save the generated CBT package." }, 400);
    await db.from("cbt_assessments").update({ cbt_package_status: "generated", updated_at: new Date().toISOString() }).eq("id",assessment.id);
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "cbt_package_generated", entity_type: "cbt_package", entity_id: saved.id, metadata: { assessmentId: assessment.id, windowsVersions: versions, mode: b.mode, studentCount: candidates.length } });
    return out({ package: saved, payload: b.mode === "online" ? null : payload, onlinePublished: b.mode === "online" || b.mode === "both" });
  }


  if(req.method==="GET"&&route==="admin/academic/teachers"){
    if(!["super_admin","admin","exam_officer"].includes(user.cbtProfile.role))return out({error:"Only authorised academic administrators can view the teacher directory."},403);
    const {data,error}=await db.from("cbt_admin_profiles").select("user_id,display_name,staff_id,assigned_department,role,status").in("role",["lecturer","teacher"]).eq("status","active").order("display_name");
    if(error)return out({error:"Could not load active teachers."},500);
    return out({teachers:data||[]});
  }
  if (req.method === "POST" && route === "admin/academic/allocations") {
    if (!["super_admin","admin","exam_officer"].includes(user.cbtProfile.role)) return out({ error: "Only authorised academic administrators can allocate subjects to teachers." }, 403);
    const b = await body(req);
    if (!uuid(b.teacherUserId) || !uuid(b.subjectId) || !uuid(b.courseId) || !["100L","200L","300L"].includes(b.level) || !String(b.academicSession||"").trim()) return out({ error: "Select a teacher, subject, course, level and academic session." }, 400);
    const [{ data: teacher }, { data: subject }] = await Promise.all([
      db.from("cbt_admin_profiles").select("user_id,role,status").eq("user_id",b.teacherUserId).maybeSingle(),
      db.from("cbt_subjects").select("id,course_id,level,academic_session,is_active").eq("id",b.subjectId).maybeSingle(),
    ]);
    if (!await inCourseLevelScope(user,b.courseId,b.level)) return out({error:"This course and level are outside your authorised academic scope."},403);
    if (!teacher || teacher.status !== "active" || !["lecturer","teacher"].includes(teacher.role)) return out({ error: "Select an active Lecturer/Teacher account." }, 400);
    if (!subject || subject.course_id !== b.courseId || subject.level !== b.level || subject.is_active === false || !["All Sessions",String(b.academicSession)].includes(String(subject.academic_session))) return out({ error: "The selected subject is not active for this course, level and academic session." }, 400);
    const allocation = { teacher_user_id:b.teacherUserId, subject_id:b.subjectId, course_id:b.courseId, level:b.level, academic_session:String(b.academicSession).slice(0,80), semester:String(b.semester||"First Semester"), is_active:true, allocated_by:user.id, updated_at:new Date().toISOString() };
    const { data, error } = await db.from("cbt_subject_teacher_allocations").upsert(allocation,{onConflict:"teacher_user_id,subject_id,level,academic_session,semester"}).select("*").single();
    if (error) return out({ error:"Could not save teacher subject allocation." },400);
    await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"result_subject_allocated",entity_type:"teacher_allocation",entity_id:data.id,metadata:{teacherUserId:b.teacherUserId,subjectId:b.subjectId,level:b.level,session:b.academicSession}});
    return out({ allocation:data });
  }
  const allocationRoute = route.match(/^admin\/academic\/allocations\/([0-9a-f-]+)$/i);
  if (req.method === "DELETE" && allocationRoute && uuid(allocationRoute[1])) {
    if (!["super_admin","admin","exam_officer"].includes(user.cbtProfile.role)) return out({ error:"Only authorised academic administrators can remove allocations." },403);
    const { error } = await db.from("cbt_subject_teacher_allocations").update({is_active:false,updated_at:new Date().toISOString()}).eq("id",allocationRoute[1]);
    if (error) return out({error:"Could not deactivate teacher allocation."},400);
    await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"result_subject_allocation_removed",entity_type:"teacher_allocation",entity_id:allocationRoute[1]});
    return out({ok:true});
  }

  if (req.method === "POST" && route === "admin/academic/scores/bulk") {
    if (forbidden(user,"results")) return out({error:"You do not have permission to enter results."},403);
    const b = await body(req), rows = Array.isArray(b.rows) ? b.rows : [];
    if (!uuid(b.assessmentId) || !rows.length || rows.length > 500) return out({error:"Select an assessment and upload between 1 and 500 score rows."},400);
    const {data: assessment} = await db.from("cbt_assessments").select("*").eq("id",b.assessmentId).maybeSingle();
    if (!assessment) return out({error:"Assessment not found."},404);
    const {data: course} = await db.from("cbt_courses").select("name,department").eq("id",assessment.course_id).maybeSingle();
    if (!course) return out({error:"Assessment course was not found."},404);
    if (user.cbtProfile.role === "lecturer") {
      if (!assessment.subject_id) return out({error:"This assessment must be linked to an official subject before a lecturer can enter scores."},400);
      let allocationQuery = db.from("cbt_subject_teacher_allocations").select("id").eq("teacher_user_id",user.id).eq("course_id",assessment.course_id).eq("subject_id",assessment.subject_id).eq("level",assessment.level).eq("academic_session",assessment.academic_session).eq("semester",assessment.semester).eq("is_active",true);
      const {data: allocation} = await allocationQuery.limit(1).maybeSingle();
      if (!allocation) return out({error:"This assessment is not included in your subject allocation."},403);
    }
    const {data: students} = await db.from("cbt_candidates").select("id,reg_no,course_of_study,department,level,session").in("reg_no",rows.map((x:any)=>cleanReg(x.regNo||x.registrationNumber)).filter(Boolean));
    const byReg = new Map((students||[]).map((s:any)=>[s.reg_no,s]));
    const enrolmentRes=(assessment.subject_id&&(students||[]).length)
      ? await db.from("cbt_candidate_subjects").select("candidate_id,subject_id").in("candidate_id",(students||[]).map((s:any)=>s.id)).eq("academic_session",assessment.academic_session)
      : {data:[],error:null};
    if(enrolmentRes.error)return out({error:"Could not verify registered subjects for bulk score entry."},500);
    const enrolmentsByStudent=new Map<string,string[]>();
    for(const row of enrolmentRes.data||[]){const ids=enrolmentsByStudent.get(row.candidate_id)||[];ids.push(row.subject_id);enrolmentsByStudent.set(row.candidate_id,ids);}
    const errors:any[]=[]; let saved=0;
    for (let i=0;i<rows.length;i++) {
      const row=rows[i]||{}, reg=cleanReg(row.regNo||row.registrationNumber), student=byReg.get(reg), score=Number(row.score);
      let issue="";
      if(!student) issue="Registration number not found.";
      else if(student.level!==assessment.level || student.session!==assessment.academic_session || student.course_of_study!==course.name) issue="Student does not match assessment course, level and session.";
      else if(assessment.subject_id&&(enrolmentsByStudent.get(student.id)||[]).length&&!(enrolmentsByStudent.get(student.id)||[]).includes(assessment.subject_id)) issue="Subject is not included in the student's approved subject registration.";
      else if(!Number.isFinite(score)||score<0||score>Number(assessment.max_marks)) issue="Score is outside the permitted range.";
      else if(user.cbtProfile.assigned_course_id && user.cbtProfile.assigned_course_id!==assessment.course_id) issue="Outside your assigned course.";
      else if(user.cbtProfile.assigned_department && user.cbtProfile.assigned_department!==course.department) issue="Outside your assigned department.";
      if(!issue){
        const component=String(assessment.result_component||"").toUpperCase();
        const isCa=component==="CA1"||component==="CA2"||["Test (CA)","Classwork","Assignment"].includes(assessment.assessment_type);
        const isExam=component==="EXAM"||assessment.assessment_type==="Semester Exam";
        if(isCa||isExam){
          const [{data:scopeAssessments,error:scopeError},{data:scopeScores,error:scoreReadError}]=await Promise.all([
            db.from("cbt_assessments").select("id,assessment_type,result_component").eq("course_id",assessment.course_id).eq("level",assessment.level).eq("academic_session",assessment.academic_session).eq("semester",assessment.semester).eq("subject_id",assessment.subject_id),
            db.from("cbt_assessment_scores").select("assessment_id,score").eq("student_id",student.id),
          ]);
          if(scopeError||scoreReadError)issue="Could not verify combined C/A and examination limits.";
          else{
            const ids=new Set((scopeAssessments||[]).filter((a:any)=>{const c=String(a.result_component||"").toUpperCase();return isCa?(c==="CA1"||c==="CA2"||["Test (CA)","Classwork","Assignment"].includes(a.assessment_type)):(c==="EXAM"||a.assessment_type==="Semester Exam");}).map((a:any)=>a.id));
            const previous=(scopeScores||[]).filter((x:any)=>ids.has(x.assessment_id)&&x.assessment_id!==assessment.id).reduce((n:number,x:any)=>n+Number(x.score||0),0);
            const cap=isCa?30:70;
            if(previous+score>cap)issue=(isCa?"Combined C/A":"Combined Semester Examination")+" score cannot exceed "+cap+" marks.";
          }
        }
      }
      if(issue){errors.push({row:i+2,regNo:reg,error:issue});continue;}
      const {data:existing}=await db.from("cbt_academic_results").select("status,is_locked").eq("student_id",student.id).eq("course_id",assessment.course_id).eq("level",assessment.level).eq("academic_session",assessment.academic_session).eq("semester",assessment.semester).maybeSingle();
      if(existing?.is_locked || (existing && existing.status!=="Draft")){errors.push({row:i+2,regNo:reg,error:"Result is submitted, approved, published or locked."});continue;}
      if(assessment.subject_id){
        const {data:subjectResult}=await db.from("cbt_subject_results").select("status,is_locked").eq("student_id",student.id).eq("subject_id",assessment.subject_id).eq("academic_session",assessment.academic_session).eq("semester",assessment.semester).maybeSingle();
        if(subjectResult?.is_locked||(subjectResult&&subjectResult.status!=="Draft")){errors.push({row:i+2,regNo:reg,error:"Subject result is already submitted, approved, published or locked."});continue;}
      }
      const {error:saveError}=await db.from("cbt_assessment_scores").upsert({assessment_id:assessment.id,student_id:student.id,score,remarks:String(row.remarks||"").slice(0,500),entered_by:user.id,updated_at:new Date().toISOString()},{onConflict:"assessment_id,student_id"});
      if(saveError){errors.push({row:i+2,regNo:reg,error:"Could not save score."});continue;}
      const calculated=await recalculateAcademicAggregate(assessment,student,user.id);
      if((calculated as any).error){errors.push({row:i+2,regNo:reg,error:(calculated as any).error});continue;}
      saved++;
    }
    await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"academic_scores_bulk_imported",entity_type:"assessment",entity_id:assessment.id,metadata:{submitted:rows.length,saved,rejected:errors.length}});
    return out({submitted:rows.length,saved,rejected:errors.length,errors});
  }

  if (req.method === "POST" && route === "admin/academic/results/workflow") {
    const b=await body(req), action=String(b.action||""), ids=Array.isArray(b.resultIds)?b.resultIds.filter(uuid):[];
    if(!ids.length || ids.length>500 || !["submit","approve","publish","unpublish","lock","unlock"].includes(action)) return out({error:"Select result records and a valid workflow action."},400);
    const role=user.cbtProfile.role;
    if(action==="submit" && forbidden(user,"results")) return out({error:"You do not have permission to submit results."},403);
    if(["approve","publish","unpublish","lock"].includes(action) && !["super_admin","admin","exam_officer"].includes(role)) return out({error:"Only authorised examination administrators can perform this action."},403);
    if(action==="unlock" && role!=="super_admin") return out({error:"Only the Super Admin can unlock official results."},403);
    const {data:records,error:readError}=await db.from("cbt_academic_results").select("id,student_id,course_id,level,academic_session,semester,status,is_locked").in("id",ids);
    if(readError || !records?.length) return out({error:"Selected result records could not be loaded."},400);
    if(role!=="super_admin"){
      for(const r of records){
        if(!await inCourseLevelScope(user,r.course_id,r.level))return out({error:"One or more selected results are outside your authorised course/level scope."},403);
      }
    }
    if(role==="lecturer"){
      for(const r of records){
        const {data:allocation}=await db.from("cbt_subject_teacher_allocations").select("id").eq("teacher_user_id",user.id).eq("course_id",r.course_id).eq("level",r.level).eq("academic_session",r.academic_session).eq("semester",r.semester).eq("is_active",true).limit(1).maybeSingle();
        if(!allocation)return out({error:"One or more selected results are outside your allocated subjects/classes."},403);
      }
    }
    const transitions:any={submit:{from:["Draft"],to:"Submitted"},approve:{from:["Submitted"],to:"Approved"},publish:{from:["Approved"],to:"Published"},unpublish:{from:["Published"],to:"Approved"}};
    if(transitions[action] && records.some((r:any)=>!transitions[action].from.includes(r.status))) return out({error:"Workflow transition is not valid. Results must move Draft → Submitted → Approved → Published."},409);
    if(action==="submit"){
      for(const r of records){
        const completeness=await validateStudentSubjectScores(r);
        if((completeness as any).error)return out({error:(completeness as any).error},500);
        if((completeness as any).missing)return out({error:"Cannot submit this class result yet. "+(completeness as any).missing+" subject assessment score(s) are missing for one or more selected students."},409);
      }
    }
    if(action==="lock" && records.some((r:any)=>!["Approved","Published"].includes(r.status))) return out({error:"Only approved or published results can be locked."},409);
    if(action==="unlock" && records.some((r:any)=>!r.is_locked)) return out({error:"One or more selected results are not locked."},409);
    const patch:any={updated_at:new Date().toISOString(),updated_by:user.id};
    if(action==="submit"){patch.status="Submitted";patch.submitted_at=new Date().toISOString();}
    if(action==="approve"){patch.status="Approved";patch.approved_by=user.id;patch.approved_at=new Date().toISOString();}
    if(action==="publish"){patch.status="Published";patch.published_at=new Date().toISOString();}
    if(action==="unpublish"){patch.status="Approved";patch.published_at=null;}
    if(action==="lock"){patch.is_locked=true;patch.locked_at=new Date().toISOString();}
    if(action==="unlock"){patch.is_locked=false;patch.locked_at=null;}
    const {data,error}=await db.from("cbt_academic_results").update(patch).in("id",ids).select("id");
    if(error)return out({error:"Could not apply result workflow action."},400);
    const subjectPatch:any={updated_at:new Date().toISOString(),updated_by:user.id};
    if(patch.status)subjectPatch.status=patch.status;
    if(patch.submitted_at)subjectPatch.submitted_at=patch.submitted_at;
    if(patch.approved_by)subjectPatch.approved_by=patch.approved_by;
    if(patch.approved_at)subjectPatch.approved_at=patch.approved_at;
    if(patch.published_at!==undefined)subjectPatch.published_at=patch.published_at;
    if(patch.is_locked!==undefined)subjectPatch.is_locked=patch.is_locked;
    if(patch.locked_at!==undefined)subjectPatch.locked_at=patch.locked_at;
    for(const r of records){
      const {error:subjectWorkflowError}=await db.from("cbt_subject_results").update(subjectPatch).eq("student_id",r.student_id).eq("course_id",r.course_id).eq("level",r.level).eq("academic_session",r.academic_session).eq("semester",r.semester);
      if(subjectWorkflowError)return out({error:"Academic result updated, but subject result workflow sync failed."},500);
    }
    if(action==="publish"){
      const seen=new Set<string>();
      for(const r of records){
        const key=[r.course_id,r.level,r.academic_session,r.semester].join("|");
        if(!seen.has(key)){seen.add(key);const positionResult=await recalculateClassPositions(r);if((positionResult as any).error)return out({error:(positionResult as any).error},500);}
      }
      const {data:subjectScopes}=await db.from("cbt_subject_results").select("subject_id,course_id,level,academic_session,semester").in("student_id",records.map((r:any)=>r.student_id)).eq("status","Published");
      const seenSubjects=new Set<string>();
      for(const r of subjectScopes||[]){
        const key=[r.subject_id,r.course_id,r.level,r.academic_session,r.semester].join("|");
        if(seenSubjects.has(key))continue;seenSubjects.add(key);
        const positionResult=await recalculateSubjectPositions(r);
        if((positionResult as any).error)return out({error:(positionResult as any).error},500);
      }
    }
    await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"academic_results_"+action,entity_type:"results_batch",metadata:{resultIds:ids}});
    return out({updated:data?.length||0,action});
  }

  if (req.method === "POST" && route === "admin/academic/results/remarks") {
    if(forbidden(user,"results"))return out({error:"You do not have permission to update result remarks."},403);
    const b=await body(req);
    if(!uuid(b.resultId))return out({error:"Select a valid result."},400);
    const {data:current}=await db.from("cbt_academic_results").select("id,student_id,course_id,level,academic_session,semester,status,is_locked").eq("id",b.resultId).maybeSingle();
    if(!current)return out({error:"Result not found."},404);
    if(current.is_locked || !["Draft","Submitted"].includes(current.status))return out({error:"This result is locked or has already been approved."},409);
    const {data:subjectRows}=await db.from("cbt_subject_results").select("id,status,is_locked").eq("student_id",current.student_id).eq("course_id",current.course_id).eq("level",current.level).eq("academic_session",current.academic_session).eq("semester",current.semester);
    if((subjectRows||[]).some((r:any)=>r.is_locked||!["Draft","Submitted"].includes(r.status)))return out({error:"One or more subject results are locked or have already been approved."},409);
    if(user.cbtProfile.role==="lecturer"){
      const {data:allocation}=await db.from("cbt_subject_teacher_allocations").select("id").eq("teacher_user_id",user.id).eq("course_id",current.course_id).eq("level",current.level).eq("academic_session",current.academic_session).eq("semester",current.semester).eq("is_active",true).limit(1).maybeSingle();
      if(!allocation)return out({error:"This result is outside your allocated class."},403);
    }
    const affective=b.affectiveRatings&&typeof b.affectiveRatings==="object"?b.affectiveRatings:{};
    const psychomotor=b.psychomotorRatings&&typeof b.psychomotorRatings==="object"?b.psychomotorRatings:{};
    const allowed=["Excellent","Very Good","Good","Fair","Poor"];
    if([...Object.values(affective),...Object.values(psychomotor)].some((v:any)=>!allowed.includes(String(v))))return out({error:"Behaviour ratings must use the approved rating scale."},400);
    const patch:any={affective_ratings:affective,psychomotor_ratings:psychomotor,teacher_remarks:String(b.teacherRemarks||"").slice(0,1000),updated_by:user.id,updated_at:new Date().toISOString()};
    if(["super_admin","admin","exam_officer"].includes(user.cbtProfile.role))patch.principal_remarks=String(b.principalRemarks||"").slice(0,1000);
    const {data,error}=await db.from("cbt_academic_results").update(patch).eq("id",b.resultId).select("*").single();
    if(error)return out({error:"Could not save result remarks and behavioural ratings."},400);
    const subjectPatch:any={affective_ratings:affective,psychomotor_ratings:psychomotor,teacher_remarks:patch.teacher_remarks,updated_by:user.id,updated_at:new Date().toISOString()};
    if(patch.principal_remarks!==undefined)subjectPatch.principal_remarks=patch.principal_remarks;
    const {error:subjectRemarkError}=await db.from("cbt_subject_results").update(subjectPatch).eq("student_id",current.student_id).eq("course_id",current.course_id).eq("level",current.level).eq("academic_session",current.academic_session).eq("semester",current.semester);
    if(subjectRemarkError)return out({error:"Overall remarks saved, but subject remarks could not be synchronised."},500);
    await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"academic_result_remarks_saved",entity_type:"result",entity_id:b.resultId});
    return out({result:data});
  }

  if (req.method === "POST" && route === "admin/academic/result-pins") {
    if(!["super_admin","admin","exam_officer"].includes(user.cbtProfile.role))return out({error:"Only authorised administrators can issue result checker PINs."},403);
    const b=await body(req),studentId=uuid(b.studentId)?b.studentId:null;
    const session=String(b.academicSession||"").trim().slice(0,80),level=String(b.level||"").trim(),courseId=uuid(b.courseId)?b.courseId:null;
    if(!studentId||!session||!courseId||!["100L","200L","300L"].includes(level))return out({error:"Select one student, course, academic session and valid level."},400);
    if(!await inCourseLevelScope(user,courseId,level))return out({error:"This course and level are outside your authorised academic scope."},403);
    const [{data:student},{data:course}]=await Promise.all([
      db.from("cbt_candidates").select("id,reg_no,full_name,course_of_study,department,level,session,is_active").eq("id",studentId).maybeSingle(),
      db.from("cbt_courses").select("id,name").eq("id",courseId).maybeSingle(),
    ]);
    if(!student||!student.is_active||!course||student.course_of_study!==course.name||student.level!==level||student.session!==session)return out({error:"The selected student does not match the chosen course, level and session."},400);
    if(!await inStudentScope(user,student))return out({error:"Student is outside your authorised academic scope."},403);
    const pin=Array.from(crypto.getRandomValues(new Uint8Array(8))).map(x=>String(x%10)).join("");
    const {salt,hash}=await makeStudentPassword(pin);
    const {data,error}=await db.from("cbt_result_checker_pins").insert({student_id:student.id,pin_hash:hash,pin_salt:salt,pin_last4:pin.slice(-4),academic_session:session,level,course_id:courseId,max_uses:Math.max(1,Math.min(5,Number(b.maxUses)||1)),expires_at:b.expiresAt?new Date(b.expiresAt).toISOString():null,created_by:user.id}).select("id").single();
    if(error)return out({error:"Could not issue the student-specific result PIN."},500);
    await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"result_checker_pin_issued",entity_type:"result_checker_pin",entity_id:data.id,metadata:{studentId:student.id,regNo:student.reg_no,session,level}});
    return out({issued:[{id:data.id,pin,regNo:student.reg_no,studentName:student.full_name||"",academicSession:session,level}],warning:"This PIN is linked to this registration number only. It is displayed once; download and distribute securely."});
  }

  if (req.method === "POST" && route === "admin/academic/scores/pair") {
    if (forbidden(user, "results")) return out({ error: "You do not have permission to enter scores." }, 403);
    const b = await body(req), caScore = Number(b.caScore), examScore = Number(b.examScore);
    if (!uuid(b.caAssessmentId) || !uuid(b.examAssessmentId) || !uuid(b.studentId) ||
        !Number.isFinite(caScore) || !Number.isFinite(examScore) || caScore < 0 || caScore > 30 || examScore < 0 || examScore > 70) {
      return out({ error: "Enter a valid C/A mark from 0–30 and Exam mark from 0–70." }, 400);
    }
    const [{ data: ca }, { data: exam }, { data: student }] = await Promise.all([
      db.from("cbt_assessments").select("*").eq("id",b.caAssessmentId).maybeSingle(),
      db.from("cbt_assessments").select("*").eq("id",b.examAssessmentId).maybeSingle(),
      db.from("cbt_candidates").select("*").eq("id",b.studentId).maybeSingle(),
    ]);
    if (!ca || !exam || !student) return out({ error: "C/A assessment, Exam assessment or student record was not found." }, 404);
    const sameScope = ca.subject_id && ca.subject_id === exam.subject_id && ca.course_id === exam.course_id &&
      ca.level === exam.level && ca.academic_session === exam.academic_session && ca.semester === exam.semester;
    if (!sameScope || ca.assessment_type !== "Test (CA)" || exam.assessment_type !== "Semester Exam" ||
        Number(ca.max_marks) !== 30 || Number(exam.max_marks) !== 70 ||
        !String(ca.title||"").startsWith("Academic Score Entry") || !String(exam.title||"").startsWith("Academic Score Entry")) {
      return out({ error: "The selected score records are not the official C/A 30 + Exam 70 pair for this subject." }, 400);
    }
    const { data: scoreCourse } = await db.from("cbt_courses").select("name,department").eq("id",exam.course_id).maybeSingle();
    if (!scoreCourse || exam.level !== student.level || exam.academic_session !== student.session || student.course_of_study !== scoreCourse.name) {
      return out({ error: "The student does not match this subject's course, level and academic session." }, 400);
    }
    if (user.cbtProfile.assigned_course_id && exam.course_id !== user.cbtProfile.assigned_course_id) return out({ error: "This account is restricted to its assigned course." }, 403);
    if (user.cbtProfile.assigned_department && scoreCourse.department !== user.cbtProfile.assigned_department) return out({ error: "This account is restricted to its assigned department." }, 403);
    if (!await inCourseLevelScope(user,exam.course_id,exam.level)) return out({ error: "This course or level is outside your assigned scope." }, 403);
    const [{ data: overall }, { data: subjectResult }] = await Promise.all([
      db.from("cbt_academic_results").select("status,is_locked").eq("student_id",student.id).eq("course_id",exam.course_id).eq("level",exam.level).eq("academic_session",exam.academic_session).eq("semester",exam.semester).maybeSingle(),
      db.from("cbt_subject_results").select("status,is_locked").eq("student_id",student.id).eq("subject_id",exam.subject_id).eq("academic_session",exam.academic_session).eq("semester",exam.semester).maybeSingle(),
    ]);
    if (overall?.is_locked || (overall && overall.status !== "Draft") || subjectResult?.is_locked || (subjectResult && subjectResult.status !== "Draft")) {
      return out({ error: "This result has been submitted, approved, published or locked." }, 409);
    }
    if (user.cbtProfile.role === "lecturer") {
      const { data: allocation } = await db.from("cbt_subject_teacher_allocations").select("id")
        .eq("teacher_user_id",user.id).eq("course_id",exam.course_id).eq("subject_id",exam.subject_id)
        .eq("level",exam.level).eq("academic_session",exam.academic_session).eq("semester",exam.semester)
        .eq("is_active",true).limit(1).maybeSingle();
      if (!allocation) return out({ error: "This subject is not included in your teaching allocation." }, 403);
    }
    const { error: pairError } = await db.rpc("richest_save_academic_score_pair", {
      p_ca_assessment_id: ca.id, p_exam_assessment_id: exam.id, p_student_id: student.id,
      p_ca_score: caScore, p_exam_score: examScore, p_actor_id: user.id,
      p_remarks: String(b.remarks || "").slice(0,500),
    });
    if (pairError) return out({ error: "Could not save the C/A and Exam marks together. No partial score pair was saved." }, 400);
    const recalculated = await recalculateAcademicAggregate(exam,student,user.id);
    if ((recalculated as any).error) return out({ error: (recalculated as any).error }, 409);
    const result = (recalculated as any).result;
    await db.from("cbt_audit_logs").insert({ actor_id:user.id,action:"academic_score_pair_saved",entity_type:"result",entity_id:result.id,metadata:{regNo:student.reg_no,subjectId:exam.subject_id,caAssessmentId:ca.id,examAssessmentId:exam.id} });
    return out({ scoreSaved:true, pairSavedAtomically:true, result });
  }

  if (req.method === "POST" && route === "admin/academic/scores") {
    if (forbidden(user, "results")) return out({ error: "You do not have permission to enter scores." }, 403);
    const b = await body(req), score = Number(b.score);
    if (!uuid(b.assessmentId) || !uuid(b.studentId) || !Number.isFinite(score) || score < 0) return out({ error: "Select an assessment and student, then enter a valid score." }, 400);
    const [{ data: assessment }, { data: student }] = await Promise.all([
      db.from("cbt_assessments").select("*").eq("id", b.assessmentId).maybeSingle(),
      db.from("cbt_candidates").select("*").eq("id", b.studentId).maybeSingle(),
    ]);
    if (!assessment || !student) return out({ error: "Assessment or student record was not found." }, 404);
    if(assessment.subject_id){
      const {data:enrolments,error:enrolmentError}=await db.from("cbt_candidate_subjects").select("subject_id").eq("candidate_id",student.id).eq("academic_session",assessment.academic_session);
      if(enrolmentError)return out({error:"Could not verify the student's registered subjects."},500);
      if((enrolments||[]).length&&!(enrolments||[]).some((x:any)=>x.subject_id===assessment.subject_id))return out({error:"This subject is not included in the student's approved subject registration."},403);
    }
    if (score > Number(assessment.max_marks)) return out({ error: "Score cannot exceed the assessment maximum marks." }, 400);
    const component=String(assessment.result_component||"").toUpperCase();
    const isCa=component==="CA1"||component==="CA2"||["Test (CA)","Classwork","Assignment"].includes(assessment.assessment_type);
    const isExam=component==="EXAM"||assessment.assessment_type==="Semester Exam";
    if(isCa||isExam){
      const [{data:scopeAssessments,error:scopeError},{data:scopeScores,error:scopeScoreError}]=await Promise.all([
        db.from("cbt_assessments").select("id,assessment_type,result_component,subject_id").eq("course_id",assessment.course_id).eq("level",assessment.level).eq("academic_session",assessment.academic_session).eq("semester",assessment.semester).eq("subject_id",assessment.subject_id),
        db.from("cbt_assessment_scores").select("assessment_id,score").eq("student_id",student.id),
      ]);
      if(scopeError||scopeScoreError)return out({error:"Could not validate the student's combined C/A and examination limits."},500);
      const scopedIds=new Set((scopeAssessments||[]).filter((a:any)=>{
        const c=String(a.result_component||"").toUpperCase();
        return isCa?(c==="CA1"||c==="CA2"||["Test (CA)","Classwork","Assignment"].includes(a.assessment_type)):(c==="EXAM"||a.assessment_type==="Semester Exam");
      }).map((a:any)=>a.id));
      const previous=(scopeScores||[]).filter((x:any)=>scopedIds.has(x.assessment_id)&&x.assessment_id!==assessment.id).reduce((n:number,x:any)=>n+Number(x.score||0),0);
      const cap=isCa?30:70;
      if(previous+score>cap)return out({error:(isCa?"Combined C/A":"Combined Semester Examination")+" score cannot exceed "+cap+" marks. Reduce the entered score or correct an earlier assessment."},400);
      if(Number(assessment.max_marks)>cap)return out({error:(isCa?"C/A":"Semester Examination")+" assessment maximum cannot exceed "+cap+" marks. Update the assessment maximum first."},400);
    }
    const { data: scoreCourse } = await db.from("cbt_courses").select("name,department").eq("id", assessment.course_id).maybeSingle();
    if (assessment.level !== student.level || assessment.academic_session !== student.session || student.course_of_study !== scoreCourse?.name) return out({ error: "The student does not match this assessment's course, level and session." }, 400);
    if (user.cbtProfile.assigned_course_id && assessment.course_id !== user.cbtProfile.assigned_course_id) return out({ error: "This account is restricted to its assigned course." }, 403);
    if (user.cbtProfile.assigned_department && scoreCourse?.department !== user.cbtProfile.assigned_department) return out({ error: "This account is restricted to its assigned department." }, 403);
    const { data: existingResult } = await db.from("cbt_academic_results").select("status,is_locked").eq("student_id",student.id).eq("course_id",assessment.course_id).eq("level",assessment.level).eq("academic_session",assessment.academic_session).eq("semester",assessment.semester).maybeSingle();
    if (existingResult?.is_locked || (existingResult && existingResult.status !== "Draft")) return out({error:"This result has been submitted, approved, published or locked."},409);
    if(assessment.subject_id){
      const {data:subjectResult}=await db.from("cbt_subject_results").select("status,is_locked").eq("student_id",student.id).eq("subject_id",assessment.subject_id).eq("academic_session",assessment.academic_session).eq("semester",assessment.semester).maybeSingle();
      if(subjectResult?.is_locked||(subjectResult&&subjectResult.status!=="Draft"))return out({error:"This subject result has been submitted, approved, published or locked."},409);
    }
    if (user.cbtProfile.role === "lecturer") {
      if (!assessment.subject_id) return out({error:"This assessment must be linked to an official subject before a lecturer can enter scores."},400);
      let allocationQuery = db.from("cbt_subject_teacher_allocations").select("id").eq("teacher_user_id",user.id).eq("course_id",assessment.course_id).eq("subject_id",assessment.subject_id).eq("level",assessment.level).eq("academic_session",assessment.academic_session).eq("semester",assessment.semester).eq("is_active",true);
      const {data: allocation} = await allocationQuery.limit(1).maybeSingle();
      if (!allocation) return out({error:"This assessment is not included in your subject allocation."},403);
    }
    const { error: scoreError } = await db.from("cbt_assessment_scores").upsert({ assessment_id: assessment.id, student_id: student.id, score, remarks: String(b.remarks || "").slice(0,500), entered_by: user.id, updated_at: new Date().toISOString() }, { onConflict: "assessment_id,student_id" });
    if (scoreError) return out({ error: "Could not save assessment score." }, 400);
    const recalculated = await recalculateAcademicAggregate(assessment,student,user.id);
    if ((recalculated as any).error) return out({error:(recalculated as any).error},409);
    const result = (recalculated as any).result;
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "academic_score_saved", entity_type: "result", entity_id: result.id, metadata: { regNo: student.reg_no, assessmentId: assessment.id } });
    return out({ scoreSaved: true, result });
  }

  if (req.method === "POST" && route === "admin/academic/results/publish") {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can publish official academic results." }, 403);
    const b = await body(req), ids = Array.isArray(b.resultIds) ? b.resultIds.filter(uuid) : [];
    if (!ids.length) return out({ error: "Select at least one result to publish." }, 400);
    const { data: gradeSetting } = await db.from("cbt_settings").select("value").eq("key","grade_bands").maybeSingle();
    if (!Array.isArray(gradeSetting?.value) || gradeSetting.value.length === 0) return out({ error: "Configure the College-approved A–F grade boundaries in System Settings before publishing official results." }, 400);
    const { data: selectedRows, error: selectedError } = await db.from("cbt_academic_results").select("id,student_id,grade,status,course_id,level,academic_session,semester").in("id",ids);
    if (selectedError || (selectedRows || []).length !== ids.length) return out({error:"Some selected results could not be loaded."},400);
    if ((selectedRows || []).some((x: any) => x.status !== "Approved")) return out({error:"Results must be submitted and approved before they can be published. Use the Draft → Submitted → Approved workflow first."},409);
    if ((selectedRows || []).some((x: any) => !x.grade)) return out({ error: "Some selected results do not yet have a configured grade. Update the grade policy and recalculate before publishing." }, 400);
    const { data, error } = await db.from("cbt_academic_results").update({ status: "Published", published_at: new Date().toISOString(), updated_by: user.id, updated_at: new Date().toISOString() }).in("id", ids).select("id");
    if (error) return out({ error: "Could not publish selected results." }, 400);
    for(const r of selectedRows||[]){
      const {error:subjectPublishError}=await db.from("cbt_subject_results").update({status:"Published",published_at:new Date().toISOString(),updated_by:user.id,updated_at:new Date().toISOString()}).eq("student_id",r.student_id).eq("course_id",r.course_id).eq("level",r.level).eq("academic_session",r.academic_session).eq("semester",r.semester);
      if(subjectPublishError)return out({error:"Overall results published, but subject results could not be published."},500);
    }
    const seenScopes=new Set<string>();
    for(const r of selectedRows||[]){
      const key=[r.course_id,r.level,r.academic_session,r.semester].join("|");
      if(seenScopes.has(key))continue;seenScopes.add(key);
      const positionResult=await recalculateClassPositions(r);
      if((positionResult as any).error)return out({error:(positionResult as any).error},500);
    }
    const {data:subjectScopes}=await db.from("cbt_subject_results").select("subject_id,course_id,level,academic_session,semester").in("student_id",(selectedRows||[]).map((r:any)=>r.student_id)).eq("status","Published");
    const seenSubjects=new Set<string>();
    for(const r of subjectScopes||[]){
      const key=[r.subject_id,r.course_id,r.level,r.academic_session,r.semester].join("|");
      if(seenSubjects.has(key))continue;seenSubjects.add(key);
      const positionResult=await recalculateSubjectPositions(r);
      if((positionResult as any).error)return out({error:(positionResult as any).error},500);
    }
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "academic_results_published", entity_type: "results_batch", metadata: { resultIds: ids } });
    return out({ published: data?.length || 0 });
  }

  if (req.method === "POST" && route === "admin/academic/admissions") {
    if (forbidden(user, "admissions")) return out({ error: "You do not have permission to issue admission letters." }, 403);
    const b = await body(req), reg = cleanReg(b.regNo);
    if (!reg || !uuid(b.courseId) || !["100L","200L","300L"].includes(b.entryLevel) || !String(b.academicSession || "").trim()) return out({ error: "Select a student, course, entry level and academic session." }, 400);
    const [{ data: student }, { data: course }] = await Promise.all([
      db.from("cbt_candidates").select("id,reg_no,full_name,course_of_study,department").eq("reg_no", reg).maybeSingle(),
      db.from("cbt_courses").select("id,name,department").eq("id", b.courseId).maybeSingle(),
    ]);
    if (!student || !course) return out({ error: "Student or course was not found." }, 404);
    if (student.course_of_study !== course.name) return out({ error: "The selected course does not match the student's registered course." }, 400);
    if (user.cbtProfile.assigned_course_id && user.cbtProfile.assigned_course_id !== course.id) return out({ error: "This account is restricted to its assigned course." }, 403);
    if (user.cbtProfile.assigned_department && user.cbtProfile.assigned_department !== course.department) return out({ error: "This account is restricted to its assigned department." }, 403);
    const { data: templateRow } = await db.from("cbt_settings").select("value").eq("key","admission_template").maybeSingle();
    const template = templateRow?.value || {};
    const reference = "RICHEST/ADM/" + new Date().getFullYear() + "/" + crypto.randomUUID().slice(0,8).toUpperCase();
    const { data, error } = await db.from("cbt_admission_letters").insert({
      reference_no: reference, student_id: student.id, course_id: course.id, entry_level: b.entryLevel,
      academic_session: String(b.academicSession).slice(0,80), letter_date: b.letterDate || new Date().toISOString().slice(0,10),
      signatory_name: String(b.signatoryName || template.signatoryName || "The Registrar").slice(0,160), signatory_title: String(b.signatoryTitle || template.signatoryTitle || "Registrar").slice(0,100),
      status: "Issued", template_data: template, created_by: user.id,
    }).select("*").single();
    if (error) return out({ error: "Could not issue admission letter." }, 400);
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "admission_letter_issued", entity_type: "admission_letter", entity_id: data.id, metadata: { referenceNo: reference, regNo: reg } });
    return out({ letter: data, student, course });
  }

  if (route === "admin/academic/settings" && req.method === "GET") {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can manage academic settings." }, 403);
    const { data, error } = await db.from("cbt_settings").select("key,value").in("key", ["grade_bands","admission_template"]);
    if (error) return out({ error: "Could not load academic settings." }, 500);
    return out({ gradeBands: data?.find((x: any) => x.key === "grade_bands")?.value || [], admissionTemplate: data?.find((x: any) => x.key === "admission_template")?.value || {} });
  }
  if (route === "admin/academic/settings" && req.method === "PUT") {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can change academic settings." }, 403);
    const b = await body(req), bands = Array.isArray(b.gradeBands) ? b.gradeBands : [];
    const grades = ["A","B","C","D","E","F"];
    if (bands.some((x: any) => !grades.includes(x.grade) || !Number.isFinite(Number(x.minimum)) || Number(x.minimum) < 0 || Number(x.minimum) > 100) || new Set(bands.map((x: any) => Number(x.minimum))).size !== bands.length || new Set(bands.map((x: any) => x.grade)).size !== bands.length) return out({ error: "Grade boundaries must use unique A–F grades and unique percentages from 0 to 100." }, 400);
    const raw = b.admissionTemplate || {};
    const template = {
      title: String(raw.title || "OFFER OF ADMISSION").slice(0,120),
      openingLine: String(raw.openingLine || "").slice(0,1000),
      body: String(raw.body || "").slice(0,2000),
      signatoryName: String(raw.signatoryName || "The Registrar").slice(0,160),
      signatoryTitle: String(raw.signatoryTitle || "Registrar").slice(0,100),
    };
    const now = new Date().toISOString();
    const [{ error: gradeError }, { error: templateError }] = await Promise.all([
      db.from("cbt_settings").upsert({ key:"grade_bands", value:bands, updated_by:user.id, updated_at:now }, { onConflict:"key" }),
      db.from("cbt_settings").upsert({ key:"admission_template", value:template, updated_by:user.id, updated_at:now }, { onConflict:"key" }),
    ]);
    if (gradeError || templateError) return out({ error: "Could not save academic settings." }, 500);
    await db.from("cbt_audit_logs").insert({ actor_id:user.id, action:"academic_settings_updated", entity_type:"settings" });
    return out({ gradeBands:bands, admissionTemplate:template });
  }

  const officerAvatarRoute = route.match(/^admin\/academic\/admins\/([0-9a-f-]+)\/avatar$/i);
  if (req.method === "POST" && officerAvatarRoute && uuid(officerAvatarRoute[1])) {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can upload Exam Officer photos." }, 403);
    const targetId = officerAvatarRoute[1];
    const { data: target } = await db.from("cbt_admin_profiles").select("role").eq("user_id",targetId).maybeSingle();
    if (!target || target.role !== "exam_officer") return out({ error: "Exam Officer account was not found." }, 404);
    const contentType = (req.headers.get("content-type") || "").toLowerCase().split(";")[0].trim();
    const extensions:Record<string,string> = {"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
    if (!extensions[contentType]) return out({ error: "Upload a JPG, PNG or WebP image." }, 415);
    const bytes = await req.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > 5 * 1024 * 1024) return out({ error: "Officer photo must be between 1 byte and 5 MB." }, 413);
    const path = targetId + "/profile." + extensions[contentType];
    const { error: uploadError } = await db.storage.from("officer-avatars").upload(path,bytes,{contentType,upsert:true,cacheControl:"3600"});
    if (uploadError) return out({ error: "Could not upload officer photo to private storage." }, 400);
    const { error: updateError } = await db.from("cbt_admin_profiles").update({photo_path:path}).eq("user_id",targetId);
    if (updateError) return out({ error: "Photo uploaded but profile could not be updated." }, 500);
    const { data: signed } = await db.storage.from("officer-avatars").createSignedUrl(path,3600);
    await db.from("cbt_audit_logs").insert({actor_id:user.id,action:"exam_officer_photo_uploaded",entity_type:"exam_officer",entity_id:targetId});
    return out({ photoPath:path, photoUrl:signed?.signedUrl || null });
  }
  const officerAuditRoute = route.match(/^admin\/academic\/admins\/([0-9a-f-]+)\/audit$/i);
  if (req.method === "GET" && officerAuditRoute && uuid(officerAuditRoute[1])) {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can view officer audit logs." }, 403);
    const targetId=officerAuditRoute[1];
    const { data: target }=await db.from("cbt_admin_profiles").select("role,display_name").eq("user_id",targetId).maybeSingle();
    if(!target || target.role==="super_admin")return out({error:"Staff account was not found."},404);
    const {data,error}=await db.from("cbt_audit_logs").select("id,action,entity_type,entity_id,metadata,created_at").eq("actor_id",targetId).order("created_at",{ascending:false}).limit(100);
    if(error)return out({error:"Could not load staff activity audit."},500);
    return out({logs:data||[]});
  }
  if (req.method === "GET" && route === "admin/academic/admins") {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can manage administrator accounts." }, 403);
    const { data, error } = await db.from("cbt_admin_profiles").select("*").order("created_at", { ascending: false });
    if (error) return out({ error: "Could not load administrator accounts." }, 500);
    const rows = await Promise.all((data || []).map(async (p: any) => {
      const [{ data: authData }, { data: assignments }] = await Promise.all([
        db.auth.admin.getUserById(p.user_id),
        db.from("cbt_exam_officer_assignments").select("course_id,level").eq("user_id",p.user_id),
      ]);
      const { data: signed } = p.photo_path ? await db.storage.from("officer-avatars").createSignedUrl(p.photo_path,3600) : {data:null};
      return { ...p, email: authData?.user?.email || "", photo_url:signed?.signedUrl||null, assignments:assignments||[] };
    }));
    return out({ admins: rows });
  }
  if (req.method === "POST" && route === "admin/academic/admins") {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can create administrator accounts." }, 403);
    const b = await body(req), email = String(b.email || "").trim().toLowerCase(), password = String(b.password || "");
    const roles = ["admin","exam_officer","cbt_coordinator","admissions_officer","lecturer","department_admin","provost"];
    if (!email.includes("@") || password.length < 12 || !roles.includes(b.role)) return out({ error: "Enter a valid email, a password of at least 12 characters and an allowed administrator role." }, 400);
    const officerLevels = Array.isArray(b.assignedLevels) ? [...new Set(b.assignedLevels.filter((v:string)=>["100L","200L","300L"].includes(v)))] : [];
    const assignedPairs = Array.isArray(b.assignments) ? b.assignments.filter((x:any)=>uuid(x.courseId)&&["100L","200L","300L"].includes(x.level)&&officerLevels.includes(x.level)) : [];
    if(b.role==="exam_officer"&&(!String(b.staffId||"").trim()||!String(b.phone||"").trim()||!officerLevels.length||!assignedPairs.length))return out({error:"Exam Officers require a unique Staff ID, phone number and at least one assigned course/level."},400);
    const { data: created, error: createError } = await db.auth.admin.createUser({ email, password, email_confirm: true });
    if (createError || !created.user) return out({ error: createError?.message || "Could not create administrator account." }, 400);
    const allowed = ["students","courses","assessments","results","admissions","admins","settings","cbt"];
    const permissions = Object.fromEntries(allowed.map((k) => [k, Boolean(b.permissions?.[k])]));
    const { data: profile, error } = await db.from("cbt_admin_profiles").insert({
      user_id: created.user.id, role: b.role, display_name: String(b.displayName || "").slice(0,160),
      assigned_department: String(b.assignedDepartment || "").slice(0,160), assigned_course_id: uuid(b.assignedCourseId) ? b.assignedCourseId : null,
      staff_id: String(b.staffId || "").trim().toUpperCase().slice(0,80) || null, phone: String(b.phone || "").trim().slice(0,40),
      assigned_levels: b.role==="exam_officer" ? officerLevels : (Array.isArray(b.assignedLevels) ? [...new Set(b.assignedLevels.filter((v:string)=>["100L","200L","300L"].includes(v)))] : ["100L","200L","300L"]),
      status: b.role === "exam_officer" ? "pending" : "active", permissions,
    }).select("*").single();
    if (error) { await db.auth.admin.deleteUser(created.user.id); return out({ error: error.code === "23505" ? "This Staff/Officer ID is already registered." : "Administrator profile could not be created. The temporary Auth account was rolled back." }, 400); }
    if (b.role === "exam_officer" && assignedPairs.length) {
      const { error: assignmentError } = await db.from("cbt_exam_officer_assignments").insert(assignedPairs.map((x:any)=>({user_id:created.user.id,course_id:x.courseId,level:x.level})));
      if (assignmentError) { await db.from("cbt_admin_profiles").delete().eq("user_id",created.user.id); await db.auth.admin.deleteUser(created.user.id); return out({ error: "Exam Officer course/level assignments could not be saved." }, 400); }
    }
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "admin_account_created", entity_type: "administrator", entity_id: created.user.id, metadata: { email, role: b.role } });
    return out({ admin: { ...profile, email } });
  }
  const adminRoute = route.match(/^admin\/academic\/admins\/([0-9a-f-]+)$/i);
  if (req.method === "PUT" && adminRoute && uuid(adminRoute[1])) {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can update administrator accounts." }, 403);
    const b = await body(req), targetId = adminRoute[1];
    if (targetId === user.id && b.status === "suspended") return out({ error: "You cannot suspend your own active Super Admin account." }, 400);
    const patch: any = {};
    if (b.role !== undefined && ["admin","exam_officer","cbt_coordinator","admissions_officer","lecturer","department_admin","provost"].includes(b.role)) patch.role = b.role;
    if (b.status !== undefined && ["active","pending","suspended","rejected"].includes(b.status)) patch.status = b.status;
    if (b.displayName !== undefined) patch.display_name = String(b.displayName).slice(0,160);
    if (b.assignedDepartment !== undefined) patch.assigned_department = String(b.assignedDepartment).slice(0,160);
    if (b.assignedCourseId !== undefined) patch.assigned_course_id = uuid(b.assignedCourseId) ? b.assignedCourseId : null;
    if (b.staffId !== undefined) patch.staff_id = String(b.staffId || "").trim().toUpperCase().slice(0,80) || null;
    if (b.phone !== undefined) patch.phone = String(b.phone || "").trim().slice(0,40);
    if (b.assignedLevels !== undefined) patch.assigned_levels = Array.isArray(b.assignedLevels) ? [...new Set(b.assignedLevels.filter((v:string)=>["100L","200L","300L"].includes(v)))] : [];
    if (b.permissions !== undefined) patch.permissions = b.permissions;
    const { data: targetProfile } = await db.from("cbt_admin_profiles").select("role,staff_id,phone,assigned_levels").eq("user_id",targetId).maybeSingle();
    if (!targetProfile) return out({ error: "Administrator account was not found." }, 404);
    const proposedRole=patch.role||targetProfile.role;
    if(patch.status==="active"&&!targetProfile.staff_id&&!patch.staff_id){
      const roleCode:Record<string,string>={admin:"ADM",exam_officer:"EXO",cbt_coordinator:"CBC",admissions_officer:"ADO",lecturer:"LEC",department_admin:"DPA",provost:"PRV"};
      patch.staff_id="RICHEST/"+(roleCode[proposedRole]||"STF")+"/"+new Date().getFullYear()+"/"+targetId.replace(/-/g,"").slice(0,8).toUpperCase();
    }
    const proposedAssignments=Array.isArray(b.assignments)?b.assignments.filter((x:any)=>uuid(x.courseId)&&["100L","200L","300L"].includes(x.level)):null;
    const {data:existingAssignments}=proposedAssignments===null?await db.from("cbt_exam_officer_assignments").select("course_id,level").eq("user_id",targetId):{data:[]};
    const officerStaffId=patch.staff_id!==undefined?patch.staff_id:targetProfile.staff_id;
    const officerPhone=patch.phone!==undefined?patch.phone:targetProfile.phone;
    const officerLevels=patch.assigned_levels!==undefined?patch.assigned_levels:targetProfile.assigned_levels;
    const officerAssignments=proposedAssignments===null?existingAssignments:proposedAssignments;
    if(proposedRole==="exam_officer"&&(!officerStaffId||!officerPhone||!Array.isArray(officerLevels)||!officerLevels.length||!officerAssignments?.length))return out({error:"An Exam Officer must have Staff ID, phone, assigned levels and at least one course/level assignment."},400);
    const { data, error } = await db.from("cbt_admin_profiles").update(patch).eq("user_id", targetId).select("*").single();
    if (error) return out({ error: error.code === "23505" ? "This Staff/Officer ID is already registered." : "Could not update administrator account." }, 400);
    if (b.assignments !== undefined) {
      const rows = Array.isArray(b.assignments) ? b.assignments.filter((x:any)=>uuid(x.courseId)&&["100L","200L","300L"].includes(x.level)) : [];
      const { error: clearError } = await db.from("cbt_exam_officer_assignments").delete().eq("user_id",targetId);
      if (clearError) return out({ error: "Could not update Exam Officer assignments." }, 500);
      if (rows.length) { const { error: addError } = await db.from("cbt_exam_officer_assignments").insert(rows.map((x:any)=>({user_id:targetId,course_id:x.courseId,level:x.level}))); if(addError)return out({error:"Could not save Exam Officer course/level assignments."},400); }
    }
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "admin_account_updated", entity_type: "administrator", entity_id: targetId, metadata: patch });
    return out({ admin: data });
  }

  if (req.method === "GET" && route === "data") {
    const [c, e, r] = await Promise.all([
      db.from("cbt_candidates").select("*").order("created_at", { ascending: false }),
      db.from("cbt_exams").select("*").order("created_at", { ascending: false }),
      db.from("cbt_results").select("*").order("submitted_at", { ascending: false }),
    ]);
    if (c.error || e.error || r.error) return out({ error: "Could not load CBT cloud records." }, 500);
    const { data: settings } = await db.from("cbt_settings").select("value").eq("key", "grade_bands").maybeSingle();
    const candidates = can(user,"students") ? (await Promise.all((c.data||[]).map(async (x:any)=>await inStudentScope(user,x)?x:null))).filter(Boolean) : [];
    const exams = can(user,"assessments") ? (await Promise.all((e.data||[]).map(async (x:any)=>await inCourseScope(user,x.course)?x:null))).filter(Boolean) : [];
    const regSet = new Set(candidates.map((x:any)=>x.reg_no)), examSet = new Set(exams.map((x:any)=>x.id));
    const results = can(user,"results") ? (r.data||[]).filter((x:any)=>regSet.has(x.reg_no)&&examSet.has(x.exam_id)) : [];
    return out({
      gradeBands: settings?.value || [],
      candidates: candidates.map(publicCandidate),
      exams: exams.map((x: any) => ({ id: x.id, title: x.title, course: x.course, kind: x.kind, duration: x.duration_minutes, passMark: Number(x.pass_mark), questions: x.questions, assigned: x.assigned_reg_nos, status: x.status })),
      results: results.map((x: any) => ({ id: x.id, regNo: x.reg_no, examId: x.exam_id, score: Number(x.score), total: Number(x.total), date: x.submitted_at.slice(0, 10) })),
    });
  }
  if (req.method === "POST" && route === "data") {
    const b = await body(req), candidates = Array.isArray(b.candidates) ? b.candidates : [], exams = Array.isArray(b.exams) ? b.exams : [];
    if (candidates.length && forbidden(user, "students")) return out({ error: "You do not have permission to update student records." }, 403);
    if (exams.length && forbidden(user, "assessments")) return out({ error: "You do not have permission to update examinations." }, 403);
    if (Array.isArray(b.gradeBands) && b.gradeBands.length > 0 && user.cbtProfile.role !== "super_admin") return out({ error: "Only the Super Admin can change grade settings." }, 403);
    const candidateByReg = new Map<string, any>();
    for (const x of candidates) {
      const candidate={reg_no:cleanReg(x.regNo),full_name:String(x.name||"").slice(0,200),department:String(x.department||"").slice(0,160),course_of_study:String(x.courseOfStudy||x.department||"").slice(0,160),level:String(x.level||"").slice(0,80),session:String(x.session||"").slice(0,80),academic_year:String(x.academicYear||"").slice(0,80)};
      if(candidate.reg_no&&candidate.full_name)candidateByReg.set(candidate.reg_no,candidate);
    }
    const cs = [...candidateByReg.values()];
    const es = exams.filter((x: any) => uuid(x.id)).map((x: any) => ({
      id: x.id, title: String(x.title || "").slice(0, 200), course: String(x.course || "").slice(0, 160),
      kind: ["Examination","Test","Classwork","Assignment"].includes(String(x.kind)) ? String(x.kind) : "Examination", duration_minutes: Math.max(1, Math.min(600, Number(x.duration) || 1)),
      pass_mark: Math.max(0, Math.min(100, Number(x.passMark) || 0)), questions: Array.isArray(x.questions) ? x.questions : [],
      assigned_reg_nos: Array.isArray(x.assigned) ? x.assigned.map(cleanReg) : [], status: ["Draft", "Published", "Closed"].includes(x.status) ? x.status : "Draft", created_by: user.id,
    })).filter((x: any) => x.title && x.course);
    for (const candidate of cs) if (!await inStudentScope(user,candidate)) return out({ error: "One or more student records are outside this administrator's assigned scope." }, 403);
    for (const exam of es) if (!await inCourseScope(user,exam.course)) return out({ error: "One or more examinations are outside this administrator's assigned scope." }, 403);
    if (cs.length) {
      const {data:existingCredentials,error:credentialReadError}=await db.from("cbt_candidates").select("reg_no,password_hash,password_salt").in("reg_no",cs.map((x:any)=>x.reg_no));
      if(credentialReadError)return out({error:"Could not verify candidate account credentials."},500);
      const credentials=new Map<string,any>((existingCredentials||[]).map((x:any)=>[String(x.reg_no),x] as [string,any]));
      const safeCandidates=await Promise.all(cs.map(async(candidate:any)=>{
        const existing:any=credentials.get(candidate.reg_no);
        const initial=existing?.password_hash&&existing?.password_salt
          ? {hash:existing.password_hash,salt:existing.password_salt}
          : await makeStudentPassword(candidate.reg_no);
        return {...candidate,password_hash:initial.hash,password_salt:initial.salt};
      }));
      const { error } = await db.from("cbt_candidates").upsert(safeCandidates, { onConflict: "reg_no" });
      if (error) return out({ error: "Candidate cloud sync failed." }, 400);
    }
    if (es.length) { const { error } = await db.from("cbt_exams").upsert(es, { onConflict: "id" }); if (error) return out({ error: "Examination cloud sync failed." }, 400); }
    if (Array.isArray(b.gradeBands) && user.cbtProfile.role === "super_admin") {
      const bands = b.gradeBands.filter((x: any) => ["A","B","C","D","E","F"].includes(x.grade) && Number.isFinite(Number(x.minimum)) && Number(x.minimum) >= 0 && Number(x.minimum) <= 100);
      const { error: settingError } = await db.from("cbt_settings").upsert({ key: "grade_bands", value: bands, updated_by: user.id, updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (settingError) return out({ error: "Grade settings could not be saved." }, 400);
    }
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "admin_data_sync", entity_type: "snapshot", metadata: { candidateCount: cs.length, examCount: es.length } });
    return out({ ok: true, savedCandidates: cs.length, savedExams: es.length });
  }
  if (req.method === "POST" && route === "admin/results") {
    if (forbidden(user, "results")) return out({ error: "You do not have permission to record results." }, 403);
    const b = await body(req), reg = cleanReg(b.regNo), examId = b.examId;
    const score = Number(b.score), total = Number(b.total), resultId = uuid(b.id) ? b.id : crypto.randomUUID();
    if (!reg || !uuid(examId) || !Number.isFinite(score) || !Number.isFinite(total) || total <= 0 || score < 0 || score > total) return out({ error: "Invalid result record." }, 400);
    const [{ data: candidate }, { data: exam }] = await Promise.all([
      db.from("cbt_candidates").select("id,reg_no,course_of_study,department").eq("reg_no", reg).maybeSingle(),
      db.from("cbt_exams").select("id,title,course").eq("id", examId).maybeSingle(),
    ]);
    if (!candidate || !exam) return out({ error: "Candidate or examination record was not found." }, 404);
    if (!await inStudentScope(user,candidate) || !await inCourseScope(user,exam.course)) return out({ error: "This record is outside your assigned course or department." }, 403);
    let { data: candidateCourse } = await db.from("cbt_courses").select("name,code").eq("name",candidate.course_of_study).maybeSingle();
    if (!candidateCourse) { const { data } = await db.from("cbt_courses").select("name,code").eq("code",String(candidate.course_of_study||"").toUpperCase()).maybeSingle(); candidateCourse = data; }
    const candidateCourseMatches = candidate.course_of_study === exam.course || candidateCourse?.name === exam.course || candidateCourse?.code === exam.course;
    if (!candidateCourseMatches) return out({ error: "Candidate and examination courses do not match." }, 400);
    const submittedAt = b.date && !Number.isNaN(Date.parse(b.date)) ? new Date(b.date).toISOString() : new Date().toISOString();
    const percentage = Math.round(score / total * 10000) / 100;
    const { error: attemptError } = await db.from("cbt_attempts").upsert({
      id: resultId, candidate_id: candidate.id, exam_id: examId, reg_no: reg,
      exam_snapshot: { id: examId, title: exam.title, course: exam.course, questions: [] },
      answers: [], ends_at: submittedAt, submitted_at: submittedAt, status: "submitted",
      score, total, percentage, activity: [{ type: b.source === "offline_import" ? "offline_import" : "admin_recorded", at: submittedAt }],
    }, { onConflict: "id", ignoreDuplicates: true });
    if (attemptError) return out({ error: "Could not register imported result record." }, 400);
    const { data: saved, error } = await db.from("cbt_results").upsert({
      id: resultId, attempt_id: resultId, candidate_id: candidate.id, exam_id: examId, reg_no: reg,
      score, total, percentage, source: b.source === "offline_import" ? "offline_import" : "admin_manual",
      submitted_at: submittedAt,
    }, { onConflict: "attempt_id" }).select("*").single();
    if (error) return out({ error: "Could not save result record." }, 400);
    const academicSynced = await syncOnlineCbtResult(saved);
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "admin_result_imported", entity_type: "result", entity_id: saved.id, metadata: { regNo: reg, examId, source: b.source || "admin_manual", academicSynced } });
    return out({ id: resultId, regNo: reg, examId, score, total, date: submittedAt.slice(0, 10), academicSynced });
  }
  if (req.method === "GET" && route === "admin/settings/grades") {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "You do not have permission to view grade settings." }, 403);
    const { data } = await db.from("cbt_settings").select("value").eq("key", "grade_bands").maybeSingle();
    return out({ gradeBands: data?.value || [] });
  }
  if (req.method === "PUT" && route === "admin/settings/grades") {
    if (user.cbtProfile.role !== "super_admin") return out({ error: "Only an authorised administrator can change grade settings." }, 403);
    const b = await body(req), bands = Array.isArray(b.gradeBands) ? b.gradeBands : [];
    if (bands.some((x: any) => !["A","B","C","D","E","F"].includes(x.grade) || !Number.isFinite(Number(x.minimum)) || Number(x.minimum) < 0 || Number(x.minimum) > 100) || new Set(bands.map((x: any) => Number(x.minimum))).size !== bands.length) return out({ error: "Invalid grade scale." }, 400);
    const { error } = await db.from("cbt_settings").upsert({ key: "grade_bands", value: bands, updated_by: user.id, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) return out({ error: "Could not save grade scale." }, 500);
    return out({ gradeBands: bands });
  }
  const candidateDelete = route.match(/^admin\/candidates\/(.+)$/);
  if (req.method === "DELETE" && candidateDelete) {
    if (forbidden(user, "students")) return out({ error: "You do not have permission to deactivate student records." }, 403);
    const reg = cleanReg(decodeURIComponent(candidateDelete[1]));
    const { data: candidate } = await db.from("cbt_candidates").select("course_of_study,department").eq("reg_no",reg).maybeSingle();
    if (!candidate || !await inStudentScope(user,candidate)) return out({ error: "Student is outside your assigned course or department." }, 403);
    const { error } = await db.from("cbt_candidates").update({ is_active: false, updated_at: new Date().toISOString() }).eq("reg_no", reg);
    if (error) return out({ error: "Could not deactivate candidate." }, 400);
    return out({ ok: true });
  }
  const examDelete = route.match(/^admin\/exams\/([0-9a-f-]+)$/i);
  if (req.method === "DELETE" && examDelete && uuid(examDelete[1])) {
    if (forbidden(user, "assessments")) return out({ error: "You do not have permission to close examinations." }, 403);
    const { data: exam } = await db.from("cbt_exams").select("course").eq("id",examDelete[1]).maybeSingle();
    if (!exam || !await inCourseScope(user,exam.course)) return out({ error: "Examination is outside your assigned course or department." }, 403);
    const { error } = await db.from("cbt_exams").update({ status: "Closed", updated_at: new Date().toISOString() }).eq("id", examDelete[1]);
    if (error) return out({ error: "Could not close examination." }, 400);
    return out({ ok: true });
  }
  if (req.method === "GET" && route === "admin/monitor") {
    if (forbidden(user, "cbt")) return out({ error: "You do not have permission to monitor CBT sessions." }, 403);
    const { data, error } = await db.from("cbt_attempts").select("*").in("status", ["active", "paused", "suspended"]).order("started_at", { ascending: false });
    if (error) return out({ error: "Could not load live examination monitor." }, 500);
    const scoped = (await Promise.all((data || []).map(async (a: any) => {
      const [{ data: candidate }, { data: exam }] = await Promise.all([
        db.from("cbt_candidates").select("course_of_study,department").eq("reg_no",a.reg_no).maybeSingle(),
        db.from("cbt_exams").select("course").eq("id",a.exam_id).maybeSingle(),
      ]);
      return candidate && exam && await inStudentScope(user,candidate) && await inCourseScope(user,exam.course) ? a : null;
    }))).filter(Boolean);
    return out({ students: scoped.map((a: any) => ({ attemptId: a.id, regNo: a.reg_no, examId: a.exam_id, status: a.status, startedAt: a.started_at, endsAt: a.ends_at, lastSeenAt: a.updated_at, online: !!a.updated_at && Date.now() - new Date(a.updated_at).getTime() <= 15000, activity: Array.isArray(a.activity) ? a.activity : [], answersSaved: (a.answers || []).filter((x: any) => x !== null).length })), alerts: scoped.flatMap((a: any) => (a.activity || []).map((v: any, i: number) => ({ v, i })).filter((x: any) => x.v.type !== "heartbeat" && !String(x.v.type).startsWith("supervisor_")).map((x: any) => ({ id: a.id + ":" + x.i, attemptId: a.id, regNo: a.reg_no, type: x.v.type, at: x.v.at }))) });
  }
  const control = route.match(/^admin\/attempts\/([0-9a-f-]+)\/control$/i);
  if (req.method === "POST" && control && uuid(control[1])) {
    if (forbidden(user, "cbt")) return out({ error: "You do not have permission to control CBT sessions." }, 403);
    const b = await body(req), action = b.action;
    if (!["pause", "resume", "suspend"].includes(action)) return out({ error: "Invalid examination control action." }, 400);
    const { data: current } = await db.from("cbt_attempts").select("status,ends_at,activity,reg_no,exam_id").eq("id", control[1]).maybeSingle();
    if (!current || current.status === "submitted") return out({ error: "This examination attempt is no longer active." }, 409);
    const [{ data: currentStudent }, { data: currentExam }] = await Promise.all([
      db.from("cbt_candidates").select("course_of_study,department").eq("reg_no",current.reg_no).maybeSingle(),
      db.from("cbt_exams").select("course").eq("id",current.exam_id).maybeSingle(),
    ]);
    if (!currentStudent || !currentExam || !await inStudentScope(user,currentStudent) || !await inCourseScope(user,currentExam.course)) return out({ error: "This examination attempt is outside your assigned course or department." }, 403);
    const now = new Date(), activity = Array.isArray(current.activity) ? [...current.activity] : [];
    let endsAt = current.ends_at;
    if (action === "pause" && current.status === "active") activity.push({ type: "supervisor_paused", at: now.toISOString(), remainingMs: Math.max(0, new Date(current.ends_at).getTime() - now.getTime()) });
    if (action === "resume" && ["paused", "suspended"].includes(current.status)) {
      const hold = [...activity].reverse().find((x: any) => x.type === "supervisor_paused" || x.type === "supervisor_suspended");
      if (hold) endsAt = new Date(now.getTime() + Math.max(0, Number(hold.remainingMs) || 0)).toISOString();
      activity.push({ type: "supervisor_resumed", at: now.toISOString() });
    }
    if (action === "suspend" && current.status !== "suspended") activity.push({ type: "supervisor_suspended", at: now.toISOString(), remainingMs: Math.max(0, new Date(current.ends_at).getTime() - now.getTime()) });
    const status = action === "pause" ? "paused" : action === "suspend" ? "suspended" : "active";
    const { error } = await db.from("cbt_attempts").update({ status, ends_at: endsAt, activity: activity.slice(-100), updated_at: now.toISOString() }).eq("id", control[1]).neq("status", "submitted");
    if (error) return out({ error: "Could not update student examination status." }, 500);
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "admin_attempt_" + action, entity_type: "attempt", entity_id: control[1] });
    return out({ ok: true, status, endsAt });
  }
  if (req.method === "POST" && route.startsWith("admin/alerts/") && route.endsWith("/dismiss")) {
    if (forbidden(user, "cbt")) return out({ error: "You do not have permission to dismiss CBT alerts." }, 403);
    const id = route.split("/")[2], attemptId = id.split(":")[0];
    if (!uuid(attemptId)) return out({ error: "Invalid malpractice alert." }, 400);
    const { data: a } = await db.from("cbt_attempts").select("activity,reg_no,exam_id").eq("id", attemptId).maybeSingle();
    if (!a) return out({ error: "Alert not found." }, 404);
    const [{ data: alertStudent }, { data: alertExam }] = await Promise.all([
      db.from("cbt_candidates").select("course_of_study,department").eq("reg_no",a.reg_no).maybeSingle(),
      db.from("cbt_exams").select("course").eq("id",a.exam_id).maybeSingle(),
    ]);
    if (!alertStudent || !alertExam || !await inStudentScope(user,alertStudent) || !await inCourseScope(user,alertExam.course)) return out({ error: "This alert is outside your assigned course or department." }, 403);
    const index = Number(id.split(":")[1]);
    const activity = (a.activity || []).filter((_: any, i: number) => i !== index);
    await db.from("cbt_attempts").update({ activity, updated_at: new Date().toISOString() }).eq("id", attemptId);
    return out({ ok: true });
  }

  // CMIS Phase 3 — Attendance, Venues and Teaching Operations.
  if(route==="admin/cmis/operations"&&req.method==="GET"){
    const actor=await admin(req);if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can access College Operations."},403);
    const [venues,sessions,courses,attendance,timetable,allocationCount,enrolmentCount,teachers,subjects,teacherAllocations,notices]=await Promise.all([
      db.from("cmis_venues").select("*").order("name"),
      db.from("academic_sessions").select("id,code,label,status,is_current").order("code",{ascending:false}),
      db.from("cbt_courses").select("id,code,name,department,levels,is_active").eq("is_active",true).order("name"),
      db.from("cmis_attendance_sessions").select("id,academic_session_id,course_id,level,semester,roster_type,subject_id,attendance_date,starts_at,ends_at,status,created_at").order("attendance_date",{ascending:false}).limit(100),
      db.from("cmis_timetable_entries").select("id,academic_session_id,course_id,level,semester,subject_id,teacher_allocation_id,venue_id,day_of_week,starts_at,ends_at,effective_from,effective_to,status").order("day_of_week").limit(200),
      db.from("cbt_subject_teacher_allocations").select("id",{count:"exact",head:true}).eq("is_active",true),
      db.from("cbt_candidate_subjects").select("id",{count:"exact",head:true}),
      db.from("cbt_admin_profiles").select("user_id,display_name,staff_id,assigned_department,role,status").in("role",["lecturer","teacher"]).eq("status","active").order("display_name"),
      db.from("cbt_subjects").select("id,course_id,subject_code,subject_name,level,academic_session,semester,is_active").eq("is_active",true).order("subject_code"),
      db.from("cbt_subject_teacher_allocations").select("id,teacher_user_id,subject_id,course_id,level,academic_session,semester,is_active,created_at").order("created_at",{ascending:false}).limit(1000),
      db.from("cmis_student_notices").select("id,title,body,audience_course_id,audience_level,starts_at,ends_at,status,created_at").order("created_at",{ascending:false}).limit(100)
    ]);
    const failed=[venues,sessions,courses,attendance,timetable,teachers,subjects,teacherAllocations,notices].find(x=>x.error);
    if(failed)return out({error:"Could not load College Operations registers."},500);
    return out({venues:venues.data||[],sessions:sessions.data||[],courses:courses.data||[],attendanceSessions:attendance.data||[],timetableEntries:timetable.data||[],activeTeacherAllocations:allocationCount.count||0,studentSubjectEnrolments:enrolmentCount.count||0,teachers:teachers.data||[],subjects:subjects.data||[],teacherAllocations:teacherAllocations.data||[],notices:notices.data||[]});
  }

  if(route==="admin/cmis/notices"&&req.method==="POST"){
    const actor=await admin(req);if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can create student notices."},403);
    const b=await body(req),title=String(b.title||"").trim().replace(/\s+/g," "),content=String(b.body||"").trim(),courseId=b.audienceCourseId?String(b.audienceCourseId):null,level=b.audienceLevel?String(b.audienceLevel):null;
    if(title.length<3||title.length>180||content.length<3||content.length>10000)return out({error:"Enter a notice title (3–180 characters) and message (3–10,000 characters)."},400);
    if(courseId&&!uuid(courseId))return out({error:"Select a valid programme."},400);
    if(level&&!["100L","200L","300L"].includes(level))return out({error:"Select a valid student level."},400);
    const startsAt=b.startsAt?new Date(b.startsAt):new Date(),endsAt=b.endsAt?new Date(b.endsAt):null;
    if(!Number.isFinite(startsAt.getTime())||(endsAt&&(!Number.isFinite(endsAt.getTime())||endsAt<=startsAt)))return out({error:"Enter a valid notice publication and expiry date."},400);
    const {data,error}=await db.from("cmis_student_notices").insert({title,body:content,audience_course_id:courseId,audience_level:level,starts_at:startsAt.toISOString(),ends_at:endsAt?.toISOString()||null,status:"DRAFT",created_by:actor.id}).select("*").single();
    if(error)return out({error:"Could not create student notice."},500);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_student_notice_created",entity_type:"student_notice",entity_id:data.id,metadata:{title,audienceCourseId:courseId,audienceLevel:level}});
    return out({notice:data},201);
  }
  const noticeRoute=route.match(/^admin\/cmis\/notices\/([0-9a-f-]+)$/i);
  if(noticeRoute&&uuid(noticeRoute[1])&&req.method==="PUT"){
    const actor=await admin(req);if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can publish or archive student notices."},403);
    const b=await body(req),status=String(b.status||"");
    if(!["PUBLISHED","ARCHIVED"].includes(status))return out({error:"Choose PUBLISHED or ARCHIVED."},400);
    const {data,error}=await db.from("cmis_student_notices").update({status}).eq("id",noticeRoute[1]).select("*").maybeSingle();
    if(error)return out({error:"Could not update student notice."},500);if(!data)return out({error:"Student notice not found."},404);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:status==="PUBLISHED"?"cmis_student_notice_published":"cmis_student_notice_archived",entity_type:"student_notice",entity_id:data.id,metadata:{status}});
    return out({notice:data});
  }

  // Weekly timetable authoring and publication; database RPC serializes writes and enforces clash checks.
  if(route==="admin/cmis/timetable"&&req.method==="POST"){
    const actor=await admin(req);if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can create timetable entries."},403);
    const b=await body(req);
    const {data,error}=await db.rpc("cmis_save_timetable_entry",{p_entry_id:null,p_actor_id:actor.id,p_data:b});
    if(error)return out({error:error.message||"Could not save timetable entry."},409);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_timetable_created",entity_type:"timetable_entry",entity_id:data.id,metadata:{status:data.status,courseId:data.course_id,level:data.level,day:data.day_of_week}});
    return out({entry:data},201);
  }
  const timetableRoute=route.match(/^admin\/cmis\/timetable\/([0-9a-f-]+)$/i);
  if(timetableRoute&&uuid(timetableRoute[1])&&req.method==="PUT"){
    const actor=await admin(req);if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can edit timetable entries."},403);
    const b=await body(req);
    const {data,error}=await db.rpc("cmis_save_timetable_entry",{p_entry_id:timetableRoute[1],p_actor_id:actor.id,p_data:b});
    if(error)return out({error:error.message||"Could not update timetable entry."},409);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_timetable_updated",entity_type:"timetable_entry",entity_id:data.id,metadata:{status:data.status}});
    return out({entry:data});
  }
  const timetablePublishRoute=route.match(/^admin\/cmis\/timetable\/([0-9a-f-]+)\/publish$/i);
  if(timetablePublishRoute&&uuid(timetablePublishRoute[1])&&req.method==="POST"){
    const actor=await admin(req);if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can publish timetable entries."},403);
    const {data,error}=await db.rpc("cmis_publish_timetable_entry",{p_entry_id:timetablePublishRoute[1],p_actor_id:actor.id});
    if(error)return out({error:error.message||"Could not publish timetable entry."},409);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_timetable_published",entity_type:"timetable_entry",entity_id:data.id,metadata:{status:data.status}});
    return out({entry:data});
  }
  const timetableCancelRoute=route.match(/^admin\/cmis\/timetable\/([0-9a-f-]+)\/cancel$/i);
  if(timetableCancelRoute&&uuid(timetableCancelRoute[1])&&req.method==="POST"){
    const actor=await admin(req);if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can cancel timetable entries."},403);
    const b=await body(req),reason=String(b.reason||"").trim();
    const {data,error}=await db.rpc("cmis_cancel_timetable_entry",{p_entry_id:timetableCancelRoute[1],p_actor_id:actor.id,p_reason:reason});
    if(error)return out({error:error.message||"Could not cancel timetable entry."},409);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_timetable_cancelled",entity_type:"timetable_entry",entity_id:data.id,metadata:{reason}});
    return out({entry:data});
  }

  if(route==="admin/cmis/venues"&&["POST","GET"].includes(req.method)){
    const actor=await admin(req);if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can manage venues."},403);
    if(req.method==="GET"){const {data,error}=await db.from("cmis_venues").select("*").order("name");if(error)return out({error:"Could not load venues."},500);return out({venues:data||[]});}
    const b=await body(req),code=String(b.code||"").trim().toUpperCase(),name=String(b.name||"").trim().replace(/\s+/g," "),type=String(b.venueType||"CLASSROOM"),capacity=b.capacity===""||b.capacity===undefined||b.capacity===null?null:Number(b.capacity),location=String(b.location||"").trim().slice(0,160);
    if(!/^[A-Z0-9][A-Z0-9_-]{1,19}$/.test(code)||name.length<2||name.length>100||!["CLASSROOM","LECTURE_HALL","LABORATORY","CLINICAL","OTHER"].includes(type)||(capacity!==null&&(!Number.isInteger(capacity)||capacity<1||capacity>5000)))return out({error:"Enter a valid venue code, name, type and capacity."},400);
    const {data,error}=await db.from("cmis_venues").insert({code,name,venue_type:type,capacity,location:location||null,created_by:actor.id}).select("*").single();
    if(error)return out({error:error.code==="23505"?"A venue with this code already exists.":"Could not create venue."},error.code==="23505"?409:500);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_venue_created",entity_type:"venue",entity_id:data.id,metadata:{code,name,type,capacity}});
    return out({venue:data},201);
  }
  const venueRoute=route.match(/^admin\/cmis\/venues\/([0-9a-f-]+)$/i);
  if(venueRoute&&uuid(venueRoute[1])&&req.method==="PUT"){
    const actor=await admin(req);if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can update venues."},403);
    const b=await body(req),patch:any={};
    if(b.name!==undefined){const v=String(b.name).trim().replace(/\s+/g," ");if(v.length<2||v.length>100)return out({error:"Venue name must contain 2–100 characters."},400);patch.name=v;}
    if(b.venueType!==undefined){const v=String(b.venueType);if(!["CLASSROOM","LECTURE_HALL","LABORATORY","CLINICAL","OTHER"].includes(v))return out({error:"Invalid venue type."},400);patch.venue_type=v;}
    if(b.capacity!==undefined){const v=b.capacity===""||b.capacity===null?null:Number(b.capacity);if(v!==null&&(!Number.isInteger(v)||v<1||v>5000))return out({error:"Venue capacity must be between 1 and 5000."},400);patch.capacity=v;}
    if(b.location!==undefined)patch.location=String(b.location).trim().slice(0,160)||null;
    if(b.status!==undefined){if(!["ACTIVE","INACTIVE"].includes(String(b.status)))return out({error:"Invalid venue status."},400);patch.status=b.status;}
    if(!Object.keys(patch).length)return out({error:"No venue changes supplied."},400);
    const {data,error}=await db.from("cmis_venues").update(patch).eq("id",venueRoute[1]).select("*").maybeSingle();
    if(error)return out({error:"Could not update venue."},500);if(!data)return out({error:"Venue not found."},404);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_venue_updated",entity_type:"venue",entity_id:data.id,metadata:{changes:Object.keys(patch)}});
    return out({venue:data});
  }

  if(route==="admin/cmis/attendance/sessions"&&req.method==="POST"){
    const actor=await admin(req);if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can create attendance sessions."},403);
    const b=await body(req),sessionId=String(b.academicSessionId||""),courseId=String(b.courseId||""),level=String(b.level||""),date=String(b.attendanceDate||""),rosterType=String(b.rosterType||"CLASS");
    if(!uuid(sessionId)||!uuid(courseId)||!["100L","200L","300L"].includes(level)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!["CLASS","SUBJECT"].includes(rosterType))return out({error:"Select an academic session, course, level and valid attendance date."},400);
    if(rosterType!=="CLASS")return out({error:"Subject attendance is not enabled yet because verified student-subject enrolment is not available. Use Class Attendance for now."},409);
    const [{data:session},{data:course}]=await Promise.all([
      db.from("academic_sessions").select("id,code,status").eq("id",sessionId).maybeSingle(),
      db.from("cbt_courses").select("id,name,is_active,levels").eq("id",courseId).maybeSingle()
    ]);
    if(!session||session.status!=="ACTIVE")return out({error:"Select an active academic session."},400);
    if(!course||course.is_active===false||!(course.levels||[]).includes(level))return out({error:"The selected course is not active for this level."},400);
    const {count:rosterCount,error:rosterError}=await db.from("cbt_candidates").select("id",{count:"exact",head:true}).eq("is_active",true).eq("course_of_study",course.name).eq("level",level).eq("session",session.code);
    if(rosterError)return out({error:"Could not verify the class roster."},500);
    if(!rosterCount)return out({error:"No active students were found for this course, level and academic session."},409);
    const startsAt=b.startsAt?String(b.startsAt):null,endsAt=b.endsAt?String(b.endsAt):null;
    if((startsAt&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(startsAt))||(endsAt&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(endsAt))||(startsAt&&endsAt&&endsAt<=startsAt)||Boolean(startsAt)!==Boolean(endsAt))return out({error:"Enter a valid start and end time."},400);
    const {data,error}=await db.from("cmis_attendance_sessions").insert({academic_session_id:sessionId,course_id:courseId,level,semester:String(b.semester||"").slice(0,40)||null,roster_type:"CLASS",attendance_date:date,starts_at:startsAt,ends_at:endsAt,notes:String(b.notes||"").slice(0,1000)||null,created_by:actor.id}).select("*").single();
    if(error)return out({error:"Could not create attendance session."},500);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_attendance_session_created",entity_type:"attendance_session",entity_id:data.id,metadata:{courseId,level,academicSession:session.code,date,rosterCount}});
    return out({attendanceSession:data,rosterCount},201);
  }

  const attendanceRosterRoute=route.match(/^admin\/cmis\/attendance\/sessions\/([0-9a-f-]+)\/roster$/i);
  if(attendanceRosterRoute&&uuid(attendanceRosterRoute[1])&&req.method==="GET"){
    const actor=await admin(req);if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can view attendance rosters."},403);
    const {data:session,error}=await db.from("cmis_attendance_sessions").select("*,academic_sessions(code,label),cbt_courses(name,code)").eq("id",attendanceRosterRoute[1]).maybeSingle();
    if(error)return out({error:"Could not load attendance session."},500);if(!session)return out({error:"Attendance session not found."},404);
    if(session.roster_type!=="CLASS")return out({error:"Subject attendance roster is not enabled until verified enrolment is available."},409);
    const [{data:candidates,error:candidateError},{data:marks,error:markError}]=await Promise.all([
      db.from("cbt_candidates").select("id,reg_no,full_name,level,course_of_study,session").eq("is_active",true).eq("course_of_study",session.cbt_courses.name).eq("level",session.level).eq("session",session.academic_sessions.code).order("full_name"),
      db.from("cmis_attendance_records").select("candidate_id,attendance_status,notes").eq("attendance_session_id",session.id)
    ]);
    if(candidateError||markError)return out({error:"Could not load the attendance roster."},500);
    const marksById=new Map((marks||[]).map((x:any)=>[x.candidate_id,x]));
    return out({attendanceSession:session,students:(candidates||[]).map((x:any)=>({id:x.id,regNo:x.reg_no,fullName:x.full_name,level:x.level,mark:marksById.get(x.id)||null})),markedCount:(marks||[]).length});
  }

  const attendanceActionRoute=route.match(/^admin\/cmis\/attendance\/sessions\/([0-9a-f-]+)\/(open|marks|submit|approve|lock)$/i);
  if(attendanceActionRoute&&uuid(attendanceActionRoute[1])){
    const actor=await admin(req);if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can manage attendance sessions."},403);
    const id=attendanceActionRoute[1],action=attendanceActionRoute[2];
    if(action==="marks"&&req.method==="POST"){
      const b=await body(req),rows=Array.isArray(b.rows)?b.rows:[];
      if(!rows.length||rows.length>500)return out({error:"Submit between 1 and 500 student marks."},400);
      const normalized=rows.map((x:any)=>({candidate_id:String(x.candidateId||""),attendance_status:String(x.status||"").toUpperCase(),reason:String(x.reason||"").slice(0,1000)}));
      if(normalized.some((x:any)=>!uuid(x.candidate_id)||!["PRESENT","ABSENT","LATE","EXCUSED"].includes(x.attendance_status)))return out({error:"One or more attendance marks are invalid."},400);
      const {data,error}=await db.rpc("cmis_save_attendance_marks",{p_session_id:id,p_actor_id:actor.id,p_rows:normalized});
      if(error)return out({error:error.message||"Could not save attendance marks."},400);
      await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_attendance_marks_saved",entity_type:"attendance_session",entity_id:id,metadata:data||{}});
      return out({result:data});
    }
    if(action==="open"&&req.method==="POST"){
      const {data:current}=await db.from("cmis_attendance_sessions").select("id,status,roster_type").eq("id",id).maybeSingle();
      if(!current)return out({error:"Attendance session not found."},404);if(current.status!=="DRAFT")return out({error:"Only a DRAFT attendance session can be opened."},409);
      if(current.roster_type!=="CLASS")return out({error:"Subject attendance is not enabled until verified enrolment is available."},409);
      const {data,error}=await db.from("cmis_attendance_sessions").update({status:"OPEN"}).eq("id",id).eq("status","DRAFT").select("id,status").maybeSingle();
      if(error)return out({error:"Could not open attendance session."},500);if(!data)return out({error:"Attendance session changed. Refresh and retry."},409);
      await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_attendance_session_opened",entity_type:"attendance_session",entity_id:id});
      return out({attendanceSession:data});
    }
    if(action==="submit"&&req.method==="POST"){
      const {data,error}=await db.rpc("cmis_submit_attendance_session",{p_session_id:id,p_actor_id:actor.id});
      if(error)return out({error:error.message||"Could not submit attendance session."},409);
      await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_attendance_session_submitted",entity_type:"attendance_session",entity_id:id,metadata:data||{}});
      return out({attendanceSession:data});
    }
    if(action==="approve"&&req.method==="POST"){
      const {data,error}=await db.from("cmis_attendance_sessions").update({status:"APPROVED",approved_by:actor.id,approved_at:new Date().toISOString()}).eq("id",id).eq("status","SUBMITTED").select("id,status").maybeSingle();
      if(error)return out({error:"Could not approve attendance session."},500);if(!data)return out({error:"Only a SUBMITTED attendance session can be approved."},409);
      await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_attendance_session_approved",entity_type:"attendance_session",entity_id:id});
      return out({attendanceSession:data});
    }
    if(action==="lock"&&req.method==="POST"){
      const {data,error}=await db.from("cmis_attendance_sessions").update({status:"LOCKED",locked_by:actor.id,locked_at:new Date().toISOString()}).eq("id",id).eq("status","APPROVED").select("id,status").maybeSingle();
      if(error)return out({error:"Could not lock attendance session."},500);if(!data)return out({error:"Only an APPROVED attendance session can be locked."},409);
      await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_attendance_session_locked",entity_type:"attendance_session",entity_id:id});
      return out({attendanceSession:data});
    }
  }

  // CMIS Phase 2E — Programme Register, linked to normalized Department master data.
  if(route==="admin/cmis/programmes"&&["GET","POST"].includes(req.method)){
    const actor=await admin(req);if(!actor||(req.method==="GET"?!canManageFinance(actor):actor.cbtProfile.role!=="super_admin"))return out({error:"Only authorised finance staff or the Super Admin can access this programme registry."},403);
    if(req.method==="GET"){const {data,error}=await db.from("programs").select("id,code,name,short_name,degree_type,duration_in_semesters,department_id,status,created_at,updated_at,departments(id,code,name)").order("name");if(error)return out({error:"Could not load programmes."},500);return out({programmes:data||[]});}
    const b=await body(req),code=String(b.code||"").trim().toUpperCase(),name=String(b.name||"").trim().replace(/\s+/g," "),shortName=String(b.shortName||"").trim().replace(/\s+/g," "),degreeType=String(b.degreeType||"").trim(),duration=Number(b.durationInSemesters),departmentId=String(b.departmentId||"");
    if(!/^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(code)||name.length<3||name.length>160||shortName.length<2||shortName.length>60||!degreeType||degreeType.length>60||!Number.isInteger(duration)||duration<1||duration>20||!uuid(departmentId))return out({error:"Enter valid programme details, duration (1–20 semesters) and department."},400);
    const {data:department,error:departmentError}=await db.from("departments").select("id,status").eq("id",departmentId).maybeSingle();if(departmentError)return out({error:"Could not verify the selected department."},500);if(!department||department.status!=="ACTIVE")return out({error:"Select an existing active department."},400);
    const {data,error}=await db.from("programs").insert({code,name,short_name:shortName,degree_type:degreeType,duration_in_semesters:duration,department_id:departmentId}).select("id,code,name,short_name,degree_type,duration_in_semesters,department_id,status,created_at,updated_at,departments(id,code,name)").single();
    if(error)return out({error:error.code==="23505"?"A programme with this code already exists.":"Could not create programme."},error.code==="23505"?409:500);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_programme_created",entity_type:"programme",entity_id:data.id,metadata:{code,name,departmentId}});return out({programme:data},201);
  }
  const programmeRoute=route.match(/^admin\/cmis\/programmes\/([0-9a-f-]+)$/i);
  if(programmeRoute&&uuid(programmeRoute[1])&&req.method==="PUT"){
    const actor=await admin(req);if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can update programmes."},403);
    const b=await body(req),patch:any={};
    if(b.code!==undefined){const v=String(b.code).trim().toUpperCase();if(!/^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(v))return out({error:"Invalid programme code."},400);patch.code=v;}
    if(b.name!==undefined){const v=String(b.name).trim().replace(/\s+/g," ");if(v.length<3||v.length>160)return out({error:"Programme name must contain 3–160 characters."},400);patch.name=v;}
    if(b.shortName!==undefined){const v=String(b.shortName).trim().replace(/\s+/g," ");if(v.length<2||v.length>60)return out({error:"Programme short name must contain 2–60 characters."},400);patch.short_name=v;}
    if(b.degreeType!==undefined){const v=String(b.degreeType).trim();if(!v||v.length>60)return out({error:"Invalid qualification type."},400);patch.degree_type=v;}
    if(b.durationInSemesters!==undefined){const v=Number(b.durationInSemesters);if(!Number.isInteger(v)||v<1||v>20)return out({error:"Duration must be 1–20 semesters."},400);patch.duration_in_semesters=v;}
    if(b.departmentId!==undefined){const v=String(b.departmentId);if(!uuid(v))return out({error:"Select a valid department."},400);const {data:department,error}=await db.from("departments").select("id,status").eq("id",v).maybeSingle();if(error)return out({error:"Could not verify the selected department."},500);if(!department||department.status!=="ACTIVE")return out({error:"Select an existing active department."},400);patch.department_id=v;}
    if(b.status!==undefined){if(!["ACTIVE","INACTIVE"].includes(String(b.status)))return out({error:"Invalid programme status."},400);patch.status=b.status;}
    if(!Object.keys(patch).length)return out({error:"No programme changes supplied."},400);
    const {data,error}=await db.from("programs").update(patch).eq("id",programmeRoute[1]).select("id,code,name,short_name,degree_type,duration_in_semesters,department_id,status,created_at,updated_at,departments(id,code,name)").maybeSingle();
    if(error)return out({error:error.code==="23505"?"A programme with this code already exists.":"Could not update programme."},error.code==="23505"?409:400);if(!data)return out({error:"Programme not found."},404);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_programme_updated",entity_type:"programme",entity_id:data.id,metadata:patch});return out({programme:data});
  }
  // CMIS Phase 2D — normalized Department master data, linked to Faculty.
  if(route==="admin/cmis/departments"&&["GET","POST"].includes(req.method)){
    const actor=await admin(req);
    if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can manage the institutional department registry."},403);
    if(req.method==="GET"){
      const {data,error}=await db.from("departments").select("id,code,name,short_name,status,faculty_id,created_at,updated_at,faculties(id,code,name)").order("name");
      if(error)return out({error:"Could not load departments."},500);
      return out({departments:data||[]});
    }
    const b=await body(req),code=String(b.code||"").trim().toUpperCase(),name=String(b.name||"").trim().replace(/\s+/g," "),shortName=String(b.shortName||"").trim().replace(/\s+/g," "),facultyId=String(b.facultyId||"");
    if(!/^[A-Z0-9][A-Z0-9_-]{1,19}$/.test(code)||name.length<3||name.length>160||shortName.length<2||shortName.length>60||!uuid(facultyId))return out({error:"Enter a valid department code, name, short name and select a faculty."},400);
    const {data:faculty,error:facultyError}=await db.from("faculties").select("id,status").eq("id",facultyId).maybeSingle();
    if(facultyError)return out({error:"Could not verify the selected faculty."},500);
    if(!faculty||faculty.status!=="ACTIVE")return out({error:"Select an existing active faculty."},400);
    const {data,error}=await db.from("departments").insert({code,name,short_name:shortName,faculty_id:facultyId}).select("id,code,name,short_name,status,faculty_id,created_at,updated_at,faculties(id,code,name)").single();
    if(error)return out({error:error.code==="23505"?"A department with this code already exists.":"Could not create department."},error.code==="23505"?409:500);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_department_created",entity_type:"department",entity_id:data.id,metadata:{code,name,facultyId}});
    return out({department:data},201);
  }
  const departmentRoute=route.match(/^admin\/cmis\/departments\/([0-9a-f-]+)$/i);
  if(departmentRoute&&uuid(departmentRoute[1])&&req.method==="PUT"){
    const actor=await admin(req);
    if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can update departments."},403);
    const b=await body(req),patch:any={};
    if(b.code!==undefined){const code=String(b.code).trim().toUpperCase();if(!/^[A-Z0-9][A-Z0-9_-]{1,19}$/.test(code))return out({error:"Invalid department code."},400);patch.code=code;}
    if(b.name!==undefined){const name=String(b.name).trim().replace(/\s+/g," ");if(name.length<3||name.length>160)return out({error:"Department name must contain 3–160 characters."},400);patch.name=name;}
    if(b.shortName!==undefined){const shortName=String(b.shortName).trim().replace(/\s+/g," ");if(shortName.length<2||shortName.length>60)return out({error:"Department short name must contain 2–60 characters."},400);patch.short_name=shortName;}
    if(b.facultyId!==undefined){
      const facultyId=String(b.facultyId);
      if(!uuid(facultyId))return out({error:"Select a valid faculty."},400);
      const {data:faculty,error:facultyError}=await db.from("faculties").select("id,status").eq("id",facultyId).maybeSingle();
      if(facultyError)return out({error:"Could not verify the selected faculty."},500);
      if(!faculty||faculty.status!=="ACTIVE")return out({error:"Select an existing active faculty."},400);
      patch.faculty_id=facultyId;
    }
    if(b.status!==undefined){if(!["ACTIVE","INACTIVE"].includes(String(b.status)))return out({error:"Invalid department status."},400);patch.status=b.status;}
    if(!Object.keys(patch).length)return out({error:"No department changes supplied."},400);
    const {data,error}=await db.from("departments").update(patch).eq("id",departmentRoute[1]).select("id,code,name,short_name,status,faculty_id,created_at,updated_at,faculties(id,code,name)").maybeSingle();
    if(error)return out({error:error.code==="23505"?"A department with this code already exists.":"Could not update department."},error.code==="23505"?409:400);
    if(!data)return out({error:"Department not found."},404);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_department_updated",entity_type:"department",entity_id:data.id,metadata:patch});
    return out({department:data});
  }



  // CMIS Phase 2F — controlled Programme / Batch / Regulation / Semester / Subject mappings.
  const curriculumMappingRoute=route.match(/^admin\/cmis\/curriculum-mappings(?:\/([0-9a-f-]+))?$/i);
  if(curriculumMappingRoute){
    const actor=await admin(req);
    if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can manage curriculum mappings."},403);
    const mappingId=curriculumMappingRoute[1];
    const mappingSelect="id,batch_id,program_id,regulation_id,semester_id,subject_id,sequence_no,is_elective,is_active,created_at,updated_at,batches(label,start_year,end_year),programs(code,name,duration_in_semesters,departments(code,name)),regulations(code,name,effective_from_batch_year,effective_to_batch_year),semesters(number,label),subjects(code,name,credits,internal_max,external_max,total_max)";
    if(req.method==="GET"&&!mappingId){
      const [m,p,b,r,s,u]=await Promise.all([
        db.from("curriculum_mappings").select(mappingSelect).order("sequence_no",{ascending:true}),
        db.from("programs").select("id,code,name,duration_in_semesters,department_id,departments(code,name,status)").eq("status","ACTIVE").order("name"),
        db.from("batches").select("id,label,start_year,end_year").eq("is_active",true).order("start_year"),
        db.from("regulations").select("id,code,name,effective_from_batch_year,effective_to_batch_year").eq("is_active",true).order("effective_from_batch_year"),
        db.from("semesters").select("id,number,label").eq("is_active",true).order("display_order"),
        db.from("subjects").select("id,code,name,credits,internal_max,external_max,total_max").eq("is_active",true).order("code")
      ]);
      const failed=[m,p,b,r,s,u].find(x=>x.error);
      if(failed)return out({error:"Could not load curriculum mapping register."},500);
      const programmes=(p.data||[]).filter((x:any)=>x.departments?.status==="ACTIVE");
      return out({mappings:m.data||[],options:{programmes,batches:b.data||[],regulations:r.data||[],semesters:s.data||[],subjects:u.data||[]}});
    }
    if(req.method==="POST"&&!mappingId){
      const b=await body(req);
      const programId=String(b.programId||""),batchId=String(b.batchId||""),regulationId=String(b.regulationId||""),semesterId=String(b.semesterId||""),subjectId=String(b.subjectId||"");
      const sequenceNo=Number(b.sequenceNo??0),isElective=b.isElective===true;
      if(!uuid(programId)||!uuid(batchId)||!uuid(regulationId)||!uuid(semesterId)||!uuid(subjectId)||!Number.isInteger(sequenceNo)||sequenceNo<1||sequenceNo>500)return out({error:"Select a valid programme, intake batch, regulation, semester and subject; sequence must be 1–500."},400);
      const [p,bt,rg,sm,sj]=await Promise.all([
        db.from("programs").select("id,status,duration_in_semesters,departments!inner(id,status)").eq("id",programId).maybeSingle(),
        db.from("batches").select("id,start_year,is_active").eq("id",batchId).maybeSingle(),
        db.from("regulations").select("id,effective_from_batch_year,effective_to_batch_year,is_active").eq("id",regulationId).maybeSingle(),
        db.from("semesters").select("id,number,is_active").eq("id",semesterId).maybeSingle(),
        db.from("subjects").select("id,is_active").eq("id",subjectId).maybeSingle()
      ]);
      if(p.error||bt.error||rg.error||sm.error||sj.error)return out({error:"Could not validate the selected academic records."},500);
      if(!p.data||p.data.status!=="ACTIVE"||p.data.departments?.status!=="ACTIVE")return out({error:"The selected programme or its department is not active."},400);
      if(!bt.data||!bt.data.is_active)return out({error:"The selected intake batch is not active."},400);
      if(!rg.data||!rg.data.is_active)return out({error:"The selected regulation is not active."},400);
      if(bt.data.start_year<rg.data.effective_from_batch_year||(rg.data.effective_to_batch_year!==null&&bt.data.start_year>rg.data.effective_to_batch_year))return out({error:"The regulation is not effective for the selected intake batch year."},400);
      if(!sm.data||!sm.data.is_active||sm.data.number>p.data.duration_in_semesters)return out({error:"The selected semester is inactive or exceeds the programme duration."},400);
      if(!sj.data||!sj.data.is_active)return out({error:"The selected subject is not active."},400);
      const row={batch_id:batchId,program_id:programId,regulation_id:regulationId,semester_id:semesterId,subject_id:subjectId,sequence_no:sequenceNo,is_elective:isElective};
      const {data,error}=await db.from("curriculum_mappings").insert(row).select(mappingSelect).single();
      if(error)return out({error:error.code==="23505"?"This subject is already mapped to this programme, batch, regulation and semester.":error.code==="23503"?"One of the selected academic records no longer exists.":"Could not create curriculum mapping."},error.code==="23505"?409:400);
      await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_curriculum_mapping_created",entity_type:"curriculum_mapping",entity_id:data.id,metadata:row});
      return out({mapping:data},201);
    }
    if(req.method==="PUT"&&mappingId&&uuid(mappingId)){
      const b=await body(req);
      if(typeof b.isActive!=="boolean")return out({error:"Only active status can be changed for a curriculum mapping."},400);
      const {data,error}=await db.from("curriculum_mappings").update({is_active:b.isActive}).eq("id",mappingId).select(mappingSelect).maybeSingle();
      if(error)return out({error:"Could not update curriculum mapping status."},400);
      if(!data)return out({error:"Curriculum mapping not found."},404);
      await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_curriculum_mapping_status_updated",entity_type:"curriculum_mapping",entity_id:mappingId,metadata:{is_active:b.isActive}});
      return out({mapping:data});
    }
    return out({error:"Unsupported curriculum mapping operation."},405);
  }

  // CMIS Phase 2E — Super Admin-only normalized academic setup registers.
  const cmisSetupTables:any={semesters:"semesters",regulations:"regulations",batches:"batches",subjects:"subjects"};
  const cmisSetupRoute=route.match(/^admin\/cmis\/(semesters|regulations|batches|subjects)(?:\/([0-9a-f-]+))?$/i);
  if(cmisSetupRoute){
    const actor=await admin(req);
    if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can manage academic setup registers."},403);
    const kind=cmisSetupRoute[1].toLowerCase(),id=cmisSetupRoute[2],table=cmisSetupTables[kind];
    const fields:any={semesters:"id,number,label,display_order,is_active,created_at,updated_at",regulations:"id,code,name,effective_from_batch_year,effective_to_batch_year,is_active,created_at,updated_at",batches:"id,label,start_year,end_year,is_active,created_at,updated_at",subjects:"id,code,name,short_name,subject_type,credits,internal_max,external_max,total_max,has_internal,has_external,is_active,created_at,updated_at"};
    if(req.method==="GET"&&!id){
      const {data,error}=await db.from(table).select(fields[kind]).order(kind==="semesters"?"display_order":kind==="batches"?"start_year":kind==="regulations"?"effective_from_batch_year":"code",{ascending:true});
      if(error)return out({error:"Could not load "+kind+" register."},500);
      return out({[kind]:data||[]});
    }
    if(req.method==="POST"&&!id){
      const b=await body(req);let row:any={};
      if(kind==="semesters"){
        const number=Number(b.number),displayOrder=Number(b.displayOrder),label=String(b.label||"").trim().replace(/\s+/g," ");
        if(!Number.isInteger(number)||number<1||number>20||!Number.isInteger(displayOrder)||displayOrder<1||displayOrder>20||label.length<3||label.length>60)return out({error:"Enter semester number and display order (1–20) and a valid label."},400);
        row={number,label,display_order:displayOrder};
      }else if(kind==="regulations"){
        const code=String(b.code||"").trim().toUpperCase(),name=String(b.name||"").trim().replace(/\s+/g," "),from=Number(b.effectiveFromBatchYear),to=b.effectiveToBatchYear===null||b.effectiveToBatchYear===""||b.effectiveToBatchYear===undefined?null:Number(b.effectiveToBatchYear);
        if(!/^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(code)||name.length<3||name.length>160||!Number.isInteger(from)||from<2000||from>2200||(to!==null&&(!Number.isInteger(to)||to<from||to>2200)))return out({error:"Enter valid regulation code, name and effective batch-year range."},400);
        row={code,name,effective_from_batch_year:from,effective_to_batch_year:to};
      }else if(kind==="batches"){
        const label=String(b.label||"").trim().replace(/\s+/g," "),start=Number(b.startYear),end=Number(b.endYear);
        if(label.length<3||label.length>80||!Number.isInteger(start)||!Number.isInteger(end)||start<2000||end<start||end>2200)return out({error:"Enter a valid intake batch label and year range."},400);
        row={label,start_year:start,end_year:end};
      }else{
        const code=String(b.code||"").trim().toUpperCase(),name=String(b.name||"").trim().replace(/\s+/g," "),shortName=String(b.shortName||"").trim().replace(/\s+/g," "),subjectType=String(b.subjectType||"").trim(),credits=Number(b.credits),internalMax=Number(b.internalMax??20),externalMax=Number(b.externalMax??80),totalMax=Number(b.totalMax??100),hasInternal=b.hasInternal!==false,hasExternal=b.hasExternal!==false;
        if(!/^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(code)||name.length<3||name.length>160||shortName.length>60||!subjectType||subjectType.length>40||!Number.isFinite(credits)||credits<0||credits>20||!Number.isFinite(internalMax)||internalMax<0||internalMax>100||!Number.isFinite(externalMax)||externalMax<0||externalMax>100||!Number.isFinite(totalMax)||totalMax<0||totalMax>200||Math.abs(internalMax+externalMax-totalMax)>0.001)return out({error:"Enter valid subject details. Assessment maxima must add up to the total maximum."},400);
        const {data:duplicate}=await db.from("subjects").select("id").ilike("code",code).limit(1);
        if(duplicate?.length)return out({error:"A subject with this code already exists."},409);
        row={code,name,short_name:shortName,subject_type:subjectType,credits,internal_max:internalMax,external_max:externalMax,total_max:totalMax,has_internal:hasInternal,has_external:hasExternal};
      }
      const {data,error}=await db.from(table).insert(row).select(fields[kind]).single();
      if(error)return out({error:error.code==="23505"?"A record with this unique code, number or label already exists.":"Could not create "+kind+" record."},error.code==="23505"?409:400);
      await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_"+kind.slice(0,-1)+"_created",entity_type:kind.slice(0,-1),entity_id:data.id,metadata:row});
      return out({[kind.slice(0,-1)]:data},201);
    }
    if(req.method==="PUT"&&id&&uuid(id)){
      const b=await body(req),patch:any={};
      if(kind==="semesters"){
        if(b.label!==undefined){const v=String(b.label).trim().replace(/\s+/g," ");if(v.length<3||v.length>60)return out({error:"Semester label must contain 3–60 characters."},400);patch.label=v;}
        if(b.isActive!==undefined){if(typeof b.isActive!=="boolean")return out({error:"Invalid active status."},400);patch.is_active=b.isActive;}
      }else if(kind==="regulations"){
        if(b.name!==undefined){const v=String(b.name).trim().replace(/\s+/g," ");if(v.length<3||v.length>160)return out({error:"Regulation name must contain 3–160 characters."},400);patch.name=v;}
        if(b.effectiveToBatchYear!==undefined){const v=b.effectiveToBatchYear===null||b.effectiveToBatchYear===""?null:Number(b.effectiveToBatchYear);if(v!==null&&(!Number.isInteger(v)||v<2000||v>2200))return out({error:"Invalid end year."},400);patch.effective_to_batch_year=v;}
        if(b.isActive!==undefined){if(typeof b.isActive!=="boolean")return out({error:"Invalid active status."},400);patch.is_active=b.isActive;}
      }else if(kind==="batches"){
        if(b.isActive!==undefined){if(typeof b.isActive!=="boolean")return out({error:"Invalid active status."},400);patch.is_active=b.isActive;}
      }else{
        if(b.name!==undefined){const v=String(b.name).trim().replace(/\s+/g," ");if(v.length<3||v.length>160)return out({error:"Subject name must contain 3–160 characters."},400);patch.name=v;}
        if(b.shortName!==undefined)patch.short_name=String(b.shortName).trim().slice(0,60);
        if(b.subjectType!==undefined){const v=String(b.subjectType).trim();if(!v||v.length>40)return out({error:"Invalid subject type."},400);patch.subject_type=v;}
        if(b.isActive!==undefined){if(typeof b.isActive!=="boolean")return out({error:"Invalid active status."},400);patch.is_active=b.isActive;}
      }
      if(!Object.keys(patch).length)return out({error:"No supported changes supplied."},400);
      const {data,error}=await db.from(table).update(patch).eq("id",id).select(fields[kind]).maybeSingle();
      if(error)return out({error:error.code==="23505"?"This register value is already in use.":"Could not update register record."},error.code==="23505"?409:400);
      if(!data)return out({error:"Register record not found."},404);
      await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_"+kind.slice(0,-1)+"_updated",entity_type:kind.slice(0,-1),entity_id:id,metadata:patch});
      return out({[kind.slice(0,-1)]:data});
    }
    return out({error:"Unsupported academic register operation."},405);
  }

  // CMIS — Super Admin-only student profile verification. Candidate identity and CBT credentials remain intact.
  const studentProfileRoute=route.match(/^admin\/cmis\/student-profiles(?:\/([0-9a-f-]+))?$/i);
  if(studentProfileRoute){
    const actor=await admin(req);
    if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can verify student profiles."},403);
    const id=studentProfileRoute[1];
    const studentPhotoUploadRoute=route.match(/^admin\/cmis\/student-profiles\/([0-9a-f-]+)\/photo$/i);
    if(req.method==="POST"&&studentPhotoUploadRoute&&uuid(studentPhotoUploadRoute[1])){
      const studentId=studentPhotoUploadRoute[1];
      const {data:candidate,error:lookupError}=await db.from("cbt_candidates").select("id,photo_url").eq("id",studentId).maybeSingle();
      if(lookupError)return out({error:"Could not verify the student record."},500);
      if(!candidate)return out({error:"Student record not found."},404);
      const contentType=(req.headers.get("content-type")||"").toLowerCase().split(";")[0].trim();
      const extensions:Record<string,string>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
      if(!extensions[contentType])return out({error:"Upload a JPG, PNG or WebP passport photo."},415);
      const bytes=new Uint8Array(await req.arrayBuffer());
      if(!bytes.byteLength||bytes.byteLength>5*1024*1024)return out({error:"Passport photo must be between 1 byte and 5 MB."},413);
      const jpeg=contentType==="image/jpeg"&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
      const png=contentType==="image/png"&&bytes.length>=8&&[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((v,i)=>bytes[i]===v);
      const webp=contentType==="image/webp"&&bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WEBP";
      if(!jpeg&&!png&&!webp)return out({error:"The selected file does not match its image format."},415);
      const path=studentId+"/"+crypto.randomUUID()+"."+extensions[contentType];
      const {error:uploadError}=await db.storage.from("cbt-student-photos").upload(path,bytes,{contentType,upsert:false,cacheControl:"3600"});
      if(uploadError)return out({error:"Could not upload the passport photo to private storage."},400);
      const {data,error:updateError}=await db.from("cbt_candidates").update({photo_url:path}).eq("id",studentId)
        .select("id,reg_no,full_name,department,course_of_study,level,session,academic_year,phone_number,email,photo_url,date_of_birth,gender,is_active").maybeSingle();
      if(updateError||!data){await db.storage.from("cbt-student-photos").remove([path]);return out({error:"Passport photo was uploaded but the student profile could not be updated."},500);}
      const {error:auditError}=await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_student_passport_photo_uploaded",entity_type:"cbt_candidate",entity_id:studentId,metadata:{replaced_existing_photo:Boolean(candidate.photo_url),content_type:contentType,size_bytes:bytes.byteLength}});
      if(auditError){await db.from("cbt_candidates").update({photo_url:candidate.photo_url}).eq("id",studentId);await db.storage.from("cbt-student-photos").remove([path]);return out({error:"Passport photo could not be audit logged; the previous profile photo was retained."},500);}
      return out({student:{...data,photo_url:await signedStudentPhoto(data.photo_url)}});
    }
    if(req.method==="GET"&&!id){
      const {data,error}=await db.from("cbt_candidates")
        .select("id,reg_no,full_name,department,course_of_study,level,session,academic_year,phone_number,email,photo_url,date_of_birth,gender,is_active")
        .order("reg_no",{ascending:true});
      if(error)return out({error:"Could not load student profile verification records."},500);
      const students=await Promise.all((data||[]).map(async(student:any)=>({...student,photo_url:await signedStudentPhoto(student.photo_url)})));
      return out({students});
    }
    if(req.method==="PUT"&&id&&uuid(id)){
      const b=await body(req),patch:any={};
      if(b.dateOfBirth!==undefined){
        const value=b.dateOfBirth===null||b.dateOfBirth===""?null:String(b.dateOfBirth);
        if(value!==null&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number.isNaN(Date.parse(value))||value>new Date().toISOString().slice(0,10)))return out({error:"Enter a valid date of birth that is not in the future."},400);
        patch.date_of_birth=value;
      }
      if(b.gender!==undefined){
        const value=b.gender===null||b.gender===""?null:String(b.gender);
        if(value!==null&&!["Male","Female","Other"].includes(value))return out({error:"Select a valid gender value."},400);
        patch.gender=value;
      }
      if(b.phoneNumber!==undefined){
        const value=String(b.phoneNumber||"").trim();
        if(value.length>30||value&&!/^\+?[0-9 ()-]{7,30}$/.test(value))return out({error:"Enter a valid phone number."},400);
        patch.phone_number=value;
      }
      if(b.email!==undefined){
        const value=String(b.email||"").trim().toLowerCase();
        if(value.length>160||value&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))return out({error:"Enter a valid email address."},400);
        patch.email=value;
      }
      if(!Object.keys(patch).length)return out({error:"No profile fields were supplied."},400);
      const {data,error}=await db.from("cbt_candidates").update(patch).eq("id",id)
        .select("id,reg_no,full_name,department,course_of_study,level,session,academic_year,phone_number,email,photo_url,date_of_birth,gender,is_active").maybeSingle();
      if(error)return out({error:"Could not save student profile verification details."},400);
      if(!data)return out({error:"Student record not found."},404);
      await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_student_profile_verified",entity_type:"cbt_candidate",entity_id:id,metadata:{updated_fields:Object.keys(patch)}});
      return out({student:{...data,photo_url:await signedStudentPhoto(data.photo_url)}});
    }
    return out({error:"Unsupported student profile verification operation."},405);
  }

  // CMIS — read-only student enrolment readiness audit. Aggregate counts only; no personal records leave the service role.
  if (req.method === "GET" && route === "admin/cmis/student-enrolment-readiness") {
    const actor = await admin(req);
    if (!actor || actor.cbtProfile.role !== "super_admin") return out({error:"Only the Super Admin can view student enrolment readiness."},403);
    const [candidates,roster,students,batches,regulations,mappings,semesters,subjects] = await Promise.all([
      db.from("cbt_candidates").select("id,phone_number,email,photo_url,is_active,date_of_birth,gender"),
      db.from("cbt_student_roster_drafts").select("id,address,status"),
      db.from("students").select("id",{count:"exact",head:true}),
      db.from("batches").select("id",{count:"exact",head:true}),
      db.from("regulations").select("id",{count:"exact",head:true}),
      db.from("curriculum_mappings").select("id",{count:"exact",head:true}),
      db.from("semesters").select("id",{count:"exact",head:true}),
      db.from("subjects").select("id",{count:"exact",head:true})
    ]);
    const failed=[candidates,roster,students,batches,regulations,mappings,semesters,subjects].find((x:any)=>x.error);
    if(failed)return out({error:"Could not complete the student enrolment readiness audit."},500);
    const candidateRows=candidates.data||[], rosterRows=roster.data||[];
    const empty=(v:any)=>!String(v??"").trim();
    const readiness={
      candidateCount:candidateRows.length,
      activeCandidateCount:candidateRows.filter((x:any)=>x.is_active).length,
      missingDateOfBirth:candidateRows.filter((x:any)=>!x.date_of_birth).length,
      missingGender:candidateRows.filter((x:any)=>empty(x.gender)).length,
      missingPhone:candidateRows.filter((x:any)=>empty(x.phone_number)).length,
      missingEmail:candidateRows.filter((x:any)=>empty(x.email)).length,
      missingPhoto:candidateRows.filter((x:any)=>empty(x.photo_url)).length,
      rosterCount:rosterRows.length,
      missingAddress:rosterRows.filter((x:any)=>empty(x.address)).length,
      rosterImported:rosterRows.filter((x:any)=>x.status==="imported").length,
      rosterNeedsReview:rosterRows.filter((x:any)=>x.status==="needs_review").length,
      rosterDraft:rosterRows.filter((x:any)=>x.status==="draft").length,
      normalizedStudentCount:students.count||0,
      batchCount:batches.count||0,
      regulationCount:regulations.count||0,
      curriculumMappingCount:mappings.count||0,
      semesterCount:semesters.count||0,
      subjectCount:subjects.count||0
    };
    return out({readiness});
  }

  // CMIS Phase 2B — normalized Faculty and Academic Session master data.
  // These routes are intentionally Super Admin-only; do not expose service-role tables to browser clients.
  if (route === "admin/cmis/faculties" && ["GET","POST"].includes(req.method)) {
    const actor = await admin(req);
    if (!actor || actor.cbtProfile.role !== "super_admin") return out({error:"Only the Super Admin can manage the institutional faculty registry."},403);
    if (req.method === "GET") {
      const {data,error}=await db.from("faculties").select("id,code,name,short_name,status,created_at,updated_at").order("name");
      if(error)return out({error:"Could not load faculties."},500);
      return out({faculties:data||[]});
    }
    const b=await body(req),code=String(b.code||"").trim().toUpperCase(),name=String(b.name||"").trim().replace(/\s+/g," "),shortName=String(b.shortName||"").trim().replace(/\s+/g," ");
    if(!/^[A-Z0-9][A-Z0-9_-]{1,19}$/.test(code)||name.length<3||name.length>160||shortName.length>60)return out({error:"Enter a valid faculty code (2–20 characters), name and optional short name."},400);
    const {data,error}=await db.from("faculties").insert({code,name,short_name:shortName}).select("id,code,name,short_name,status,created_at,updated_at").single();
    if(error)return out({error:error.code==="23505"?"A faculty with this code already exists.":"Could not create faculty."},error.code==="23505"?409:500);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_faculty_created",entity_type:"faculty",entity_id:data.id,metadata:{code,name}});
    return out({faculty:data},201);
  }
  const facultyRoute=route.match(/^admin\/cmis\/faculties\/([0-9a-f-]+)$/i);
  if(facultyRoute&&uuid(facultyRoute[1])&&req.method==="PUT"){
    const actor=await admin(req);
    if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can update faculties."},403);
    const b=await body(req),patch:any={};
    if(b.code!==undefined){const code=String(b.code).trim().toUpperCase();if(!/^[A-Z0-9][A-Z0-9_-]{1,19}$/.test(code))return out({error:"Invalid faculty code."},400);patch.code=code;}
    if(b.name!==undefined){const name=String(b.name).trim().replace(/\s+/g," ");if(name.length<3||name.length>160)return out({error:"Faculty name must contain 3–160 characters."},400);patch.name=name;}
    if(b.shortName!==undefined){const shortName=String(b.shortName).trim().replace(/\s+/g," ");if(shortName.length>60)return out({error:"Short name is too long."},400);patch.short_name=shortName;}
    if(b.status!==undefined){if(!["ACTIVE","INACTIVE"].includes(String(b.status)))return out({error:"Invalid faculty status."},400);patch.status=b.status;}
    if(!Object.keys(patch).length)return out({error:"No faculty changes supplied."},400);
    const {data,error}=await db.from("faculties").update(patch).eq("id",facultyRoute[1]).select("id,code,name,short_name,status,created_at,updated_at").maybeSingle();
    if(error)return out({error:error.code==="23505"?"A faculty with this code already exists.":"Could not update faculty."},error.code==="23505"?409:500);
    if(!data)return out({error:"Faculty not found."},404);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_faculty_updated",entity_type:"faculty",entity_id:data.id,metadata:patch});
    return out({faculty:data});
  }
  if(route==="admin/cmis/academic-sessions"&&["GET","POST"].includes(req.method)){
    const actor=await admin(req);
    if(!actor||(req.method==="GET"?!canManageFinance(actor):actor.cbtProfile.role!=="super_admin"))return out({error:"Only authorised finance staff or the Super Admin can access academic sessions."},403);
    if(req.method==="GET"){
      const {data,error}=await db.from("academic_sessions").select("id,code,label,start_date,end_date,status,is_current,created_at,updated_at").order("start_date",{ascending:false,nullsFirst:false});
      if(error)return out({error:"Could not load academic sessions."},500);
      return out({sessions:data||[]});
    }
    const b=await body(req),code=String(b.code||"").trim().toUpperCase(),label=String(b.label||"").trim().replace(/\s+/g," "),startDate=b.startDate?String(b.startDate):null,endDate=b.endDate?String(b.endDate):null;
    if(!/^[0-9]{4}\/[0-9]{4}$/.test(code)||label.length<4||label.length>80)return out({error:"Use an academic session code such as 2025/2026 and a valid display label."},400);
    if(startDate&&!/^\d{4}-\d{2}-\d{2}$/.test(startDate)||endDate&&!/^\d{4}-\d{2}-\d{2}$/.test(endDate)||(startDate&&endDate&&startDate>endDate))return out({error:"Enter valid session dates in YYYY-MM-DD order."},400);
    const {data,error}=await db.from("academic_sessions").insert({code,label,start_date:startDate,end_date:endDate}).select("id,code,label,start_date,end_date,status,is_current,created_at,updated_at").single();
    if(error)return out({error:error.code==="23505"?"This academic session already exists.":"Could not create academic session."},error.code==="23505"?409:500);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_academic_session_created",entity_type:"academic_session",entity_id:data.id,metadata:{code,label}});
    return out({session:data},201);
  }
  const sessionRoute=route.match(/^admin\/cmis\/academic-sessions\/([0-9a-f-]+)$/i);
  if(sessionRoute&&uuid(sessionRoute[1])&&req.method==="PUT"){
    const actor=await admin(req);
    if(!actor||actor.cbtProfile.role!=="super_admin")return out({error:"Only the Super Admin can update academic sessions."},403);
    const b=await body(req),patch:any={};
    if(b.label!==undefined){const label=String(b.label).trim().replace(/\s+/g," ");if(label.length<4||label.length>80)return out({error:"Session label must contain 4–80 characters."},400);patch.label=label;}
    if(b.startDate!==undefined)patch.start_date=b.startDate||null;
    if(b.endDate!==undefined)patch.end_date=b.endDate||null;
    if(b.status!==undefined){if(!["PLANNED","ACTIVE","CLOSED"].includes(String(b.status)))return out({error:"Invalid academic session status."},400);patch.status=b.status;}
    if(b.isCurrent===true){
      const {data:target,error:targetError}=await db.from("academic_sessions").select("id").eq("id",sessionRoute[1]).maybeSingle();
      if(targetError)return out({error:"Could not verify the selected academic session."},500);
      if(!target)return out({error:"Academic session not found."},404);
      const {error:clearError}=await db.from("academic_sessions").update({is_current:false}).eq("is_current",true).neq("id",sessionRoute[1]);
      if(clearError)return out({error:"Could not safely switch the current academic session."},500);
      patch.is_current=true;patch.status="ACTIVE";
    }
    if(b.isCurrent===false)patch.is_current=false;
    if(!Object.keys(patch).length)return out({error:"No academic session changes supplied."},400);
    if(patch.start_date&&!/^\d{4}-\d{2}-\d{2}$/.test(String(patch.start_date))||patch.end_date&&!/^\d{4}-\d{2}-\d{2}$/.test(String(patch.end_date))||(patch.start_date&&patch.end_date&&patch.start_date>patch.end_date))return out({error:"Enter valid session dates in YYYY-MM-DD order."},400);
    const {data,error}=await db.from("academic_sessions").update(patch).eq("id",sessionRoute[1]).select("id,code,label,start_date,end_date,status,is_current,created_at,updated_at").maybeSingle();
    if(error)return out({error:error.code==="23505"?"This academic session code is already in use.":error.code==="23514"?"A current session must have ACTIVE status.":"Could not update academic session."},error.code==="23505"?409:400);
    if(!data)return out({error:"Academic session not found."},404);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_academic_session_updated",entity_type:"academic_session",entity_id:data.id,metadata:patch});
    return out({session:data});
  }

  // CMIS Finance — Super Admin only. All money operations are server-side and audited.
  const financeRoot = "admin/cmis/finance";
  if (route === financeRoot && req.method === "GET") {
    const actor = await admin(req);
    if (!actor || !canViewFinance(actor)) return out({error:"You are not authorised to view finance records."},403);
    const readOnly=actor.cbtProfile.role==="admissions_officer"&&!canManageFinance(actor);
    const [schedules,invoices,payments,bankAccounts] = await Promise.all([
      readOnly?Promise.resolve({data:[],error:null}):db.from("cmis_fee_schedules").select("id,code,name,academic_session_id,programme_id,level,currency,status,effective_from,effective_to,notes,academic_sessions(code,label),programs(code,name),cmis_fee_schedule_items(id,item_code,item_name,amount,is_mandatory,sort_order)").order("created_at",{ascending:false}),
      db.from("cmis_student_invoices").select("id,invoice_number,student_id,academic_session_id,fee_schedule_id,currency,subtotal,discount_total,total_due,status,issued_at,due_date,created_at,cbt_candidates(reg_no,full_name,level,course_of_study),cmis_student_invoice_items(item_code,item_name,quantity,unit_amount,line_total),cmis_payment_allocations(amount,reversed_amount,payment_id)").order("created_at",{ascending:false}).limit(100),
      db.from("cmis_finance_payments").select("id,payment_reference,student_id,invoice_id,amount,currency,payment_method,status,paid_at,confirmed_at,external_reference,evidence_path,receipt_file_name,receipt_mime_type,rejection_reason,verification_note,notes,created_at,cbt_candidates(reg_no,full_name),cmis_student_invoices(invoice_number),cmis_payment_allocations(amount,reversed_amount,invoice_id,cmis_student_invoices(invoice_number))").order("created_at",{ascending:false}).limit(200),
      readOnly?Promise.resolve({data:[],error:null}):db.from("cmis_finance_bank_accounts").select("id,bank_name,account_name,account_number,bank_code,is_active,notes,created_at,updated_at").order("created_at",{ascending:false})
    ]);
    if(schedules.error||invoices.error||payments.error||bankAccounts.error)return out({error:"Could not load finance registers."},500);
    const paymentRows=await Promise.all((payments.data||[]).map(async (p:any)=>{
      if(!p.evidence_path)return {...p,receipt_url:null};
      const {data}=await db.storage.from("cmis-payment-evidence").createSignedUrl(p.evidence_path,300);
      return {...p,receipt_url:data?.signedUrl||null};
    }));
    return out({readOnly,schedules:schedules.data||[],invoices:invoices.data||[],payments:paymentRows,bankAccounts:bankAccounts.data||[]});
  }
  if(route===financeRoot+"/bank-accounts"&&["POST","PUT"].includes(req.method)){
    const actor=await admin(req);if(!actor||!canManageFinance(actor))return out({error:"Only Super Admin or Finance Officer can manage school bank details."},403);
    const b=await body(req),bankName=String(b.bankName||"").trim(),accountName=String(b.accountName||"").trim(),accountNumber=String(b.accountNumber||"").trim(),bankCode=String(b.bankCode||"").trim().slice(0,20),notes=String(b.notes||"").trim().slice(0,500),isActive=b.isActive!==false,id=String(b.id||"");
    if(bankName.length<2||bankName.length>100||accountName.length<2||accountName.length>160||!/^\\d{10}$/.test(accountNumber))return out({error:"Enter a valid bank name, account name and 10-digit Nigerian account number."},400);
    if(req.method==="PUT"&&!uuid(id))return out({error:"Select a valid bank account to update."},400);
    if(isActive)await db.from("cmis_finance_bank_accounts").update({is_active:false,updated_by:actor.id,updated_at:new Date().toISOString()}).eq("is_active",true);
    const values={bank_name:bankName,account_name:accountName,account_number:accountNumber,bank_code:bankCode||null,notes:notes||null,is_active:isActive,updated_by:actor.id,updated_at:new Date().toISOString()};
    const result=req.method==="PUT"&&uuid(id)
      ?await db.from("cmis_finance_bank_accounts").update(values).eq("id",id).select("*").maybeSingle()
      :await db.from("cmis_finance_bank_accounts").insert({...values,created_by:actor.id}).select("*").single();
    if(result.error||!result.data)return out({error:"Could not save school bank account details."},500);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_finance_bank_account_saved",entity_type:"finance_bank_account",entity_id:result.data.id,metadata:{bankName,accountName,accountNumberLast4:accountNumber.slice(-4),isActive}});
    return out({bankAccount:result.data},req.method==="POST"?201:200);
  }
  if (route === financeRoot + "/fee-schedules" && req.method === "POST") {
    const actor=await admin(req);if(!actor||!canManageFinance(actor))return out({error:"Only Super Admin or Finance Officer can create fee schedules."},403);
    const b=await body(req),code=String(b.code||"").trim().toUpperCase(),name=String(b.name||"").trim(),sessionId=String(b.academicSessionId||""),programmeId=b.programmeId?String(b.programmeId):null,level=b.level?String(b.level):null;
    if(!/^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(code)||name.length<3||name.length>160||!uuid(sessionId)||programmeId&&!uuid(programmeId)||level&&!["100L","200L","300L"].includes(level))return out({error:"Enter valid schedule code, name, academic session, programme and level."},400);
    const {data:session,error:se}=await db.from("academic_sessions").select("id").eq("id",sessionId).maybeSingle();if(se||!session)return out({error:"Select a valid academic session."},400);
    if(programmeId){const {data:programme,error:pe}=await db.from("programs").select("id").eq("id",programmeId).maybeSingle();if(pe||!programme)return out({error:"Select a valid programme."},400);}
    const {data,error}=await db.from("cmis_fee_schedules").insert({code,name,academic_session_id:sessionId,programme_id:programmeId,level,currency:"NGN",status:"DRAFT",effective_from:b.effectiveFrom||null,effective_to:b.effectiveTo||null,notes:String(b.notes||"").slice(0,1000),created_by:actor.id}).select("*").single();
    if(error)return out({error:error.code==="23505"?"Fee schedule code already exists.":"Could not create fee schedule."},error.code==="23505"?409:500);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_fee_schedule_created",entity_type:"fee_schedule",entity_id:data.id,metadata:{code,name,sessionId,programmeId,level}});
    return out({schedule:data},201);
  }
  const feeScheduleRoute=route.match(/^admin\/cmis\/finance\/fee-schedules\/([0-9a-f-]+)$/i);
  if(feeScheduleRoute&&uuid(feeScheduleRoute[1])&&req.method==="PUT"){
    const actor=await admin(req);if(!actor||!canManageFinance(actor))return out({error:"Only Super Admin or Finance Officer can update fee schedules."},403);
    const b=await body(req),patch:any={};
    if(b.name!==undefined){const v=String(b.name).trim();if(v.length<3||v.length>160)return out({error:"Schedule name must contain 3–160 characters."},400);patch.name=v;}
    if(b.status!==undefined){if(!["DRAFT","ACTIVE","INACTIVE"].includes(String(b.status)))return out({error:"Invalid fee schedule status."},400);patch.status=b.status;}
    if(b.notes!==undefined)patch.notes=String(b.notes).slice(0,1000);
    if(!Object.keys(patch).length)return out({error:"No schedule changes supplied."},400);
    const {data,error}=await db.from("cmis_fee_schedules").update(patch).eq("id",feeScheduleRoute[1]).select("*").maybeSingle();
    if(error)return out({error:"Could not update fee schedule."},500);if(!data)return out({error:"Fee schedule not found."},404);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_fee_schedule_updated",entity_type:"fee_schedule",entity_id:data.id,metadata:patch});return out({schedule:data});
  }
  const feeItemRoute=route.match(/^admin\/cmis\/finance\/fee-schedules\/([0-9a-f-]+)\/items$/i);
  if(feeItemRoute&&uuid(feeItemRoute[1])&&req.method==="POST"){
    const actor=await admin(req);if(!actor||!canManageFinance(actor))return out({error:"Only Super Admin or Finance Officer can add fee items."},403);
    const b=await body(req),itemCode=String(b.itemCode||"").trim().toUpperCase(),itemName=String(b.itemName||"").trim(),amount=Number(b.amount);
    if(!/^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(itemCode)||itemName.length<2||itemName.length>160||!Number.isFinite(amount)||amount<=0||amount>100000000)return out({error:"Enter valid fee item code, name and positive NGN amount."},400);
    const {data:schedule,error:se}=await db.from("cmis_fee_schedules").select("id,status").eq("id",feeItemRoute[1]).maybeSingle();if(se||!schedule)return out({error:"Fee schedule not found."},404);if(schedule.status!=="DRAFT")return out({error:"Only DRAFT fee schedules can be edited. Deactivate and create a new version instead."},409);
    const {data,error}=await db.from("cmis_fee_schedule_items").insert({fee_schedule_id:feeItemRoute[1],item_code:itemCode,item_name:itemName,amount,is_mandatory:b.isMandatory!==false,sort_order:Number.isInteger(Number(b.sortOrder))?Number(b.sortOrder):0}).select("*").single();
    if(error)return out({error:error.code==="23505"?"This fee item code already exists in the schedule.":"Could not add fee item."},error.code==="23505"?409:500);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_fee_item_created",entity_type:"fee_schedule_item",entity_id:data.id,metadata:{scheduleId:feeItemRoute[1],itemCode,itemName,amount}});return out({item:data},201);
  }
  if(route===financeRoot+"/invoices"&&req.method==="POST"){
    const actor=await admin(req);if(!actor||!canManageFinance(actor))return out({error:"Only Super Admin or Finance Officer can issue student invoices."},403);
    const b=await body(req),regNo=String(b.registrationNumber||"").trim().toUpperCase(),scheduleId=String(b.feeScheduleId||""),invoiceNumber=String(b.invoiceNumber||"").trim().toUpperCase();
    if(regNo.length<3||!uuid(scheduleId)||!/^[A-Z0-9_-]{4,40}$/.test(invoiceNumber))return out({error:"Enter a valid registration number, fee schedule and invoice number."},400);
    const [{data:student,error:studentError},{data:schedule,error:scheduleError}]=await Promise.all([
      db.from("cbt_candidates").select("id,reg_no,full_name,level,course_of_study,session").eq("reg_no",regNo).maybeSingle(),
      db.from("cmis_fee_schedules").select("id,academic_session_id,programme_id,level,status,academic_sessions(code),programs(name),cmis_fee_schedule_items(id,item_code,item_name,amount,is_mandatory)").eq("id",scheduleId).maybeSingle()
    ]);
    if(studentError||!student)return out({error:"Student registration number was not found."},404);
    if(scheduleError||!schedule)return out({error:"Fee schedule was not found."},404);
    if(schedule.status!=="ACTIVE")return out({error:"Only ACTIVE fee schedules can generate invoices."},409);
    const scheduleSession=String(schedule.academic_sessions?.code||"").trim().toLowerCase().replace(/\s+/g," ");
    const studentSession=String(student.session||"").trim().toLowerCase().replace(/\s+/g," ");
    if(!scheduleSession||!studentSession||scheduleSession!==studentSession)return out({error:"This fee schedule is not assigned to the student's academic session."},400);
    if(schedule.programme_id){
      const scheduleProgramme=String(schedule.programs?.name||"").trim().toLowerCase().replace(/\s+/g," ");
      const studentProgramme=String(student.course_of_study||"").trim().toLowerCase().replace(/\s+/g," ");
      if(!scheduleProgramme||!studentProgramme||scheduleProgramme!==studentProgramme)return out({error:"This fee schedule is not assigned to the student's programme."},400);
    }
    if(schedule.level&&schedule.level!==student.level)return out({error:"This fee schedule is not assigned to the student's level."},400);
    if(!schedule.cmis_fee_schedule_items?.length)return out({error:"Add at least one fee item before issuing invoices."},400);
    const subtotal=schedule.cmis_fee_schedule_items.reduce((sum:any,item:any)=>sum+Number(item.amount),0),discount=Number(b.discountTotal||0);
    if(!Number.isFinite(discount)||discount<0||discount>subtotal)return out({error:"Discount must be between zero and the invoice subtotal."},400);
    const {data:invoice,error:ie}=await db.from("cmis_student_invoices").insert({invoice_number:invoiceNumber,student_id:student.id,academic_session_id:schedule.academic_session_id,fee_schedule_id:schedule.id,currency:"NGN",subtotal,discount_total:discount,total_due:subtotal-discount,status:"ISSUED",issued_at:new Date().toISOString(),due_date:b.dueDate||null,notes:String(b.notes||"").slice(0,1000),created_by:actor.id}).select("*").single();
    if(ie)return out({error:ie.code==="23505"?"Invoice number already exists.":"Could not issue invoice."},ie.code==="23505"?409:500);
    const invoiceItems=schedule.cmis_fee_schedule_items.map((item:any)=>({invoice_id:invoice.id,fee_schedule_item_id:item.id,item_code:item.item_code,item_name:item.item_name,quantity:1,unit_amount:item.amount,line_total:item.amount}));
    const {error:itemError}=await db.from("cmis_student_invoice_items").insert(invoiceItems);
    if(itemError){await db.from("cmis_student_invoices").delete().eq("id",invoice.id);return out({error:"Invoice items could not be saved; the incomplete invoice was rolled back."},500);}
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_student_invoice_issued",entity_type:"student_invoice",entity_id:invoice.id,metadata:{invoiceNumber,studentId:student.id,subtotal,discount,totalDue:subtotal-discount}});
    return out({invoice,student,items:invoiceItems},201);
  }
  if(route===financeRoot+"/payments"&&req.method==="POST"){
    const actor=await admin(req);if(!actor||!canManageFinance(actor))return out({error:"Only Super Admin or Finance Officer can record student payments."},403);
    const b=await body(req),regNo=String(b.registrationNumber||"").trim().toUpperCase(),reference=String(b.paymentReference||"").trim().toUpperCase(),amount=Number(b.amount),method=String(b.paymentMethod||"");
    if(regNo.length<3||!/^[A-Z0-9_-]{4,50}$/.test(reference)||!Number.isFinite(amount)||amount<=0||amount>100000000||!["BANK_TRANSFER","CASH","POS","ONLINE"].includes(method))return out({error:"Enter valid student registration, payment reference, amount and method."},400);
    const {data:student,error:se}=await db.from("cbt_candidates").select("id,reg_no,full_name").eq("reg_no",regNo).maybeSingle();if(se||!student)return out({error:"Student registration number was not found."},404);
    const {data,error}=await db.from("cmis_finance_payments").insert({payment_reference:reference,student_id:student.id,amount,currency:"NGN",payment_method:method,status:"PENDING",paid_at:b.paidAt||null,external_reference:String(b.externalReference||"").slice(0,100),evidence_path:String(b.evidencePath||"").slice(0,500),notes:String(b.notes||"").slice(0,1000),created_by:actor.id}).select("*").single();
    if(error)return out({error:error.code==="23505"?"Payment reference already exists.":"Could not record payment."},error.code==="23505"?409:500);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_payment_recorded_pending",entity_type:"finance_payment",entity_id:data.id,metadata:{reference,studentId:student.id,amount,method}});
    return out({payment:data,student},201);
  }
  if(route===financeRoot+"/allocations"&&req.method==="POST"){
    const actor=await admin(req);
    if(!actor||!canManageFinance(actor))return out({error:"Only Super Admin or Finance Officer can allocate payments."},403);
    const b=await body(req),paymentId=String(b.paymentId||""),invoiceId=String(b.invoiceId||""),amount=Number(b.amount);
    if(!uuid(paymentId)||!uuid(invoiceId)||!Number.isFinite(amount)||amount<=0||amount>100000000)return out({error:"Select a valid confirmed payment and invoice, and enter a positive amount."},400);
    const {data,error}=await db.rpc("cmis_allocate_payment",{p_payment_id:paymentId,p_invoice_id:invoiceId,p_amount:amount,p_actor_id:actor.id});
    if(error){const message=String(error.message||"");const known=["Payment record not found.","Invoice record not found.","Only confirmed payments can be allocated.","Payment and invoice must belong to the same student.","Only issued or partially paid invoices can receive allocations.","Allocation exceeds the unallocated balance of this payment.","Allocation exceeds the outstanding invoice balance.","Allocation amount must be a positive amount with at most two decimal places."];return out({error:known.find(x=>message.includes(x))||"Payment allocation failed validation. Refresh the registers and retry."},message.includes("not found")?404:409);}
    return out({allocation:data});
  }
  const paymentRoute=route.match(/^admin\/cmis\/finance\/payments\/([0-9a-f-]+)$/i);
  if(paymentRoute&&uuid(paymentRoute[1])&&req.method==="PUT"){
    const actor=await admin(req);if(!actor||!canManageFinance(actor))return out({error:"Only Super Admin or Finance Officer can verify payments."},403);
    const b=await body(req),status=String(b.status||"");if(!["CONFIRMED","REJECTED","REVERSED"].includes(status))return out({error:"Payment status must be CONFIRMED, REJECTED or REVERSED."},400);
    const {data:old,error:oe}=await db.from("cmis_finance_payments").select("id,status,payment_reference,amount,student_id,invoice_id").eq("id",paymentRoute[1]).maybeSingle();if(oe||!old)return out({error:"Payment record not found."},404);
    if(old.status==="REVERSED"||old.status==="REJECTED"||old.status==="CONFIRMED"&&status!=="REVERSED")return out({error:"This payment status transition is not permitted."},409);
    if(status==="REVERSED"&&old.status!=="CONFIRMED")return out({error:"Only a confirmed payment can be reversed."},409);
    if(status==="REVERSED"){
      const reason=String(b.notes||"").trim();if(reason.length<5)return out({error:"Enter a reversal reason of at least 5 characters."},400);
      const {data:reversal,error:reversalError}=await db.rpc("cmis_reverse_payment",{p_payment_id:old.id,p_actor_id:actor.id,p_notes:reason});
      if(reversalError){const message=String(reversalError.message||"");return out({error:message.includes("reason")?"Enter a reversal reason of at least 5 characters.":message.includes("Only confirmed")?"Only confirmed payments can be reversed.":"Payment reversal failed. Refresh and retry."},message.includes("not found")?404:409);}
      return out({payment:reversal});
    }
    if(status==="CONFIRMED"&&old.invoice_id){
      const {data:verified,error}=await db.rpc("cmis_verify_student_payment",{p_payment_id:old.id,p_actor_id:actor.id,p_verification_note:String(b.notes||"").trim().slice(0,1000)||null});
      if(error)return out({error:String(error.message||"Could not verify and allocate this student payment.")},409);
      return out({payment:{id:old.id,status:"CONFIRMED"},verification:verified});
    }
    const reason=String(b.rejectionReason||"").trim();
    if(status==="REJECTED"&&reason.length<5)return out({error:"Enter a rejection reason of at least 5 characters."},400);
    const patch:any={status,notes:b.notes===undefined?undefined:String(b.notes).slice(0,1000)};
    if(status==="CONFIRMED"){patch.confirmed_at=new Date().toISOString();patch.confirmed_by=actor.id;}
    if(status==="REJECTED"){patch.rejection_reason=reason;patch.verification_note=String(b.notes||"").slice(0,1000)||null;}
    const {data,error}=await db.from("cmis_finance_payments").update(patch).eq("id",paymentRoute[1]).eq("status",old.status).select("*").maybeSingle();
    if(error)return out({error:"Could not update payment status."},500);if(!data)return out({error:"Payment status changed concurrently. Refresh and retry."},409);
    await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"cmis_payment_"+status.toLowerCase(),entity_type:"finance_payment",entity_id:data.id,metadata:{previousStatus:old.status,status,amount:old.amount,reference:old.payment_reference,rejectionReason:reason,notes:b.notes||""}});
    return out({payment:data});
  }

  // Admissions Officer review queue: private records and documents stay server-side.
  if (route === "admin/admission-applications" || route.startsWith("admin/admission-applications/")) {
    const actor=await admin(req);
    if(!actor||forbidden(actor,"admissions"))return out({error:"Only an authorised Admissions Officer or administrator can access applicant records."},403);
    if(route==="admin/admission-applications"&&req.method==="GET"){
      const params=new URL(req.url).searchParams,status=params.get("status")||"all",search=String(params.get("search")||"").trim().slice(0,100);
      let query=db.from("cbt_admission_applications").select("id,application_no,applicant_first_name,applicant_middle_name,applicant_last_name,email,phone_number,status,created_at,course_id,cbt_courses(name,code)").order("created_at",{ascending:false}).limit(100);
      if(["pending","under_review","correction_requested","approved","rejected"].includes(status))query=query.eq("status",status);
      const {data,error}=await query;if(error)return out({error:"Could not load admission applications."},500);
      const rows=(data||[]).filter((x:any)=>!search||[x.application_no,x.applicant_first_name,x.applicant_middle_name,x.applicant_last_name,x.email,x.phone_number,x.cbt_courses?.name].join(" ").toLowerCase().includes(search.toLowerCase()));
      return out({applications:rows});
    }
    const detail=route.match(/^admin\/admission-applications\/([^/]+)$/i),decision=route.match(/^admin\/admission-applications\/([^/]+)\/decision$/i);
    if(detail&&req.method==="GET"){
      const no=decodeURIComponent(detail[1]).toUpperCase();
      const {data,error}=await db.from("cbt_admission_applications").select("*,cbt_courses(name,code)").eq("application_no",no).maybeSingle();
      if(error||!data)return out({error:"Admission application not found."},404);
      const paths=Array.isArray(data.document_paths)?data.document_paths:[];
      const documents=await Promise.all(paths.map(async(path:string,index:number)=>{const {data:signed,error:signError}=await db.storage.from("admission-applications").createSignedUrl(path,300);return {name:String(path).split("/").pop()||("Document "+(index+1)),url:signError?"":signed?.signedUrl||""};}));
      return out({application:{...data,documents,document_paths:undefined}});
    }
    if(decision&&req.method==="POST"){
      const no=decodeURIComponent(decision[1]).toUpperCase(),b=await body(req),status=String(b.status||""),note=String(b.reviewNote||"").trim().slice(0,1500);
      if(!["under_review","correction_requested","approved","rejected"].includes(status))return out({error:"Choose a valid review decision."},400);
      if(["correction_requested","rejected"].includes(status)&&note.length<5)return out({error:"Add a review note of at least five characters for this decision."},400);
      const {data:current,error:readError}=await db.from("cbt_admission_applications").select("id,status,application_no").eq("application_no",no).maybeSingle();
      if(readError||!current)return out({error:"Admission application not found."},404);
      const allowed:Record<string,string[]>={pending:["under_review","correction_requested","approved","rejected"],under_review:["correction_requested","approved","rejected"],correction_requested:["under_review","approved","rejected"],approved:[],rejected:[]};
      if(!(allowed[current.status]||[]).includes(status))return out({error:"This application has already reached a final decision or the requested status change is not allowed."},409);
      const now=new Date().toISOString();
      const {data,error}=await db.from("cbt_admission_applications").update({status,review_note:note||null,reviewed_by:actor.id,reviewed_at:now,updated_at:now}).eq("id",current.id).eq("status",current.status).select("application_no,status,review_note,reviewed_at").maybeSingle();
      if(error)return out({error:"Could not save the review decision."},500);if(!data)return out({error:"The application changed while you were reviewing it. Refresh and try again."},409);
      await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"admission_application_"+status,entity_type:"admission_application",entity_id:current.id,metadata:{applicationNo:no,status,previousStatus:current.status,reviewNote:note}});
      return out({application:data});
    }
    const registrationRoute=route.match(/^admin\/admission-applications\/([^/]+)\/registration$/i);
    if(registrationRoute&&req.method==="POST"){
      const no=decodeURIComponent(registrationRoute[1]).toUpperCase(),b=await body(req);
      const regNo=cleanReg(b.registrationNumber),level=String(b.level||""),session=String(b.session||"").trim(),academicYear=String(b.academicYear||"").trim(),semester=String(b.semester||"");
      if(!/^[A-Z0-9][A-Z0-9/-]{3,39}$/.test(regNo)||!["100L","200L","300L"].includes(level)||session.length<4||session.length>30||academicYear.length<4||academicYear.length>30||!["First Semester","Second Semester"].includes(semester))return out({error:"Enter a valid College registration number, level, academic session, academic year and semester."},400);
      const {data:application,error:applicationError}=await db.from("cbt_admission_applications").select("id,application_no,status,student_registration_id,applicant_first_name,applicant_middle_name,applicant_last_name,phone_number,email,course_id").eq("application_no",no).maybeSingle();
      if(applicationError||!application)return out({error:"Admission application not found."},404);
      if(application.status!=="approved")return out({error:"Only an approved admission application can be prepared for student registration."},409);
      if(application.student_registration_id)return out({error:"A student registration record has already been created for this application."},409);
      const [{data:course,error:courseError},{data:existingRegistration,error:registrationError},{data:existingCandidate,error:candidateError}]=await Promise.all([
        db.from("cbt_courses").select("id,is_active").eq("id",application.course_id).maybeSingle(),
        db.from("cbt_student_registrations").select("id").eq("reg_no",regNo).maybeSingle(),
        db.from("cbt_candidates").select("id").eq("reg_no",regNo).maybeSingle()
      ]);
      if(courseError||registrationError||candidateError)return out({error:"Could not validate the selected programme and registration number."},500);
      if(!course||course.is_active!==true)return out({error:"The applicant programme is no longer active. Review the programme before proceeding."},409);
      if(existingRegistration||existingCandidate)return out({error:"This registration number is already assigned to another student record."},409);
      const fullName=[application.applicant_first_name,application.applicant_middle_name,application.applicant_last_name].filter(Boolean).join(" ").trim();
      const {data:registration,error:insertError}=await db.from("cbt_student_registrations").insert({reg_no:regNo,full_name:fullName,course_id:application.course_id,level,session,academic_year:academicYear,semester,phone_number:application.phone_number,email:application.email,photo_url:"",selected_subject_ids:[],status:"pending",review_note:"Created from approved online admission application "+no}).select("id,reg_no,full_name,course_id,level,session,academic_year,semester,status").single();
      if(insertError)return out({error:insertError.code==="23505"?"This registration number was assigned while the request was being processed. Refresh and retry.":"Could not create the student registration record."},insertError.code==="23505"?409:500);
      const {data:linked,error:linkError}=await db.from("cbt_admission_applications").update({student_registration_id:registration.id,updated_at:new Date().toISOString()}).eq("id",application.id).is("student_registration_id",null).select("id").maybeSingle();
      if(linkError||!linked){await db.from("cbt_student_registrations").delete().eq("id",registration.id).eq("status","pending");return out({error:"The application was linked to another registration at the same time. No duplicate registration was kept."},409);}
      await db.from("cbt_audit_logs").insert({actor_id:actor.id,action:"admission_application_student_registration_created",entity_type:"admission_application",entity_id:application.id,metadata:{applicationNo:no,registrationId:registration.id,registrationNumber:regNo,level,session,academicYear,semester}});
      return out({registration,message:"Pending student registration created. Complete the normal registration approval workflow before portal activation."},201);
    }
    return out({error:"Unsupported admission review operation."},405);
  }
  if (req.method === "POST" && route === "public/admission-applications") {
    const b=await body(req),first=String(b.firstName||"").trim(),middle=String(b.middleName||"").trim(),last=String(b.lastName||"").trim(),phone=String(b.phone||"").trim(),email=String(b.email||"").trim().toLowerCase(),courseId=String(b.courseId||"");
    if(first.length<2||first.length>80||last.length<2||last.length>80||phone.length<7||phone.length>40||email.length>254||!/^\\S+@\\S+\\.\\S+$/.test(email)||!uuid(courseId))return out({error:"Enter valid names, phone, email and programme."},400);
    if(middle.length>80||String(b.address||"").length>500||String(b.note||"").length>1000||String(b.qualification||"").length>120||String(b.examDetails||"").length>1000)return out({error:"One or more application fields exceed the permitted length."},400);
    const {data:course,error:courseError}=await db.from("cbt_courses").select("id,name,code").eq("id",courseId).eq("is_active",true).maybeSingle();
    if(courseError||!course)return out({error:"The selected programme is not currently available."},400);
    const address=req.headers.get("cf-connecting-ip")||req.headers.get("x-real-ip")||req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()||"unknown";
    const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(address+"|"+(req.headers.get("user-agent")||"browser")));
    const fingerprint=Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,"0")).join("");
    const since=new Date(Date.now()-24*60*60*1000).toISOString();
    const {count, error:rateError}=await db.from("cbt_admission_applications").select("id",{count:"exact",head:true}).eq("client_fingerprint",fingerprint).gte("created_at",since);
    if(rateError)return out({error:"Admissions service is temporarily unavailable."},503);
    if((count||0)>=3)return out({error:"Application limit reached. Please contact the Admissions Office."},429);
    const documents=Array.isArray(b.documents)?b.documents:[];
    if(documents.length>5)return out({error:"Upload no more than five supporting documents."},400);
    const applicationNo="HRGCHST-APP-"+new Date().getUTCFullYear()+"-"+Array.from(crypto.getRandomValues(new Uint8Array(5))).map(x=>x.toString(16).padStart(2,"0")).join("").toUpperCase();
    const paths:string[]=[];
    for(let i=0;i<documents.length;i++){
      const doc=documents[i]||{},mime=String(doc.mime||""),name=String(doc.name||"document").replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,100),encoded=String(doc.base64||"");
      if(!["image/jpeg","image/png","image/webp","application/pdf"].includes(mime)||!encoded||encoded.length>4194304){await db.storage.from("admission-applications").remove(paths);return out({error:"Each document must be a PDF, JPG, PNG or WEBP file no larger than 3 MB."},400);}
      let bytes:Uint8Array;try{bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));}catch{await db.storage.from("admission-applications").remove(paths);return out({error:"A supporting document could not be read."},400);}
      if(bytes.length>3145728){await db.storage.from("admission-applications").remove(paths);return out({error:"Each supporting document must be 3 MB or smaller."},400);}
      const path=applicationNo+"/"+(i+1)+"-"+name;
      const {error:uploadError}=await db.storage.from("admission-applications").upload(path,bytes,{contentType:mime,upsert:false});
      if(uploadError){await db.storage.from("admission-applications").remove(paths);return out({error:"Could not securely store an uploaded document. Please retry."},500);}
      paths.push(path);
    }
    const {data,error}=await db.from("cbt_admission_applications").insert({
      application_no:applicationNo,applicant_first_name:first,applicant_middle_name:middle||null,applicant_last_name:last,
      date_of_birth:b.dob||null,gender:["Female","Male","Prefer not to say"].includes(String(b.gender))?b.gender:null,
      phone_number:phone,email,state_of_origin:String(b.state||"").slice(0,80)||null,lga:String(b.lga||"").slice(0,100)||null,
      address:String(b.address||"").slice(0,500)||null,course_id:courseId,qualification:String(b.qualification||"").slice(0,120)||null,
      examination_details:[String(b.examDetails||"").slice(0,1000)].filter(Boolean),document_paths:paths,applicant_note:String(b.note||"").slice(0,1000)||null,client_fingerprint:fingerprint
    }).select("application_no").single();
    if(error){await db.storage.from("admission-applications").remove(paths);return out({error:"Application could not be saved. Please try again."},500);}
    await db.from("cbt_audit_logs").insert({action:"new_admission_application_submitted",entity_type:"admission_application",entity_id:applicationNo,metadata:{courseId,documentCount:paths.length}});
    return out({ok:true,applicationNo:data.application_no,message:"Application submitted successfully. Keep your application number to check its status."},201);
  }
  if (req.method === "POST" && route === "public/admission-applications/status") {
    const b=await body(req),applicationNo=String(b.applicationNo||"").trim().toUpperCase(),email=String(b.email||"").trim().toLowerCase();
    if(!/^HRGCHST-APP-\\d{4}-[A-F0-9]{10}$/.test(applicationNo)||!/^\\S+@\\S+\\.\\S+$/.test(email))return out({error:"Enter a valid application number and email address."},400);
    const {data,error}=await db.from("cbt_admission_applications").select("application_no,status,review_note,created_at,cbt_courses(name,code)").eq("application_no",applicationNo).eq("email",email).maybeSingle();
    if(error||!data)return out({error:"No application matched those details."},404);
    return out({application:{applicationNo:data.application_no,status:data.status,reviewNote:data.review_note||"",submittedAt:data.created_at,programme:data.cbt_courses?.name||""}});
  }
  return out({ error: "Unknown RICHEST CBT API route." }, 404);
});