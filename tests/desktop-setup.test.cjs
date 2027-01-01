'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const repoRoot = path.resolve(__dirname, '..');

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

test('desktop first-run setup creates a persistent admin credential without a LAN setup script', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'richest-desktop-'));
  const dataDir = path.join(root, 'data');
  const configFile = path.join(root, 'admin-config.json');
  const port = await freePort();
  const base = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, [path.join(repoRoot, 'server/index.cjs')], {
    cwd: repoRoot,
    env: {
      ...process.env,
      RICHEST_HOST: '127.0.0.1',
      RICHEST_PORT: String(port),
      RICHEST_DATA_DIR: dataDir,
      RICHEST_ADMIN_CONFIG_FILE: configFile,
      RICHEST_ADMIN_EMAIL: 'wizardmaster979@gmail.com',
      RICHEST_ADMIN_PASSWORD_HASH: '',
      RICHEST_ALLOW_FILE_ORIGIN: '1',
      RICHEST_DB_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
      RICHEST_REQUIRE_ENCRYPTION: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let serviceOutput = '';
  child.stdout.on('data', chunk => { serviceOutput += chunk.toString(); });
  child.stderr.on('data', chunk => { serviceOutput += chunk.toString(); });

  try {
    const deadline = Date.now() + 10000;
    let health;
    while (Date.now() < deadline) {
      try {
        const response = await fetch(base + '/api/health');
        if (response.ok) { health = await response.json(); break; }
      } catch {}
      if (child.exitCode !== null) throw new Error('Desktop service exited before health check (code ' + child.exitCode + ', signal ' + child.signalCode + '). ' + serviceOutput);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(health?.adminConfigured, false);

    const weak = await fetch(base + '/api/admin/setup', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'null' },
      body: JSON.stringify({ email: 'wizardmaster979@gmail.com', password: 'short' })
    });
    assert.equal(weak.status, 400);

    const password = 'RICHEST-Private-Admin-2026!';
    const setup = await fetch(base + '/api/admin/setup', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'null' },
      body: JSON.stringify({ email: 'wizardmaster979@gmail.com', password })
    });
    assert.equal(setup.status, 201);
    assert.equal(fs.existsSync(configFile), true);
    const saved = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    assert.equal(saved.adminEmail, 'wizardmaster979@gmail.com');
    assert.match(saved.passwordHash, /^scrypt:/);

    const duplicate = await fetch(base + '/api/admin/setup', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'null' },
      body: JSON.stringify({ email: 'other@example.edu', password })
    });
    assert.equal(duplicate.status, 409);

    const login = await fetch(base + '/api/admin/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'wizardmaster979@gmail.com', password })
    });
    assert.equal(login.status, 200);
    const localSession = await login.json();
    assert.ok(localSession.token);

    const blockedExport = await fetch(base + '/api/desktop/export-results', {
      headers: { origin: 'null' }
    });
    assert.equal(blockedExport.status, 401);

    const authorisedExport = await fetch(base + '/api/desktop/export-results', {
      headers: { origin: 'null', authorization: 'Bearer ' + localSession.token }
    });
    assert.equal(authorisedExport.status, 200);
    const transfer = await authorisedExport.json();
    assert.equal(transfer.format, 'RICHEST_CBT_RESULT_TRANSFER');
    assert.deepEqual(transfer.results, []);

    const candidate = await fetch(base + '/api/admin/candidates', {
      method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token },
      body: JSON.stringify({ regNo: 'RICHEST/BACKUP/001', name: 'Backup Test Candidate', courseOfStudy: 'CHEW', level: '100L' })
    });
    assert.equal(candidate.status, 201, await candidate.text());
    const department = await fetch(base + '/api/admin/college/departments', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Community Health', code: 'CHEW' }) });
    assert.equal(department.status, 201);
    const departmentRecord = await department.json();
    const course = await fetch(base + '/api/admin/college/courses', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Community Health Extension Worker', code: 'CHEW-ND', departmentId: departmentRecord.id }) });
    assert.equal(course.status, 201);
    const courseRecord = await course.json();
    const subject = await fetch(base + '/api/admin/college/subjects', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Human Anatomy', code: 'CHEW-101', courseId: courseRecord.id, creditUnits: 3 }) });
    assert.equal(subject.status, 201);
    const subjectRecord = await subject.json();
    const student = await fetch(base + '/api/admin/college/students', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Local Registry Student', regNo: 'RICHEST/REG/001', level: '100L', departmentId: departmentRecord.id, courseId: courseRecord.id, session: '2025/2026' }) });
    assert.equal(student.status, 201);
    const linkedCandidate = await fetch(base + '/api/admin/data', { headers: { authorization: 'Bearer ' + localSession.token } }).then(r => r.json());
    assert.ok(linkedCandidate.candidates.some(x => x.regNo === 'RICHEST/REG/001'));
    const duplicateStudent = await fetch(base + '/api/admin/college/students', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Duplicate Student', regNo: 'RICHEST/REG/001' }) });
    assert.equal(duplicateStudent.status, 409);
    const invalidAcademicResult = await fetch(base + '/api/admin/academic-results', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ regNo: 'RICHEST/REG/001', courseId: courseRecord.id, subjectId: subjectRecord.id, ca: 31, exam: 70, level: '100L', semester: 'First', session: '2025/2026' }) });
    assert.equal(invalidAcademicResult.status, 400);
    const academicResultResponse = await fetch(base + '/api/admin/academic-results', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ regNo: 'RICHEST/REG/001', courseId: courseRecord.id, subjectId: subjectRecord.id, ca: 25, exam: 45, level: '100L', semester: 'First', session: '2025/2026' }) });
    assert.equal(academicResultResponse.status, 201);
    const academicResult = await academicResultResponse.json();
    assert.equal(academicResult.total, 70);
    assert.equal(academicResult.grade, 'A');
    assert.equal(academicResult.gradePoint, 5);
    const duplicateAcademicResult = await fetch(base + '/api/admin/academic-results', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ regNo: 'RICHEST/REG/001', courseId: courseRecord.id, subjectId: subjectRecord.id, ca: 20, exam: 40, level: '100L', semester: 'First', session: '2025/2026' }) });
    assert.equal(duplicateAcademicResult.status, 409);
    const submittedAcademicResult = await fetch(base + '/api/admin/academic-results/' + academicResult.id + '/submit', { method: 'POST', headers: { origin: 'null', authorization: 'Bearer ' + localSession.token } });
    assert.equal(submittedAcademicResult.status, 200);
    assert.equal((await submittedAcademicResult.json()).status, 'PENDING_APPROVAL');
    const approvedAcademicResult = await fetch(base + '/api/admin/academic-results/' + academicResult.id + '/approve', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({}) });
    assert.equal(approvedAcademicResult.status, 200);
    assert.equal((await approvedAcademicResult.json()).status, 'APPROVED');
    const academicStatement = await fetch(base + '/api/admin/academic-results?regNo=RICHEST%2FREG%2F001', { headers: { authorization: 'Bearer ' + localSession.token } }).then(r => r.json());
    assert.equal(academicStatement.results.length, 1);
    assert.equal(academicStatement.summary.totalCreditUnits, 3);
    assert.equal(academicStatement.summary.gpa, 5);
    assert.equal(academicStatement.summary.cgpa, 5);
    const secondSemesterResult = await fetch(base + '/api/admin/academic-results', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ regNo: 'RICHEST/REG/001', courseId: courseRecord.id, subjectId: subjectRecord.id, ca: 20, exam: 40, level: '100L', semester: 'Second', session: '2025/2026' }) });
    assert.equal(secondSemesterResult.status, 201);
    const secondResult = await secondSemesterResult.json();
    assert.equal(secondResult.grade, 'B');
    const secondSubmit = await fetch(base + '/api/admin/academic-results/' + secondResult.id + '/submit', { method: 'POST', headers: { origin: 'null', authorization: 'Bearer ' + localSession.token } });
    assert.equal(secondSubmit.status, 200);
    const secondApprove = await fetch(base + '/api/admin/academic-results/' + secondResult.id + '/approve', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({}) });
    assert.equal(secondApprove.status, 200);
    const firstSemesterSummary = await fetch(base + '/api/admin/academic-results?regNo=RICHEST%2FREG%2F001&level=100L&semester=First&session=2025%2F2026', { headers: { authorization: 'Bearer ' + localSession.token } }).then(r => r.json());
    assert.equal(firstSemesterSummary.summary.gpa, 5);
    assert.equal(firstSemesterSummary.summary.cgpa, 4.5);
    assert.equal(firstSemesterSummary.summary.cumulativeApprovedCourses, 2);
    const admissionApplicationResponse = await fetch(base + '/api/admin/college/admissionsApplications', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Offline Applicant', email: 'applicant@example.edu', phone: '08012345678', courseId: courseRecord.id, qualification: 'SSCE', admissionStatus: 'PENDING' }) });
    assert.equal(admissionApplicationResponse.status, 201);
    const admissionApplication = await admissionApplicationResponse.json();
    assert.match(admissionApplication.applicationNo, /^RICHEST-APP-/);
    assert.equal(admissionApplication.admissionStatus, 'PENDING');
    const admissionReview = await fetch(base + '/api/admin/college/admissionsApplications/' + admissionApplication.id, { method: 'PUT', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ admissionStatus: 'UNDER_REVIEW' }) });
    assert.equal(admissionReview.status, 200);
    assert.equal((await admissionReview.json()).admissionStatus, 'UNDER_REVIEW');
    const cmsPostResponse = await fetch(base + '/api/admin/college/cmsPosts', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Offline Examination Notice', cmsType: 'NOTICE', content: 'The examination timetable is available at the registry.', status: 'PUBLISHED' }) });
    assert.equal(cmsPostResponse.status, 201);
    const cmsPost = await cmsPostResponse.json();
    assert.equal(cmsPost.cmsType, 'NOTICE');
    assert.equal(cmsPost.status, 'PUBLISHED');
    const invalidCmsPost = await fetch(base + '/api/admin/college/cmsPosts', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Empty notice', cmsType: 'UNKNOWN', content: '' }) });
    assert.equal(invalidCmsPost.status, 400);
    const invalidAdmission = await fetch(base + '/api/admin/college/admissionsApplications', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Invalid Applicant', email: 'not-an-email', phone: '08000000000', courseId: courseRecord.id }) });
    assert.equal(invalidAdmission.status, 400);
    const issuedDocumentResponse = await fetch(base + '/api/admin/college/documentRecords', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Student Statement', studentRegNo: 'RICHEST/REG/001', documentType: 'Statement of Result', issueStatus: 'ISSUED', reference: 'DOC-001' }) });
    assert.equal(issuedDocumentResponse.status, 201);
    const issuedDocument = await issuedDocumentResponse.json();
    assert.equal(issuedDocument.issueStatus, 'ISSUED');
    const pdfPayload = Buffer.from('%PDF-1.4\\nRICHEST offline document\\n%%EOF').toString('base64');
    const fileUpload = await fetch(base + '/api/admin/college/documentRecords/' + issuedDocument.id + '/file', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ fileName: 'statement.pdf', mimeType: 'application/pdf', dataBase64: pdfPayload }) });
    assert.equal(fileUpload.status, 201);
    const fileRead = await fetch(base + '/api/admin/college/documentRecords/' + issuedDocument.id + '/file', { headers: { origin: 'null', authorization: 'Bearer ' + localSession.token } });
    assert.equal((await fileRead.json()).dataBase64, pdfPayload);
    const invalidDocument = await fetch(base + '/api/admin/college/documentRecords', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Invalid Document', studentRegNo: 'MISSING', documentType: 'Certificate' }) });
    assert.equal(invalidDocument.status, 400);
    const staff = await fetch(base + '/api/admin/college/staff', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Offline Staff Member', staffNo: 'RICHEST-ST-001', email: 'staff1@richest.local', designation: 'Lecturer', accessRole: 'EXAM_OFFICER', departmentId: departmentRecord.id }) });
    assert.equal(staff.status, 201);
    const staffRecord = await staff.json();
    assert.equal(staffRecord.accessRole, 'EXAM_OFFICER');
    const invalidStaffRole = await fetch(base + '/api/admin/college/staff', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Invalid Role Staff', staffNo: 'RICHEST-ST-002', accessRole: 'ROOT' }) });
    assert.equal(invalidStaffRole.status, 400);
    const duplicateStaff = await fetch(base + '/api/admin/college/staff', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Duplicate Staff', staffNo: 'RICHEST-ST-001' }) });
    assert.equal(duplicateStaff.status, 409);
    const provisioned = await fetch(base + '/api/admin/staff-accounts', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ staffId: staffRecord.id, email: 'exam.officer@richest.local', accessRole: 'EXAM_OFFICER', temporaryPassword: 'RICHEST-Temp-Staff-2027!' }) });
    assert.equal(provisioned.status, 201);
    const provisionedAccount = await provisioned.json();
    assert.equal(provisionedAccount.forcePasswordChange, true);
    assert.equal(JSON.stringify(provisionedAccount).includes('passwordHash'), false);
    const badStaffLogin = await fetch(base + '/api/staff/login', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'exam.officer@richest.local', password: 'incorrect-password' }) });
    assert.equal(badStaffLogin.status, 401);
    const staffLogin = await fetch(base + '/api/staff/login', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'exam.officer@richest.local', password: 'RICHEST-Temp-Staff-2027!' }) });
    assert.equal(staffLogin.status, 200);
    const staffSession = await staffLogin.json();
    assert.equal(staffSession.role, 'EXAM_OFFICER');
    assert.equal(staffSession.forcePasswordChange, true);
    const forcedChangeBlock = await fetch(base + '/api/admin/college-data', { headers: { origin: 'null', authorization: 'Bearer ' + staffSession.token } });
    assert.equal(forcedChangeBlock.status, 403);
    const passwordChange = await fetch(base + '/api/staff/change-password', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + staffSession.token }, body: JSON.stringify({ newPassword: 'RICHEST-New-Staff-Password-2027!' }) });
    assert.equal(passwordChange.status, 200);
    const staffData = await fetch(base + '/api/admin/college-data', { headers: { origin: 'null', authorization: 'Bearer ' + staffSession.token } });
    assert.equal(staffData.status, 200);
    const scopedData = await staffData.json();
    assert.equal(scopedData.students.length, 1);
    assert.equal(scopedData.financeRecords.length, 0);
    assert.equal(Object.hasOwn(scopedData, 'staffAccounts'), false);
    const deniedFinance = await fetch(base + '/api/admin/college/financeRecords', { headers: { origin: 'null', authorization: 'Bearer ' + staffSession.token } });
    assert.equal(deniedFinance.status, 403);
    const allowedAcademicResults = await fetch(base + '/api/admin/academic-results?regNo=RICHEST%2FREG%2F001', { headers: { origin: 'null', authorization: 'Bearer ' + staffSession.token } });
    assert.equal(allowedAcademicResults.status, 200);
    const resetPassword = await fetch(base + '/api/admin/staff-accounts/' + provisionedAccount.id + '/reset-password', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ temporaryPassword: 'RICHEST-Reset-Staff-2027!' }) });
    assert.equal(resetPassword.status, 200);
    const revokedSession = await fetch(base + '/api/admin/college-data', { headers: { origin: 'null', authorization: 'Bearer ' + staffSession.token } });
    assert.equal(revokedSession.status, 401);
    const relogin = await fetch(base + '/api/staff/login', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'exam.officer@richest.local', password: 'RICHEST-Reset-Staff-2027!' }) });
    assert.equal(relogin.status, 200);
    const reloginSession = await relogin.json();
    const deactivate = await fetch(base + '/api/admin/staff-accounts/' + provisionedAccount.id + '/deactivate', { method: 'POST', headers: { origin: 'null', authorization: 'Bearer ' + localSession.token } });
    assert.equal(deactivate.status, 200);
    const inactiveLogin = await fetch(base + '/api/staff/login', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'exam.officer@richest.local', password: 'RICHEST-Reset-Staff-2027!' }) });
    assert.equal(inactiveLogin.status, 401);
    const deactivatedSession = await fetch(base + '/api/admin/college-data', { headers: { origin: 'null', authorization: 'Bearer ' + reloginSession.token } });
    assert.equal(deactivatedSession.status, 401);

    const lecturerRecordResponse = await fetch(base + '/api/admin/college/staff', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Allocated Lecturer', staffNo: 'RICHEST-LECT-001', email: 'lecturer@richest.local', designation: 'Lecturer', accessRole: 'LECTURER', departmentId: departmentRecord.id, assignedSubjectIds: [subjectRecord.id] }) });
    assert.equal(lecturerRecordResponse.status, 201);
    const lecturerRecord = await lecturerRecordResponse.json();
    assert.deepEqual(lecturerRecord.assignedSubjectIds, [subjectRecord.id]);
    const invalidLecturerAllocation = await fetch(base + '/api/admin/college/staff', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Invalid Lecturer', staffNo: 'RICHEST-LECT-002', accessRole: 'LECTURER', assignedSubjectIds: ['missing-subject'] }) });
    assert.equal(invalidLecturerAllocation.status, 400);
    const lecturerProvisioned = await fetch(base + '/api/admin/staff-accounts', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ staffId: lecturerRecord.id, email: 'lecturer@richest.local', accessRole: 'LECTURER', temporaryPassword: 'RICHEST-Lecturer-Temp-2027!' }) });
    assert.equal(lecturerProvisioned.status, 201);
    const lecturerLogin = await fetch(base + '/api/staff/login', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'lecturer@richest.local', password: 'RICHEST-Lecturer-Temp-2027!' }) });
    assert.equal(lecturerLogin.status, 200);
    const lecturerSession = await lecturerLogin.json();
    const lecturerPasswordChange = await fetch(base + '/api/staff/change-password', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + lecturerSession.token }, body: JSON.stringify({ newPassword: 'RICHEST-Lecturer-New-2027!' }) });
    assert.equal(lecturerPasswordChange.status, 200);
    const lecturerDataResponse = await fetch(base + '/api/admin/college-data', { headers: { origin: 'null', authorization: 'Bearer ' + lecturerSession.token } });
    assert.equal(lecturerDataResponse.status, 200);
    const lecturerData = await lecturerDataResponse.json();
    assert.equal(lecturerData.staff.length, 1);
    assert.equal(lecturerData.staff[0].id, lecturerRecord.id);
    assert.deepEqual(lecturerData.subjects.map(x => x.id), [subjectRecord.id]);
    assert.deepEqual(lecturerData.courses.map(x => x.id), [courseRecord.id]);
    assert.equal(lecturerData.students.length, 1);
    assert.equal(lecturerData.financeRecords.length, 0);
    assert.equal(lecturerData.academicResults.length, 2);
    const lecturerResults = await fetch(base + '/api/admin/academic-results?regNo=RICHEST%2FREG%2F001', { headers: { origin: 'null', authorization: 'Bearer ' + lecturerSession.token } });
    assert.equal(lecturerResults.status, 200);
    assert.equal((await lecturerResults.json()).results.length, 2);
    const lecturerCannotEnterResults = await fetch(base + '/api/admin/academic-results', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + lecturerSession.token }, body: JSON.stringify({ regNo: 'RICHEST/REG/001', courseId: courseRecord.id, subjectId: subjectRecord.id, ca: 20, exam: 50, level: '100L', semester: 'First', session: '2025/2026' }) });
    assert.equal(lecturerCannotEnterResults.status, 403);
    const lecturerCannotReadCbtAdmin = await fetch(base + '/api/admin/data', { headers: { origin: 'null', authorization: 'Bearer ' + lecturerSession.token } });
    assert.equal(lecturerCannotReadCbtAdmin.status, 403);
    const lecturerLogout = await fetch(base + '/api/staff/logout', { method: 'POST', headers: { origin: 'null', authorization: 'Bearer ' + lecturerSession.token } });
    assert.equal(lecturerLogout.status, 200);

    const invalidPayment = await fetch(base + '/api/admin/college/financeRecords', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'School Fees', amount: -200, paymentStatus: 'APPROVED', studentRegNo: 'RICHEST/REG/001' }) });
    assert.equal(invalidPayment.status, 400);
    const payment = await fetch(base + '/api/admin/college/financeRecords', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'School Fees — 2025/2026', amount: 45000, paymentType: 'School Fees', paymentMethod: 'Bank Transfer', reference: 'TRX-LOCAL-001', paymentStatus: 'SUBMITTED', studentRegNo: 'RICHEST/REG/001' }) });
    assert.equal(payment.status, 201);
    const paymentRecord = await payment.json();
    assert.equal(paymentRecord.amount, 45000);
    assert.equal(paymentRecord.paymentStatus, 'SUBMITTED');
    const receiptPayload = Buffer.from('%PDF-1.4\\nRICHEST payment receipt\\n%%EOF').toString('base64');
    const receiptUpload = await fetch(base + '/api/admin/college/financeRecords/' + paymentRecord.id + '/receipt', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ fileName: 'payment-receipt.pdf', mimeType: 'application/pdf', dataBase64: receiptPayload }) });
    assert.equal(receiptUpload.status, 201);
    const receiptRead = await fetch(base + '/api/admin/college/financeRecords/' + paymentRecord.id + '/receipt', { headers: { origin: 'null', authorization: 'Bearer ' + localSession.token } });
    assert.equal((await receiptRead.json()).dataBase64, receiptPayload);
    const invalidReceipt = await fetch(base + '/api/admin/college/financeRecords/' + paymentRecord.id + '/receipt', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ fileName: 'bad.pdf', mimeType: 'application/pdf', dataBase64: Buffer.from('not a PDF').toString('base64') }) });
    assert.equal(invalidReceipt.status, 400);

    const invalidBankDetails = await fetch(base + '/api/admin/college/bank-details', { method: 'PUT', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ bankName: 'Test Bank', accountName: 'RICHEST', accountNumber: '123' }) });
    assert.equal(invalidBankDetails.status, 400);
    const bankDetailsResponse = await fetch(base + '/api/admin/college/bank-details', { method: 'PUT', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ bankName: 'Example Bank', accountName: 'Hajiya Rakiya Gerawa College', accountNumber: '0123456789', instructions: 'Use student registration number as narration.' }) });
    assert.equal(bankDetailsResponse.status, 200);
    assert.equal((await bankDetailsResponse.json()).accountNumber, '0123456789');
    const invoiceResponse = await fetch(base + '/api/admin/college/financeRecords/' + paymentRecord.id + '/invoice', { method: 'POST', headers: { origin: 'null', authorization: 'Bearer ' + localSession.token } });
    assert.equal(invoiceResponse.status, 201);
    const invoice = await invoiceResponse.json();
    assert.match(invoice.invoiceNo, /^RICHEST-INV-\d{4}-\d{5}$/);
    assert.equal(invoice.studentRegNo, 'RICHEST/REG/001');
    assert.equal(invoice.amount, 45000);
    assert.equal(invoice.paymentStatus, 'SUBMITTED');
    assert.equal(invoice.bankDetails.accountNumber, '0123456789');
    const repeatedInvoice = await fetch(base + '/api/admin/college/financeRecords/' + paymentRecord.id + '/invoice', { method: 'POST', headers: { origin: 'null', authorization: 'Bearer ' + localSession.token } });
    assert.equal((await repeatedInvoice.json()).invoiceNo, invoice.invoiceNo);
    const approvePayment = await fetch(base + '/api/admin/college/financeRecords/' + paymentRecord.id + '/status', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ status: 'APPROVED', note: 'Receipt verified.' }) });
    assert.equal(approvePayment.status, 200);
    const approvedPayment = await approvePayment.json();
    assert.equal(approvedPayment.paymentStatus, 'APPROVED');
    assert.equal(approvedPayment.statusHistory.length, 1);
    const duplicateApproval = await fetch(base + '/api/admin/college/financeRecords/' + paymentRecord.id + '/status', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ status: 'APPROVED' }) });
    assert.equal(duplicateApproval.status, 409);
    const approvedInvoice = await fetch(base + '/api/admin/college/financeRecords/' + paymentRecord.id + '/invoice', { headers: { origin: 'null', authorization: 'Bearer ' + localSession.token } });
    assert.equal((await approvedInvoice.json()).paymentStatus, 'APPROVED');

    const attendance = await fetch(base + '/api/admin/college/attendanceRecords', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'CHEW 100L Attendance', studentRegNo: 'RICHEST/REG/001', attendanceDate: '2026-12-31', attendanceStatus: 'PRESENT', courseId: courseRecord.id, level: '100L' }) });
    assert.equal(attendance.status, 201);
    const invalidAttendance = await fetch(base + '/api/admin/college/attendanceRecords', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Invalid Attendance', studentRegNo: 'UNKNOWN', attendanceDate: '31-12-2026', attendanceStatus: 'PRESENT' }) });
    assert.equal(invalidAttendance.status, 400);
    const timetable = await fetch(base + '/api/admin/college/timetableRecords', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'CHEW Lecture', courseId: courseRecord.id, level: '100L', dayOfWeek: 'Monday', startTime: '09:00', endTime: '10:00', venue: 'Room 1', instructorName: 'Offline Lecturer' }) });
    assert.equal(timetable.status, 201);
    const invalidTimetable = await fetch(base + '/api/admin/college/timetableRecords', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Bad Schedule', courseId: 'missing', dayOfWeek: 'Funday', startTime: '10:00', endTime: '09:00' }) });
    assert.equal(invalidTimetable.status, 400);



    const backupPassword = 'RICHEST-USB-Backup-2026!';
    const backupResponse = await fetch(base + '/api/admin/backup', {
      method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token },
      body: JSON.stringify({ backupPassword })
    });
    assert.equal(backupResponse.status, 200);
    const backup = await backupResponse.json();
    assert.equal(backup.format, 'RICHEST_CBT_ENCRYPTED_BACKUP');
    assert.equal(backup.algorithm, 'PBKDF2-SHA256+A256GCM');
    assert.equal(backup.kdfIterations, 310000);
    assert.ok(backup.ciphertext);
    assert.equal(JSON.stringify(backup).includes('Backup Test Candidate'), false);

    const tampered = { ...backup, ciphertext: backup.ciphertext.slice(0, -4) + 'AAAA' };
    const rejectedRestore = await fetch(base + '/api/admin/restore', {
      method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token },
      body: JSON.stringify({ ...tampered, backupPassword })
    });
    assert.equal(rejectedRestore.status, 400);
    const unchanged = await fetch(base + '/api/admin/data', {
      headers: { authorization: 'Bearer ' + localSession.token }
    });
    assert.equal((await unchanged.json()).candidates.length, 2);

    const restored = await fetch(base + '/api/admin/restore', {
      method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token },
      body: JSON.stringify({ ...backup, backupPassword })
    });
    assert.equal(restored.status, 200);
    assert.equal((await restored.json()).candidates, 2);
    const restoredDocument = await fetch(base + '/api/admin/college/documentRecords/' + issuedDocument.id + '/file', { headers: { origin: 'null', authorization: 'Bearer ' + localSession.token } });
    assert.equal(restoredDocument.status, 200);
    assert.equal((await restoredDocument.json()).dataBase64, pdfPayload);
    const restoredCollege = await fetch(base + '/api/admin/college-data', { headers: { authorization: 'Bearer ' + localSession.token } }).then(r => r.json());
    assert.equal(restoredCollege.departments.length, 1);
    assert.equal(restoredCollege.courses.length, 1);
    assert.equal(restoredCollege.students.length, 1);
    assert.equal(restoredCollege.staff.length, 2);
    const duplicateRestoredAccount = await fetch(base + '/api/admin/staff-accounts', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ staffId: staffRecord.id, email: 'exam.officer@richest.local', accessRole: 'EXAM_OFFICER', temporaryPassword: 'RICHEST-Temp-Staff-2027!' }) });
    assert.equal(duplicateRestoredAccount.status, 409);
    assert.equal(restoredCollege.financeRecords.length, 1);
    assert.equal(restoredCollege.financeRecords[0].amount, 45000);
    assert.equal(restoredCollege.financeRecords[0].invoice.invoiceNo, invoice.invoiceNo);
    assert.equal(restoredCollege.financeRecords[0].paymentStatus, 'APPROVED');
    assert.equal(restoredCollege.financeRecords[0].statusHistory[0].to, 'APPROVED');
    assert.equal(restoredCollege.schoolBankDetails.accountNumber, '0123456789');
    assert.equal(restoredCollege.attendanceRecords.length, 1);
    assert.equal(restoredCollege.timetableRecords.length, 1);
    assert.equal(restoredCollege.academicResults.length, 2);
    assert.equal(restoredCollege.admissionsApplications.length, 1);
    assert.equal(restoredCollege.admissionsApplications[0].admissionStatus, 'UNDER_REVIEW');
    assert.equal(restoredCollege.cmsPosts.length, 1);
    assert.equal(restoredCollege.cmsPosts[0].status, 'PUBLISHED');
    assert.equal(restoredCollege.documentRecords.length, 1);
    assert.equal(restoredCollege.documentRecords[0].issueStatus, 'ISSUED');
    const approvedAdmission = await fetch(base + '/api/admin/college/admissionsApplications', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ name: 'Approved Applicant', email: 'approved@applicant.local', phone: '08012345678', courseId: courseRecord.id, level: '100L', session: '2025/2026', admissionStatus: 'APPROVED' }) });
    assert.equal(approvedAdmission.status, 201);
    const approvedApplication = await approvedAdmission.json();
    const conversion = await fetch(base + '/api/admin/college/admissionsApplications/' + approvedApplication.id + '/convert', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ regNo: 'RICHEST/ADMIT/001' }) });
    assert.equal(conversion.status, 201);
    const converted = await conversion.json();
    assert.equal(converted.student.regNo, 'RICHEST/ADMIT/001');
    assert.equal(converted.candidate.pinResetRequired, true);
    assert.equal(converted.initialPin, '0000');
    const repeatedConversion = await fetch(base + '/api/admin/college/admissionsApplications/' + approvedApplication.id + '/convert', { method: 'POST', headers: { origin: 'null', 'content-type': 'application/json', authorization: 'Bearer ' + localSession.token }, body: JSON.stringify({ regNo: 'RICHEST/ADMIT/002' }) });
    assert.equal(repeatedConversion.status, 409);
    assert.equal(restoredCollege.academicResults[0].status, 'APPROVED');
    const protectedDepartmentDelete = await fetch(base + '/api/admin/college/departments/' + encodeURIComponent(departmentRecord.id), { method: 'DELETE', headers: { authorization: 'Bearer ' + localSession.token } });
    assert.equal(protectedDepartmentDelete.status, 409);
    const protectedCourseDelete = await fetch(base + '/api/admin/college/courses/' + encodeURIComponent(courseRecord.id), { method: 'DELETE', headers: { authorization: 'Bearer ' + localSession.token } });
    assert.equal(protectedCourseDelete.status, 409);
  } finally {
    child.kill('SIGTERM');
    await Promise.race([
      new Promise(resolve => child.once('exit', resolve)),
      new Promise(resolve => setTimeout(resolve, 2000))
    ]);
    if (child.exitCode === null) child.kill('SIGKILL');
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('offline CBT exam packages preserve every supported assessment type', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'richest-offline-package-'));
  const dataDir = path.join(root, 'data');
  const configFile = path.join(root, 'admin-config.json');
  const port = await freePort();
  const base = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, [path.join(repoRoot, 'server/index.cjs')], {
    cwd: repoRoot,
    env: {
      ...process.env,
      RICHEST_HOST: '127.0.0.1',
      RICHEST_PORT: String(port),
      RICHEST_DATA_DIR: dataDir,
      RICHEST_ADMIN_CONFIG_FILE: configFile,
      RICHEST_ADMIN_EMAIL: 'offline-admin@example.edu',
      RICHEST_ADMIN_PASSWORD_HASH: '',
      RICHEST_ALLOW_FILE_ORIGIN: '1'
    },
    stdio: 'ignore'
  });
  try {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      try { if ((await fetch(base + '/api/health')).ok) break; } catch {}
      if (child.exitCode !== null) throw new Error('Offline service exited before package test.');
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const password = 'RICHEST-Offline-Admin-2026!';
    const setup = await fetch(base + '/api/admin/setup', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'null' },
      body: JSON.stringify({ email: 'offline-admin@example.edu', password })
    });
    assert.equal(setup.status, 201);
    const login = await fetch(base + '/api/admin/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'offline-admin@example.edu', password })
    });
    assert.equal(login.status, 200);
    const token = (await login.json()).token;
    const candidate = await fetch(base + '/api/admin/candidates', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ regNo: 'RICHEST/OFF/001', name: 'Offline Candidate', courseOfStudy: 'CHEW', level: '100L' })
    });
    assert.equal(candidate.status, 201);
    const initialLookup = await fetch(base + '/api/candidate/lookup', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/OFF/001', password: '0000' })
    });
    assert.equal(initialLookup.status, 200);
    const initialCandidate = (await initialLookup.json()).candidate;
    assert.equal(initialCandidate.pinResetRequired, true);
    assert.equal(Object.prototype.hasOwnProperty.call(initialCandidate, 'pinHash'), false);
    const pinChange = await fetch(base + '/api/candidate/pin/change', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/OFF/001', currentPin: '0000', newPin: '4826' })
    });
    assert.equal(pinChange.status, 200);
    assert.equal((await pinChange.json()).candidate.pinResetRequired, false);
    const changedPinLogin = await fetch(base + '/api/candidate/lookup', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/OFF/001', password: '4826' })
    });
    assert.equal(changedPinLogin.status, 200);
    const rejectedOldPin = await fetch(base + '/api/candidate/lookup', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ registrationNumber: 'RICHEST/OFF/001', password: '0000' })
    });
    assert.equal(rejectedOldPin.status, 401);
    for (const kind of ['Examination', 'Test', 'Classwork', 'Assignment']) {
      const response = await fetch(base + '/api/admin/exams', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify({
          title: 'Offline ' + kind, course: 'CHEW', kind, duration: 30, passMark: 50,
          questions: [{ text: 'Question?', options: ['A', 'B', 'C', 'D', 'E'], answer: 0 }],
          assigned: ['RICHEST/OFF/001'], status: 'Published'
        })
      });
      assert.equal(response.status, 201);
      assert.equal((await response.json()).kind, kind);
    }
    const data = await fetch(base + '/api/admin/data', {
      headers: { authorization: 'Bearer ' + token }
    });
    assert.equal(data.status, 200);
    const saved = await data.json();
    assert.equal(saved.exams.length, 4);
    assert.ok(saved.exams.every(exam => exam.status === 'Published' && exam.questions.length === 1));
    assert.equal(Object.prototype.hasOwnProperty.call(saved.candidates[0], 'pinHash'), false);
    const attemptStart = await fetch(base + '/api/candidate/attempt/start', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        registrationNumber: 'RICHEST/OFF/001', password: '4826', session: '',
        academicYear: '', level: '100L', courseOfStudy: 'CHEW', examId: saved.exams[0].id
      })
    });
    assert.equal(attemptStart.status, 201);
  } finally {
    child.kill('SIGTERM');
    await Promise.race([
      new Promise(resolve => child.once('exit', resolve)),
      new Promise(resolve => setTimeout(resolve, 2000))
    ]);
    if (child.exitCode === null) child.kill('SIGKILL');
    fs.rmSync(root, { recursive: true, force: true });
  }
});
