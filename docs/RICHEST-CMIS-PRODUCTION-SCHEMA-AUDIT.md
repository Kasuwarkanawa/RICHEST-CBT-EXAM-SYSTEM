# RICHEST CMIS — Production Schema Audit and Phase 2 Implementation Gates

Audit date: 2026-12-26  
Production Supabase project: `qqvbsykhkxwarsdjantc`  
Repository: `Kasuwarkanawa/RICHEST-CBT-EXAM-SYSTEM`

## Scope and safety

This is a read-only production schema inventory following merge of PR #135. Queries inspected table definitions, row counts, constraints, policies, grants, functions, and triggers. No database schema, migration ledger, user, student, roster, curriculum, assessment, or result data was changed.

Never run `db reset`, blind `db push`, or edit the production migration ledger to make the repository and production histories appear aligned.

## Verified production data counts

Exact SQL counts (not planner estimates):

| Table | Rows |
|---|---:|
| cbt_courses | 12 |
| cbt_subjects | 58 |
| cbt_candidates | 55 |
| cbt_student_roster_drafts | 72 |
| cbt_candidate_subjects | 0 |
| cbt_student_registrations | 0 |
| cbt_assessments | 93 |
| cbt_packages | 0 |
| cbt_academic_results | 0 |
| cbt_subject_results | 0 |
| departments | 0 |
| programs | 0 |
| students | 0 |
| subjects | 0 |
| curriculum_mappings | 0 |

The CBT catalogue and the legacy normalized academic model are separate, currently unpopulated domains. Do not assume their IDs or rows are interchangeable.

## Existing normalized academic model

The following normalized tables already exist in production and were empty at audit time:

- `departments`: UUID, unique code, name, short name, ACTIVE/INACTIVE status.
- `programs`: UUID, unique code, name, degree type, duration in semesters, required department FK.
- `regulations`: code, effective batch-year range, active flag.
- `batches`: unique label, start year, end year, active flag.
- `semesters`: number, label, display order, active flag.
- `students`: register number, full name, DOB, PIN hash/timestamp, department/program/regulation/batch/current-semester FKs, academic status and admission year.
- `subjects`: code/name/type, credits, internal/external/total maxima and flags.
- `curriculum_mappings`: required batch, program, regulation, semester and subject FKs, sequence, elective and active flags.
- `exam_sessions`, `exam_registrations`, `mark_entries`, `processed_results`, `semester_summaries`: examination registration, marks, processed results and GPA/CGPA workflow.

There is no `faculties` table and no `academic_sessions` table in the current production schema. The existing `batches` and `exam_sessions` concepts must not be renamed or repurposed without an explicit mapping design.

The normalized `students` table requires DOB and several non-null foreign keys. Roster draft rows do not prove those values. Therefore the 72 draft rows must not be bulk-copied into `students` until admission data, programme, regulation, batch, semester and identity mappings are verified.

## Current CBT domain

- `cbt_courses` contains 12 programme/course records and now includes faculty name, department code, official programme code, qualification and duration years as metadata.
- `cbt_subjects` contains 58 subjects and references `cbt_courses` by UUID.
- `cbt_candidates` contains 55 student records.
- `cbt_student_roster_drafts` contains 72 staging rows; staging statuses and human review remain authoritative.
- Candidate-subject enrolments and student self-registration rows are currently empty.
- 93 assessments exist; no CBT packages or academic result rows exist in the audited result tables.
- Official result component limits remain C/A 20 + Exam 80. Legacy `classwork_score`, `ca1_score`, and `ca2_score` columns remain for compatibility and are not permission to change the official scoring rule.

## Security findings

- RLS is enabled on the audited public tables.
- Seven public RLS policies were found, each a SELECT policy on a CBT table.
- Six public tables grant SELECT to `authenticated`; no public-table grants to `anon` were found in the inspected grants.
- The normalized legacy academic tables have no table-specific public RLS policies and are not currently exposed to authenticated clients by grants. Keep access through the authenticated Edge Function/service-role boundary until a least-privilege policy and endpoint design is approved.
- Do not add blanket `TO authenticated` policies. Every policy must encode role, assignment, department/course/level scope, and action.
- Preserve Super Admin-only controls and server-side authorization. Do not rely on client-side navigation visibility.

## Migration history reconciliation

Production has 43 migration ledger entries, including two entries named `add_curriculum_duration_hours` with different versions. The repository currently contains 32 migration SQL files. Migration names differ because some production migrations were created outside the current repository or later combined/renamed. Name comparison alone is not proof that SQL effects are absent.

Before adding schema migrations:
1. Compare the SQL body and object effects of each production-only migration with the current schema and repository SQL.
2. Identify repository-only migrations and verify whether their effects are already present.
3. Preserve both duplicate migration ledger entries; never rewrite or delete history.
4. Produce a reviewed mapping table of production version → repository file/equivalent object effects → verification evidence.
5. Back up and rehearse any migration against a staging clone before production.

## Phase 2 implementation sequence

1. **Academic Registry API/security foundation:** define canonical contracts for departments, programmes, curriculum, batches, semesters and academic sessions; keep CBT IDs stable. Build Super Admin endpoints with explicit role checks and scoped staff reads.
2. **Registry UI:** add registry management to the existing Super Admin CPanel; reuse the current horizontal/responsive navigation and existing course editor. No sidebars.
3. **Faculty decision:** add a normalized faculty entity only after confirming the official faculty list and deciding whether it owns departments. Do not infer faculty names from free-text fields.
4. **Student identity bridge:** design a reviewed mapping between `cbt_candidates`, roster drafts and normalized `students`. Do not auto-import incomplete records or create duplicate student identities.
5. **Curriculum bridge:** map CBT course/subject UUIDs to normalized programme/subject/curriculum records with nullable bridge references and a rollback plan. Keep existing CBT workflows operational during transition.
6. **Enrollment/progression:** only after identity and curriculum mappings pass duplicate, completeness and FK checks.
7. **Results integration:** retain the current CBT scoring and result workflow; integrate only after academic identity mappings and role approval chain are validated.

## Explicit non-actions

- No new production tables or columns created by this audit.
- No changes to student records, roster drafts, courses, subjects, assessments, scores or results.
- No changes to RLS, grants, staff roles, permissions, PINs, or storage.
- No guessed faculty, department, programme or curriculum data.
