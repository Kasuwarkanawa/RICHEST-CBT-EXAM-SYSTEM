'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const HOST = process.env.RICHEST_HOST || '127.0.0.1';
const PORT = Number(process.env.RICHEST_PORT || 47821);
let ADMIN_EMAIL = (process.env.RICHEST_ADMIN_EMAIL || 'wizardmaster979@gmail.com').toLowerCase();
let ADMIN_HASH = process.env.RICHEST_ADMIN_PASSWORD_HASH || '';
const ADMIN_CONFIG_FILE = process.env.RICHEST_ADMIN_CONFIG_FILE || '';
const DATA_DIR = path.resolve(process.env.RICHEST_DATA_DIR || path.join(process.cwd(), 'richest-data'));
const DB_FILE = path.join(DATA_DIR, 'database.json');
const SCHOOL = 'HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY, KANO';
const sessions = new Map();
const attempts = new Map();
const loginFailures = new Map();
const attemptTimers = new Map();
const LOGIN_FAILURE_LIMIT = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_BODY = 100 * 1024 * 1024;
const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;
const DOCUMENT_MIMES = new Set(['application/pdf','image/jpeg','image/png','image/webp']);
const ALLOWED_ORIGINS = new Set(String(process.env.RICHEST_ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean));
const DEPLOYMENT_MODE = ['offline', 'online', 'both'].includes(process.env.RICHEST_MODE) ? process.env.RICHEST_MODE : 'both';

const DB_ENCRYPTION_FORMAT = 'RICHEST_CBT_AES_256_GCM';
const DB_ENCRYPTION_KEY = Buffer.from(process.env.RICHEST_DB_ENCRYPTION_KEY || '', 'base64');
const REQUIRE_DB_ENCRYPTION = process.env.RICHEST_REQUIRE_ENCRYPTION === '1';
if (REQUIRE_DB_ENCRYPTION && DB_ENCRYPTION_KEY.length !== 32) {
  throw new Error('The protected local database key is missing or invalid. The local CBT database was not opened.');
}
let needsEncryptionMigration = false;
function emptyDatabase() {
  return { school: SCHOOL, candidates: [], exams: [], results: [], audit: [], attempts: [], faculties: [], departments: [], courses: [], subjects: [], academicSessions: [], admissionsApplications: [], students: [], staff: [], financeRecords: [], attendanceRecords: [], timetableRecords: [], documentRecords: [], cmsPosts: [], academicResults: [] };
}
function readDb() {
  if (!fs.existsSync(DB_FILE)) return emptyDatabase();
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { throw new Error('The local CBT database is unreadable or corrupted. The original file has been preserved; contact the system administrator.'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('The local CBT database has an invalid structure. The original file has been preserved.');
  }
  if (parsed.format === DB_ENCRYPTION_FORMAT) {
    if (DB_ENCRYPTION_KEY.length !== 32 || parsed.version !== 1) throw new Error('The encrypted CBT database cannot be opened with this installation key.');
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', DB_ENCRYPTION_KEY, Buffer.from(parsed.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
      const clear = Buffer.concat([decipher.update(Buffer.from(parsed.ciphertext, 'base64')), decipher.final()]);
      const data = JSON.parse(clear.toString('utf8'));
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid decrypted data.');
      return data;
    } catch {
      throw new Error('The CBT database could not be authenticated or decrypted. The original encrypted file has been preserved.');
    }
  }
  if (REQUIRE_DB_ENCRYPTION && DB_ENCRYPTION_KEY.length !== 32) {
    throw new Error('Local CBT data encryption is required but no valid encryption key was supplied.');
  }
  if (DB_ENCRYPTION_KEY.length === 32) needsEncryptionMigration = true;
  return parsed;
}
let db = readDb();
db.school = SCHOOL;
if (!Array.isArray(db.attempts)) db.attempts = [];
for (const collection of ['faculties','departments','courses','subjects','academicSessions','admissionsApplications','students','staff','financeRecords','attendanceRecords','timetableRecords','documentRecords','cmsPosts','academicResults']) {
  if (!Array.isArray(db[collection])) db[collection] = [];
}
if (!Array.isArray(db.gradeBands)) db.gradeBands = [];
if (!Array.isArray(db.alerts)) db.alerts = [];
for (const savedAttempt of db.attempts) {
  if (savedAttempt && typeof savedAttempt.id === 'string') attempts.set(savedAttempt.id, savedAttempt);
}
function saveDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const temp = DB_FILE + '.tmp';
  let contents = JSON.stringify(db, null, 2);
  if (DB_ENCRYPTION_KEY.length === 32) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', DB_ENCRYPTION_KEY, iv);
    const ciphertext = Buffer.concat([cipher.update(contents, 'utf8'), cipher.final()]);
    contents = JSON.stringify({
      format: DB_ENCRYPTION_FORMAT, version: 1,
      iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'),
      ciphertext: ciphertext.toString('base64')
    });
  } else if (REQUIRE_DB_ENCRYPTION) {
    throw new Error('Refusing to write unencrypted CBT data.');
  }
  let fd;
  try {
    fd = fs.openSync(temp, 'w', 0o600);
    fs.writeFileSync(fd, contents, 'utf8');
    // Flush file contents before replacing the last known-good database.
    fs.fsyncSync(fd);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  fs.renameSync(temp, DB_FILE);
  // Flush the renamed directory entry where POSIX filesystems support it.
  if (process.platform !== 'win32') {
    let dirFd;
    try {
      dirFd = fs.openSync(DATA_DIR, 'r');
      fs.fsyncSync(dirFd);
    } catch {
      // The database file has already been flushed and atomically renamed.
    } finally {
      if (dirFd !== undefined) fs.closeSync(dirFd);
    }
  }
}
function persistAttempts() {
  db.attempts = [...attempts.values()];
}
function scheduleAttempt(attempt) {
  if (!attempt || attempt.submitted || attempt.status === 'paused' || attempt.status === 'suspended') return;
  if(Date.now()>=attempt.endsAt&&attempt.examSnapshot?.autoSubmission===false){attempt.status='expired';persistAttempts();saveDb();return;}
  const previous = attemptTimers.get(attempt.id);
  if (previous) clearTimeout(previous);
  const remaining = Math.max(0, attempt.endsAt - Date.now());
  const timer = setTimeout(() => {if(attempt.examSnapshot?.autoSubmission===false){attempt.status='expired';attempt.expiredAt=new Date().toISOString();persistAttempts();saveDb();}else completeAttempt(attempt, [], true);}, remaining);
  attemptTimers.set(attempt.id, timer);
  if (typeof timer.unref === 'function') timer.unref();
}
function audit(action, detail) {
  db.audit.unshift({ id: crypto.randomUUID(), action, detail, at: new Date().toISOString() });
  db.audit = db.audit.slice(0, 5000);
}
function json(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > MAX_BODY) { reject(new Error('Request too large')); req.destroy(); }
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}
if (needsEncryptionMigration) saveDb();
for (const savedAttempt of attempts.values()) scheduleAttempt(savedAttempt);
function passwordMatches(password) {
  // Format: scrypt:<salt hex>:<derived-key hex>. No plaintext password is stored.
  const parts = ADMIN_HASH.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const expected = Buffer.from(parts[2], 'hex');
    const actual = crypto.scryptSync(String(password), Buffer.from(parts[1], 'hex'), expected.length);
    return expected.length > 0 && crypto.timingSafeEqual(actual, expected);
  } catch { return false; }
}
function auth(req) {
  const value = req.headers.authorization || '';
  const token = value.startsWith('Bearer ') ? value.slice(7) : '';
  const session = sessions.get(token);
  if (!session || session.expiresAt < Date.now()) { if (token) sessions.delete(token); return null; }
  return session;
}
function createCandidatePinRecord(pin = '0000') {
  const salt = crypto.randomBytes(16);
  return {
    pinSalt: salt.toString('hex'),
    pinHash: crypto.scryptSync(String(pin), salt, 64).toString('hex'),
    pinResetRequired: true
  };
}
function candidatePinMatches(candidate, pin) {
  if (!candidate || !/^\d{4}$/.test(String(pin || ''))) return false;
  if (!candidate.pinSalt || !candidate.pinHash) return String(pin) === '0000';
  try {
    const expected = Buffer.from(candidate.pinHash, 'hex');
    const actual = crypto.scryptSync(String(pin), Buffer.from(candidate.pinSalt, 'hex'), expected.length);
    return expected.length > 0 && crypto.timingSafeEqual(actual, expected);
  } catch { return false; }
}
function safeCandidate(candidate) {
  if (!candidate) return null;
  const { pinSalt, pinHash, ...publicRecord } = candidate;
  return publicRecord;
}
function ensureCandidatePin(candidate) {
  return candidate && candidate.pinHash && candidate.pinSalt
    ? candidate
    : { ...candidate, ...createCandidatePinRecord('0000') };
}
let candidatePinMigrationNeeded = false;
db.candidates = (Array.isArray(db.candidates) ? db.candidates : []).map(candidate => {
  if (candidate && candidate.pinSalt && candidate.pinHash) return candidate;
  candidatePinMigrationNeeded = true;
  return ensureCandidatePin(candidate);
});
if (candidatePinMigrationNeeded) saveDb();
function cleanQuestion(q) {
  if (!q || typeof q.text !== 'string' || !Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) return null;
  if (!q.options.every(x => typeof x === 'string' && x.trim())) return null;
  if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) return null;
  return { text: q.text.slice(0, 2000), options: q.options.map(x => x.slice(0, 500)), answer: q.answer };
}
function safeExam(exam) {
  return { id: exam.id, title: exam.title, course: exam.course, kind: exam.kind, duration: exam.duration, passMark: exam.passMark, questions: exam.questions.map(({ text, options }) => ({ text, options })), assigned: exam.assigned, status: exam.status,malpracticeGuards:Array.isArray(exam.malpracticeGuards)?exam.malpracticeGuards:['tab_hidden','window_blur','fullscreen_exit','copy_attempt','paste_attempt','context_menu','developer_tools_shortcut'],malpracticeNotifications:exam.malpracticeNotifications!==false,autoSubmission:exam.autoSubmission!==false,autoLogout:exam.autoLogout!==false };
}
function sendCandidateExam(exam) {
  return { id: exam.id, title: exam.title, course: exam.course, kind: exam.kind, duration: exam.duration, passMark:exam.passMark, questionCount: exam.questions.length,malpracticeGuards:Array.isArray(exam.malpracticeGuards)?exam.malpracticeGuards:['tab_hidden','window_blur','fullscreen_exit','copy_attempt','paste_attempt','context_menu','developer_tools_shortcut'],malpracticeNotifications:exam.malpracticeNotifications!==false,autoSubmission:exam.autoSubmission!==false,autoLogout:exam.autoLogout!==false };
}
function completeAttempt(attempt, answers, forcedByTimer) {
  if (!attempt || attempt.submitted) return null;
  const exam = attempt.examSnapshot || db.exams.find(e => e.id === attempt.examId);
  if (!exam) return null;
  const late = forcedByTimer || Date.now() > attempt.endsAt;
  // The server is the source of truth. Never score answers supplied in the submit request.
  const submittedAnswers = Array.isArray(attempt.answers) ? attempt.answers : [];
  const score = exam.questions.reduce((sum, q, i) => sum + (Number.isInteger(submittedAnswers[i]) && submittedAnswers[i] === q.answer ? 1 : 0), 0);
  const percentage = exam.questions.length ? Math.round(score / exam.questions.length * 10000) / 100 : 0;
  const result = { id: crypto.randomUUID(), regNo: attempt.regNo, examId: exam.id, score, total: exam.questions.length, percentage, passed: percentage >= exam.passMark, date: new Date().toISOString(), submittedAfterDeadline: late };
  attempt.submitted = true;
  attempt.status = 'submitted';
  const timer = attemptTimers.get(attempt.id); if (timer) clearTimeout(timer); attemptTimers.delete(attempt.id);
  attempt.result = result;
  db.results.unshift(result);
  persistAttempts();
  audit('candidate_attempt_submitted', { regNo: attempt.regNo, examId: exam.id, resultId: result.id, autoSubmitted: Boolean(forcedByTimer) });
  saveDb();
  return result;
}
function privateLanOrigin(origin) {
  if (!origin) return true;
  if (origin === 'null' && process.env.RICHEST_ALLOW_FILE_ORIGIN === '1') return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const u = new URL(origin);
    const host = u.hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' ||
      /^10\./.test(host) || /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  } catch { return false; }
}
const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (!privateLanOrigin(origin)) return json(res, 403, { error: 'Origin not allowed on the RICHEST local network.' });
  if (origin) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'Origin');
    res.setHeader('access-control-allow-headers', 'content-type, authorization');
    res.setHeader('access-control-allow-methods', 'GET, POST, PUT, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/api/health') {
      return json(res, 200, { ok: true, service: 'RICHEST CBT Local Storage', mode: DEPLOYMENT_MODE, school: SCHOOL, adminConfigured: Boolean(ADMIN_HASH), time: new Date().toISOString() });
    }
    if (req.method === 'GET' && url.pathname === '/api/desktop/export-results') {
      if (origin !== 'null' || process.env.RICHEST_ALLOW_FILE_ORIGIN !== '1') return json(res, 403, { error: 'Offline result export is available only inside the RICHEST Windows application.' });
      if (!auth(req)) return json(res, 401, { error: 'Administrator sign-in required to export offline results.' });
      return json(res, 200, { format: 'RICHEST_CBT_RESULT_TRANSFER', version: 1, school: SCHOOL, exportedAt: new Date().toISOString(), results: db.results || [] });
    }
    if (req.method === 'POST' && url.pathname === '/api/desktop/import') {
      if (origin !== 'null' || process.env.RICHEST_ALLOW_FILE_ORIGIN !== '1') return json(res, 403, { error: 'Offline data import is available only inside the RICHEST Windows application.' });
      if (!auth(req)) return json(res, 401, { error: 'Administrator sign-in required before importing offline CBT data.' });
      const body = await readBody(req);
      if (body.format !== 'RICHEST_CBT_OFFLINE_DATA' || body.version !== 1 || body.school !== SCHOOL || !Array.isArray(body.candidates) || !Array.isArray(body.exams)) return json(res, 400, { error: 'Invalid RICHEST offline data package or school identity mismatch.' });
      const incomingCandidates = body.candidates.filter(c => c && typeof c.regNo === 'string' && c.regNo.trim() && typeof c.name === 'string' && c.name.trim()).map(c => ensureCandidatePin({ ...c, regNo: c.regNo.trim().toUpperCase(), department: String(c.department || c.courseOfStudy || ''), courseOfStudy: String(c.courseOfStudy || c.department || ''), level: String(c.level || ''), session: String(c.session || ''), academicYear: String(c.academicYear || ''), photo: String(c.photo || '') }));
      const incomingExams = body.exams.filter(e => e && typeof e.id === 'string' && /^[0-9a-f-]{36}$/i.test(e.id) && e.status === 'Published' && Array.isArray(e.questions) && Array.isArray(e.assigned)).map(e => ({ ...e, questions: e.questions.map(cleanQuestion).filter(Boolean), assigned: e.assigned.map(x => String(x).trim().toUpperCase()) })).filter(e => e.questions.length > 0 && e.assigned.length > 0);
      const candidateMap = new Map(db.candidates.map(c => [c.regNo, c]));
      for (const c of incomingCandidates) candidateMap.set(c.regNo, c);
      const examMap = new Map(db.exams.map(e => [e.id, e]));
      for (const e of incomingExams) examMap.set(e.id, e);
      db.candidates = [...candidateMap.values()]; db.exams = [...examMap.values()];
      audit('offline_data_package_imported', { candidates: incomingCandidates.length, exams: incomingExams.length });
      saveDb();
      return json(res, 200, { ok: true, candidates: incomingCandidates.length, exams: incomingExams.length });
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/setup') {
      if (ADMIN_HASH) return json(res, 409, { error: 'Administrator account is already configured. Please sign in.' });
      if (!ADMIN_CONFIG_FILE || process.env.RICHEST_ALLOW_FILE_ORIGIN !== '1' || origin !== 'null') return json(res, 403, { error: 'First-run administrator setup is available only inside the installed desktop application.' });
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(res, 400, { error: 'Enter a valid administrator email address.' });
      if (email !== (process.env.RICHEST_ADMIN_EMAIL || 'wizardmaster979@gmail.com').toLowerCase()) return json(res, 403, { error: 'Use the authorised RICHEST administrator email.' });
      if (password.length < 12) return json(res, 400, { error: 'Create a password with at least 12 characters.' });
      const salt = crypto.randomBytes(16);
      const hash = 'scrypt:' + salt.toString('hex') + ':' + crypto.scryptSync(password, salt, 64).toString('hex');
      fs.mkdirSync(path.dirname(ADMIN_CONFIG_FILE), { recursive: true });
      const tempConfig = ADMIN_CONFIG_FILE + '.tmp';
      fs.writeFileSync(tempConfig, JSON.stringify({ adminEmail: email, passwordHash: hash, configuredAt: new Date().toISOString() }), { mode: 0o600 });
      fs.renameSync(tempConfig, ADMIN_CONFIG_FILE);
      ADMIN_EMAIL = email;
      ADMIN_HASH = hash;
      audit('admin_account_created', { email: ADMIN_EMAIL });
      saveDb();
      return json(res, 201, { ok: true, email: ADMIN_EMAIL });
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/login') {
      const body = await readBody(req);
      if (!ADMIN_HASH) return json(res, 503, { error: 'Admin password hash is not configured. Follow the server setup instructions.' });
      const clientKey = req.socket.remoteAddress || 'unknown';
      const now = Date.now();
      let failures = loginFailures.get(clientKey);
      if (failures && failures.windowStartedAt + LOGIN_WINDOW_MS <= now) {
        loginFailures.delete(clientKey);
        failures = null;
      }
      if (failures?.blockedUntil > now) {
        return json(res, 429, { error: 'Too many failed login attempts. Try again after the temporary security lock.', retryAfterSeconds: Math.ceil((failures.blockedUntil - now) / 1000) });
      }
      if (String(body.email || '').toLowerCase() !== ADMIN_EMAIL || !passwordMatches(body.password)) {
        const next = failures || { count: 0, windowStartedAt: now, blockedUntil: 0 };
        next.count += 1;
        if (next.count >= LOGIN_FAILURE_LIMIT) next.blockedUntil = now + LOGIN_WINDOW_MS;
        loginFailures.set(clientKey, next);
        audit('admin_login_failed', { email: String(body.email || '').slice(0, 120), attemptsFromAddress: next.count }); saveDb();
        if (next.blockedUntil > now) {
          return json(res, 429, { error: 'Too many failed login attempts. Try again after the temporary security lock.', retryAfterSeconds: LOGIN_WINDOW_MS / 1000 });
        }
        return json(res, 401, { error: 'Invalid admin email or password.' });
      }
      loginFailures.delete(clientKey);
      const token = crypto.randomBytes(32).toString('hex');
      sessions.set(token, { role: 'admin', expiresAt: Date.now() + 8 * 60 * 60 * 1000 });
      audit('admin_login', { email: ADMIN_EMAIL }); saveDb();
      return json(res, 200, { token, expiresIn: 28800, email: ADMIN_EMAIL });
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/logout') {
      const session = auth(req); if (!session) return json(res, 401, { error: 'Admin session required.' });
      sessions.delete((req.headers.authorization || '').slice(7));
      audit('admin_logout', { role: session.role });
      saveDb();
      return json(res, 200, { ok: true });
    }
    if (url.pathname.startsWith('/api/admin/')) {
      if (!auth(req)) return json(res, 401, { error: 'Admin login required.' });
      const collegeCollections = new Set(['faculties','departments','courses','subjects','academicSessions','admissionsApplications','students','staff','financeRecords','attendanceRecords','timetableRecords','documentRecords','cmsPosts']);
      if (req.method === 'GET' && url.pathname === '/api/admin/college-data') {
        return json(res, 200, { faculties: db.faculties, departments: db.departments, courses: db.courses, subjects: db.subjects, academicSessions: db.academicSessions, admissionsApplications: db.admissionsApplications, students: db.students, staff: db.staff, financeRecords: db.financeRecords.map(x => ({ ...x, receiptAttachment: x.receiptAttachment ? (({ dataBase64, ...file }) => file)(x.receiptAttachment) : undefined })), attendanceRecords: db.attendanceRecords, timetableRecords: db.timetableRecords, documentRecords: db.documentRecords, cmsPosts: db.cmsPosts, academicResults: db.academicResults });
      }
      if (url.pathname === '/api/admin/academic-results' || url.pathname.startsWith('/api/admin/academic-results/')) {
        const parts = url.pathname.split('/').filter(Boolean);
        const id = parts[3] || '';
        const session = auth(req);
        const gradeFor = total => total >= 70 ? ['A',5,'Excellent'] : total >= 60 ? ['B',4,'Very Good'] : total >= 50 ? ['C',3,'Good'] : total >= 45 ? ['D',2,'Pass'] : total >= 40 ? ['E',1,'Pass'] : ['F',0,'Fail'];
        const calculate = (ca, exam, subject) => {
          const total = ca + exam; const [grade, point, remark] = gradeFor(total);
          const creditUnits = Number(subject.creditUnits || subject.creditUnit || 1);
          return { ca, exam, total, grade, gradePoint: point, creditUnits: Number.isFinite(creditUnits) && creditUnits > 0 ? creditUnits : 1, remark };
        };
        if (req.method === 'GET' && !id) {
          const regNo = String(url.searchParams.get('regNo') || '').trim().toUpperCase();
          const rows = db.academicResults.filter(x => !regNo || x.regNo === regNo);
          const approvedAll = rows.filter(x => x.status === 'APPROVED');
          const levelFilter = String(url.searchParams.get('level') || '').trim();
          const semesterFilter = String(url.searchParams.get('semester') || '').trim();
          const sessionFilter = String(url.searchParams.get('session') || '').trim();
          const approvedPeriod = approvedAll.filter(x =>
            (!levelFilter || x.level === levelFilter) &&
            (!semesterFilter || x.semester === semesterFilter) &&
            (!sessionFilter || x.session === sessionFilter)
          );
          const totals = records => {
            const units = records.reduce((sum,x)=>sum+Number(x.creditUnits||1),0);
            const weighted = records.reduce((sum,x)=>sum+Number(x.gradePoint||0)*Number(x.creditUnits||1),0);
            return { courses: records.length, creditUnits: units, value: units ? Math.round(weighted/units*100)/100 : 0 };
          };
          const period = totals(approvedPeriod);
          const cumulative = totals(approvedAll);
          return json(res, 200, { results: rows, summary: {
            approvedCourses: period.courses, totalCreditUnits: period.creditUnits, gpa: period.value,
            cumulativeApprovedCourses: cumulative.courses, cumulativeCreditUnits: cumulative.creditUnits, cgpa: cumulative.value
          } });
        }
        if (req.method === 'POST' && !id) {
          const body = await readBody(req);
          const regNo = String(body.regNo || '').trim().toUpperCase();
          const student = db.students.find(x => String(x.regNo || '').toUpperCase() === regNo);
          const subject = db.subjects.find(x => x.id === String(body.subjectId || ''));
          const course = db.courses.find(x => x.id === String(body.courseId || ''));
          const ca = Number(body.ca); const exam = Number(body.exam);
          if (!student || !subject || !course) return json(res, 400, { error: 'Select an existing student, course and subject.' });
          if (student.courseId && student.courseId !== course.id) return json(res, 400, { error: 'The selected course does not match the student academic record.' });
          if (subject.courseId && subject.courseId !== course.id) return json(res, 400, { error: 'The selected subject does not belong to the selected course.' });
          if (!Number.isFinite(ca) || ca < 0 || ca > 30 || !Number.isFinite(exam) || exam < 0 || exam > 70) return json(res, 400, { error: 'C/A must be 0–30 and Semester Exam must be 0–70.' });
          const level = String(body.level || student.level || '').trim();
          const semester = String(body.semester || '').trim();
          const academicSession = String(body.session || student.session || '').trim();
          if (!level || !semester || !academicSession) return json(res, 400, { error: 'Level, semester and academic session are required.' });
          const duplicate = db.academicResults.find(x => x.regNo === regNo && x.subjectId === subject.id && x.level === level && x.semester === semester && x.session === academicSession);
          if (duplicate) return json(res, 409, { error: 'A result already exists for this student, subject, level, semester and session. Edit the existing result.' });
          const scores = calculate(ca, exam, subject);
          const record = { id: crypto.randomUUID(), regNo, studentName: student.name, courseId: course.id, courseName: course.name, subjectId: subject.id, subjectCode: subject.code || '', subjectTitle: subject.name, level, semester, session: academicSession, ...scores, status: 'DRAFT', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
          db.academicResults.push(record); audit('academic_result_created', { resultId: record.id, regNo, subjectId: subject.id }); saveDb();
          return json(res, 201, record);
        }
        if (req.method === 'PUT' && id && parts.length === 4) {
          const body = await readBody(req); const record = db.academicResults.find(x => x.id === id);
          if (!record) return json(res, 404, { error: 'Academic result not found.' });
          if (record.status !== 'DRAFT' && record.status !== 'REJECTED') return json(res, 409, { error: 'Only draft or rejected results can be edited.' });
          const ca = Number(body.ca); const exam = Number(body.exam);
          if (!Number.isFinite(ca) || ca < 0 || ca > 30 || !Number.isFinite(exam) || exam < 0 || exam > 70) return json(res, 400, { error: 'C/A must be 0–30 and Semester Exam must be 0–70.' });
          const subject = db.subjects.find(x => x.id === record.subjectId);
          Object.assign(record, calculate(ca, exam, subject || {}), { status: 'DRAFT', updatedAt: new Date().toISOString() });
          audit('academic_result_updated', { resultId: id, regNo: record.regNo }); saveDb(); return json(res, 200, record);
        }
        if (req.method === 'POST' && id && parts.length === 5 && parts[4] === 'submit') {
          const record = db.academicResults.find(x => x.id === id);
          if (!record) return json(res, 404, { error: 'Academic result not found.' });
          if (!['DRAFT','REJECTED'].includes(record.status)) return json(res, 409, { error: 'This result cannot be submitted in its current status.' });
          record.status = 'PENDING_APPROVAL'; record.submittedAt = new Date().toISOString(); record.updatedAt = record.submittedAt;
          audit('academic_result_submitted', { resultId: id, regNo: record.regNo }); saveDb(); return json(res, 200, record);
        }
        if (req.method === 'POST' && id && parts.length === 5 && ['approve','reject'].includes(parts[4])) {
          const record = db.academicResults.find(x => x.id === id);
          if (!record) return json(res, 404, { error: 'Academic result not found.' });
          if (record.status !== 'PENDING_APPROVAL') return json(res, 409, { error: 'Only results awaiting approval can be processed.' });
          const body = await readBody(req);
          record.status = parts[4] === 'approve' ? 'APPROVED' : 'REJECTED';
          record.approvedAt = parts[4] === 'approve' ? new Date().toISOString() : null;
          record.approvedBy = parts[4] === 'approve' ? String(session?.email || 'local-admin') : null;
          record.rejectionReason = parts[4] === 'reject' ? String(body.reason || '').slice(0,500) : '';
          record.updatedAt = new Date().toISOString();
          audit(parts[4] === 'approve' ? 'academic_result_approved' : 'academic_result_rejected', { resultId: id, regNo: record.regNo }); saveDb(); return json(res, 200, record);
        }
        return json(res, 405, { error: 'Unsupported academic result operation.' });
      }
      const collegePrefix = '/api/admin/college/';
      const documentFileMatch = url.pathname.match(/^\/api\/admin\/college\/documentRecords\/([^/]+)\/file$/);
      if (documentFileMatch) {
        const recordId = decodeURIComponent(documentFileMatch[1]);
        const record = db.documentRecords.find(x => x.id === recordId);
        if (!record) return json(res, 404, { error: 'Document issuer record not found.' });
        if (req.method === 'POST') {
          const body = await readBody(req);
          const mimeType = String(body.mimeType || '').toLowerCase();
          const fileName = path.basename(String(body.fileName || 'document')).slice(0, 180);
          const encoded = String(body.dataBase64 || '');
          if (!DOCUMENT_MIMES.has(mimeType) || !fileName || !encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return json(res, 400, { error: 'Upload a PDF, JPG, PNG or WebP document.' });
          const bytes = Buffer.from(encoded, 'base64');
          if (!bytes.length || bytes.length > MAX_DOCUMENT_BYTES) return json(res, 413, { error: 'Document files must be no larger than 8 MB.' });
          const validSignature = (mimeType === 'application/pdf' && bytes.subarray(0,5).toString() === '%PDF-') ||
            (mimeType === 'image/png' && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ||
            (mimeType === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
            (mimeType === 'image/webp' && bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP');
          if (!validSignature) return json(res, 400, { error: 'The selected file content does not match its declared document type.' });
          const storedName = crypto.randomUUID();
          const directory = path.join(DATA_DIR, 'documents');
          fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
          const destination = path.join(directory, storedName);
          fs.writeFileSync(destination, bytes, { mode: 0o600, flag: 'wx' });
          const previousFile = record.file?.storedName;
          record.file = { fileName, mimeType, size: bytes.length, storedName, uploadedAt: new Date().toISOString() };
          record.updatedAt = new Date().toISOString();
          audit('document_file_uploaded', { documentId: record.id, fileName, size: bytes.length });
          saveDb();
          if (previousFile && /^[0-9a-f-]{36}$/i.test(previousFile)) {
            try { fs.unlinkSync(path.join(directory, previousFile)); } catch {}
          }
          return json(res, 201, { ok: true, file: { fileName, mimeType, size: bytes.length, uploadedAt: record.file.uploadedAt } });
        }
        if (req.method === 'GET') {
          if (!record.file?.storedName || !/^[0-9a-f-]{36}$/i.test(record.file.storedName)) return json(res, 404, { error: 'No file has been uploaded for this document.' });
          const filePath = path.join(DATA_DIR, 'documents', record.file.storedName);
          if (!fs.existsSync(filePath)) return json(res, 404, { error: 'The registered document file is missing from local storage.' });
          return json(res, 200, { file: { fileName: record.file.fileName, mimeType: record.file.mimeType, size: record.file.size }, dataBase64: fs.readFileSync(filePath).toString('base64') });
        }
        if (req.method === 'DELETE') {
          if (record.file?.storedName && /^[0-9a-f-]{36}$/i.test(record.file.storedName)) {
            try { fs.unlinkSync(path.join(DATA_DIR, 'documents', record.file.storedName)); } catch {}
          }
          delete record.file;
          record.updatedAt = new Date().toISOString();
          audit('document_file_removed', { documentId: record.id });
          saveDb();
          return json(res, 200, { ok: true });
        }
        return json(res, 405, { error: 'Unsupported document file operation.' });
      }

      const collegeParts = url.pathname.startsWith(collegePrefix) ? url.pathname.slice(collegePrefix.length).split('/') : [];
      const financeReceiptParts = url.pathname.split('/');
      if (financeReceiptParts.length === 7 && financeReceiptParts[1] === 'api' && financeReceiptParts[2] === 'admin' && financeReceiptParts[3] === 'college' && financeReceiptParts[4] === 'financeRecords' && financeReceiptParts[6] === 'receipt') {
        const recordId = decodeURIComponent(financeReceiptParts[5]);
        const record = db.financeRecords.find(x => x.id === recordId);
        if (!record) return json(res, 404, { error: 'Finance record not found.' });
        if (req.method === 'POST') {
          const body = await readBody(req);
          const mimeType = String(body.mimeType || '').toLowerCase();
          const fileName = path.basename(String(body.fileName || 'receipt')).slice(0, 180);
          const encoded = String(body.dataBase64 || '');
          if (!DOCUMENT_MIMES.has(mimeType) || !fileName || !encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return json(res, 400, { error: 'Upload a PDF, JPG, PNG or WebP payment receipt.' });
          const bytes = Buffer.from(encoded, 'base64');
          if (!bytes.length || bytes.length > MAX_DOCUMENT_BYTES) return json(res, 413, { error: 'Payment receipt must be no larger than 8 MB.' });
          const validSignature = (mimeType === 'application/pdf' && bytes.subarray(0,5).toString() === '%PDF-') ||
            (mimeType === 'image/png' && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ||
            (mimeType === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
            (mimeType === 'image/webp' && bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP');
          if (!validSignature) return json(res, 400, { error: 'The selected file content does not match its declared receipt type.' });
          record.receiptAttachment = { fileName, mimeType, size: bytes.length, dataBase64: encoded, uploadedAt: new Date().toISOString() };
          record.updatedAt = new Date().toISOString();
          audit('finance_receipt_uploaded', { financeRecordId: record.id, fileName, size: bytes.length });
          saveDb();
          return json(res, 201, { ok: true, receipt: { fileName, mimeType, size: bytes.length, uploadedAt: record.receiptAttachment.uploadedAt } });
        }
        if (req.method === 'GET') {
          if (!record.receiptAttachment?.dataBase64) return json(res, 404, { error: 'No payment receipt has been uploaded for this record.' });
          const { dataBase64, ...file } = record.receiptAttachment;
          return json(res, 200, { file, dataBase64 });
        }
        if (req.method === 'DELETE') {
          delete record.receiptAttachment;
          record.updatedAt = new Date().toISOString();
          audit('finance_receipt_removed', { financeRecordId: record.id });
          saveDb();
          return json(res, 200, { ok: true });
        }
        return json(res, 405, { error: 'Unsupported payment receipt operation.' });
      }
      const admissionConvertMatch = url.pathname.match(/^\/api\/admin\/college\/admissionsApplications\/([^/]+)\/convert$/);
      if (req.method === 'POST' && admissionConvertMatch) {
        const applicationId = decodeURIComponent(admissionConvertMatch[1]);
        const application = db.admissionsApplications.find(x => x.id === applicationId);
        if (!application) return json(res, 404, { error: 'Admission application not found.' });
        if (application.admissionStatus !== 'APPROVED') return json(res, 409, { error: 'Only approved admission applications can be converted to student records.' });
        if (application.convertedStudentId) return json(res, 409, { error: 'This application has already been converted.' });
        const body = await readBody(req);
        const regNo = String(body.regNo || '').trim().toUpperCase();
        if (!regNo) return json(res, 400, { error: 'Enter the official college registration number.' });
        if (db.students.some(x => String(x.regNo || '').toUpperCase() === regNo) || db.candidates.some(x => String(x.regNo || '').toUpperCase() === regNo)) return json(res, 409, { error: 'This registration number already exists.' });
        const course = db.courses.find(x => x.id === application.courseId);
        if (!course) return json(res, 400, { error: 'The programme linked to this application no longer exists.' });
        const level = String(body.level || application.level || '100L').trim();
        if (!['100L','200L','300L','400L','500L'].includes(level)) return json(res, 400, { error: 'Select a valid student level.' });
        const session = String(body.session || application.session || '').trim();
        const student = { id: crypto.randomUUID(), name: String(application.name || '').trim(), regNo, level, departmentId: course.departmentId || '', courseId: course.id, session, email: String(application.email || '').toLowerCase(), phone: String(application.phone || ''), admissionApplicationId: application.id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), status: 'ACTIVE' };
        const candidate = { id: crypto.randomUUID(), studentId: student.id, regNo, name: student.name, department: course.name, courseOfStudy: course.name, level, session, academicYear: session, photo: '', ...createCandidatePinRecord('0000') };
        db.students.push(student);
        db.candidates.push(candidate);
        application.admissionStatus = 'CONVERTED';
        application.convertedStudentId = student.id;
        application.convertedAt = new Date().toISOString();
        application.convertedBy = String(auth(req)?.email || 'local-admin');
        application.updatedAt = application.convertedAt;
        audit('admission_application_converted', { applicationId, studentId: student.id, regNo });
        saveDb();
        return json(res, 201, { ok: true, student, candidate: safeCandidate(candidate), initialPin: '0000', pinResetRequired: true });
      }
      const collegeMatch = collegeParts.length ? [null, collegeParts[0], collegeParts[1]] : null;
      if (collegeMatch && collegeCollections.has(collegeMatch[1])) {
        const collection = collegeMatch[1]; const id = collegeMatch[2] ? decodeURIComponent(collegeMatch[2]) : '';
        if (req.method === 'POST' && !id) {
          const body = await readBody(req);
          const name = String(body.name || body.fullName || body.title || '').trim();
          const code = String(body.code || '').trim().toUpperCase();
          if (!name) return json(res, 400, { error: 'A name or title is required.' });
          if (['faculties','departments','courses','subjects','academicSessions'].includes(collection) && !code) return json(res, 400, { error: 'A unique code is required for this academic record.' });
          if (code && db[collection].some(x => String(x.code || '').toUpperCase() === code)) return json(res, 409, { error: 'This code already exists in the selected records.' });
          const record = { ...body, id: crypto.randomUUID(), name: name.slice(0,180), ...(code ? {code:code.slice(0,40)} : {}), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), status: body.status || 'ACTIVE' };
          if (collection === 'documentRecords') {
            const regNo = String(body.studentRegNo || '').trim().toUpperCase();
            const documentType = String(body.documentType || '').trim();
            const issueStatus = String(body.issueStatus || 'DRAFT').toUpperCase();
            if (!db.students.some(x => String(x.regNo || '').toUpperCase() === regNo) || !documentType) return json(res, 400, { error: 'Select an existing student and document type.' });
            if (!['DRAFT','READY','ISSUED','REVOKED'].includes(issueStatus)) return json(res, 400, { error: 'Invalid document issue status.' });
            record.studentRegNo = regNo; record.documentType = documentType.slice(0,100); record.issueStatus = issueStatus;
          }
          if (collection === 'cmsPosts') {
            const content = String(body.content || '').trim();
            const type = String(body.cmsType || 'NEWS').toUpperCase();
            const status = String(body.status || 'DRAFT').toUpperCase();
            if (!content) return json(res, 400, { error: 'A news or notice post must include its content.' });
            if (!['NEWS','NOTICE','WARNING','EVENT','ANNOUNCEMENT'].includes(type)) return json(res, 400, { error: 'Invalid CMS post type.' });
            if (!['DRAFT','PUBLISHED','ARCHIVED'].includes(status)) return json(res, 400, { error: 'Invalid CMS publication status.' });
            record.content = content.slice(0, 12000); record.cmsType = type; record.status = status;
          }
          if (collection === 'admissionsApplications') {
            const email = String(body.email || '').trim().toLowerCase();
            const phone = String(body.phone || '').trim();
            const applicationNo = String(body.applicationNo || ('RICHEST-APP-' + new Date().getFullYear() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase())).trim().toUpperCase();
            const status = String(body.admissionStatus || 'PENDING').toUpperCase();
            if (!email || !/^\S+@\S+\.\S+$/.test(email) || !phone || !String(body.courseId || '').trim()) return json(res, 400, { error: 'Admission application requires a valid email, phone number and selected programme.' });
            if (!db.courses.some(x => x.id === String(body.courseId))) return json(res, 400, { error: 'Select an existing programme.' });
            if (!['PENDING','UNDER_REVIEW','APPROVED','REJECTED','CONVERTED'].includes(status)) return json(res, 400, { error: 'Invalid admission application status.' });
            if (db.admissionsApplications.some(x => String(x.applicationNo || '').toUpperCase() === applicationNo)) return json(res, 409, { error: 'This application number already exists.' });
            record.email = email; record.phone = phone; record.applicationNo = applicationNo; record.admissionStatus = status;
          }
          if (collection === 'staff') {
            const staffNo = String(body.staffNo || '').trim().toUpperCase();
            const email = String(body.email || '').trim().toLowerCase();
            if (staffNo && db.staff.some(x => String(x.staffNo || '').toUpperCase() === staffNo)) return json(res, 409, { error: 'This staff number already exists.' });
            if (email && db.staff.some(x => String(x.email || '').toLowerCase() === email)) return json(res, 409, { error: 'This staff email already exists.' });
            record.staffNo = staffNo;
            record.email = email;
          }
          if (collection === 'attendanceRecords') {
            const regNo = String(body.studentRegNo || '').trim().toUpperCase();
            const date = String(body.attendanceDate || '').trim();
            const status = String(body.attendanceStatus || 'PRESENT').toUpperCase();
            if (!regNo || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return json(res, 400, { error: 'A valid student and attendance date are required.' });
            if (!db.students.some(x => String(x.regNo || '').toUpperCase() === regNo)) return json(res, 400, { error: 'Student record not found.' });
            if (!['PRESENT','ABSENT','LATE','EXCUSED'].includes(status)) return json(res, 400, { error: 'Invalid attendance status.' });
            record.studentRegNo = regNo; record.attendanceDate = date; record.attendanceStatus = status;
          }
          if (collection === 'timetableRecords') {
            const start = String(body.startTime || ''); const end = String(body.endTime || '');
            if (!body.courseId || !db.courses.some(x => x.id === body.courseId)) return json(res, 400, { error: 'Select a valid course for this timetable entry.' });
            if (!['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].includes(String(body.dayOfWeek || ''))) return json(res, 400, { error: 'Select a valid timetable day.' });
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || end <= start) return json(res, 400, { error: 'Enter a valid timetable start and end time.' });
            record.startTime = start; record.endTime = end;
          }
          if (collection === 'financeRecords') {
            const amount = Number(body.amount);
            if (!Number.isFinite(amount) || amount <= 0) return json(res, 400, { error: 'A valid payment amount greater than zero is required.' });
            const status = String(body.paymentStatus || 'PENDING').toUpperCase();
            if (!['PENDING','SUBMITTED','APPROVED','REJECTED'].includes(status)) return json(res, 400, { error: 'Invalid payment status.' });
            const regNo = String(body.studentRegNo || '').trim().toUpperCase();
            if (regNo && !db.students.some(x => String(x.regNo || '').toUpperCase() === regNo) && !db.candidates.some(x => String(x.regNo || '').toUpperCase() === regNo)) return json(res, 400, { error: 'The selected student registration number was not found.' });
            record.amount = amount;
            record.paymentStatus = status;
            record.studentRegNo = regNo;
          }
          if (collection === 'students') {
            const regNo = String(body.regNo || '').trim().toUpperCase();
            if (!regNo) return json(res, 400, { error: 'Student registration number is required.' });
            if (db.students.some(x => String(x.regNo).toUpperCase() === regNo) || db.candidates.some(x => x.regNo === regNo)) return json(res, 409, { error: 'This student registration number already exists.' });
            record.regNo = regNo;
            record.level = String(body.level || '100L');
            record.departmentId = String(body.departmentId || '');
            record.courseId = String(body.courseId || '');
            record.pinResetRequired = true;
            Object.assign(record, createCandidatePinRecord('0000'));
          }
          db[collection].push(record); if (collection === 'students') { const department = db.departments.find(x => x.id === record.departmentId); const course = db.courses.find(x => x.id === record.courseId); db.candidates.push(ensureCandidatePin({ regNo: record.regNo, name: record.name, department: department?.name || '', courseOfStudy: course?.name || '', level: record.level, session: record.session, academicYear: record.session, studentId: record.id })); } audit('college_record_created', { collection, id: record.id }); saveDb();
          const safe = collection === 'students' ? (({pinSalt,pinHash,...rest})=>rest)(record) : record;
          return json(res, 201, safe);
        }
        if (req.method === 'PUT' && id) {
          const body = await readBody(req); const index = db[collection].findIndex(x => x.id === id);
          if (index < 0) return json(res, 404, { error: 'College record not found.' });
          const current = db[collection][index]; const next = { ...current, ...body, id: current.id, updatedAt: new Date().toISOString() };
          if (collection === 'attendanceRecords') {
            const regNo = String(body.studentRegNo ?? current.studentRegNo ?? '').trim().toUpperCase();
            const date = String(body.attendanceDate ?? current.attendanceDate ?? '').trim();
            const status = String(body.attendanceStatus ?? current.attendanceStatus ?? 'PRESENT').toUpperCase();
            if (!db.students.some(x => String(x.regNo || '').toUpperCase() === regNo) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !['PRESENT','ABSENT','LATE','EXCUSED'].includes(status)) return json(res, 400, { error: 'Attendance requires a valid student, date and status.' });
            next.studentRegNo = regNo; next.attendanceDate = date; next.attendanceStatus = status;
          }
          if (collection === 'timetableRecords') {
            const courseId = String(body.courseId ?? current.courseId ?? '');
            const day = String(body.dayOfWeek ?? current.dayOfWeek ?? '');
            const start = String(body.startTime ?? current.startTime ?? '');
            const end = String(body.endTime ?? current.endTime ?? '');
            if (!db.courses.some(x => x.id === courseId) || !['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].includes(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || end <= start) return json(res, 400, { error: 'Timetable requires a valid course, day and time range.' });
            next.courseId = courseId; next.dayOfWeek = day; next.startTime = start; next.endTime = end;
          }
          if (collection === 'financeRecords') {
            const amount = Number(body.amount ?? current.amount);
            if (!Number.isFinite(amount) || amount <= 0) return json(res, 400, { error: 'A valid payment amount greater than zero is required.' });
            const status = String(body.paymentStatus ?? current.paymentStatus ?? 'PENDING').toUpperCase();
            if (!['PENDING','SUBMITTED','APPROVED','REJECTED'].includes(status)) return json(res, 400, { error: 'Invalid payment status.' });
            next.amount = amount; next.paymentStatus = status;
          }
          if (collection === 'documentRecords') {
            const regNo = String(body.studentRegNo ?? current.studentRegNo ?? '').trim().toUpperCase();
            const documentType = String(body.documentType ?? current.documentType ?? '').trim();
            const issueStatus = String(body.issueStatus ?? current.issueStatus ?? 'DRAFT').toUpperCase();
            if (!db.students.some(x => String(x.regNo || '').toUpperCase() === regNo) || !documentType || !['DRAFT','READY','ISSUED','REVOKED'].includes(issueStatus)) return json(res, 400, { error: 'Document issue record requires a valid student, document type and status.' });
            next.studentRegNo = regNo; next.documentType = documentType.slice(0,100); next.issueStatus = issueStatus;
          }
          if (collection === 'cmsPosts') {
            const content = String(body.content ?? current.content ?? '').trim();
            const type = String(body.cmsType ?? current.cmsType ?? 'NEWS').toUpperCase();
            const status = String(body.status ?? current.status ?? 'DRAFT').toUpperCase();
            if (!content || !['NEWS','NOTICE','WARNING','EVENT','ANNOUNCEMENT'].includes(type) || !['DRAFT','PUBLISHED','ARCHIVED'].includes(status)) return json(res, 400, { error: 'CMS post requires content, a valid post type and publication status.' });
            next.content = content.slice(0, 12000); next.cmsType = type; next.status = status;
          }
          if (collection === 'admissionsApplications') {
            const email = String(body.email ?? current.email ?? '').trim().toLowerCase();
            const phone = String(body.phone ?? current.phone ?? '').trim();
            const status = String(body.admissionStatus ?? current.admissionStatus ?? 'PENDING').toUpperCase();
            const courseId = String(body.courseId ?? current.courseId ?? '');
            if (!email || !/^\S+@\S+\.\S+$/.test(email) || !phone || !db.courses.some(x => x.id === courseId)) return json(res, 400, { error: 'Admission application requires a valid email, phone number and programme.' });
            if (!['PENDING','UNDER_REVIEW','APPROVED','REJECTED','CONVERTED'].includes(status)) return json(res, 400, { error: 'Invalid admission application status.' });
            next.email = email; next.phone = phone; next.courseId = courseId; next.admissionStatus = status;
          }
          if (collection === 'staff') {
            const staffNo = String(body.staffNo ?? current.staffNo ?? '').trim().toUpperCase();
            const email = String(body.email ?? current.email ?? '').trim().toLowerCase();
            if (staffNo && db.staff.some(x => x.id !== id && String(x.staffNo || '').toUpperCase() === staffNo)) return json(res, 409, { error: 'This staff number already exists.' });
            if (email && db.staff.some(x => x.id !== id && String(x.email || '').toLowerCase() === email)) return json(res, 409, { error: 'This staff email already exists.' });
            next.staffNo = staffNo; next.email = email;
          }
          if (collection === 'students' && body.regNo && String(body.regNo).trim().toUpperCase() !== current.regNo) return json(res, 409, { error: 'Student registration numbers cannot be changed after creation.' });
          db[collection][index] = next; if (collection === 'students') { const linked = db.candidates.find(x => x.studentId === id || x.regNo === current.regNo); if (linked) { const department = db.departments.find(x => x.id === next.departmentId); const course = db.courses.find(x => x.id === next.courseId); Object.assign(linked, { name: next.name, department: department?.name || '', courseOfStudy: course?.name || '', level: next.level, session: next.session, academicYear: next.session }); } } audit('college_record_updated', { collection, id }); saveDb();
          const safe = collection === 'students' ? (({pinSalt,pinHash,...rest})=>rest)(next) : next;
          return json(res, 200, safe);
        }
        if (req.method === 'DELETE' && id) {
          const index = db[collection].findIndex(x => x.id === id);
          if (index < 0) return json(res, 404, { error: 'College record not found.' });
          if (collection === 'students' && (db.results.some(x => x.regNo === db[collection][index].regNo) || [...attempts.values()].some(x => x.regNo === db[collection][index].regNo))) return json(res, 409, { error: 'Student has CBT history and cannot be deleted.' });
          if (collection === 'departments' && db.courses.some(x => x.departmentId === id)) return json(res, 409, { error: 'This department still has courses. Reassign or remove its courses first.' });
          if (collection === 'courses' && (db.subjects.some(x => x.courseId === id) || db.students.some(x => x.courseId === id))) return json(res, 409, { error: 'This course is still assigned to subjects or students. Reassign those records first.' });
          const removed = db[collection][index];
          if (collection === 'documentRecords' && removed.file?.storedName && /^[0-9a-f-]{36}$/i.test(removed.file.storedName)) {
            try { fs.unlinkSync(path.join(DATA_DIR, 'documents', removed.file.storedName)); } catch {}
          }
          db[collection].splice(index, 1);
          if (collection === 'students') db.candidates = db.candidates.filter(x => x.studentId !== id && x.regNo !== removed.regNo);
          audit('college_record_deleted', { collection, id }); saveDb();
          return json(res, 200, { ok: true, id });
        }
        return json(res, 405, { error: 'Unsupported college record operation.' });
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/data') return json(res, 200, { school: SCHOOL, candidates: db.candidates.map(safeCandidate), exams: db.exams.map(safeExam), results: db.results, gradeBands: db.gradeBands, alerts: db.alerts, attempts: [...attempts.values()].map(a => ({ id: a.id, regNo: a.regNo, examId: a.examId, status: a.status || (a.submitted ? 'submitted' : 'active'), startedAt: a.startedAt, endsAt: a.endsAt, lastSeenAt: a.lastSeenAt || null, activity: (a.activity || []).slice(-30) })), audit: db.audit.slice(0, 200) });
      if (req.method === 'PUT' && url.pathname === '/api/admin/settings/grades') {
        const body = await readBody(req);
        if (!Array.isArray(body.gradeBands) || body.gradeBands.length > 6) return json(res, 400, { error: 'Grade scale must contain no more than six grade bands.' });
        const seenGrades = new Set(); const seenMinimums = new Set(); const gradeBands = [];
        for (const item of body.gradeBands) {
          const grade = String(item?.grade || '').trim().toUpperCase(); const minimum = Number(item?.minimum);
          if (!['A', 'B', 'C', 'D', 'E', 'F'].includes(grade) || seenGrades.has(grade) || !Number.isFinite(minimum) || minimum < 0 || minimum > 100 || seenMinimums.has(minimum)) return json(res, 400, { error: 'Each grade must be unique and have a unique minimum percentage from 0 to 100.' });
          seenGrades.add(grade); seenMinimums.add(minimum); gradeBands.push({ grade, minimum });
        }
        db.gradeBands = gradeBands.sort((a, b) => a.grade.localeCompare(b.grade));
        audit('grade_scale_updated', { grades: db.gradeBands.map(x => x.grade) }); saveDb();
        return json(res, 200, { gradeBands: db.gradeBands });
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/monitor') {
        const now = Date.now();
        return json(res, 200, {
          students: [...attempts.values()].filter(a => !a.submitted).map(a => ({
            attemptId: a.id, regNo: a.regNo, examId: a.examId, status: a.status || 'active',
            startedAt: a.startedAt, endsAt: a.endsAt, lastSeenAt: a.lastSeenAt || null,
            online: Boolean(a.lastSeenAt && now - Date.parse(a.lastSeenAt) < 20000),
            activity: (a.activity || []).slice(-50),
            alerts: db.alerts.filter(x => x.attemptId === a.id && !x.dismissedAt)
          })),
          alerts: db.alerts.filter(x => !x.dismissedAt)
        });
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/admin/attempts/') && url.pathname.endsWith('/control')) {
        const id = url.pathname.split('/')[4]; const attempt = attempts.get(id);
        if (!attempt || attempt.submitted) return json(res, 404, { error: 'Active student attempt not found.' });
        const body = await readBody(req); const action = String(body.action || '');
        if (!['pause', 'resume', 'suspend'].includes(action)) return json(res, 400, { error: 'Control action must be pause, resume, or suspend.' });
        const now = Date.now();
        if (action === 'pause') {
          if (attempt.status !== 'paused') { attempt.status = 'paused'; attempt.pausedAt = now; const timer = attemptTimers.get(id); if (timer) clearTimeout(timer); attemptTimers.delete(id); }
        } else if (action === 'resume') {
          if (attempt.status === 'paused' || attempt.status === 'suspended') {
            const stoppedAt = attempt.status === 'paused'
              ? Number(attempt.pausedAt) || now
              : Date.parse(attempt.suspendedAt || '') || now;
            attempt.endsAt += Math.max(0, now - stoppedAt);
            delete attempt.pausedAt;
            delete attempt.suspendedAt;
            attempt.status = 'active';
            scheduleAttempt(attempt);
          }
        } else {
          attempt.status = 'suspended'; attempt.suspendedAt = new Date(now).toISOString(); const timer = attemptTimers.get(id); if (timer) clearTimeout(timer); attemptTimers.delete(id);
        }
        attempt.activity = [...(attempt.activity || []), { type: 'admin_' + action, at: new Date().toISOString() }].slice(-200);
        persistAttempts(); audit('candidate_attempt_' + action, { regNo: attempt.regNo, examId: attempt.examId, attemptId: id }); saveDb();
        return json(res, 200, { ok: true, status: attempt.status, endsAt: new Date(attempt.endsAt).toISOString() });
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/admin/alerts/') && url.pathname.endsWith('/dismiss')) {
        const id = url.pathname.split('/')[4]; const alert = db.alerts.find(x => x.id === id);
        if (!alert) return json(res, 404, { error: 'Malpractice alert not found.' });
        if (!alert.dismissedAt) { alert.dismissedAt = new Date().toISOString(); alert.dismissedBy = ADMIN_EMAIL; audit('malpractice_alert_dismissed', { alertId: id, regNo: alert.regNo }); saveDb(); }
        return json(res, 200, { ok: true, alert });
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/backup') {
        if (origin !== 'null' || process.env.RICHEST_ALLOW_FILE_ORIGIN !== '1') return json(res, 403, { error: 'Encrypted backup is available only inside the RICHEST Windows application.' });
        if (DB_ENCRYPTION_KEY.length !== 32) return json(res, 503, { error: 'Encrypted local backup is unavailable because the database encryption key is not configured.' });
        const backupRequest = await readBody(req);
        const backupPassword = String(backupRequest.backupPassword || '');
        if (backupPassword.length < 12) return json(res, 400, { error: 'Choose a backup password with at least 12 characters. You will need this password on the other computer.' });
        persistAttempts();
        const documentFiles = [];
        for (const record of db.documentRecords || []) {
          if (!record.file?.storedName) continue;
          const storedName = String(record.file.storedName);
          if (!/^[0-9a-f-]{36}$/i.test(storedName)) throw new Error('A stored document has an invalid local file reference.');
          const filePath = path.join(DATA_DIR, 'documents', storedName);
          if (!fs.existsSync(filePath)) throw new Error('A registered document file is missing. Resolve it before creating a full backup.');
          const bytes = fs.readFileSync(filePath);
          if (bytes.length > MAX_DOCUMENT_BYTES) throw new Error('A registered document exceeds the supported backup file size.');
          documentFiles.push({ recordId: record.id, fileName: record.file.fileName, mimeType: record.file.mimeType, size: bytes.length, dataBase64: bytes.toString('base64') });
        }
        const clear = JSON.stringify({ format: 'RICHEST_LOCAL_SERVER_BACKUP', version: 1, school: SCHOOL, exportedAt: new Date().toISOString(), database: db, documentFiles });
        const salt = crypto.randomBytes(16);
        const backupKey = crypto.pbkdf2Sync(backupPassword, salt, 310000, 32, 'sha256');
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', backupKey, iv);
        const ciphertext = Buffer.concat([cipher.update(clear, 'utf8'), cipher.final()]);
        const backup = {
          format: 'RICHEST_CBT_ENCRYPTED_BACKUP', version: 1, school: SCHOOL,
          algorithm: 'PBKDF2-SHA256+A256GCM', kdfIterations: 310000,
          exportedAt: new Date().toISOString(), salt: salt.toString('base64'),
          iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'),
          ciphertext: ciphertext.toString('base64')
        };
        audit('encrypted_offline_backup_created', { exportedAt: backup.exportedAt });
        saveDb();
        res.setHeader('content-disposition', 'attachment; filename="RICHEST-Encrypted-Offline-Backup.json"');
        return json(res, 200, backup);
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/restore') {
        if (origin !== 'null' || process.env.RICHEST_ALLOW_FILE_ORIGIN !== '1') return json(res, 403, { error: 'Encrypted restore is available only inside the RICHEST Windows application.' });
        if (DB_ENCRYPTION_KEY.length !== 32) return json(res, 503, { error: 'Encrypted local restore is unavailable because the database encryption key is not configured.' });
        const backup = await readBody(req);
        const backupPassword = String(backup.backupPassword || '');
        if (backup.format !== 'RICHEST_CBT_ENCRYPTED_BACKUP' || backup.version !== 1 || backup.school !== SCHOOL || backup.algorithm !== 'PBKDF2-SHA256+A256GCM' || backup.kdfIterations !== 310000) return json(res, 400, { error: 'This is not a supported encrypted RICHEST backup.' });
        if (backupPassword.length < 12) return json(res, 400, { error: 'Enter the backup password used when this file was created.' });
        let restored;
        try {
          const salt = Buffer.from(String(backup.salt || ''), 'base64');
          const iv = Buffer.from(String(backup.iv || ''), 'base64');
          const tag = Buffer.from(String(backup.tag || ''), 'base64');
          const ciphertext = Buffer.from(String(backup.ciphertext || ''), 'base64');
          if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16 || ciphertext.length < 2) throw new Error('Invalid encrypted backup fields.');
          const backupKey = crypto.pbkdf2Sync(backupPassword, salt, 310000, 32, 'sha256');
          const decipher = crypto.createDecipheriv('aes-256-gcm', backupKey, iv);
          decipher.setAuthTag(tag);
          restored = JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'));
        } catch {
          return json(res, 400, { error: 'Backup authentication failed. The file is damaged or belongs to another RICHEST installation key. Existing records were not changed.' });
        }
        const incoming = restored?.database;
        const incomingFiles = Array.isArray(restored?.documentFiles) ? restored.documentFiles : [];
        if (restored?.format !== 'RICHEST_LOCAL_SERVER_BACKUP' || restored?.version !== 1 || restored?.school !== SCHOOL || !incoming || incoming.school !== SCHOOL || !Array.isArray(incoming.candidates) || !Array.isArray(incoming.exams) || !Array.isArray(incoming.results) || !Array.isArray(incoming.audit) || !Array.isArray(incoming.attempts)) {
          return json(res, 400, { error: 'The decrypted backup has an invalid RICHEST database structure. Existing records were not changed.' });
        }
        const documentIds = new Set((incoming.documentRecords || []).map(x => x.id));
        for (const asset of incomingFiles) {
          if (!asset || !documentIds.has(asset.recordId) || !DOCUMENT_MIMES.has(String(asset.mimeType || '')) || typeof asset.dataBase64 !== 'string') return json(res, 400, { error: 'The encrypted backup contains an invalid document attachment. Existing records were not changed.' });
          const bytes = Buffer.from(asset.dataBase64, 'base64');
          const signatureOk = (asset.mimeType === 'application/pdf' && bytes.subarray(0,5).toString() === '%PDF-') ||
            (asset.mimeType === 'image/png' && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ||
            (asset.mimeType === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
            (asset.mimeType === 'image/webp' && bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP');
          if (!bytes.length || bytes.length > MAX_DOCUMENT_BYTES || !signatureOk) return json(res, 400, { error: 'A backed-up document attachment is invalid, has a mismatched file type, or exceeds 8 MB. Existing records were not changed.' });
        }
        const previous = db;
        const previousAttempts = new Map(attempts);
        for (const timer of attemptTimers.values()) clearTimeout(timer);
        attemptTimers.clear();
        attempts.clear();
        db = {
          ...incoming,
          school: SCHOOL,
          alerts: Array.isArray(incoming.alerts) ? incoming.alerts : [],
          gradeBands: Array.isArray(incoming.gradeBands) ? incoming.gradeBands : []
        };
        for (const collection of ['faculties','departments','courses','subjects','academicSessions','admissionsApplications','students','staff','financeRecords','attendanceRecords','timetableRecords','documentRecords','cmsPosts','academicResults']) {
          if (!Array.isArray(db[collection])) db[collection] = [];
        }
        for (const savedAttempt of db.attempts) if (savedAttempt && typeof savedAttempt.id === 'string') attempts.set(savedAttempt.id, savedAttempt);
        try {
          const documentsDir = path.join(DATA_DIR, 'documents');
          const stagedDocumentsDir = path.join(DATA_DIR, 'documents.restore-' + crypto.randomUUID());
          fs.mkdirSync(stagedDocumentsDir, { recursive: true, mode: 0o700 });
          for (const record of db.documentRecords) if (record.file) delete record.file;
          for (const asset of incomingFiles) {
            const bytes = Buffer.from(asset.dataBase64, 'base64');
            const storedName = crypto.randomUUID();
            fs.writeFileSync(path.join(stagedDocumentsDir, storedName), bytes, { mode: 0o600, flag: 'wx' });
            const record = db.documentRecords.find(x => x.id === asset.recordId);
            record.file = { fileName: path.basename(String(asset.fileName || 'document')).slice(0,180), mimeType: asset.mimeType, size: bytes.length, storedName, uploadedAt: new Date().toISOString() };
          }
          const oldDocumentsDir = documentsDir + '.previous-' + crypto.randomUUID();
          let movedOldDocuments = false;
          if (fs.existsSync(documentsDir)) { fs.renameSync(documentsDir, oldDocumentsDir); movedOldDocuments = true; }
          try {
            fs.renameSync(stagedDocumentsDir, documentsDir);
            audit('encrypted_offline_backup_restored', { restoredAt: new Date().toISOString(), candidates: db.candidates.length, exams: db.exams.length, documentFiles: incomingFiles.length });
            saveDb();
            if (movedOldDocuments) fs.rmSync(oldDocumentsDir, { recursive: true, force: true });
          } catch (restoreError) {
            try { fs.rmSync(documentsDir, { recursive: true, force: true }); } catch {}
            if (movedOldDocuments && fs.existsSync(oldDocumentsDir)) fs.renameSync(oldDocumentsDir, documentsDir);
            try { fs.rmSync(stagedDocumentsDir, { recursive: true, force: true }); } catch {}
            throw restoreError;
          }
          for (const attempt of attempts.values()) scheduleAttempt(attempt);
        } catch (error) {
          db = previous;
          attempts.clear();
          for (const [id, attempt] of previousAttempts) attempts.set(id, attempt);
          for (const attempt of attempts.values()) scheduleAttempt(attempt);
          throw error;
        }
        return json(res, 200, { ok: true, candidates: db.candidates.length, exams: db.exams.length, results: db.results.length, attempts: db.attempts.length });
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/candidates') {
        const body = await readBody(req); const regNo = String(body.regNo || '').trim().toUpperCase();
        if (!regNo || !String(body.name || '').trim()) return json(res, 400, { error: 'Registration number and candidate name are required.' });
        if (db.candidates.some(c => c.regNo === regNo)) return json(res, 409, { error: 'Registration number already exists.' });
        const candidate = { regNo, name: String(body.name).trim().slice(0, 160), department: String(body.department || body.courseOfStudy || '').slice(0, 120), courseOfStudy: String(body.courseOfStudy || body.department || '').slice(0, 120), level: String(body.level || '').slice(0, 40), session: String(body.session || '').slice(0, 40), academicYear: String(body.academicYear || '').slice(0, 40), photo: typeof body.photo === 'string' && body.photo.length <= 500000 ? body.photo : '', ...createCandidatePinRecord('0000') };
        db.candidates.push(candidate); audit('candidate_created', { regNo }); saveDb(); return json(res, 201, candidate);
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/results') {
        const body = await readBody(req);
        const regNo = String(body.regNo || '').trim().toUpperCase();
        const examId = String(body.examId || '');
        const score = Number(body.score);
        const total = Number(body.total);
        if (!db.candidates.some(c => c.regNo === regNo)) return json(res, 404, { error: 'Candidate registration number not found.' });
        if (!db.exams.some(e => e.id === examId)) return json(res, 404, { error: 'Examination record not found.' });
        if (!Number.isFinite(score) || !Number.isFinite(total) || total <= 0 || score < 0 || score > total) return json(res, 400, { error: 'Score must be between zero and the total marks.' });
        const source = body.source === 'offline_import' ? 'offline_import' : 'manual';
        const importedDate = source === 'offline_import' && typeof body.date === 'string' && !Number.isNaN(Date.parse(body.date)) ? body.date : new Date().toISOString();
        const result = { id: String(body.id || crypto.randomUUID()), regNo, examId, score, total, percentage: Math.round(score / total * 10000) / 100, date: importedDate, source };
        const index = db.results.findIndex(x => x.id === result.id);
        if (index >= 0) {
          const existing = db.results[index];
          const sameRecord = existing.regNo === result.regNo
            && existing.examId === result.examId
            && Number(existing.score) === result.score
            && Number(existing.total) === result.total
            && String(existing.date) === result.date;
          if (!sameRecord) return json(res, 409, { error: 'Result ID already exists with different data. The conflicting result was not applied.' });
          return json(res, 200, { ...existing, alreadyImported: source === 'offline_import' });
        }
        db.results.unshift(result);
        audit(source === 'offline_import' ? 'offline_result_imported' : 'manual_result_saved', { regNo, examId, resultId: result.id });
        saveDb();
        return json(res, 201, result);
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/exams') {
        const body = await readBody(req);
        const questions = Array.isArray(body.questions) ? body.questions.map(cleanQuestion) : [];
        if (!body.title || !body.course || !Number.isInteger(Number(body.duration)) || Number(body.duration) < 1 || questions.some(q => !q)) return json(res, 400, { error: 'Exam details or MCQ questions are invalid.' });
        const allowedGuards=['tab_hidden','window_blur','fullscreen_exit','copy_attempt','paste_attempt','context_menu','developer_tools_shortcut'];
        const exam = { id: String(body.id || crypto.randomUUID()), title: String(body.title).slice(0, 200), course: String(body.course).slice(0, 120), kind: ['Examination', 'Test', 'Classwork', 'Assignment'].includes(body.kind) ? body.kind : 'Examination', duration: Number(body.duration), passMark: Math.min(100, Math.max(0, Number(body.passMark || 0))), questions, assigned: Array.isArray(body.assigned) ? [...new Set(body.assigned.map(x => String(x).toUpperCase()))] : [],malpracticeGuards:Array.isArray(body.malpracticeGuards)?[...new Set(body.malpracticeGuards.filter(x=>allowedGuards.includes(x)))]:allowedGuards,malpracticeNotifications:body.malpracticeNotifications!==false,autoSubmission:body.autoSubmission!==false,autoLogout:body.autoLogout!==false,status: body.status === 'Published' && questions.length && body.assigned?.length ? 'Published' : 'Draft' };
        const index = db.exams.findIndex(x => x.id === exam.id); if (index >= 0) db.exams[index] = exam; else db.exams.push(exam);
        audit('exam_saved', { examId: exam.id, status: exam.status }); saveDb(); return json(res, 201, safeExam(exam));
      }
      if (req.method === 'DELETE' && url.pathname.startsWith('/api/admin/candidates/')) {
        const regNo = decodeURIComponent(url.pathname.slice('/api/admin/candidates/'.length)).trim().toUpperCase();
        if (!regNo) return json(res, 400, { error: 'Registration number is required.' });
        if (db.results.some(r => r.regNo === regNo) || [...attempts.values()].some(a => a.regNo === regNo)) {
          return json(res, 409, { error: 'Candidate has examination history. Archive or retain this record; it cannot be deleted.' });
        }
        const index = db.candidates.findIndex(c => c.regNo === regNo);
        if (index < 0) return json(res, 404, { error: 'Candidate not found.' });
        db.candidates.splice(index, 1);
        for (const exam of db.exams) exam.assigned = (exam.assigned || []).filter(x => x !== regNo);
        audit('candidate_deleted', { regNo }); saveDb();
        return json(res, 200, { ok: true, regNo });
      }
      if (req.method === 'DELETE' && url.pathname.startsWith('/api/admin/exams/')) {
        const examId = decodeURIComponent(url.pathname.slice('/api/admin/exams/'.length));
        if (!examId) return json(res, 400, { error: 'Examination ID is required.' });
        if (db.results.some(r => r.examId === examId) || [...attempts.values()].some(a => a.examId === examId)) {
          return json(res, 409, { error: 'This assessment has results or CBT attempts. Close it instead of deleting its academic history.' });
        }
        const index = db.exams.findIndex(e => e.id === examId);
        if (index < 0) return json(res, 404, { error: 'Examination not found.' });
        db.exams.splice(index, 1);
        audit('exam_deleted', { examId }); saveDb();
        return json(res, 200, { ok: true, examId });
      }
      return json(res, 404, { error: 'Admin endpoint not found.' });
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/candidate/attempt/') && url.pathname.endsWith('/heartbeat')) {
      const id = url.pathname.split('/')[4]; const attempt = attempts.get(id);
      if (!attempt || attempt.submitted) return json(res, 404, { error: 'Active attempt not found.' });
      const body = await readBody(req);
      if (String(body.registrationNumber || '').trim().toUpperCase() !== attempt.regNo) return json(res, 403, { error: 'Registration number does not match this attempt.' });
      attempt.lastSeenAt = new Date().toISOString();
      const activityType = String(body.activity || 'heartbeat').slice(0, 60);
      const examConfig=attempt.examSnapshot||db.exams.find(e=>e.id===attempt.examId);
      const configuredGuards=Array.isArray(examConfig?.malpracticeGuards)?examConfig.malpracticeGuards:null;
      if (activityType !== 'heartbeat' && (!configuredGuards || configuredGuards.includes(activityType))) {
        attempt.activity = [...(attempt.activity || []), { type: activityType, at: attempt.lastSeenAt }].slice(-200);
        if (['tab_hidden', 'window_blur', 'fullscreen_exit', 'copy_attempt', 'paste_attempt', 'context_menu', 'print_attempt', 'view_source_attempt', 'developer_tools_shortcut'].includes(activityType)) {
          const recent = db.alerts.find(x => x.attemptId === id && x.type === activityType && Date.now() - Date.parse(x.createdAt) < 30000);
          if (!recent) db.alerts.unshift({ id: crypto.randomUUID(), attemptId: id, regNo: attempt.regNo, examId: attempt.examId, type: activityType, detail: 'Anti-cheat signal detected by the CBT browser. This is an indicator for supervisor review, not automatic proof of misconduct.', createdAt: attempt.lastSeenAt, dismissedAt: null });
          db.alerts = db.alerts.slice(0, 1000);
          audit('malpractice_alert_created', { regNo: attempt.regNo, type: activityType });
        }
      }
      persistAttempts(); saveDb();
      return json(res, 200, { ok: true, status: attempt.status || 'active', activeAlerts: db.alerts.filter(x => x.attemptId === id && !x.dismissedAt), endsAt: new Date(attempt.endsAt).toISOString() });
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/candidate/attempt/') && url.pathname.endsWith('/alert')) {
      const id = url.pathname.split('/')[4]; const attempt = attempts.get(id);
      if (!attempt || attempt.submitted) return json(res, 404, { error: 'Active attempt not found.' });
      const body = await readBody(req);
      if (String(body.registrationNumber || '').trim().toUpperCase() !== attempt.regNo) return json(res, 403, { error: 'Registration number does not match this attempt.' });
      const type = String(body.type || 'suspicious_activity').slice(0, 80);
      const recent = db.alerts.find(x => x.attemptId === id && x.type === type && Date.now() - Date.parse(x.createdAt) < 30000);
      if (recent) return json(res, 200, { alert: recent, duplicate: true });
      const alert = { id: crypto.randomUUID(), attemptId: id, regNo: attempt.regNo, examId: attempt.examId, type, detail: String(body.detail || '').slice(0, 300), createdAt: new Date().toISOString(), dismissedAt: null };
      db.alerts.unshift(alert); db.alerts = db.alerts.slice(0, 1000);
      attempt.activity = [...(attempt.activity || []), { type: 'alert_' + type, at: alert.createdAt }].slice(-200);
      persistAttempts(); audit('malpractice_alert_created', { alertId: alert.id, regNo: attempt.regNo, type }); saveDb();
      return json(res, 201, { alert });
    }
    if ((req.method === 'GET' || req.method === 'POST') && url.pathname === '/api/candidate/lookup') {
      const lookupBody = req.method === 'POST' ? await readBody(req) : {};
      const regNo = String(lookupBody.registrationNumber || url.searchParams.get('registrationNumber') || '').trim().toUpperCase();
      const password = String(lookupBody.password || url.searchParams.get('password') || '');
      if (!regNo || (req.method === 'POST' ? !candidatePinMatches(db.candidates.find(c => c.regNo === regNo), password) : password !== regNo)) return json(res, 401, { error: req.method === 'POST' ? 'Invalid registration number or 4-digit student PIN.' : 'Candidate recovery identity is invalid.' });
      const candidate = db.candidates.find(c => c.regNo === regNo && (
        req.method === 'POST' ||
        (String(c.session || '').trim().toLowerCase() === String(url.searchParams.get('session') || '').trim().toLowerCase() &&
        String(c.academicYear || '').trim().toLowerCase() === String(url.searchParams.get('academicYear') || '').trim().toLowerCase() &&
        String(c.level || '').trim().toLowerCase() === String(url.searchParams.get('level') || '').trim().toLowerCase() &&
        String(c.courseOfStudy || c.department || '').trim().toLowerCase() === String(url.searchParams.get('courseOfStudy') || '').trim().toLowerCase())
      ));
      if (!candidate) return json(res, 404, { error: 'Candidate details did not match the official registration record.' });
      const exams = db.exams.filter(e => e.status === 'Published' && e.assigned.includes(regNo)).map(sendCandidateExam);
      return json(res, 200, { candidate: safeCandidate(candidate), exams });
    }
    if (req.method === 'POST' && url.pathname === '/api/candidate/pin/change') {
      const body = await readBody(req);
      const regNo = String(body.registrationNumber || '').trim().toUpperCase();
      const candidate = db.candidates.find(c => c.regNo === regNo);
      const currentPin = String(body.currentPin || '');
      const newPin = String(body.newPin || '');
      if (!candidate || !candidatePinMatches(candidate, currentPin)) return json(res, 401, { error: 'Registration number or current student PIN is incorrect.' });
      if (!/^\d{4}$/.test(newPin) || newPin === currentPin) return json(res, 400, { error: 'Choose a new 4-digit PIN that is different from the current PIN.' });
      const salt = crypto.randomBytes(16);
      candidate.pinSalt = salt.toString('hex');
      candidate.pinHash = crypto.scryptSync(newPin, salt, 64).toString('hex');
      candidate.pinResetRequired = false;
      audit('offline_student_pin_changed', { regNo }); saveDb();
      const exams = db.exams.filter(e => e.status === 'Published' && e.assigned.includes(regNo)).map(sendCandidateExam);
      return json(res, 200, { candidate: safeCandidate(candidate), exams });
    }
    if (req.method === 'GET' && url.pathname === '/api/candidate/exams') {
      const regNo = String(url.searchParams.get('registrationNumber') || '').trim().toUpperCase();
      if (!db.candidates.some(c => c.regNo === regNo)) return json(res, 404, { error: 'Candidate registration number not found.' });
      return json(res, 200, db.exams.filter(e => e.status === 'Published' && e.assigned.includes(regNo)).map(sendCandidateExam));
    }
    if (req.method === 'POST' && url.pathname === '/api/candidate/attempt/start') {
      const body = await readBody(req); const regNo = String(body.registrationNumber || '').trim().toUpperCase();
      if (!regNo) return json(res, 401, { error: 'Enter your registration number and 4-digit student PIN.' });
      const candidatePinValid = candidatePinMatches(db.candidates.find(c => c.regNo === regNo), String(body.password || ''));
      if (!candidatePinValid) return json(res, 401, { error: 'Invalid registration number or 4-digit student PIN.' });
      const identityMatches = db.candidates.some(c => c.regNo === regNo &&
        String(c.session || '').trim().toLowerCase() === String(body.session || '').trim().toLowerCase() &&
        String(c.academicYear || '').trim().toLowerCase() === String(body.academicYear || '').trim().toLowerCase() &&
        String(c.level || '').trim().toLowerCase() === String(body.level || '').trim().toLowerCase() &&
        String(c.courseOfStudy || c.department || '').trim().toLowerCase() === String(body.courseOfStudy || '').trim().toLowerCase());
      if (!identityMatches) return json(res, 404, { error: 'Candidate details did not match the official registration record.' });
      const exam = db.exams.find(e => e.id === body.examId && e.status === 'Published' && e.assigned.includes(regNo));
      if (!exam || !exam.questions.length) return json(res, 403, { error: 'This examination is not assigned or available.' });
      const existingAttempt = [...attempts.values()].find(a => a.regNo === regNo && a.examId === exam.id && !a.submitted && Date.now() < a.endsAt);
      if (existingAttempt) return json(res, 409, { error: 'An active attempt already exists for this candidate and examination. Recover the existing attempt instead of starting another.' });
      const id = crypto.randomUUID(); const startedAt = Date.now(); const endsAt = startedAt + exam.duration * 60000;
      const attempt = { id, regNo, examId: exam.id, examSnapshot: JSON.parse(JSON.stringify(exam)), startedAt, endsAt, submitted: false, status: 'active', lastSeenAt: new Date().toISOString(), activity: [{ type: 'exam_started', at: new Date().toISOString() }], answers: [] };
      attempts.set(id, attempt);
      audit('candidate_attempt_started', { regNo, examId: exam.id }); persistAttempts(); saveDb();
      scheduleAttempt(attempt);
      return json(res, 201, { attemptId: id, endsAt: new Date(endsAt).toISOString(), exam: { ...sendCandidateExam(exam), questions: exam.questions.map(({ text, options }) => ({ text, options })) } });
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/candidate/attempt/') && url.pathname.endsWith('/answer')) {
      const id = url.pathname.split('/')[4]; const attempt = attempts.get(id);
      if (!attempt) return json(res, 404, { error: 'Attempt not found.' });
      const body = await readBody(req);
      if (String(body.registrationNumber || '').trim().toUpperCase() !== attempt.regNo) return json(res, 403, { error: 'Registration number does not match this attempt.' });
      if (attempt.submitted) return json(res, 200, { result: attempt.result });
      if (attempt.status === 'paused') return json(res, 423, { error: 'Your examination is paused by the supervisor.' });
      if (attempt.status === 'suspended') return json(res, 423, { error: 'Your examination access has been suspended. Contact the supervisor.' });
      if (Date.now() >= attempt.endsAt) return json(res, 409, { error: 'Examination time has expired.' });
      const index = Number(body.questionIndex); const option = Number(body.optionIndex);
      const exam = attempt.examSnapshot || db.exams.find(e => e.id === attempt.examId);
      if (!exam || !Number.isInteger(index) || index < 0 || index >= exam.questions.length || !Number.isInteger(option) || option < 0 || option >= exam.questions[index].options.length) return json(res, 400, { error: 'Invalid answer selection.' });
      attempt.answers[index] = option;
      persistAttempts(); saveDb();
      return json(res, 200, { saved: true });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/candidate/attempt/')) {
      const id = url.pathname.split('/')[4]; const attempt = attempts.get(id);
      if (!attempt) return json(res, 404, { error: 'Attempt not found.' });
      const exam = attempt.examSnapshot || db.exams.find(e => e.id === attempt.examId);
      return json(res, 200, {
        submitted: attempt.submitted,
        status: attempt.status || (attempt.submitted ? 'submitted' : 'active'),
        activeAlerts: db.alerts.filter(x => x.attemptId === id && !x.dismissedAt),
        result: attempt.result || null,
        endsAt: new Date(attempt.endsAt).toISOString(),
        exam: !attempt.submitted && exam ? { ...sendCandidateExam(exam), questions: exam.questions.map(({ text, options }) => ({ text, options })) } : null,
        answers: attempt.submitted ? [] : (attempt.answers || [])
      });
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/candidate/attempt/') && url.pathname.endsWith('/submit')) {
      const id = url.pathname.split('/')[4]; const attempt = attempts.get(id);
      if (!attempt) return json(res, 404, { error: 'Attempt not found.' });
      const body = await readBody(req);
      if (String(body.registrationNumber || '').trim().toUpperCase() !== attempt.regNo) return json(res, 403, { error: 'Registration number does not match this attempt.' });
      if (attempt.submitted) return json(res, 200, { result: attempt.result, alreadySubmitted: true });
      if (attempt.status === 'paused') return json(res, 423, { error: 'Your examination is paused by the supervisor.' });
      if (attempt.status === 'suspended') return json(res, 423, { error: 'Your examination access has been suspended.' });
      const exam = db.exams.find(e => e.id === attempt.examId);
      if (!exam) return json(res, 404, { error: 'Exam record not found.' });
      const result = completeAttempt(attempt, [], false);
      if (!result) return json(res, 409, { error: 'Attempt has already been submitted.' });
      return json(res, 201, { result });
    }
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      const webRoot = path.resolve(__dirname, '../dist');
      const requestedPath = decodeURIComponent(url.pathname);
      let filePath = path.resolve(webRoot, '.' + requestedPath);
      if (filePath !== webRoot && !filePath.startsWith(webRoot + path.sep)) return json(res, 403, { error: 'Invalid file path.' });
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) filePath = path.join(filePath, 'index.html');
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) filePath = path.join(webRoot, 'index.html');
      if (fs.existsSync(filePath)) {
        const ext = path.extname(filePath).toLowerCase();
        const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2' };
        res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': ext === '.html' ? 'no-store' : 'public, max-age=3600' });
        return fs.createReadStream(filePath).pipe(res);
      }
    }
    return json(res, 404, { error: 'Route not found.' });
  } catch (error) {
    return json(res, 400, { error: error.message || 'Request failed.' });
  }
});
server.listen(PORT, HOST, () => {
  console.log('RICHEST CBT local storage listening on ' + HOST + ':' + PORT);
  console.log('Local CBT storage is available only to this computer.');
  if (!ADMIN_HASH) console.warn('WARNING: RICHEST_ADMIN_PASSWORD_HASH is not set; admin login is disabled.');
});
));
      if (financeReceiptMatch) {
        const recordId = decodeURIComponent(financeReceiptMatch[1]);
        const record = db.financeRecords.find(x => x.id === recordId);
        if (!record) return json(res, 404, { error: 'Finance record not found.' });
        if (req.method === 'POST') {
          const body = await readBody(req);
          const mimeType = String(body.mimeType || '').toLowerCase();
          const fileName = path.basename(String(body.fileName || 'receipt')).slice(0, 180);
          const encoded = String(body.dataBase64 || '');
          if (!DOCUMENT_MIMES.has(mimeType) || !fileName || !encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return json(res, 400, { error: 'Upload a PDF, JPG, PNG or WebP payment receipt.' });
          const bytes = Buffer.from(encoded, 'base64');
          if (!bytes.length || bytes.length > MAX_DOCUMENT_BYTES) return json(res, 413, { error: 'Payment receipt must be no larger than 8 MB.' });
          const validSignature = (mimeType === 'application/pdf' && bytes.subarray(0,5).toString() === '%PDF-') ||
            (mimeType === 'image/png' && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ||
            (mimeType === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
            (mimeType === 'image/webp' && bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP');
          if (!validSignature) return json(res, 400, { error: 'The selected file content does not match its declared receipt type.' });
          record.receiptAttachment = { fileName, mimeType, size: bytes.length, dataBase64: encoded, uploadedAt: new Date().toISOString() };
          record.updatedAt = new Date().toISOString();
          audit('finance_receipt_uploaded', { financeRecordId: record.id, fileName, size: bytes.length });
          saveDb();
          return json(res, 201, { ok: true, receipt: { fileName, mimeType, size: bytes.length, uploadedAt: record.receiptAttachment.uploadedAt } });
        }
        if (req.method === 'GET') {
          if (!record.receiptAttachment?.dataBase64) return json(res, 404, { error: 'No payment receipt has been uploaded for this record.' });
          const { dataBase64, ...file } = record.receiptAttachment;
          return json(res, 200, { file, dataBase64 });
        }
        if (req.method === 'DELETE') {
          delete record.receiptAttachment;
          record.updatedAt = new Date().toISOString();
          audit('finance_receipt_removed', { financeRecordId: record.id });
          saveDb();
          return json(res, 200, { ok: true });
        }
        return json(res, 405, { error: 'Unsupported payment receipt operation.' });
      }
      const collegeParts = url.pathname.startsWith(collegePrefix) ? url.pathname.slice(collegePrefix.length).split('/') : [];
      const admissionConvertMatch = url.pathname.match(/^\/api\/admin\/college\/admissionsApplications\/([^/]+)\/convert$/);
      if (req.method === 'POST' && admissionConvertMatch) {
        const applicationId = decodeURIComponent(admissionConvertMatch[1]);
        const application = db.admissionsApplications.find(x => x.id === applicationId);
        if (!application) return json(res, 404, { error: 'Admission application not found.' });
        if (application.admissionStatus !== 'APPROVED') return json(res, 409, { error: 'Only approved admission applications can be converted to student records.' });
        if (application.convertedStudentId) return json(res, 409, { error: 'This application has already been converted.' });
        const body = await readBody(req);
        const regNo = String(body.regNo || '').trim().toUpperCase();
        if (!regNo) return json(res, 400, { error: 'Enter the official college registration number.' });
        if (db.students.some(x => String(x.regNo || '').toUpperCase() === regNo) || db.candidates.some(x => String(x.regNo || '').toUpperCase() === regNo)) return json(res, 409, { error: 'This registration number already exists.' });
        const course = db.courses.find(x => x.id === application.courseId);
        if (!course) return json(res, 400, { error: 'The programme linked to this application no longer exists.' });
        const level = String(body.level || application.level || '100L').trim();
        if (!['100L','200L','300L','400L','500L'].includes(level)) return json(res, 400, { error: 'Select a valid student level.' });
        const session = String(body.session || application.session || '').trim();
        const student = { id: crypto.randomUUID(), name: String(application.name || '').trim(), regNo, level, departmentId: course.departmentId || '', courseId: course.id, session, email: String(application.email || '').toLowerCase(), phone: String(application.phone || ''), admissionApplicationId: application.id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), status: 'ACTIVE' };
        const candidate = { id: crypto.randomUUID(), studentId: student.id, regNo, name: student.name, department: course.name, courseOfStudy: course.name, level, session, academicYear: session, photo: '', ...createCandidatePinRecord('0000') };
        db.students.push(student);
        db.candidates.push(candidate);
        application.admissionStatus = 'CONVERTED';
        application.convertedStudentId = student.id;
        application.convertedAt = new Date().toISOString();
        application.convertedBy = String(auth(req)?.email || 'local-admin');
        application.updatedAt = application.convertedAt;
        audit('admission_application_converted', { applicationId, studentId: student.id, regNo });
        saveDb();
        return json(res, 201, { ok: true, student, candidate: safeCandidate(candidate), initialPin: '0000', pinResetRequired: true });
      }
      const collegeMatch = collegeParts.length ? [null, collegeParts[0], collegeParts[1]] : null;
      if (collegeMatch && collegeCollections.has(collegeMatch[1])) {
        const collection = collegeMatch[1]; const id = collegeMatch[2] ? decodeURIComponent(collegeMatch[2]) : '';
        if (req.method === 'POST' && !id) {
          const body = await readBody(req);
          const name = String(body.name || body.fullName || body.title || '').trim();
          const code = String(body.code || '').trim().toUpperCase();
          if (!name) return json(res, 400, { error: 'A name or title is required.' });
          if (['faculties','departments','courses','subjects','academicSessions'].includes(collection) && !code) return json(res, 400, { error: 'A unique code is required for this academic record.' });
          if (code && db[collection].some(x => String(x.code || '').toUpperCase() === code)) return json(res, 409, { error: 'This code already exists in the selected records.' });
          const record = { ...body, id: crypto.randomUUID(), name: name.slice(0,180), ...(code ? {code:code.slice(0,40)} : {}), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), status: body.status || 'ACTIVE' };
          if (collection === 'documentRecords') {
            const regNo = String(body.studentRegNo || '').trim().toUpperCase();
            const documentType = String(body.documentType || '').trim();
            const issueStatus = String(body.issueStatus || 'DRAFT').toUpperCase();
            if (!db.students.some(x => String(x.regNo || '').toUpperCase() === regNo) || !documentType) return json(res, 400, { error: 'Select an existing student and document type.' });
            if (!['DRAFT','READY','ISSUED','REVOKED'].includes(issueStatus)) return json(res, 400, { error: 'Invalid document issue status.' });
            record.studentRegNo = regNo; record.documentType = documentType.slice(0,100); record.issueStatus = issueStatus;
          }
          if (collection === 'cmsPosts') {
            const content = String(body.content || '').trim();
            const type = String(body.cmsType || 'NEWS').toUpperCase();
            const status = String(body.status || 'DRAFT').toUpperCase();
            if (!content) return json(res, 400, { error: 'A news or notice post must include its content.' });
            if (!['NEWS','NOTICE','WARNING','EVENT','ANNOUNCEMENT'].includes(type)) return json(res, 400, { error: 'Invalid CMS post type.' });
            if (!['DRAFT','PUBLISHED','ARCHIVED'].includes(status)) return json(res, 400, { error: 'Invalid CMS publication status.' });
            record.content = content.slice(0, 12000); record.cmsType = type; record.status = status;
          }
          if (collection === 'admissionsApplications') {
            const email = String(body.email || '').trim().toLowerCase();
            const phone = String(body.phone || '').trim();
            const applicationNo = String(body.applicationNo || ('RICHEST-APP-' + new Date().getFullYear() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase())).trim().toUpperCase();
            const status = String(body.admissionStatus || 'PENDING').toUpperCase();
            if (!email || !/^\S+@\S+\.\S+$/.test(email) || !phone || !String(body.courseId || '').trim()) return json(res, 400, { error: 'Admission application requires a valid email, phone number and selected programme.' });
            if (!db.courses.some(x => x.id === String(body.courseId))) return json(res, 400, { error: 'Select an existing programme.' });
            if (!['PENDING','UNDER_REVIEW','APPROVED','REJECTED','CONVERTED'].includes(status)) return json(res, 400, { error: 'Invalid admission application status.' });
            if (db.admissionsApplications.some(x => String(x.applicationNo || '').toUpperCase() === applicationNo)) return json(res, 409, { error: 'This application number already exists.' });
            record.email = email; record.phone = phone; record.applicationNo = applicationNo; record.admissionStatus = status;
          }
          if (collection === 'staff') {
            const staffNo = String(body.staffNo || '').trim().toUpperCase();
            const email = String(body.email || '').trim().toLowerCase();
            if (staffNo && db.staff.some(x => String(x.staffNo || '').toUpperCase() === staffNo)) return json(res, 409, { error: 'This staff number already exists.' });
            if (email && db.staff.some(x => String(x.email || '').toLowerCase() === email)) return json(res, 409, { error: 'This staff email already exists.' });
            record.staffNo = staffNo;
            record.email = email;
          }
          if (collection === 'attendanceRecords') {
            const regNo = String(body.studentRegNo || '').trim().toUpperCase();
            const date = String(body.attendanceDate || '').trim();
            const status = String(body.attendanceStatus || 'PRESENT').toUpperCase();
            if (!regNo || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return json(res, 400, { error: 'A valid student and attendance date are required.' });
            if (!db.students.some(x => String(x.regNo || '').toUpperCase() === regNo)) return json(res, 400, { error: 'Student record not found.' });
            if (!['PRESENT','ABSENT','LATE','EXCUSED'].includes(status)) return json(res, 400, { error: 'Invalid attendance status.' });
            record.studentRegNo = regNo; record.attendanceDate = date; record.attendanceStatus = status;
          }
          if (collection === 'timetableRecords') {
            const start = String(body.startTime || ''); const end = String(body.endTime || '');
            if (!body.courseId || !db.courses.some(x => x.id === body.courseId)) return json(res, 400, { error: 'Select a valid course for this timetable entry.' });
            if (!['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].includes(String(body.dayOfWeek || ''))) return json(res, 400, { error: 'Select a valid timetable day.' });
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || end <= start) return json(res, 400, { error: 'Enter a valid timetable start and end time.' });
            record.startTime = start; record.endTime = end;
          }
          if (collection === 'financeRecords') {
            const amount = Number(body.amount);
            if (!Number.isFinite(amount) || amount <= 0) return json(res, 400, { error: 'A valid payment amount greater than zero is required.' });
            const status = String(body.paymentStatus || 'PENDING').toUpperCase();
            if (!['PENDING','SUBMITTED','APPROVED','REJECTED'].includes(status)) return json(res, 400, { error: 'Invalid payment status.' });
            const regNo = String(body.studentRegNo || '').trim().toUpperCase();
            if (regNo && !db.students.some(x => String(x.regNo || '').toUpperCase() === regNo) && !db.candidates.some(x => String(x.regNo || '').toUpperCase() === regNo)) return json(res, 400, { error: 'The selected student registration number was not found.' });
            record.amount = amount;
            record.paymentStatus = status;
            record.studentRegNo = regNo;
          }
          if (collection === 'students') {
            const regNo = String(body.regNo || '').trim().toUpperCase();
            if (!regNo) return json(res, 400, { error: 'Student registration number is required.' });
            if (db.students.some(x => String(x.regNo).toUpperCase() === regNo) || db.candidates.some(x => x.regNo === regNo)) return json(res, 409, { error: 'This student registration number already exists.' });
            record.regNo = regNo;
            record.level = String(body.level || '100L');
            record.departmentId = String(body.departmentId || '');
            record.courseId = String(body.courseId || '');
            record.pinResetRequired = true;
            Object.assign(record, createCandidatePinRecord('0000'));
          }
          db[collection].push(record); if (collection === 'students') { const department = db.departments.find(x => x.id === record.departmentId); const course = db.courses.find(x => x.id === record.courseId); db.candidates.push(ensureCandidatePin({ regNo: record.regNo, name: record.name, department: department?.name || '', courseOfStudy: course?.name || '', level: record.level, session: record.session, academicYear: record.session, studentId: record.id })); } audit('college_record_created', { collection, id: record.id }); saveDb();
          const safe = collection === 'students' ? (({pinSalt,pinHash,...rest})=>rest)(record) : record;
          return json(res, 201, safe);
        }
        if (req.method === 'PUT' && id) {
          const body = await readBody(req); const index = db[collection].findIndex(x => x.id === id);
          if (index < 0) return json(res, 404, { error: 'College record not found.' });
          const current = db[collection][index]; const next = { ...current, ...body, id: current.id, updatedAt: new Date().toISOString() };
          if (collection === 'attendanceRecords') {
            const regNo = String(body.studentRegNo ?? current.studentRegNo ?? '').trim().toUpperCase();
            const date = String(body.attendanceDate ?? current.attendanceDate ?? '').trim();
            const status = String(body.attendanceStatus ?? current.attendanceStatus ?? 'PRESENT').toUpperCase();
            if (!db.students.some(x => String(x.regNo || '').toUpperCase() === regNo) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !['PRESENT','ABSENT','LATE','EXCUSED'].includes(status)) return json(res, 400, { error: 'Attendance requires a valid student, date and status.' });
            next.studentRegNo = regNo; next.attendanceDate = date; next.attendanceStatus = status;
          }
          if (collection === 'timetableRecords') {
            const courseId = String(body.courseId ?? current.courseId ?? '');
            const day = String(body.dayOfWeek ?? current.dayOfWeek ?? '');
            const start = String(body.startTime ?? current.startTime ?? '');
            const end = String(body.endTime ?? current.endTime ?? '');
            if (!db.courses.some(x => x.id === courseId) || !['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].includes(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || end <= start) return json(res, 400, { error: 'Timetable requires a valid course, day and time range.' });
            next.courseId = courseId; next.dayOfWeek = day; next.startTime = start; next.endTime = end;
          }
          if (collection === 'financeRecords') {
            const amount = Number(body.amount ?? current.amount);
            if (!Number.isFinite(amount) || amount <= 0) return json(res, 400, { error: 'A valid payment amount greater than zero is required.' });
            const status = String(body.paymentStatus ?? current.paymentStatus ?? 'PENDING').toUpperCase();
            if (!['PENDING','SUBMITTED','APPROVED','REJECTED'].includes(status)) return json(res, 400, { error: 'Invalid payment status.' });
            next.amount = amount; next.paymentStatus = status;
          }
          if (collection === 'documentRecords') {
            const regNo = String(body.studentRegNo ?? current.studentRegNo ?? '').trim().toUpperCase();
            const documentType = String(body.documentType ?? current.documentType ?? '').trim();
            const issueStatus = String(body.issueStatus ?? current.issueStatus ?? 'DRAFT').toUpperCase();
            if (!db.students.some(x => String(x.regNo || '').toUpperCase() === regNo) || !documentType || !['DRAFT','READY','ISSUED','REVOKED'].includes(issueStatus)) return json(res, 400, { error: 'Document issue record requires a valid student, document type and status.' });
            next.studentRegNo = regNo; next.documentType = documentType.slice(0,100); next.issueStatus = issueStatus;
          }
          if (collection === 'cmsPosts') {
            const content = String(body.content ?? current.content ?? '').trim();
            const type = String(body.cmsType ?? current.cmsType ?? 'NEWS').toUpperCase();
            const status = String(body.status ?? current.status ?? 'DRAFT').toUpperCase();
            if (!content || !['NEWS','NOTICE','WARNING','EVENT','ANNOUNCEMENT'].includes(type) || !['DRAFT','PUBLISHED','ARCHIVED'].includes(status)) return json(res, 400, { error: 'CMS post requires content, a valid post type and publication status.' });
            next.content = content.slice(0, 12000); next.cmsType = type; next.status = status;
          }
          if (collection === 'admissionsApplications') {
            const email = String(body.email ?? current.email ?? '').trim().toLowerCase();
            const phone = String(body.phone ?? current.phone ?? '').trim();
            const status = String(body.admissionStatus ?? current.admissionStatus ?? 'PENDING').toUpperCase();
            const courseId = String(body.courseId ?? current.courseId ?? '');
            if (!email || !/^\S+@\S+\.\S+$/.test(email) || !phone || !db.courses.some(x => x.id === courseId)) return json(res, 400, { error: 'Admission application requires a valid email, phone number and programme.' });
            if (!['PENDING','UNDER_REVIEW','APPROVED','REJECTED','CONVERTED'].includes(status)) return json(res, 400, { error: 'Invalid admission application status.' });
            next.email = email; next.phone = phone; next.courseId = courseId; next.admissionStatus = status;
          }
          if (collection === 'staff') {
            const staffNo = String(body.staffNo ?? current.staffNo ?? '').trim().toUpperCase();
            const email = String(body.email ?? current.email ?? '').trim().toLowerCase();
            if (staffNo && db.staff.some(x => x.id !== id && String(x.staffNo || '').toUpperCase() === staffNo)) return json(res, 409, { error: 'This staff number already exists.' });
            if (email && db.staff.some(x => x.id !== id && String(x.email || '').toLowerCase() === email)) return json(res, 409, { error: 'This staff email already exists.' });
            next.staffNo = staffNo; next.email = email;
          }
          if (collection === 'students' && body.regNo && String(body.regNo).trim().toUpperCase() !== current.regNo) return json(res, 409, { error: 'Student registration numbers cannot be changed after creation.' });
          db[collection][index] = next; if (collection === 'students') { const linked = db.candidates.find(x => x.studentId === id || x.regNo === current.regNo); if (linked) { const department = db.departments.find(x => x.id === next.departmentId); const course = db.courses.find(x => x.id === next.courseId); Object.assign(linked, { name: next.name, department: department?.name || '', courseOfStudy: course?.name || '', level: next.level, session: next.session, academicYear: next.session }); } } audit('college_record_updated', { collection, id }); saveDb();
          const safe = collection === 'students' ? (({pinSalt,pinHash,...rest})=>rest)(next) : next;
          return json(res, 200, safe);
        }
        if (req.method === 'DELETE' && id) {
          const index = db[collection].findIndex(x => x.id === id);
          if (index < 0) return json(res, 404, { error: 'College record not found.' });
          if (collection === 'students' && (db.results.some(x => x.regNo === db[collection][index].regNo) || [...attempts.values()].some(x => x.regNo === db[collection][index].regNo))) return json(res, 409, { error: 'Student has CBT history and cannot be deleted.' });
          if (collection === 'departments' && db.courses.some(x => x.departmentId === id)) return json(res, 409, { error: 'This department still has courses. Reassign or remove its courses first.' });
          if (collection === 'courses' && (db.subjects.some(x => x.courseId === id) || db.students.some(x => x.courseId === id))) return json(res, 409, { error: 'This course is still assigned to subjects or students. Reassign those records first.' });
          const removed = db[collection][index];
          if (collection === 'documentRecords' && removed.file?.storedName && /^[0-9a-f-]{36}$/i.test(removed.file.storedName)) {
            try { fs.unlinkSync(path.join(DATA_DIR, 'documents', removed.file.storedName)); } catch {}
          }
          db[collection].splice(index, 1);
          if (collection === 'students') db.candidates = db.candidates.filter(x => x.studentId !== id && x.regNo !== removed.regNo);
          audit('college_record_deleted', { collection, id }); saveDb();
          return json(res, 200, { ok: true, id });
        }
        return json(res, 405, { error: 'Unsupported college record operation.' });
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/data') return json(res, 200, { school: SCHOOL, candidates: db.candidates.map(safeCandidate), exams: db.exams.map(safeExam), results: db.results, gradeBands: db.gradeBands, alerts: db.alerts, attempts: [...attempts.values()].map(a => ({ id: a.id, regNo: a.regNo, examId: a.examId, status: a.status || (a.submitted ? 'submitted' : 'active'), startedAt: a.startedAt, endsAt: a.endsAt, lastSeenAt: a.lastSeenAt || null, activity: (a.activity || []).slice(-30) })), audit: db.audit.slice(0, 200) });
      if (req.method === 'PUT' && url.pathname === '/api/admin/settings/grades') {
        const body = await readBody(req);
        if (!Array.isArray(body.gradeBands) || body.gradeBands.length > 6) return json(res, 400, { error: 'Grade scale must contain no more than six grade bands.' });
        const seenGrades = new Set(); const seenMinimums = new Set(); const gradeBands = [];
        for (const item of body.gradeBands) {
          const grade = String(item?.grade || '').trim().toUpperCase(); const minimum = Number(item?.minimum);
          if (!['A', 'B', 'C', 'D', 'E', 'F'].includes(grade) || seenGrades.has(grade) || !Number.isFinite(minimum) || minimum < 0 || minimum > 100 || seenMinimums.has(minimum)) return json(res, 400, { error: 'Each grade must be unique and have a unique minimum percentage from 0 to 100.' });
          seenGrades.add(grade); seenMinimums.add(minimum); gradeBands.push({ grade, minimum });
        }
        db.gradeBands = gradeBands.sort((a, b) => a.grade.localeCompare(b.grade));
        audit('grade_scale_updated', { grades: db.gradeBands.map(x => x.grade) }); saveDb();
        return json(res, 200, { gradeBands: db.gradeBands });
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/monitor') {
        const now = Date.now();
        return json(res, 200, {
          students: [...attempts.values()].filter(a => !a.submitted).map(a => ({
            attemptId: a.id, regNo: a.regNo, examId: a.examId, status: a.status || 'active',
            startedAt: a.startedAt, endsAt: a.endsAt, lastSeenAt: a.lastSeenAt || null,
            online: Boolean(a.lastSeenAt && now - Date.parse(a.lastSeenAt) < 20000),
            activity: (a.activity || []).slice(-50),
            alerts: db.alerts.filter(x => x.attemptId === a.id && !x.dismissedAt)
          })),
          alerts: db.alerts.filter(x => !x.dismissedAt)
        });
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/admin/attempts/') && url.pathname.endsWith('/control')) {
        const id = url.pathname.split('/')[4]; const attempt = attempts.get(id);
        if (!attempt || attempt.submitted) return json(res, 404, { error: 'Active student attempt not found.' });
        const body = await readBody(req); const action = String(body.action || '');
        if (!['pause', 'resume', 'suspend'].includes(action)) return json(res, 400, { error: 'Control action must be pause, resume, or suspend.' });
        const now = Date.now();
        if (action === 'pause') {
          if (attempt.status !== 'paused') { attempt.status = 'paused'; attempt.pausedAt = now; const timer = attemptTimers.get(id); if (timer) clearTimeout(timer); attemptTimers.delete(id); }
        } else if (action === 'resume') {
          if (attempt.status === 'paused' || attempt.status === 'suspended') {
            const stoppedAt = attempt.status === 'paused'
              ? Number(attempt.pausedAt) || now
              : Date.parse(attempt.suspendedAt || '') || now;
            attempt.endsAt += Math.max(0, now - stoppedAt);
            delete attempt.pausedAt;
            delete attempt.suspendedAt;
            attempt.status = 'active';
            scheduleAttempt(attempt);
          }
        } else {
          attempt.status = 'suspended'; attempt.suspendedAt = new Date(now).toISOString(); const timer = attemptTimers.get(id); if (timer) clearTimeout(timer); attemptTimers.delete(id);
        }
        attempt.activity = [...(attempt.activity || []), { type: 'admin_' + action, at: new Date().toISOString() }].slice(-200);
        persistAttempts(); audit('candidate_attempt_' + action, { regNo: attempt.regNo, examId: attempt.examId, attemptId: id }); saveDb();
        return json(res, 200, { ok: true, status: attempt.status, endsAt: new Date(attempt.endsAt).toISOString() });
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/admin/alerts/') && url.pathname.endsWith('/dismiss')) {
        const id = url.pathname.split('/')[4]; const alert = db.alerts.find(x => x.id === id);
        if (!alert) return json(res, 404, { error: 'Malpractice alert not found.' });
        if (!alert.dismissedAt) { alert.dismissedAt = new Date().toISOString(); alert.dismissedBy = ADMIN_EMAIL; audit('malpractice_alert_dismissed', { alertId: id, regNo: alert.regNo }); saveDb(); }
        return json(res, 200, { ok: true, alert });
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/backup') {
        if (origin !== 'null' || process.env.RICHEST_ALLOW_FILE_ORIGIN !== '1') return json(res, 403, { error: 'Encrypted backup is available only inside the RICHEST Windows application.' });
        if (DB_ENCRYPTION_KEY.length !== 32) return json(res, 503, { error: 'Encrypted local backup is unavailable because the database encryption key is not configured.' });
        const backupRequest = await readBody(req);
        const backupPassword = String(backupRequest.backupPassword || '');
        if (backupPassword.length < 12) return json(res, 400, { error: 'Choose a backup password with at least 12 characters. You will need this password on the other computer.' });
        persistAttempts();
        const documentFiles = [];
        for (const record of db.documentRecords || []) {
          if (!record.file?.storedName) continue;
          const storedName = String(record.file.storedName);
          if (!/^[0-9a-f-]{36}$/i.test(storedName)) throw new Error('A stored document has an invalid local file reference.');
          const filePath = path.join(DATA_DIR, 'documents', storedName);
          if (!fs.existsSync(filePath)) throw new Error('A registered document file is missing. Resolve it before creating a full backup.');
          const bytes = fs.readFileSync(filePath);
          if (bytes.length > MAX_DOCUMENT_BYTES) throw new Error('A registered document exceeds the supported backup file size.');
          documentFiles.push({ recordId: record.id, fileName: record.file.fileName, mimeType: record.file.mimeType, size: bytes.length, dataBase64: bytes.toString('base64') });
        }
        const clear = JSON.stringify({ format: 'RICHEST_LOCAL_SERVER_BACKUP', version: 1, school: SCHOOL, exportedAt: new Date().toISOString(), database: db, documentFiles });
        const salt = crypto.randomBytes(16);
        const backupKey = crypto.pbkdf2Sync(backupPassword, salt, 310000, 32, 'sha256');
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', backupKey, iv);
        const ciphertext = Buffer.concat([cipher.update(clear, 'utf8'), cipher.final()]);
        const backup = {
          format: 'RICHEST_CBT_ENCRYPTED_BACKUP', version: 1, school: SCHOOL,
          algorithm: 'PBKDF2-SHA256+A256GCM', kdfIterations: 310000,
          exportedAt: new Date().toISOString(), salt: salt.toString('base64'),
          iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'),
          ciphertext: ciphertext.toString('base64')
        };
        audit('encrypted_offline_backup_created', { exportedAt: backup.exportedAt });
        saveDb();
        res.setHeader('content-disposition', 'attachment; filename="RICHEST-Encrypted-Offline-Backup.json"');
        return json(res, 200, backup);
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/restore') {
        if (origin !== 'null' || process.env.RICHEST_ALLOW_FILE_ORIGIN !== '1') return json(res, 403, { error: 'Encrypted restore is available only inside the RICHEST Windows application.' });
        if (DB_ENCRYPTION_KEY.length !== 32) return json(res, 503, { error: 'Encrypted local restore is unavailable because the database encryption key is not configured.' });
        const backup = await readBody(req);
        const backupPassword = String(backup.backupPassword || '');
        if (backup.format !== 'RICHEST_CBT_ENCRYPTED_BACKUP' || backup.version !== 1 || backup.school !== SCHOOL || backup.algorithm !== 'PBKDF2-SHA256+A256GCM' || backup.kdfIterations !== 310000) return json(res, 400, { error: 'This is not a supported encrypted RICHEST backup.' });
        if (backupPassword.length < 12) return json(res, 400, { error: 'Enter the backup password used when this file was created.' });
        let restored;
        try {
          const salt = Buffer.from(String(backup.salt || ''), 'base64');
          const iv = Buffer.from(String(backup.iv || ''), 'base64');
          const tag = Buffer.from(String(backup.tag || ''), 'base64');
          const ciphertext = Buffer.from(String(backup.ciphertext || ''), 'base64');
          if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16 || ciphertext.length < 2) throw new Error('Invalid encrypted backup fields.');
          const backupKey = crypto.pbkdf2Sync(backupPassword, salt, 310000, 32, 'sha256');
          const decipher = crypto.createDecipheriv('aes-256-gcm', backupKey, iv);
          decipher.setAuthTag(tag);
          restored = JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'));
        } catch {
          return json(res, 400, { error: 'Backup authentication failed. The file is damaged or belongs to another RICHEST installation key. Existing records were not changed.' });
        }
        const incoming = restored?.database;
        const incomingFiles = Array.isArray(restored?.documentFiles) ? restored.documentFiles : [];
        if (restored?.format !== 'RICHEST_LOCAL_SERVER_BACKUP' || restored?.version !== 1 || restored?.school !== SCHOOL || !incoming || incoming.school !== SCHOOL || !Array.isArray(incoming.candidates) || !Array.isArray(incoming.exams) || !Array.isArray(incoming.results) || !Array.isArray(incoming.audit) || !Array.isArray(incoming.attempts)) {
          return json(res, 400, { error: 'The decrypted backup has an invalid RICHEST database structure. Existing records were not changed.' });
        }
        const documentIds = new Set((incoming.documentRecords || []).map(x => x.id));
        for (const asset of incomingFiles) {
          if (!asset || !documentIds.has(asset.recordId) || !DOCUMENT_MIMES.has(String(asset.mimeType || '')) || typeof asset.dataBase64 !== 'string') return json(res, 400, { error: 'The encrypted backup contains an invalid document attachment. Existing records were not changed.' });
          const bytes = Buffer.from(asset.dataBase64, 'base64');
          const signatureOk = (asset.mimeType === 'application/pdf' && bytes.subarray(0,5).toString() === '%PDF-') ||
            (asset.mimeType === 'image/png' && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ||
            (asset.mimeType === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
            (asset.mimeType === 'image/webp' && bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP');
          if (!bytes.length || bytes.length > MAX_DOCUMENT_BYTES || !signatureOk) return json(res, 400, { error: 'A backed-up document attachment is invalid, has a mismatched file type, or exceeds 8 MB. Existing records were not changed.' });
        }
        const previous = db;
        const previousAttempts = new Map(attempts);
        for (const timer of attemptTimers.values()) clearTimeout(timer);
        attemptTimers.clear();
        attempts.clear();
        db = {
          ...incoming,
          school: SCHOOL,
          alerts: Array.isArray(incoming.alerts) ? incoming.alerts : [],
          gradeBands: Array.isArray(incoming.gradeBands) ? incoming.gradeBands : []
        };
        for (const collection of ['faculties','departments','courses','subjects','academicSessions','admissionsApplications','students','staff','financeRecords','attendanceRecords','timetableRecords','documentRecords','cmsPosts','academicResults']) {
          if (!Array.isArray(db[collection])) db[collection] = [];
        }
        for (const savedAttempt of db.attempts) if (savedAttempt && typeof savedAttempt.id === 'string') attempts.set(savedAttempt.id, savedAttempt);
        try {
          const documentsDir = path.join(DATA_DIR, 'documents');
          const stagedDocumentsDir = path.join(DATA_DIR, 'documents.restore-' + crypto.randomUUID());
          fs.mkdirSync(stagedDocumentsDir, { recursive: true, mode: 0o700 });
          for (const record of db.documentRecords) if (record.file) delete record.file;
          for (const asset of incomingFiles) {
            const bytes = Buffer.from(asset.dataBase64, 'base64');
            const storedName = crypto.randomUUID();
            fs.writeFileSync(path.join(stagedDocumentsDir, storedName), bytes, { mode: 0o600, flag: 'wx' });
            const record = db.documentRecords.find(x => x.id === asset.recordId);
            record.file = { fileName: path.basename(String(asset.fileName || 'document')).slice(0,180), mimeType: asset.mimeType, size: bytes.length, storedName, uploadedAt: new Date().toISOString() };
          }
          const oldDocumentsDir = documentsDir + '.previous-' + crypto.randomUUID();
          let movedOldDocuments = false;
          if (fs.existsSync(documentsDir)) { fs.renameSync(documentsDir, oldDocumentsDir); movedOldDocuments = true; }
          try {
            fs.renameSync(stagedDocumentsDir, documentsDir);
            audit('encrypted_offline_backup_restored', { restoredAt: new Date().toISOString(), candidates: db.candidates.length, exams: db.exams.length, documentFiles: incomingFiles.length });
            saveDb();
            if (movedOldDocuments) fs.rmSync(oldDocumentsDir, { recursive: true, force: true });
          } catch (restoreError) {
            try { fs.rmSync(documentsDir, { recursive: true, force: true }); } catch {}
            if (movedOldDocuments && fs.existsSync(oldDocumentsDir)) fs.renameSync(oldDocumentsDir, documentsDir);
            try { fs.rmSync(stagedDocumentsDir, { recursive: true, force: true }); } catch {}
            throw restoreError;
          }
          for (const attempt of attempts.values()) scheduleAttempt(attempt);
        } catch (error) {
          db = previous;
          attempts.clear();
          for (const [id, attempt] of previousAttempts) attempts.set(id, attempt);
          for (const attempt of attempts.values()) scheduleAttempt(attempt);
          throw error;
        }
        return json(res, 200, { ok: true, candidates: db.candidates.length, exams: db.exams.length, results: db.results.length, attempts: db.attempts.length });
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/candidates') {
        const body = await readBody(req); const regNo = String(body.regNo || '').trim().toUpperCase();
        if (!regNo || !String(body.name || '').trim()) return json(res, 400, { error: 'Registration number and candidate name are required.' });
        if (db.candidates.some(c => c.regNo === regNo)) return json(res, 409, { error: 'Registration number already exists.' });
        const candidate = { regNo, name: String(body.name).trim().slice(0, 160), department: String(body.department || body.courseOfStudy || '').slice(0, 120), courseOfStudy: String(body.courseOfStudy || body.department || '').slice(0, 120), level: String(body.level || '').slice(0, 40), session: String(body.session || '').slice(0, 40), academicYear: String(body.academicYear || '').slice(0, 40), photo: typeof body.photo === 'string' && body.photo.length <= 500000 ? body.photo : '', ...createCandidatePinRecord('0000') };
        db.candidates.push(candidate); audit('candidate_created', { regNo }); saveDb(); return json(res, 201, candidate);
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/results') {
        const body = await readBody(req);
        const regNo = String(body.regNo || '').trim().toUpperCase();
        const examId = String(body.examId || '');
        const score = Number(body.score);
        const total = Number(body.total);
        if (!db.candidates.some(c => c.regNo === regNo)) return json(res, 404, { error: 'Candidate registration number not found.' });
        if (!db.exams.some(e => e.id === examId)) return json(res, 404, { error: 'Examination record not found.' });
        if (!Number.isFinite(score) || !Number.isFinite(total) || total <= 0 || score < 0 || score > total) return json(res, 400, { error: 'Score must be between zero and the total marks.' });
        const source = body.source === 'offline_import' ? 'offline_import' : 'manual';
        const importedDate = source === 'offline_import' && typeof body.date === 'string' && !Number.isNaN(Date.parse(body.date)) ? body.date : new Date().toISOString();
        const result = { id: String(body.id || crypto.randomUUID()), regNo, examId, score, total, percentage: Math.round(score / total * 10000) / 100, date: importedDate, source };
        const index = db.results.findIndex(x => x.id === result.id);
        if (index >= 0) {
          const existing = db.results[index];
          const sameRecord = existing.regNo === result.regNo
            && existing.examId === result.examId
            && Number(existing.score) === result.score
            && Number(existing.total) === result.total
            && String(existing.date) === result.date;
          if (!sameRecord) return json(res, 409, { error: 'Result ID already exists with different data. The conflicting result was not applied.' });
          return json(res, 200, { ...existing, alreadyImported: source === 'offline_import' });
        }
        db.results.unshift(result);
        audit(source === 'offline_import' ? 'offline_result_imported' : 'manual_result_saved', { regNo, examId, resultId: result.id });
        saveDb();
        return json(res, 201, result);
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/exams') {
        const body = await readBody(req);
        const questions = Array.isArray(body.questions) ? body.questions.map(cleanQuestion) : [];
        if (!body.title || !body.course || !Number.isInteger(Number(body.duration)) || Number(body.duration) < 1 || questions.some(q => !q)) return json(res, 400, { error: 'Exam details or MCQ questions are invalid.' });
        const allowedGuards=['tab_hidden','window_blur','fullscreen_exit','copy_attempt','paste_attempt','context_menu','developer_tools_shortcut'];
        const exam = { id: String(body.id || crypto.randomUUID()), title: String(body.title).slice(0, 200), course: String(body.course).slice(0, 120), kind: ['Examination', 'Test', 'Classwork', 'Assignment'].includes(body.kind) ? body.kind : 'Examination', duration: Number(body.duration), passMark: Math.min(100, Math.max(0, Number(body.passMark || 0))), questions, assigned: Array.isArray(body.assigned) ? [...new Set(body.assigned.map(x => String(x).toUpperCase()))] : [],malpracticeGuards:Array.isArray(body.malpracticeGuards)?[...new Set(body.malpracticeGuards.filter(x=>allowedGuards.includes(x)))]:allowedGuards,malpracticeNotifications:body.malpracticeNotifications!==false,autoSubmission:body.autoSubmission!==false,autoLogout:body.autoLogout!==false,status: body.status === 'Published' && questions.length && body.assigned?.length ? 'Published' : 'Draft' };
        const index = db.exams.findIndex(x => x.id === exam.id); if (index >= 0) db.exams[index] = exam; else db.exams.push(exam);
        audit('exam_saved', { examId: exam.id, status: exam.status }); saveDb(); return json(res, 201, safeExam(exam));
      }
      if (req.method === 'DELETE' && url.pathname.startsWith('/api/admin/candidates/')) {
        const regNo = decodeURIComponent(url.pathname.slice('/api/admin/candidates/'.length)).trim().toUpperCase();
        if (!regNo) return json(res, 400, { error: 'Registration number is required.' });
        if (db.results.some(r => r.regNo === regNo) || [...attempts.values()].some(a => a.regNo === regNo)) {
          return json(res, 409, { error: 'Candidate has examination history. Archive or retain this record; it cannot be deleted.' });
        }
        const index = db.candidates.findIndex(c => c.regNo === regNo);
        if (index < 0) return json(res, 404, { error: 'Candidate not found.' });
        db.candidates.splice(index, 1);
        for (const exam of db.exams) exam.assigned = (exam.assigned || []).filter(x => x !== regNo);
        audit('candidate_deleted', { regNo }); saveDb();
        return json(res, 200, { ok: true, regNo });
      }
      if (req.method === 'DELETE' && url.pathname.startsWith('/api/admin/exams/')) {
        const examId = decodeURIComponent(url.pathname.slice('/api/admin/exams/'.length));
        if (!examId) return json(res, 400, { error: 'Examination ID is required.' });
        if (db.results.some(r => r.examId === examId) || [...attempts.values()].some(a => a.examId === examId)) {
          return json(res, 409, { error: 'This assessment has results or CBT attempts. Close it instead of deleting its academic history.' });
        }
        const index = db.exams.findIndex(e => e.id === examId);
        if (index < 0) return json(res, 404, { error: 'Examination not found.' });
        db.exams.splice(index, 1);
        audit('exam_deleted', { examId }); saveDb();
        return json(res, 200, { ok: true, examId });
      }
      return json(res, 404, { error: 'Admin endpoint not found.' });
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/candidate/attempt/') && url.pathname.endsWith('/heartbeat')) {
      const id = url.pathname.split('/')[4]; const attempt = attempts.get(id);
      if (!attempt || attempt.submitted) return json(res, 404, { error: 'Active attempt not found.' });
      const body = await readBody(req);
      if (String(body.registrationNumber || '').trim().toUpperCase() !== attempt.regNo) return json(res, 403, { error: 'Registration number does not match this attempt.' });
      attempt.lastSeenAt = new Date().toISOString();
      const activityType = String(body.activity || 'heartbeat').slice(0, 60);
      const examConfig=attempt.examSnapshot||db.exams.find(e=>e.id===attempt.examId);
      const configuredGuards=Array.isArray(examConfig?.malpracticeGuards)?examConfig.malpracticeGuards:null;
      if (activityType !== 'heartbeat' && (!configuredGuards || configuredGuards.includes(activityType))) {
        attempt.activity = [...(attempt.activity || []), { type: activityType, at: attempt.lastSeenAt }].slice(-200);
        if (['tab_hidden', 'window_blur', 'fullscreen_exit', 'copy_attempt', 'paste_attempt', 'context_menu', 'print_attempt', 'view_source_attempt', 'developer_tools_shortcut'].includes(activityType)) {
          const recent = db.alerts.find(x => x.attemptId === id && x.type === activityType && Date.now() - Date.parse(x.createdAt) < 30000);
          if (!recent) db.alerts.unshift({ id: crypto.randomUUID(), attemptId: id, regNo: attempt.regNo, examId: attempt.examId, type: activityType, detail: 'Anti-cheat signal detected by the CBT browser. This is an indicator for supervisor review, not automatic proof of misconduct.', createdAt: attempt.lastSeenAt, dismissedAt: null });
          db.alerts = db.alerts.slice(0, 1000);
          audit('malpractice_alert_created', { regNo: attempt.regNo, type: activityType });
        }
      }
      persistAttempts(); saveDb();
      return json(res, 200, { ok: true, status: attempt.status || 'active', activeAlerts: db.alerts.filter(x => x.attemptId === id && !x.dismissedAt), endsAt: new Date(attempt.endsAt).toISOString() });
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/candidate/attempt/') && url.pathname.endsWith('/alert')) {
      const id = url.pathname.split('/')[4]; const attempt = attempts.get(id);
      if (!attempt || attempt.submitted) return json(res, 404, { error: 'Active attempt not found.' });
      const body = await readBody(req);
      if (String(body.registrationNumber || '').trim().toUpperCase() !== attempt.regNo) return json(res, 403, { error: 'Registration number does not match this attempt.' });
      const type = String(body.type || 'suspicious_activity').slice(0, 80);
      const recent = db.alerts.find(x => x.attemptId === id && x.type === type && Date.now() - Date.parse(x.createdAt) < 30000);
      if (recent) return json(res, 200, { alert: recent, duplicate: true });
      const alert = { id: crypto.randomUUID(), attemptId: id, regNo: attempt.regNo, examId: attempt.examId, type, detail: String(body.detail || '').slice(0, 300), createdAt: new Date().toISOString(), dismissedAt: null };
      db.alerts.unshift(alert); db.alerts = db.alerts.slice(0, 1000);
      attempt.activity = [...(attempt.activity || []), { type: 'alert_' + type, at: alert.createdAt }].slice(-200);
      persistAttempts(); audit('malpractice_alert_created', { alertId: alert.id, regNo: attempt.regNo, type }); saveDb();
      return json(res, 201, { alert });
    }
    if ((req.method === 'GET' || req.method === 'POST') && url.pathname === '/api/candidate/lookup') {
      const lookupBody = req.method === 'POST' ? await readBody(req) : {};
      const regNo = String(lookupBody.registrationNumber || url.searchParams.get('registrationNumber') || '').trim().toUpperCase();
      const password = String(lookupBody.password || url.searchParams.get('password') || '');
      if (!regNo || (req.method === 'POST' ? !candidatePinMatches(db.candidates.find(c => c.regNo === regNo), password) : password !== regNo)) return json(res, 401, { error: req.method === 'POST' ? 'Invalid registration number or 4-digit student PIN.' : 'Candidate recovery identity is invalid.' });
      const candidate = db.candidates.find(c => c.regNo === regNo && (
        req.method === 'POST' ||
        (String(c.session || '').trim().toLowerCase() === String(url.searchParams.get('session') || '').trim().toLowerCase() &&
        String(c.academicYear || '').trim().toLowerCase() === String(url.searchParams.get('academicYear') || '').trim().toLowerCase() &&
        String(c.level || '').trim().toLowerCase() === String(url.searchParams.get('level') || '').trim().toLowerCase() &&
        String(c.courseOfStudy || c.department || '').trim().toLowerCase() === String(url.searchParams.get('courseOfStudy') || '').trim().toLowerCase())
      ));
      if (!candidate) return json(res, 404, { error: 'Candidate details did not match the official registration record.' });
      const exams = db.exams.filter(e => e.status === 'Published' && e.assigned.includes(regNo)).map(sendCandidateExam);
      return json(res, 200, { candidate: safeCandidate(candidate), exams });
    }
    if (req.method === 'POST' && url.pathname === '/api/candidate/pin/change') {
      const body = await readBody(req);
      const regNo = String(body.registrationNumber || '').trim().toUpperCase();
      const candidate = db.candidates.find(c => c.regNo === regNo);
      const currentPin = String(body.currentPin || '');
      const newPin = String(body.newPin || '');
      if (!candidate || !candidatePinMatches(candidate, currentPin)) return json(res, 401, { error: 'Registration number or current student PIN is incorrect.' });
      if (!/^\d{4}$/.test(newPin) || newPin === currentPin) return json(res, 400, { error: 'Choose a new 4-digit PIN that is different from the current PIN.' });
      const salt = crypto.randomBytes(16);
      candidate.pinSalt = salt.toString('hex');
      candidate.pinHash = crypto.scryptSync(newPin, salt, 64).toString('hex');
      candidate.pinResetRequired = false;
      audit('offline_student_pin_changed', { regNo }); saveDb();
      const exams = db.exams.filter(e => e.status === 'Published' && e.assigned.includes(regNo)).map(sendCandidateExam);
      return json(res, 200, { candidate: safeCandidate(candidate), exams });
    }
    if (req.method === 'GET' && url.pathname === '/api/candidate/exams') {
      const regNo = String(url.searchParams.get('registrationNumber') || '').trim().toUpperCase();
      if (!db.candidates.some(c => c.regNo === regNo)) return json(res, 404, { error: 'Candidate registration number not found.' });
      return json(res, 200, db.exams.filter(e => e.status === 'Published' && e.assigned.includes(regNo)).map(sendCandidateExam));
    }
    if (req.method === 'POST' && url.pathname === '/api/candidate/attempt/start') {
      const body = await readBody(req); const regNo = String(body.registrationNumber || '').trim().toUpperCase();
      if (!regNo) return json(res, 401, { error: 'Enter your registration number and 4-digit student PIN.' });
      const candidatePinValid = candidatePinMatches(db.candidates.find(c => c.regNo === regNo), String(body.password || ''));
      if (!candidatePinValid) return json(res, 401, { error: 'Invalid registration number or 4-digit student PIN.' });
      const identityMatches = db.candidates.some(c => c.regNo === regNo &&
        String(c.session || '').trim().toLowerCase() === String(body.session || '').trim().toLowerCase() &&
        String(c.academicYear || '').trim().toLowerCase() === String(body.academicYear || '').trim().toLowerCase() &&
        String(c.level || '').trim().toLowerCase() === String(body.level || '').trim().toLowerCase() &&
        String(c.courseOfStudy || c.department || '').trim().toLowerCase() === String(body.courseOfStudy || '').trim().toLowerCase());
      if (!identityMatches) return json(res, 404, { error: 'Candidate details did not match the official registration record.' });
      const exam = db.exams.find(e => e.id === body.examId && e.status === 'Published' && e.assigned.includes(regNo));
      if (!exam || !exam.questions.length) return json(res, 403, { error: 'This examination is not assigned or available.' });
      const existingAttempt = [...attempts.values()].find(a => a.regNo === regNo && a.examId === exam.id && !a.submitted && Date.now() < a.endsAt);
      if (existingAttempt) return json(res, 409, { error: 'An active attempt already exists for this candidate and examination. Recover the existing attempt instead of starting another.' });
      const id = crypto.randomUUID(); const startedAt = Date.now(); const endsAt = startedAt + exam.duration * 60000;
      const attempt = { id, regNo, examId: exam.id, examSnapshot: JSON.parse(JSON.stringify(exam)), startedAt, endsAt, submitted: false, status: 'active', lastSeenAt: new Date().toISOString(), activity: [{ type: 'exam_started', at: new Date().toISOString() }], answers: [] };
      attempts.set(id, attempt);
      audit('candidate_attempt_started', { regNo, examId: exam.id }); persistAttempts(); saveDb();
      scheduleAttempt(attempt);
      return json(res, 201, { attemptId: id, endsAt: new Date(endsAt).toISOString(), exam: { ...sendCandidateExam(exam), questions: exam.questions.map(({ text, options }) => ({ text, options })) } });
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/candidate/attempt/') && url.pathname.endsWith('/answer')) {
      const id = url.pathname.split('/')[4]; const attempt = attempts.get(id);
      if (!attempt) return json(res, 404, { error: 'Attempt not found.' });
      const body = await readBody(req);
      if (String(body.registrationNumber || '').trim().toUpperCase() !== attempt.regNo) return json(res, 403, { error: 'Registration number does not match this attempt.' });
      if (attempt.submitted) return json(res, 200, { result: attempt.result });
      if (attempt.status === 'paused') return json(res, 423, { error: 'Your examination is paused by the supervisor.' });
      if (attempt.status === 'suspended') return json(res, 423, { error: 'Your examination access has been suspended. Contact the supervisor.' });
      if (Date.now() >= attempt.endsAt) return json(res, 409, { error: 'Examination time has expired.' });
      const index = Number(body.questionIndex); const option = Number(body.optionIndex);
      const exam = attempt.examSnapshot || db.exams.find(e => e.id === attempt.examId);
      if (!exam || !Number.isInteger(index) || index < 0 || index >= exam.questions.length || !Number.isInteger(option) || option < 0 || option >= exam.questions[index].options.length) return json(res, 400, { error: 'Invalid answer selection.' });
      attempt.answers[index] = option;
      persistAttempts(); saveDb();
      return json(res, 200, { saved: true });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/candidate/attempt/')) {
      const id = url.pathname.split('/')[4]; const attempt = attempts.get(id);
      if (!attempt) return json(res, 404, { error: 'Attempt not found.' });
      const exam = attempt.examSnapshot || db.exams.find(e => e.id === attempt.examId);
      return json(res, 200, {
        submitted: attempt.submitted,
        status: attempt.status || (attempt.submitted ? 'submitted' : 'active'),
        activeAlerts: db.alerts.filter(x => x.attemptId === id && !x.dismissedAt),
        result: attempt.result || null,
        endsAt: new Date(attempt.endsAt).toISOString(),
        exam: !attempt.submitted && exam ? { ...sendCandidateExam(exam), questions: exam.questions.map(({ text, options }) => ({ text, options })) } : null,
        answers: attempt.submitted ? [] : (attempt.answers || [])
      });
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/candidate/attempt/') && url.pathname.endsWith('/submit')) {
      const id = url.pathname.split('/')[4]; const attempt = attempts.get(id);
      if (!attempt) return json(res, 404, { error: 'Attempt not found.' });
      const body = await readBody(req);
      if (String(body.registrationNumber || '').trim().toUpperCase() !== attempt.regNo) return json(res, 403, { error: 'Registration number does not match this attempt.' });
      if (attempt.submitted) return json(res, 200, { result: attempt.result, alreadySubmitted: true });
      if (attempt.status === 'paused') return json(res, 423, { error: 'Your examination is paused by the supervisor.' });
      if (attempt.status === 'suspended') return json(res, 423, { error: 'Your examination access has been suspended.' });
      const exam = db.exams.find(e => e.id === attempt.examId);
      if (!exam) return json(res, 404, { error: 'Exam record not found.' });
      const result = completeAttempt(attempt, [], false);
      if (!result) return json(res, 409, { error: 'Attempt has already been submitted.' });
      return json(res, 201, { result });
    }
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      const webRoot = path.resolve(__dirname, '../dist');
      const requestedPath = decodeURIComponent(url.pathname);
      let filePath = path.resolve(webRoot, '.' + requestedPath);
      if (filePath !== webRoot && !filePath.startsWith(webRoot + path.sep)) return json(res, 403, { error: 'Invalid file path.' });
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) filePath = path.join(filePath, 'index.html');
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) filePath = path.join(webRoot, 'index.html');
      if (fs.existsSync(filePath)) {
        const ext = path.extname(filePath).toLowerCase();
        const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2' };
        res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': ext === '.html' ? 'no-store' : 'public, max-age=3600' });
        return fs.createReadStream(filePath).pipe(res);
      }
    }
    return json(res, 404, { error: 'Route not found.' });
  } catch (error) {
    return json(res, 400, { error: error.message || 'Request failed.' });
  }
});
server.listen(PORT, HOST, () => {
  console.log('RICHEST CBT local storage listening on ' + HOST + ':' + PORT);
  console.log('Local CBT storage is available only to this computer.');
  if (!ADMIN_HASH) console.warn('WARNING: RICHEST_ADMIN_PASSWORD_HASH is not set; admin login is disabled.');
});
