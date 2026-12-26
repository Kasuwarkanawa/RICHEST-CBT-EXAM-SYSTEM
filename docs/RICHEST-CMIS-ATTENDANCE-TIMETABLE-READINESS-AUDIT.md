# RICHEST CMIS — Attendance and Timetable Readiness Audit

Date: 26 December 2026
Scope: Read-only review of the current production schema and the merged application source. This document does not change production data or schema.

## 1. Executive findings

Dedicated attendance management and academic teaching timetable modules are not present in the current application source or production public schema.

The word `Attendance` appears in `src/StudentsResultsManagement.tsx` only as an affective/behavioural report-card rating. It is not an attendance register, lesson roll-call, or attendance calculation.

`src/AcademicWorkspace.tsx` contains scheduled start/end fields for assessments and CBT examinations. Those fields are assessment scheduling, not a recurring academic timetable: there is no timetable workspace, venue register, teacher/class/venue clash checker, or timetable publication workflow.

The production database has an existing teacher-subject allocation table, but it currently has zero active allocations. A subject-specific attendance or timetable workflow must not fabricate teacher assignments or enrolment links.

## 2. Verified production snapshot

| Item | Count / state |
|---|---:|
| Active CBT candidates | 55 |
| Active CBT subjects | 58 |
| Active teacher-subject allocations | 0 |
| Candidate-subject enrolment links | 0 |
| Student registration requests | 0 |
| Academic sessions | 1 |
| Normalized academic structure | 3 faculties, 9 departments, 10 programmes |
| Attendance-specific tables | 0 |
| Timetable / venue-specific tables | 0 |

The 55 active candidates are the existing student identity source for the current CBT portal. The normalized `students` table remains empty in the last verified Academic Registry audit. Do not bulk-copy candidates into normalized students as part of attendance or timetable work.

The single academic session is 2025/2026. It is not an admission batch or regulation. Do not infer admission cohort from academic session.

## 3. Existing source and data that can be reused

- `cbt_candidates`: current student identities, registration numbers, course, level, academic session, active status and profile metadata. Never expose PIN hashes or salts.
- `cbt_courses`: existing course/programme labels and level support.
- `cbt_subjects`: current subject identities, course, level, academic session, semester, credit units and active state.
- `cbt_subject_teacher_allocations`: teacher user ID, subject ID, course ID, level, academic session, semester and active flag. Current active count is zero.
- `academic_sessions`, `semesters`, normalized `departments`, and `programs`: existing academic registry masters.
- `cbt_audit_logs`: established audit event store.
- Existing assessment `starts_at` / `ends_at` fields must remain separate from weekly teaching timetable entries.

## 4. Attendance module design requirements

Recommended first implementation should support:

1. Create an attendance session against academic session, course, level, semester, date, time, and (when applicable) a specific active subject.
2. Use an approved roster only. For subject attendance, require verified student-subject enrolment; do not treat every candidate in a course as enrolled in every subject.
3. Record PRESENT, ABSENT, LATE, or EXCUSED for each eligible student, with one record per attendance session/student.
4. Allow authorised correction with mandatory reason, previous/new status, actor and timestamp in the audit trail.
5. Close and approve attendance sessions; prevent silent edits after approval.
6. Provide daily, subject, student, class and semester summaries, with export/print.
7. Keep attendance percentages separate from the report-card affective rating called “Attendance”.

Suggested schema (subject to final DDL review):
- `cmis_attendance_sessions`: session, course, level, semester, optional subject, meeting date, start/end, lecturer, status, created_by and timestamps.
- `cmis_attendance_records`: attendance session, candidate, attendance status, marked_by, marked_at, notes; unique attendance-session/candidate.
- `cmis_attendance_corrections`: immutable correction history with old/new status, reason, actor and timestamp.

Do not create attendance rows for the 55 candidates automatically. The zero subject-enrolment count means a subject roster cannot yet be trusted until the approved enrolment workflow is populated or an explicit class-roster policy is authorised.

## 5. Timetable module design requirements

Recommended timetable workflow:

1. Maintain a Venue Register (venue code/name, capacity, venue type, location, active state).
2. Create entries using academic session, semester, course, level, subject, assigned lecturer, venue, day of week, start/end time and effective date range.
3. Require the selected lecturer to have an active `cbt_subject_teacher_allocations` record matching subject, course, level, academic session and semester.
4. Detect overlapping time ranges for:
   - the same lecturer;
   - the same venue;
   - the same course/level cohort;
   - the same subject cohort.
5. Use transactional server-side validation to prevent two concurrent timetable writes from bypassing clash checks.
6. Support DRAFT → PUBLISHED → CANCELLED / RESCHEDULED states, with full change history and reason.
7. Display weekly timetable by programme/course, level, lecturer and venue; provide print and export.
8. Keep examination timetable and CBT assessment scheduling distinct from the recurring teaching timetable.

Suggested schema:
- `cmis_venues`: unique venue code, name, capacity, type, location and status.
- `cmis_timetable_entries`: academic session, semester, course, level, subject, teacher allocation, venue, day/time, effective dates and publication status.
- `cmis_timetable_change_log`: immutable before/after snapshots, reason, actor and timestamp.

## 6. Security and role controls

- Initial master-data and publication controls: explicit Super Admin authorization on the server.
- Lecturer attendance marking: only after active lecturer identity and matching subject allocation are verified.
- Department/course-level permissions must be checked server-side against the relevant assignment, not merely hidden in the UI.
- Keep tables RLS-enabled and service-role-only until precise staff/student access policies are designed and tested.
- No blanket authenticated policies or browser direct-write access.
- Log attendance corrections, timetable creation/changes, publication and cancellation.
- Do not expose candidate PIN hashes, password salts, private photos or unrelated profile data in attendance/timetable responses.

## 7. Implementation gates

Before schema changes:
1. Confirm whether the College wants attendance by subject lesson, whole-class daily attendance, clinical/practical attendance, or all three.
2. Complete or verify student-subject enrolment and teacher-subject allocations for the selected academic session.
3. Confirm venue names, room capacities and timetable day/time conventions.
4. Confirm which staff roles may create, mark, approve and publish records.
5. Review migration ordering, RLS/grants, RPC transaction strategy, backup and rollback.
6. Test clash detection, attendance correction audit, mobile screens, printing and exports on staging.

## 8. Explicit non-changes

This audit creates no attendance sessions, attendance records, timetable entries, venues, lecturer allocations or student-subject links. It does not modify candidate accounts, PINs, CBT packages, scores, results, admission records or finance ledgers.
