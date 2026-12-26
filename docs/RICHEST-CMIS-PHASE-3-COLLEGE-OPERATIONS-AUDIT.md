# RICHEST CMIS Phase 3 — College Operations Audit

Audit date: 2026-12-26
Production project: `qqvbsykhkxwarsdjantc`
Repository: `Kasuwarkanawa/RICHEST-CBT-EXAM-SYSTEM`
Scope: Admissions, student registration, finance, attendance, timetable and existing student-facing admission-letter access.

## Production snapshot

| Area | Existing object | Rows | Finding |
|---|---|---:|---|
| Admissions letters | `cbt_admission_letters` | 2 | Existing issued-letter records must be preserved. |
| Student self-registration | `cbt_student_registrations` | 0 | Schema exists; no submitted registrations in this snapshot. |
| CBT candidates | `cbt_candidates` | 55 | Existing CBT student records; do not bulk-copy into normalized `students` without verified mapping. |
| Normalized students | `students` | 0 | Enrolment migration remains blocked pending verified batch/regulation/profile data. |
| Exam registrations | `exam_registrations` | 0 | Legacy normalized examination registration table exists but is unused in this snapshot. |
| Academic structure | faculties / departments / programs / academic_sessions | 3 / 9 / 10 / 1 | Official academic structure seeded; 2025/2026 session is ACTIVE but not marked current. |

## Existing Admissions structures

### `cbt_admission_letters`
Fields: id, reference_no, student_id, course_id, entry_level, academic_session, letter_date, signatory_name, signatory_title, status, template_data, created_by, created_at.

This is an issued-letter store, not a complete applicant/admission workflow. Preserve its two existing rows. No applicant application, screening, offer decision, acceptance, document verification or admission batch workflow should be inferred from this table alone.

### `cbt_student_registrations`
Fields include registration number, name, course, level, session, academic year, phone, email, photo path, selected subject IDs, status, review note, reviewer and timestamps, semester, PIN hash and salt.

The existing student self-registration flow uploads the passport photo to the private `cbt-student-photos` bucket and stores a salted PBKDF2 password hash. It checks duplicate registration by registration number/session/year and creates a pending record. Do not expose PIN/password hashes or salts to any UI/API response. Do not merge pending registration rows into active CBT candidates or normalized students without an explicit approval and reconciliation step.

### Admission-letter portal integration discrepancy

The current `src/StudentAdmissionPortal.tsx` submits a POST request to `/student/admission-letter` with registrationNumber and password. The deployed Edge Function route for `GET student/admission-letter` instead requires a Supabase-authenticated user, an active `cbt_student_portal_profiles` row and matching verified email. The route is GET-only and does not authenticate the submitted registration-number/password payload.

This is a verified frontend/backend contract mismatch in the current source. Before extending admissions, reconcile the intended student identity flow (existing student portal profile/email versus registration-number/PIN) and ensure the endpoint uses a single secure contract. Never solve this by accepting raw credentials without a secure password verification and rate-limiting design.

## Finance, attendance and timetable

The production public schema inventory found no dedicated finance, fee schedule, student ledger, invoice, payment, receipt, attendance or timetable tables. This is an inventory finding, not proof that no related logic exists in every application component or external system. Search and inspect existing source routes before adding new tables.

Recommended future modules, to be designed separately:
- Finance: fee schedules by programme/session/level, student account ledger, invoices, payment references, receipts, reversals/refunds, balances and reconciliation.
- Attendance: class/session timetable linkage, attendance registers, authorised corrections and attendance summaries.
- Timetable: academic session, semester, programme, level, subject, lecturer, venue, start/end time and clash detection.
- Admissions: applicant intake, screening, decision, offer, acceptance, document checklist, approved matriculation and issued admission letter.

## Security and migration constraints

- Existing public-schema RLS posture is restrictive; do not add blanket authenticated grants or broad RLS policies.
- Keep privileged data access behind authenticated Edge Function routes using explicit role/permission checks and service-role access server-side only.
- Preserve private student photo storage and signed-URL access.
- Keep the existing CBT candidate, assessment, package, score, result and PIN workflows unchanged.
- Do not treat academic session 2025/2026 as an intake/admission batch.
- Do not create admission batches or academic regulations without official intake-year and regulation details.
- No production data, schema, permissions, policies, credentials or student records were changed by this audit.

## Safe next implementation sequence

1. Reconcile and test the student admission-letter authentication contract.
2. Design an Admissions workflow around verified applicant and approved-student states, without repurposing issued-letter records.
3. Audit existing UI/source for finance, attendance and timetable references before creating schemas.
4. Build new modules with explicit role scopes, audit events, RLS/service-role boundaries, migration rollback notes and test coverage.
5. Only then design controlled promotion of approved admission records into the existing student/CBT systems.
