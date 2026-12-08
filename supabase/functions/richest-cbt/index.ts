import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cbt-access",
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
  level: x.level, session: x.session, academicYear: x.academic_year, photo: x.photo_url,
});
async function identify(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  return error || !data.user ? null : data.user;
}
async function admin(req: Request) {
  const user = await identify(req);
  if (!user) return null;
  const { data } = await db.from("cbt_admin_profiles").select("user_id").eq("user_id", user.id).maybeSingle();
  return data ? user : null;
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
    duration: exam.duration_minutes, questionCount: Array.isArray(exam.questions) ? exam.questions.length : 0,
  };
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const parts = new URL(req.url).pathname.split("/").filter(Boolean);
  const route = parts.slice(parts.indexOf("richest-cbt") + 1).join("/");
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
    const { error: insertError } = await db.from("cbt_admin_profiles").insert({ user_id: authUser.id, role: "admin" });
    if (insertError) return out({ error: "The administrator account was created but its secure profile could not be registered. Contact the system maintainer." }, 409);
    await db.from("cbt_audit_logs").insert({ actor_id: authUser.id, action: "initial_admin_setup", entity_type: "administrator" });
    return out({ ok: true, admin: true });
  }

  // Student routes use registration-number lookup; no answer keys are ever sent to clients.
  if (req.method === "GET" && route === "student/lookup") {
    const params = new URL(req.url).searchParams;
    const reg = cleanReg(params.get("registrationNumber"));
    const session = String(params.get("session") || "").trim();
    const academicYear = String(params.get("academicYear") || "").trim();
    const level = String(params.get("level") || "").trim();
    const course = String(params.get("courseOfStudy") || "").trim();
    if (!reg || !session || !academicYear || !level || !course) return out({ error: "Enter your registration number, session, academic year, level and course of study." }, 400);
    const { data: candidate, error } = await db.from("cbt_candidates").select("*").eq("reg_no", reg).eq("session", session).eq("academic_year", academicYear).eq("level", level).eq("course_of_study", course).eq("is_active", true).maybeSingle();
    if (error) return out({ error: "Candidate lookup failed." }, 500);
    if (!candidate) return out({ error: "Candidate record was not found or is inactive." }, 404);
    const { data: exams, error: examError } = await db.from("cbt_exams").select("*").eq("status", "Published").contains("assigned_reg_nos", [reg]).order("created_at", { ascending: false });
    if (examError) return out({ error: "Could not load assigned examinations." }, 500);
    return out({ candidate: publicCandidate(candidate), exams: (exams || []).map(studentExam) });
  }
  if (req.method === "POST" && route === "student/attempt/start") {
    const b = await body(req), reg = cleanReg(b.registrationNumber);
    if (!reg || !uuid(b.examId) || !b.session || !b.academicYear || !b.level || !b.courseOfStudy) return out({ error: "Candidate identity details and examination are required." }, 400);
    const { data: candidate } = await db.from("cbt_candidates").select("*").eq("reg_no", reg).eq("session", String(b.session).trim()).eq("academic_year", String(b.academicYear).trim()).eq("level", String(b.level).trim()).eq("course_of_study", String(b.courseOfStudy).trim()).eq("is_active", true).maybeSingle();
    if (!candidate) return out({ error: "Candidate record was not found or is inactive." }, 404);
    const { data: exam } = await db.from("cbt_exams").select("*").eq("id", b.examId).eq("status", "Published").contains("assigned_reg_nos", [reg]).maybeSingle();
    if (!exam || !Array.isArray(exam.questions) || exam.questions.length < 1) return out({ error: "This examination is unavailable or has no questions." }, 404);
    const { data: existing } = await db.from("cbt_attempts").select("*").eq("exam_id", exam.id).eq("reg_no", reg).in("status", ["active", "paused", "suspended"]).maybeSingle();
    const accessToken = newAccessToken();
    if (existing) {
      const snap = existing.exam_snapshot;
      const { error: tokenError } = await db.from("cbt_attempts").update({ access_token_hash: await hashAccessToken(accessToken), updated_at: new Date().toISOString() }).eq("id", existing.id);
      if (tokenError) return out({ error: "Could not securely restore the active examination." }, 500);
      return out({ attemptId: existing.id, accessToken, endsAt: existing.ends_at, status: existing.status, exam: { ...studentExam(snap), questions: (snap.questions || []).map((q: any) => ({ text: q.text, options: q.options })) }, answers: existing.answers || [] });
    }
    const now = Date.now(), duration = Math.max(1, Math.min(600, Number(exam.duration_minutes) || 1));
    const endsAt = new Date(now + duration * 60000).toISOString();
    const snapshot = { id: exam.id, title: exam.title, course: exam.course, kind: exam.kind, duration_minutes: duration, pass_mark: Number(exam.pass_mark), questions: exam.questions };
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
      return out({ attemptId: a.id, endsAt: a.ends_at, status: a.status, submitted: a.status === "submitted", answers: a.answers || [], result: a.status === "submitted" ? { id: a.id, regNo: a.reg_no, examId: a.exam_id, score: a.score, total: a.total, percentage: a.percentage, date: a.submitted_at } : null, exam: { ...studentExam(snap), questions: (snap.questions || []).map((q: any) => ({ text: q.text, options: q.options })) } });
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
      const { data: a } = await db.from("cbt_attempts").select("activity,status,ends_at").eq("id", attemptId).eq("reg_no", reg).eq("access_token_hash", accessHash).maybeSingle();
      if (!a || !["active", "paused", "suspended"].includes(a.status)) return out({ error: "This examination is not active." }, 409);
      const type = String(b.type || "heartbeat").slice(0, 60), now = new Date().toISOString();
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
      if (a.status === "submitted") return out({ ok: true, result: { id: a.id, regNo: a.reg_no, examId: a.exam_id, score: a.score, total: a.total, percentage: a.percentage, date: a.submitted_at } });
      if (a.status !== "active" && a.status !== "paused") return out({ error: "This examination cannot be submitted." }, 409);
      const snapshot = a.exam_snapshot, qs = snapshot.questions || [], answers = Array.isArray(a.answers) ? a.answers : [];
      const score = qs.reduce((n: number, q: any, i: number) => n + (Number.isInteger(answers[i]) && answers[i] === q.answer ? 1 : 0), 0);
      const total = qs.length, percentage = total ? Math.round(score / total * 10000) / 100 : 0;
      const submittedAt = new Date().toISOString();
      const { error: updateError } = await db.from("cbt_attempts").update({ status: "submitted", submitted_at: submittedAt, score, total, percentage, updated_at: submittedAt }).eq("id", attemptId).neq("status", "submitted");
      if (updateError) return out({ error: "Could not submit examination." }, 500);
      const { data: result, error: resultError } = await db.from("cbt_results").upsert({ attempt_id: attemptId, candidate_id: a.candidate_id, exam_id: a.exam_id, reg_no: reg, score, total, percentage, source: "online", submitted_at: submittedAt }, { onConflict: "attempt_id" }).select("*").single();
      if (resultError) return out({ error: "Exam was scored but result recording needs administrator review." }, 500);
      await db.from("cbt_audit_logs").insert({ action: "student_attempt_submitted", entity_type: "attempt", entity_id: attemptId, metadata: { regNo: reg, score, total } });
      return out({ ok: true, result: { id: result.id, regNo: reg, examId: a.exam_id, score, total, percentage, date: submittedAt } });
    }
  }

  const user = await admin(req);
  if (!user) return out({ error: "Administrator sign-in required." }, 401);
  if (req.method === "GET" && route === "data") {
    const [c, e, r] = await Promise.all([
      db.from("cbt_candidates").select("*").order("created_at", { ascending: false }),
      db.from("cbt_exams").select("*").order("created_at", { ascending: false }),
      db.from("cbt_results").select("*").order("submitted_at", { ascending: false }),
    ]);
    if (c.error || e.error || r.error) return out({ error: "Could not load CBT cloud records." }, 500);
    const { data: settings } = await db.from("cbt_settings").select("value").eq("key", "grade_bands").maybeSingle();
    return out({
      gradeBands: settings?.value || [],
      candidates: c.data.map(publicCandidate),
      exams: e.data.map((x: any) => ({ id: x.id, title: x.title, course: x.course, kind: x.kind, duration: x.duration_minutes, passMark: Number(x.pass_mark), questions: x.questions, assigned: x.assigned_reg_nos, status: x.status })),
      results: r.data.map((x: any) => ({ id: x.id, regNo: x.reg_no, examId: x.exam_id, score: Number(x.score), total: Number(x.total), date: x.submitted_at.slice(0, 10) })),
    });
  }
  if (req.method === "POST" && route === "data") {
    const b = await body(req), candidates = Array.isArray(b.candidates) ? b.candidates : [], exams = Array.isArray(b.exams) ? b.exams : [];
    const cs = candidates.map((x: any) => ({
      reg_no: cleanReg(x.regNo), full_name: String(x.name || "").slice(0, 200),
      department: String(x.department || "").slice(0, 160), course_of_study: String(x.courseOfStudy || x.department || "").slice(0, 160),
      level: String(x.level || "").slice(0, 80), session: String(x.session || "").slice(0, 80),
      academic_year: String(x.academicYear || "").slice(0, 80), photo_url: String(x.photo || ""),
    })).filter((x: any) => x.reg_no && x.full_name);
    const es = exams.filter((x: any) => uuid(x.id)).map((x: any) => ({
      id: x.id, title: String(x.title || "").slice(0, 200), course: String(x.course || "").slice(0, 160),
      kind: x.kind === "Test" ? "Test" : "Examination", duration_minutes: Math.max(1, Math.min(600, Number(x.duration) || 1)),
      pass_mark: Math.max(0, Math.min(100, Number(x.passMark) || 0)), questions: Array.isArray(x.questions) ? x.questions : [],
      assigned_reg_nos: Array.isArray(x.assigned) ? x.assigned.map(cleanReg) : [], status: ["Draft", "Published", "Closed"].includes(x.status) ? x.status : "Draft", created_by: user.id,
    })).filter((x: any) => x.title && x.course);
    if (cs.length) { const { error } = await db.from("cbt_candidates").upsert(cs, { onConflict: "reg_no" }); if (error) return out({ error: "Candidate cloud sync failed." }, 400); }
    if (es.length) { const { error } = await db.from("cbt_exams").upsert(es, { onConflict: "id" }); if (error) return out({ error: "Examination cloud sync failed." }, 400); }
    if (Array.isArray(b.gradeBands)) {
      const bands = b.gradeBands.filter((x: any) => ["A","B","C","D","E","F"].includes(x.grade) && Number.isFinite(Number(x.minimum)) && Number(x.minimum) >= 0 && Number(x.minimum) <= 100);
      const { error: settingError } = await db.from("cbt_settings").upsert({ key: "grade_bands", value: bands, updated_by: user.id, updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (settingError) return out({ error: "Grade settings could not be saved." }, 400);
    }
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "admin_data_sync", entity_type: "snapshot", metadata: { candidateCount: cs.length, examCount: es.length } });
    return out({ ok: true, savedCandidates: cs.length, savedExams: es.length });
  }
  if (req.method === "POST" && route === "admin/results") {
    const b = await body(req), reg = cleanReg(b.regNo), examId = b.examId;
    const score = Number(b.score), total = Number(b.total), resultId = uuid(b.id) ? b.id : crypto.randomUUID();
    if (!reg || !uuid(examId) || !Number.isFinite(score) || !Number.isFinite(total) || total <= 0 || score < 0 || score > total) return out({ error: "Invalid result record." }, 400);
    const [{ data: candidate }, { data: exam }] = await Promise.all([
      db.from("cbt_candidates").select("id").eq("reg_no", reg).maybeSingle(),
      db.from("cbt_exams").select("id,title,course").eq("id", examId).maybeSingle(),
    ]);
    if (!candidate || !exam) return out({ error: "Candidate or examination record was not found." }, 404);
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
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "admin_result_imported", entity_type: "result", entity_id: saved.id, metadata: { regNo: reg, examId, source: b.source || "admin_manual" } });
    return out({ id: resultId, regNo: reg, examId, score, total, date: submittedAt.slice(0, 10) });
  }
  if (req.method === "GET" && route === "admin/settings/grades") {
    const { data } = await db.from("cbt_settings").select("value").eq("key", "grade_bands").maybeSingle();
    return out({ gradeBands: data?.value || [] });
  }
  if (req.method === "PUT" && route === "admin/settings/grades") {
    const b = await body(req), bands = Array.isArray(b.gradeBands) ? b.gradeBands : [];
    if (bands.some((x: any) => !["A","B","C","D","E","F"].includes(x.grade) || !Number.isFinite(Number(x.minimum)) || Number(x.minimum) < 0 || Number(x.minimum) > 100) || new Set(bands.map((x: any) => Number(x.minimum))).size !== bands.length) return out({ error: "Invalid grade scale." }, 400);
    const { error } = await db.from("cbt_settings").upsert({ key: "grade_bands", value: bands, updated_by: user.id, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) return out({ error: "Could not save grade scale." }, 500);
    return out({ gradeBands: bands });
  }
  const candidateDelete = route.match(/^admin\/candidates\/(.+)$/);
  if (req.method === "DELETE" && candidateDelete) {
    const reg = cleanReg(decodeURIComponent(candidateDelete[1]));
    const { error } = await db.from("cbt_candidates").update({ is_active: false, updated_at: new Date().toISOString() }).eq("reg_no", reg);
    if (error) return out({ error: "Could not deactivate candidate." }, 400);
    return out({ ok: true });
  }
  const examDelete = route.match(/^admin\/exams\/([0-9a-f-]+)$/i);
  if (req.method === "DELETE" && examDelete && uuid(examDelete[1])) {
    const { error } = await db.from("cbt_exams").update({ status: "Closed", updated_at: new Date().toISOString() }).eq("id", examDelete[1]);
    if (error) return out({ error: "Could not close examination." }, 400);
    return out({ ok: true });
  }
  if (req.method === "GET" && route === "admin/monitor") {
    const { data, error } = await db.from("cbt_attempts").select("*").in("status", ["active", "paused", "suspended"]).order("started_at", { ascending: false });
    if (error) return out({ error: "Could not load live examination monitor." }, 500);
    return out({ students: (data || []).map((a: any) => ({ attemptId: a.id, regNo: a.reg_no, examId: a.exam_id, status: a.status, startedAt: a.started_at, endsAt: a.ends_at, answersSaved: (a.answers || []).filter((x: any) => x !== null).length })), alerts: (data || []).flatMap((a: any) => (a.activity || []).map((v: any, i: number) => ({ v, i })).filter((x: any) => x.v.type !== "heartbeat" && !String(x.v.type).startsWith("supervisor_")).map((x: any) => ({ id: a.id + ":" + x.i, attemptId: a.id, regNo: a.reg_no, type: x.v.type, at: x.v.at }))) });
  }
  const control = route.match(/^admin\/attempts\/([0-9a-f-]+)\/control$/i);
  if (req.method === "POST" && control && uuid(control[1])) {
    const b = await body(req), action = b.action;
    if (!["pause", "resume", "suspend"].includes(action)) return out({ error: "Invalid examination control action." }, 400);
    const { data: current } = await db.from("cbt_attempts").select("status,ends_at,activity").eq("id", control[1]).maybeSingle();
    if (!current || current.status === "submitted") return out({ error: "This examination attempt is no longer active." }, 409);
    const now = new Date(), activity = Array.isArray(current.activity) ? [...current.activity] : [];
    let endsAt = current.ends_at;
    if (action === "pause" && current.status === "active") activity.push({ type: "supervisor_paused", at: now.toISOString(), remainingMs: Math.max(0, new Date(current.ends_at).getTime() - now.getTime()) });
    if (action === "resume" && current.status === "paused") {
      const pause = [...activity].reverse().find((x: any) => x.type === "supervisor_paused");
      if (pause) endsAt = new Date(now.getTime() + Math.max(0, Number(pause.remainingMs) || 0)).toISOString();
      activity.push({ type: "supervisor_resumed", at: now.toISOString() });
    }
    if (action === "suspend") activity.push({ type: "supervisor_suspended", at: now.toISOString() });
    const status = action === "pause" ? "paused" : action === "suspend" ? "suspended" : "active";
    const { error } = await db.from("cbt_attempts").update({ status, ends_at: endsAt, activity: activity.slice(-100), updated_at: now.toISOString() }).eq("id", control[1]).neq("status", "submitted");
    if (error) return out({ error: "Could not update student examination status." }, 500);
    await db.from("cbt_audit_logs").insert({ actor_id: user.id, action: "admin_attempt_" + action, entity_type: "attempt", entity_id: control[1] });
    return out({ ok: true, status, endsAt });
  }
  if (req.method === "POST" && route.startsWith("admin/alerts/") && route.endsWith("/dismiss")) {
    const id = route.split("/")[2], attemptId = id.split(":")[0];
    if (!uuid(attemptId)) return out({ error: "Invalid malpractice alert." }, 400);
    const { data: a } = await db.from("cbt_attempts").select("activity").eq("id", attemptId).maybeSingle();
    if (!a) return out({ error: "Alert not found." }, 404);
    const index = Number(id.split(":")[1]);
    const activity = (a.activity || []).filter((_: any, i: number) => i !== index);
    await db.from("cbt_attempts").update({ activity, updated_at: new Date().toISOString() }).eq("id", attemptId);
    return out({ ok: true });
  }
  return out({ error: "Unknown RICHEST CBT API route." }, 404);
});