# RICHEST CMIS — CPanel Feature Audit & Consolidation

Audit date: 2026-12-26  
Repository: `Kasuwarkanawa/RICHEST-CBT-EXAM-SYSTEM`  
Production database: Supabase project `qqvbsykhkxwarsdjantc`  
Scope: Super Admin CPanel navigation, React workspaces, Edge Function routes, public database tables and routines.

## Executive finding

The CPanel has overlapping *administrative surfaces*, but most apparent duplicates are not safe to delete as independent workflows. Several features operate on different lifecycle stages or different data models. The safest consolidation is to expose one canonical module per business capability, move related sub-features under it, and retire only duplicate entry points after their callers and records are migrated.

No production data, tables, routes, or user accounts were deleted in this audit.

## 1. Inventory snapshot

- Main CPanel navigation exposes 13 entries: College Management System, Finance Management, Attendance & Timetable, Academic Dashboard, Examinations, CBT Packages, Candidates, Student Registration & Subjects, Live CBT Monitor, CBT Results & Reports, Students Results Management, Admission Letters, and System Settings.
- Edge Function source contains 59 distinct route identifiers across public, student, academic, CBT, results, registry, finance, and operations workflows.
- Production public schema contains 55 base tables and 12 public routines.
- Relevant production row counts at audit time:

| Data area | Table | Rows |
|---|---|---:|
| Student master (legacy CBT) | cbt_candidates | 55 |
| Student registration workflow | cbt_student_registrations | 0 |
| Imported roster staging | cbt_student_roster_drafts | 72 |
| Normalized student master | students | 0 |
| Legacy programme/course catalogue | cbt_courses | 12 |
| Normalized programme catalogue | programs | 10 |
| Legacy subject catalogue | cbt_subjects | 58 |
| Normalized subject master | subjects | 13 |
| Student subject enrolment | cbt_candidate_subjects | 0 |
| Lecturer subject allocation | cbt_subject_teacher_allocations | 0 |
| Assessment bank | cbt_assessments | 93 |
| CBT packages | cbt_packages | 0 |
| CBT exam definitions | cbt_exams | 2 |
| CBT attempt results | cbt_results | 0 |
| Official academic results | cbt_academic_results | 0 |
| Official subject results | cbt_subject_results | 0 |
| Finance schedules / invoices / payments | cmis_fee_schedules / cmis_student_invoices / cmis_finance_payments | 0 / 0 / 0 |
| Attendance sessions | cmis_attendance_sessions | 0 |
| Timetable entries | cmis_timetable_entries | 0 |

The 45 legacy subjects tagged `All Sessions` and all existing CBT curriculum rows must remain available until explicit mapping and migration are completed. The 13 normalized 2025/2026 subjects are a separate normalized master; do not overwrite either set.

## 2. Feature overlap matrix and decisions

| Current surfaces | Actual responsibility | Decision |
|---|---|---|
| Academic Dashboard / AcademicWorkspace and College Management System / CmisRegistry | Both expose academic setup concepts, but one currently manages populated CBT legacy courses/subjects while the other manages normalized faculties, departments, programmes, sessions, regulations, batches, semesters, subjects and mappings. | **MERGE THE ADMIN ENTRY POINTS**, not the underlying data yet. College Management System becomes the canonical academic registry. Keep legacy course/subject compatibility tools reachable as a clearly labelled Legacy CBT Catalogue until record mapping is complete. |
| Student Profile Management in StudentAdminTools, Student Profile Verification in CmisStudentVerification, Student Enrolment Readiness in CmisRegistry | Search/read profile, verify identity fields, and assess roster/import readiness all concern the same student identity. Their actions differ. | **MERGE INTO ONE STUDENT RECORDS workspace** with tabs: Profiles & Search, Verification, Registration Review, Roster Import Readiness, PIN Management. Keep the separate permission checks and audit trails. |
| Public Student Registration & Subjects and admin Student Registration Management | Student self-service submission vs staff review/approval and record management. | **KEEP BOTH WORKFLOWS**, but group the admin review under Student Records. Public registration remains a student-facing route; do not duplicate it inside admin CPanel. |
| Student Portal and Admission Letter Portal | Both authenticate using the same registration number + student PIN. Admission Letter Portal calls the same student PIN login and retrieves a letter already available in Student Portal data. | **MERGE STUDENT-FACING ENTRY POINTS**: keep Student Portal as the single login and expose Admission Letter / Print Letter inside it. Retire the separate login screen only after the Student Portal can render the same issued-letter template and is regression-tested. |
| Admission Letters admin preview and admission-letter administration in AcademicWorkspace | Preview-only old surface vs issuing/managing official admission letters. | **KEEP ONE ADMIN LETTER REGISTER** under Admissions; treat the old preview as legacy and remove its duplicate navigation only after confirming all create/edit/issue actions exist in the canonical register. |
| CBT Results & Reports and Students Results Management | CBT attempt marks/results vs official course/semester academic results, moderation, approval, locking, statement of results, notice-board publication and broadsheet. | **KEEP BOTH**, rename the first to “CBT Attempt Reports” to make the distinction clear. Do not combine their result tables or publication workflows. |
| Subject Allocation inside Students Results Management and Lecturer–Subject Allocation in College Operations | Student-to-subject enrolment vs lecturer-to-subject teaching assignment. | **KEEP BOTH**, with unambiguous labels: Student Subject Enrolment and Lecturer Teaching Allocation. These are different relationships and feed different workflows. |
| Attendance & Timetable | Attendance supports create/mark/submit/approve/lock. Timetable supports draft authoring/editing, transaction-serialized lecturer/venue/cohort clash checks, publish/cancel, and a controlled reschedule draft for published entries. A successor becomes active only when published; the previous entry is date-truncated and both changes are logged. | **KEEP** as one module. Remaining acceptance work is to apply/reconcile its migrations safely in the live database and verify real staff/student workflows; do not describe source-only implementation as live production deployment. |
| Finance Management | Fee schedule, invoice, payment verification, payment allocation and reversal foundation. Student PIN portal displays invoices, allocated payments, outstanding balance, confirmed payment receipts and a printable account statement. Parent scratch-card finance visibility remains restricted. | **KEEP** as the canonical finance module. Fee amounts must only come from college-approved schedules; verify payment/receipt workflows against live records before production acceptance. |
| Staff Registration and Staff Management | Public staff invite/registration vs internal staff approval, role assignment, suspension and audit. | **KEEP BOTH**, group admin review and management together under Staff & Access; invitation/registration remains a separate intake step. |
| System Settings and CMIS Academic Setup | Global system/grading/security settings vs academic structure/curriculum. | **KEEP SEPARATE**; different administrative domains. |

## 3. Confirmed consolidation targets

### Target A — one College Management System workspace

Keep one CPanel navigation item for College Management System. Inside it, organise:
- Academic Structure: Faculties, Departments, Programmes, Academic Sessions.
- Curriculum: Regulations, Intake Batches, Semesters, Subject Master, Curriculum Mapping.
- Student Records: Profiles & Search, Verification, Registration Review, Roster Readiness, PIN Management.
- Staff & Access: Staff directory, invitations, approvals, roles, assignments and activity.
- Teaching Operations: Lecturer–Subject Allocation, Attendance, Venues, Weekly Timetable.

The current AcademicWorkspace contains useful legacy CBT operations. Move them into labelled compatibility sections in the canonical workspace only after the relevant actions are represented. Do not simply unmount or delete the old workspace while its data and routes remain active.

### Target B — one student-facing login

Student Portal should become the single registration-number/PIN entry point. After login it should expose profile, enrolled subjects, published results, admission letters and (when implemented) invoices/receipts. Parent scratch-card access remains read-only and must not expose student-only account controls. Admission Letter Portal must not be retired until its letter rendering and print/PDF output are present in Student Portal.

### Target C — explicit result terminology

- CBT Attempt Reports: per-attempt exam/test result.
- Official Academic Results: subject/course score entry, 30/70 scoring, calculation, moderation, approval, locking, publication, statement and broadsheet.
- Notice Board Results remains separate from individual Statement of Results.

### Target D — one authoritative registry per entity, with staged compatibility

Normalized CMIS Faculty/Department/Programme/Session/Curriculum/Student entities are the long-term institutional registry. Existing CBT tables remain active compatibility sources until every live assessment, candidate, subject, enrolment, PIN, admission and result reference has a verified mapping. No bulk migration or deletion is approved by this audit.

## 4. Incomplete features identified

1. Weekly Timetable is currently read-only. Missing: author/edit, allocation and venue selection, lecturer/venue/class clash validation, publication, rescheduling and printable weekly view.
2. Student subject enrolment is not yet populated: `cbt_candidate_subjects` has 0 rows. Subject-level attendance/results must remain blocked until verified enrolment exists.
3. Normalized student enrolment is not yet populated: `students` has 0 rows; the current 55 candidate records must be verified and mapped before activation.
4. Finance has no issued fee schedules, invoices or payments in production. This is correct until approved fees are supplied. Student/parent invoice and receipt access remains incomplete.
5. Admission letter is a separate student-facing login despite sharing the same PIN authentication as Student Portal. Merge after letter display/print parity is confirmed.
6. The separate old Admission Preview surface must be checked against the canonical admission-letter management actions before its navigation is removed.

## 5. Safety rules for consolidation

- Do not delete database tables, columns, routes, routines, buckets, student rows, CBT records or PIN data as a UI cleanup.
- Do not migrate students, curricula, scores or results based only on matching names/codes.
- Do not merge CBT attempt results into official academic results.
- Do not merge student subject enrolment with lecturer teaching allocation.
- Keep the official score policy at C/A 30 + Exam 70.
- Preserve 2025/2026 academic session independently from intake/admission batch.
- Preserve the 45 `All Sessions` curriculum records and the 13 normalized 2025/2026 subject records.
- Keep RLS restrictive and all privileged CMIS operations behind explicit Super Admin server-side checks.
- Retire old navigation only after feature parity, caller search, permission review and regression tests pass.
- Use branch → PR → CI → merge → production deploy; verify each stage before claiming completion.

## 6. Recommended execution order

1. Complete and deploy the lecturer allocation component already under development.
2. Consolidate Student Profile Search, Verification and Enrolment Readiness into one Student Records workspace without changing underlying records.
3. Consolidate the College Management System / Academic Dashboard entry points while retaining legacy CBT compatibility tools.
4. Move Admission Letter viewing into Student Portal; retain old portal until parity tests pass.
5. Rename CBT Results & Reports to CBT Attempt Reports.
6. Complete weekly timetable authoring and clash-safe publication.
7. Complete verified student enrolment and only then enable subject-level attendance.
8. Finish finance receipts and student/parent finance view when approved fees and payment records are available.

## 7. Audit conclusion

There are clear duplicate navigation surfaces and duplicated student identity views, but there are also intentionally distinct processes with similar names. The correct cleanup is a controlled consolidation of entry points and shared views, not deletion of whole modules or database entities. This audit authorises the consolidation sequence above; it does not authorise destructive data/schema cleanup.
