# RICHEST CMIS — Normalized Academic Registry Schema Audit

**Audit date:** 2026-12-26  
**Environment:** Production Supabase project `qqvbsykhkxwarsdjantc`  
**Method:** Read-only PostgreSQL catalog inspection. No schema, row, grant, policy, PIN, score, or result changes were made.

## 1. Executive finding

The production database contains two separate academic data domains:

1. The active CBT domain: `cbt_courses`, `cbt_subjects`, `cbt_candidates`, `cbt_student_roster_drafts`, assessments and CBT result tables.
2. An older normalized academic/examination domain: `departments`, `programs`, `regulations`, `batches`, `semesters`, `students`, `subjects`, `curriculum_mappings`, `exam_sessions`, `exam_registrations`, `mark_entries`, `processed_results`, and `semester_summaries`.

The normalized domain is currently empty in the inspected production snapshot and is not ready to become the live student/course source. It must not be populated by blindly copying CBT candidates or roster drafts. The existing CBT domain remains the operational source until a tested identity bridge and controlled import workflow exist.

## 2. Production structure and data state

The latest verified counts from the production audit are:

| Table/domain | Rows |
|---|---:|
| `cbt_courses` | 12 |
| `cbt_subjects` | 58 |
| `cbt_candidates` | 55 |
| `cbt_student_roster_drafts` | 72 |
| `cbt_candidate_subjects` | 0 |
| `cbt_student_registrations` | 0 |
| `cbt_assessments` | 93 |
| `cbt_packages` | 0 |
| `cbt_academic_results` | 0 |
| `cbt_subject_results` | 0 |
| Legacy normalized academic tables listed above | 0 |

The 72 staging records comprise 42 imported 100L rows, 13 imported 200L rows, 16 `needs_review` 100L rows, and one `draft` 100L row. The 55 active CBT candidates contain no duplicate registration-number groups in the audited snapshot. No 300L candidate was present in that snapshot. These counts are a point-in-time audit, not permission to infer missing student records.

## 3. Normalized schema findings

### Existing entities

- `departments`: UUID, unique code, name, short name, ACTIVE/INACTIVE status.
- `programs`: UUID, unique code, name, short name, degree type, duration in semesters, required department FK, status.
- `regulations`: unique code, effective batch-year range, active flag.
- `batches`: unique label and year range; end year cannot precede start year.
- `semesters`: unique semester number and display order.
- `students`: unique register number, full name, mandatory DOB, required department/program/regulation/batch/current-semester FKs, academic status and admission year; optional PIN hash and contact fields.
- `subjects`: code/name/type, credits, internal/external/total maxima and assessment flags.
- `curriculum_mappings`: required batch, program, regulation, semester and subject FKs; sequence, elective and active flags.
- Examination entities: `exam_sessions`, `exam_registrations`, `mark_entries`, `processed_results`, `semester_summaries`.

### Missing registry entities

There is no normalized `faculties` table and no first-class `academic_sessions` table. The active CBT course table currently stores faculty/department/programme metadata as attributes. Department names also exist in CBT settings JSON. The CMIS registry needs stable normalized faculty, department, programme/course, academic session, semester, curriculum-version, and student-enrolment identities.

### Import blockers

The normalized `students` table requires DOB and non-null academic foreign keys for department, program, regulation, batch and current semester. The roster staging schema does not supply DOB, regulation, batch, semester or a normalized academic-session FK. Do not invent DOB, assign placeholder academic FKs, or silently convert a staging row into a registered student.

The 10 of 12 CBT courses with complete faculty/department/programme/qualification/duration metadata can be reviewed for mapping. BCH and ND are missing those five metadata values and require official confirmation. BCH remains a Basic Studies placeholder with blank curriculum fields until official data is supplied. ND remains Nutrition and Dietetics pending confirmation of official metadata. No curriculum should be invented for programmes whose active subject lists are empty.

### Assessment and result compatibility

The normalized legacy `mark_entries` table has non-negative checks for internal, external and total marks, but the inspected constraints do not enforce the current RICHEST official CBT split of C/A 20 + Exam 80. The current CBT result tables have their own enforced `ca_max=20` and `exam_max=80` rules. Do not route official CBT marks through legacy `mark_entries` until a separate assessment policy, validation, grade mapping and tested result pipeline are designed.

The legacy normalized result workflow includes grading policy, processed results, GPA/CGPA and semester summaries. Its existence does not establish that the workflow is integrated with the active CBT portal.

## 4. Security findings

- All inspected normalized academic tables have RLS enabled.
- The inspected normalized tables have no RLS policies and no `anon` or `authenticated` table grants; access is restricted to database owner/service-role paths in the current configuration.
- `cbt_courses` has an authenticated SELECT grant and a corresponding admin-read policy. The active CBT endpoints continue to enforce role and assignment scopes server-side.
- Do not solve access issues by adding blanket `authenticated` policies or exposing normalized tables directly. Design a per-operation permission model, explicit grants, scoped policies where direct Data API access is intended, and negative/positive RLS tests.
- Keep service-role credentials server-side. Super Admin-only operations must retain explicit role checks in the Edge Function even when a profile has custom permission flags.

## 5. Safe implementation direction

1. Keep the existing CBT tables, IDs, candidate records, roster drafts, subjects, assessments and scoring workflows intact.
2. Introduce normalized registry masters and explicit mapping/bridge records. Preserve legacy UUIDs and CBT IDs; do not repurpose IDs or rewrite historical references.
3. Add a first-class academic-session entity and explicit curriculum version/effective-session semantics. Treat legacy `All Sessions` as a compatibility rule requiring review, not as automatic permission to duplicate rows into 2025/2026.
4. Create a reviewable mapping from each CBT course/subject to normalized programme/subject identities. Do not auto-map BCH/ND missing metadata or empty programme curricula.
5. Create student import preview/validation first. Require verified identity, registration number, programme, department, level, academic session, batch/regulation/semester mapping, and a documented DOB handling rule before registration. Keep PIN hashes and PIN lifecycle separate from import.
6. Introduce an explicit identity bridge between CBT candidate UUID and normalized student UUID. Never match solely on display name; registration number uniqueness and conflict resolution must be enforced.
7. Build the registry API behind the existing Edge Function with role/scope checks. Do not expose new tables until grants and RLS tests are complete.
8. Keep results, admissions, finance and student portal integration read-only or feature-gated until their own workflows and authorization tests pass.

## 6. Migration and release gates

- Reconcile production migration history by SQL content and resulting catalog objects, not migration filenames alone. Production ledger and repository migration file counts/names differ; do not run blind `db reset`, blind `db push`, or edit migration history.
- Capture a fresh backup and confirm restore procedure before any schema migration or import.
- Produce a row-level source-to-target mapping and exception report for all 12 courses, 58 subjects, 55 candidates and 72 roster drafts.
- Test unique registration number, foreign keys, academic-session boundaries, curriculum effective dates, level progression, and inactive/review/draft staging behavior.
- Add RLS tests for allowed and denied actions by Super Admin, Admin, Exam Officer, Department Admin, Lecturer, CBT Coordinator, Admissions Officer, Student and anonymous visitor as applicable.
- Verify existing CBT login, search, assessment, package, score entry, 20/80 validation, approval, publication, student profile and print workflows after each deployment.
- Do not import production student rows until the college confirms missing official fields and the migration is approved.

## 7. Next implementation slice

The next safe code slice is the registry contract and read-only Super Admin registry view: normalized entity definitions, mapping status, source counts, missing-metadata warnings and import readiness. It must not write to the legacy normalized tables or change existing CBT flows. After that, implement controlled master-data CRUD and the student import preview as separate, tested increments.

## 8. Change record

This document records read-only production observations and a safe implementation plan. It does not apply a database migration, modify production data, change RLS, grant permissions, alter PINs, or change scores/results.
