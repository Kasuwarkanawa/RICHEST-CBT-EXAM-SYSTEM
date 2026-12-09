# Supabase migration history reconciliation audit

Audit date: 2026-12-10  
Project: `qqvbsykhkxwarsdjantc`  
Repository branch audited: `main`  
Production changes made during this audit: **none**

## Executive finding

The production database records 27 migrations. The repository contains 17 SQL migration files. This is not a simple timestamp mismatch:

- 13 repository files have a remote migration with the same migration name.
- 8 of those 13 have SQL that matches the repository file after removing comments and normalizing whitespace.
- 5 same-name pairs have substantive SQL differences and must not be treated as identical.
- 4 repository migration files have no same-name row in the remote history.
- 14 remote rows have no same-name repository file, including the original legacy academic schema, the original CBT schema, and a second curriculum-duration migration.

No migration row was inserted, deleted, renamed, repaired, or marked applied during this audit. No DDL was executed.

## Same-name migrations with matching SQL

The following pairs were confirmed to have matching SQL after comment/whitespace normalization:

| Repository file version | Remote version | Migration |
| --- | --- | --- |
| 20261208130000 | 20261208123231 | cbt_department_admin_role |
| 20261208131000 | 20261208125553 | cbt_package_approval_and_windows_targets |
| 20261208173000 | 20261208154746 | support_pending_exam_officer_approval |
| 20261208174500 | 20261208154911 | assessment_shuffle_and_attempt_limits |
| 20261209075750 | 20261209075750 | staff_invitation_registration_workflow |
| 20261209075901 | 20261209075901 | staff_rejected_account_status |
| 20261209183425 | 20261209183425 | harden_candidate_exam_and_curriculum_access |
| 20261209184134 | 20261209184134 | private_student_photo_storage |

The four differing timestamps in this table are not enough by themselves to justify renaming files. The SQL is identical, but the original history and ordering still need to be preserved.

## Same-name migrations with different SQL

These pairs require explicit review; matching names do not prove matching effects:

| Repository file | Remote version | Difference requiring review |
| --- | --- | --- |
| 20261208120000_cbt_academic_management_grid_dashboard.sql | 20261208122256 | The repository version and remote SQL differ in schema constraints, role/status checks, grade calculation, seed data and policy/grant details. |
| 20261208124000_scope_academic_realtime_rls_by_admin_permissions.sql | 20261208123526 | The repository version and remote SQL differ in the permission predicates and scope rules. |
| 20261208124500_cbt_academic_grade_policy_and_admission_template.sql | 20261208122729 | The repository version and remote SQL are not text-identical after normalization. The grade-band function appears structurally equivalent, but the complete function, trigger and dependencies still require a semantic comparison. |
| 20261208170000_exam_officer_profiles_and_assignments.sql | 20261208154358 | The repository version and remote SQL are not text-identical after normalization. The table, indexes and bucket operations appear aligned; verify the full statement list before treating them as equivalent. |
| 20261209140000_add_curriculum_duration_hours.sql | 20261209130904 and 20261209131911 | Production split curriculum changes across two migrations. The first adds a positive-duration constraint and updates 300L durations; the second changes the range constraint, creates semester totals, and updates additional CHEW durations/totals. The repository file combines these operations and is not identical to either remote migration. |

## Repository-only migration files

These four files do not have a same-name entry in the production migration ledger:

1. `20261208150000_cbt_student_self_registration_and_subjects.sql`
2. `20261208170500_seed_dental_and_nutrition_courses.sql`
3. `20261209170000_editable_student_roster_drafts.sql`
4. `20261209210000_harden_cbt_rls_and_private_student_photos.sql`

Current schema checks confirm that the related objects/data exist: `cbt_subjects` (45 rows), `cbt_student_roster_drafts` (72 rows), and the DHT and ND course records. The current database also has the private student-photo bucket and hardened access rules. These checks support that relevant work is present, but they do not prove every statement in each repository-only file was applied exactly as written.

The final hardening SQL is documented as having been applied directly to production. Direct SQL execution does not create a migration-history row. It must be reconciled without replaying its changes blindly.

## Production-only migration history

The following rows have no same-name migration file in the current repository:

- `20261127134930_initial_rigchest_academic_schema`
- `20261127134947_add_foreign_key_indexes_and_timestamps`
- `20261127134959_harden_updated_at_function`
- `20261127135151_secure_default_public_privileges`
- `20261201123516_create_private_migration_identity_ledger`
- `20261201123822_secure_service_role_migration_ledger_rpcs`
- `20261201123854_fix_legacy_mapping_rpc_jsonb_rows`
- `20261207165005_create_isolated_richest_cbt_schema`
- `20261207172051_create_richest_cbt_settings`
- `20261207172555_prevent_duplicate_active_cbt_attempts`
- `20261207172638_include_suspended_attempts_in_duplicate_guard`
- `20261207195602_cbt_attempt_session_access_token`
- `20261208225605_add_subject_level_results_gpa_4_scale`
- `20261209131911_add_curriculum_duration_hours` (second migration with the same name as the earlier duration migration)

The first seven entries include the legacy academic schema and migration ledger. They are important production history and must not be discarded or replaced by a CBT-only baseline.

## Safe next steps

1. Preserve a production database backup and export the complete current schema before any migration-history repair.
2. Reconstruct the original production-only migration files from their recorded SQL statements and retain their original versions/names.
3. Compare the five differing same-name pairs statement by statement and determine which repository revision reflects the current production schema.
4. Verify every statement in the four repository-only files against live catalog state and data, including constraints, indexes, policies, grants, triggers, and storage policies.
5. Prepare a reviewed, explicit migration-repair plan. Use the supported Supabase CLI migration-repair workflow only after the SQL effects and backup are verified.
6. Do not run `supabase db push`, `db reset`, or manual writes to `supabase_migrations.schema_migrations` as a shortcut.

## Separate security follow-up

Supabase's current security advisory still reports **Leaked Password Protection Disabled**. Enable it in the Supabase Dashboard under Authentication password security, then re-run the security checks. This setting cannot be enabled by editing the application repository.

## Verification snapshot

- Project status: `ACTIVE_HEALTHY`
- Remote migration rows: 27
- Repository migration files: 17
- Active Super Admin profiles: 1
- Candidate records: 55
- Student roster drafts: 72
- CBT subjects: 45
- CBT courses: 9
- Active assessments: 0
- Generated CBT packages: 0
- CBT attempts: 0
- CBT result records: 0

A successful website deployment and schema presence do not replace end-to-end admin login, student registration, exam creation, approval, package generation, real CBT attempt, grading, publication, and print/export testing.
