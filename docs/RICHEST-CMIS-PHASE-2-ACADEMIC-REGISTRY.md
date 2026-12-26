# RICHEST CMIS — Academic Registry Baseline and Phase 2 Design

Audit date: 2026-12-26  
Production Supabase project: `qqvbsykhkxwarsdjantc`  
Main-branch baseline: PR #131 merge `5af7ec0bd72cebbbb0d2c8bdf378b81362d4e881`

## 1. Safety boundary

This is a read-only production audit and design record. No production data or schema was changed. Do not copy, delete, or migrate active CBT records into the legacy academic tables until a reviewed mapping, backup, reconciliation plan, and rollback are in place. Preserve the current C/A 20 + Exam 80 result policy and existing CHEW curriculum.

## 2. Current authoritative stores

The populated academic records are in `cbt_*` tables. The older normalized tables `departments`, `programs`, `students`, `subjects`, `semesters`, `batches`, and related result tables exist but were empty in this production snapshot. They are not the source of truth for current student/CBT records.

| Table | Rows | Current role |
|---|---:|---|
| `cbt_courses` | 12 | Combined programme/course catalogue; faculty/programme metadata stored as text fields |
| `cbt_subjects` | 58 | Curriculum subjects keyed by course, level, session and semester |
| `cbt_candidates` | 55 | Active student identity/register |
| `cbt_candidate_subjects` | 0 | Candidate-to-subject enrolment relation; currently empty |
| `cbt_student_registrations` | 0 | Registration workflow records |
| `cbt_curriculum_semester_totals` | 5 | Declared semester totals |
| `cbt_student_roster_drafts` | 72 | Imported/reviewable roster staging rows |
| `cbt_assessments` | 93 | Assessment and CBT setup |
| `cbt_packages` | 0 | Generated CBT packages; none currently stored |

The 55 candidate records are 42 students in 100L and 13 in 200L, all labelled 2025/2026. No 300L candidate records were present. All 55 were active at audit time.

Roster staging: 42 imported 100L rows, 13 imported 200L rows, 16 100L rows needing review, and one 100L draft. These are staging counts; do not assume the 16 review rows are approved students or automatically import them.

## 3. Course and curriculum findings

The 12 existing course records are BCH (Basic Studies), CHEW, DHT, EHT, HIM, JCHEW, MLT, ND (Nutrition & Dietetics), ND-MW, ND-NS, PHT (Public Health Technology), and PT (Pharmacy Technician).

The `cbt_courses` table stores `faculty_name`, `department`, `department_code`, `official_programme_code`, `qualification`, and `duration_years` as attributes on each course. The current course creation form only captures code, name, department and description. The update endpoint supports code, name, department, description and active status; it does not update all official programme metadata.

Subject distribution:
- CHEW: 46 active subjects across 100L, 200L and 300L. Most use the legacy `All Sessions` label; one is explicitly labelled 2025/2026.
- ND-NS: 10 active subjects, all labelled 2025/2026 across 100L and 200L.
- MLT: 1 active subject, 2025/2026.
- PT: 1 active subject, 2025/2026.
- BCH: 0 subjects. This is intentional in the existing Basic Studies placeholder design; keep its course/subject code and title fields blank until the College supplies approved BCH course data.
- DHT, EHT, HIM, JCHEW, ND (Nutrition & Dietetics), ND-MW and PHT currently have no active subject rows in this snapshot. Do not fabricate curriculum entries.

No duplicate subject key was found for course, level, academic session, semester and subject code.

## 4. Existing implementation constraints

- `src/AcademicWorkspace.tsx` has a course list, basic course creation, department creation, subject creation, and course activation/deactivation.
- Department names are currently stored as a JSON array in `cbt_settings` under the `departments` key, not in a normalized department master table.
- `cbt_courses` currently combines programme/course identity and stores faculty/department/programme metadata as text fields.
- The older `public.departments` and `public.programs` tables reference legacy `public.students` and `public.curriculum_mappings`, but those legacy records were empty in this snapshot.
- Existing course endpoint and role/scope checks must remain enforced server-side. Menu visibility alone is not authorization.
- Existing subject rows, assessments, candidate registrations, scores and results must remain attached to their current IDs unless a reviewed mapping proves a safe migration.

## 5. Phase 2 target architecture

Extend the active CBT academic model rather than blindly switching to empty legacy tables.

1. Faculty master.
2. Department master linked to a faculty.
3. Programme master linked to a department, with official programme code, qualification, duration and active status.
4. Course/subject catalogue linked to programme, level, session and semester.
5. Academic session master with start/end dates and current-session flag.
6. Semester master scoped to the academic structure where required.
7. Student programme enrolment and progression history, retaining current candidate IDs and registration numbers.
8. Curriculum versioning/effective sessions so updates do not rewrite historical result context.

Compatibility strategy:
- Introduce normalized registry records and stable IDs first.
- Backfill only from verified current `cbt_courses` metadata and approved College catalogue data.
- Add nullable foreign keys and dual-read/dual-write compatibility while old workflows are verified.
- Preserve all existing course IDs and subject IDs; do not recreate them or change their foreign-key targets.
- Keep 2025/2026 and CHEW subject rows intact. Map `All Sessions` only through an explicit reviewed compatibility rule.
- Do not auto-create subjects for programmes whose curriculum has not been supplied and approved.
- Keep BCH as an intentionally empty placeholder until official data is supplied.

## 6. Required gates before schema migration

1. Reconcile the production migration ledger with repository SQL by content, not filename alone. Do not run `db reset`, blind `db push`, or manually edit migration history.
2. Verify the official faculty, department and programme catalogue against College-approved source material. Existing database metadata is insufficient to invent missing official names or codes.
3. Produce row-level mapping reports for all 12 courses, 58 subjects, 55 candidates and 72 roster staging rows.
4. Design unique constraints, foreign keys, RLS/grants and endpoint permission checks for every new master entity.
5. Prepare migration and rollback plans; take and verify a production backup before any production schema/data change.
6. Test student registration, subject enrolment, assessment setup, CBT package generation, score entry, result publication and printing in staging.
7. Verify 2025/2026 and 100L/200L/300L behaviour; preserve C/A 20 + Exam 80.

## 7. Acceptance criteria

- Super Admin manages faculty, department, programme, course, curriculum, academic session and semester from the unified CPanel.
- Existing staff permissions and assigned department/course/level scopes apply to every API operation.
- Existing candidate records, subject IDs, assessments, scores and published outputs remain unchanged by registry introduction.
- Curriculum changes are versioned and do not silently change historical results.
- Incomplete/unknown official metadata is flagged for review rather than guessed.
- Existing CHEW curriculum and BCH placeholder remain intact.
