# RICHEST CMIS — Migration Reconciliation and Academic Registry Design

Date: 2026-12-26  
Scope: read-only production inspection and design. No student, course, subject, roster, result, or permission records are modified by this document.

## 1. Production migration inventory

The repository currently contains 32 SQL migration files. The production Supabase migration ledger contains 43 entries.

Comparing the repository filename suffixes with production ledger names gives:
- 26 exact normalized name matches (the 43 ledger rows include one duplicate name).
- 6 repository-only names.
- 16 production-only names.
- The production ledger contains the duplicate name `add_curriculum_duration_hours` at two distinct versions.

Repository-only names:
- `cbt_student_self_registration_and_subjects`
- `seed_dental_and_nutrition_courses`
- `editable_student_roster_drafts`
- `harden_cbt_rls_and_private_student_photos`
- `student_portal_four_digit_pin_security`
- `add_official_programme_catalogue`

Production-only names:
- `initial_rigchest_academic_schema`
- `add_foreign_key_indexes_and_timestamps`
- `harden_updated_at_function`
- `secure_default_public_privileges`
- `create_private_migration_identity_ledger`
- `secure_service_role_migration_ledger_rpcs`
- `fix_legacy_mapping_rpc_jsonb_rows`
- `create_isolated_richest_cbt_schema`
- `create_richest_cbt_settings`
- `prevent_duplicate_active_cbt_attempts`
- `include_suspended_attempts_in_duplicate_guard`
- `cbt_attempt_session_access_token`
- `add_subject_level_results_gpa_4_scale`
- `portal_recovery_constraints_and_avatar_bucket`
- `remove_redundant_recovery_indexes`
- `add_official_programme_catalogue_2025_2026`

Important: name differences do not establish missing schema changes. Some production entries may represent renamed, consolidated, or manually applied SQL. The duplicate name must be treated as two distinct versioned ledger records, not deduplicated.

### Migration safety decision

Do not run `db reset`, blind `db push`, ledger rewrites, or replay production-only migrations. Before any reconciliation migration:
1. Compare SQL content and object effects, not just names.
2. Inventory functions, triggers, constraints, indexes, grants, RLS policies, buckets and storage policies.
3. Identify the authoritative source for each object and record any intentional production-only change.
4. Back up schema and data; test forward and rollback plans in an isolated project.
5. Keep the migration ledger append-only unless a documented Supabase recovery procedure explicitly requires otherwise.

## 2. Verified academic data model snapshot

Existing operational tables:
- `cbt_courses`: course/programme identity and descriptive attributes. It includes nullable `faculty_name`, `department_code`, `official_programme_code`, `qualification`, and `duration_years`.
- `cbt_subjects`: subject rows linked to `cbt_courses.id`, with subject code/name, level, academic session, semester, credit units, duration hours and subject type.
- `cbt_candidates`: student/candidate records with registration number, name, course and department text, level, session/year, contact, photo and PIN security fields.
- `cbt_candidate_subjects`: candidate-to-subject enrolment relation, currently empty in the prior Phase 2 inventory.
- `cbt_student_registrations`: pending/approved student registration requests with course UUID and selected subject UUID array.
- `cbt_student_roster_drafts`: imported roster staging records. Draft/review rows must not be silently promoted into candidate records.
- `cbt_settings`: JSON settings including a department-name array; this is not a normalized department master.

Prior Phase 2 inventory recorded 12 courses, 58 subjects in the CBT inventory, 55 candidates (42 in 100L and 13 in 200L), and 72 roster draft rows. No 300L candidates were present in that snapshot. Verify counts again immediately before any data migration. BCH (Basic Studies) is intentionally allowed to have blank programme metadata/curriculum fields until official information is supplied.

## 3. Target normalized registry

Introduce normalized master entities while retaining existing CBT tables as the compatibility layer during transition:

1. `academic_sessions`: stable UUID, session label (e.g. 2025/2026), start/end dates, active/closed state.
2. `academic_semesters`: stable UUID, session UUID, semester name/order, dates and state.
3. `faculties`: stable UUID, unique official code, name, active state.
4. `departments`: stable UUID, faculty UUID, unique official code, official name, active state.
5. `programmes`: stable UUID, department UUID, official programme code, title, qualification, duration years, active state.
6. `courses`: stable UUID, programme UUID where applicable, official course identity/code/title and status. Do not assume every legacy CBT course maps one-to-one to a programme.
7. `curriculum_versions`: stable UUID, programme/course UUID, academic-session applicability, version label, approval status and effective dates.
8. `curriculum_subjects`: curriculum version UUID, existing subject UUID, semester, level, credit units, duration hours, required/elective classification.

Keep all legacy UUIDs unchanged. Add nullable FK bridge columns to legacy rows first; do not make them NOT NULL until every row has a verified mapping and all application paths have been dual-read/dual-written safely. Use explicit mapping tables where one legacy value could map to multiple normalized entities.

## 4. Mapping and data quality rules

- Do not infer faculty or department from a course code unless confirmed by the official college catalogue.
- Preserve current course and subject UUIDs and historical assessment/result references.
- Do not rewrite `All Sessions` subject applicability into a guessed academic session. Model it explicitly as an applicability scope or maintain a documented compatibility mapping.
- BCH remains a valid Basic Studies placeholder; keep unknown code/title/duration/credit values blank.
- Do not seed curricula for DHT, EHT, HIM, JCHEW, ND, ND-MW or PHT without an approved official curriculum source.
- Roster drafts remain staging data until individually validated and approved.
- Academic session 2025/2026 and levels 100L, 200L and 300L remain supported; absence of current 300L candidates is not a reason to remove 300L configuration.

## 5. Security and application compatibility

- Keep RLS enabled on all exposed tables.
- No broad authenticated or anonymous policies. Access must go through permission-checked server endpoints with role scope enforced server-side.
- Super Admin retains global registry administration. Department Admin and scoped academic staff must be constrained to assigned departments/courses/levels.
- Add audit events for create/update/archive/restore and curriculum approval.
- Use archive/status fields rather than hard deletion for referenced faculties, departments, programmes, courses and subjects.
- Preserve the existing C/A 20 + Exam 80 policy. Result and score tables must not be included in registry data backfills.

## 6. Recommended implementation sequence

A. Complete migration object/content reconciliation and produce a signed-off object map.  
B. Confirm the official college Faculty → Department → Programme catalogue and BCH placeholder policy.  
C. Implement normalized master tables and nullable bridge FKs in a separate reviewed migration.  
D. Add Super Admin registry CRUD screens and server-side endpoints with audit and scoped permissions.  
E. Backfill only deterministic mappings; produce an exception report for unresolved mappings.  
F. Dual-read/dual-write, run parity checks and UAT; only then consider enforcing FKs and switching authoritative reads.  
G. Keep legacy compatibility until all CBT, student registration, admissions, results and reporting paths are verified.

## 7. Explicit non-actions

This phase is documentation and read-only reconciliation only. It does not:
- alter existing course, subject, student, roster or result data;
- import roster drafts;
- create guessed faculty/department/programme mappings;
- change roles, RLS, grants, PINs, or student accounts;
- reset or rewrite migration history;
- publish a new production frontend or Edge Function.
