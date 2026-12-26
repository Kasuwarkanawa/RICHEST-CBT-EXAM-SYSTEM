# RICHEST College Management System — Phase 0 Audit

Audit date: 2026-12-26  
Repository: `Kasuwarkanawa/RICHEST-CBT-EXAM-SYSTEM`  
Production web app: `https://kasuwarkanawa.github.io/RICHEST-CBT-EXAM-SYSTEM/`  
Supabase project: `qqvbsykhkxwarsdjantc`

## 1. Audit scope and safety

This audit combines source-code/repository inspection with a fresh read-only query of the production Supabase project. It is not a full end-to-end acceptance test of every live workflow.

No production database writes, schema migrations, student-data changes, or result-data changes were made during this audit. PR #126 was merged because its isolated print stylesheet change and regression test had successful Build and Validation checks. The resulting main-branch commit is `447710739ee5e7b946d820fb3a72e59cc851dd0d`. Its GitHub Pages publish workflow completed successfully.

## 2. Live production baseline (read-only)

Project `qqvbsykhkxwarsdjantc` is `ACTIVE_HEALTHY`, region `eu-west-1`, PostgreSQL `17.12.0.002`.

| Measure | Live value |
|---|---:|
| Production migration ledger entries | 42 |
| SQL migration files in current GitHub main tree | 31 |
| Public tables | 42 |
| Public tables with RLS enabled | 42 |
| Public RLS policies | 7 |
| Public tables granted to `anon` | 0 |
| Public tables granted to `authenticated` | 6 |
| Public tables granted to `service_role` | 42 |
| CBT candidates | 55 |
| Candidate records with photo URL | 0 |
| Candidate records with phone | 0 |
| Candidate records with email | 0 |
| Active admin profiles | 1 |
| Admin profiles with photo path | 0 |
| Active lecturer subject allocations | 0 |
| Exam Officer course/level assignments | 0 |
| CBT courses | 12 |
| CBT subjects | 58 |
| CBT assessments | 93 |
| CBT audit log rows | 378 |
| CBT assessment score rows | 1 |
| CBT academic result rows | 0 |
| CBT subject result rows | 0 |
| CBT student registration rows | 0 |
| CBT candidate-subject enrolment rows | 0 |
| CBT packages | 0 |

The legacy academic portal tables (for example `public.students`, `public.departments`, `public.programs`, `public.processed_results`) exist in the schema but were empty in the live table-count snapshot. The active RICHEST data is presently represented by the `cbt_*` tables. Do not assume the legacy academic tables contain the same student records.

### RLS interpretation

Supabase Security Advisor reports 35 RLS-enabled tables without policies. A direct read-only check shows:
- All 42 public tables have RLS enabled.
- No public table has an `anon` table grant.
- Six tables have `authenticated` SELECT grants, and those six have corresponding authenticated SELECT policies.
- The remaining no-policy tables are service-role-only under the current table grants.

Therefore, the 35 no-policy findings are not by themselves proof of public exposure in the current grants snapshot. They still require a controlled endpoint/service-role access review; do not add broad policies just to silence the advisor. The seven existing policies are on the CBT admin/profile, admission letter, score, assessment, candidate and course tables.

### Migration history discrepancy

The current production ledger contains 42 versions, while the current GitHub `main` tree contains 31 SQL migration files. A name-only comparison finds 25 unique exact migration-name matches, 16 production entries without an exact same-named repository file, six repository files without an exact same-named production entry, and one repeated production migration name (`add_curriculum_duration_hours`) recorded under two different versions. Several of these are likely historical renames, combined migrations or migrations whose timestamps were regenerated; names alone do not establish whether their SQL effects match. The private migration tracking tables `private.migration_runs` and `private.legacy_id_mappings` both currently contain 0 rows, so they do not provide a populated migration/reconciliation trail. Do not run `supabase db reset`, blind `supabase db push`, or manually alter the migration ledger. The next migration task must compare the SQL content of each repository migration with remote schema objects and the production migration identity records, then produce a verified one-to-one/combined-migration reconciliation matrix. No history repair is authorized by this audit.

## 3. Existing module inventory

| Module | Status | Evidence / finding |
|---|---|---|
| Super Admin web workspace | Existing, needs consolidation | `src/App.tsx` owns sign-in, role-aware navigation, session restore and tab routing. It currently exposes multiple workspaces rather than the complete CMIS module set. |
| Student self-registration | Existing | `src/StudentRegistration.tsx`; registration number, personal details, contact details, 4-digit PIN flow, passport photo and selected subjects. |
| Student portal | Existing, partial | `src/StudentPortal.tsx`; registration-number/PIN access and a student profile summary. Full student self-service (fees, attendance, timetable, transcript, notices) is not evidenced. |
| Student admission letter portal | Existing | `src/StudentAdmissionPortal.tsx`; authenticated admission-letter retrieval and print/PDF action. |
| Student administration | Existing | `src/StudentAdminTools.tsx`; editable roster drafts, registration review, department/course/subject management and PIN issuance/reset. |
| Academic workspace | Existing, needs expansion | `src/AcademicWorkspace.tsx`; student/course/department/subject administration, assessment creation and question builder, manual paper score entry, grade settings and academic records. |
| CBT assessment and packages | Existing, needs live workflow verification | Assessments and questions exist, but the current production snapshot has 0 CBT package rows and 0 attempts/results. |
| Staff registration | Existing, partial | `src/StaffRegistration.tsx`; invited staff registration with identity, contact, staff ID, password and photo. A complete HR/staff lifecycle module is not evidenced. |
| Results management | Existing, partial | `src/StudentsResultsManagement.tsx`; C/A and exam score entry, result lists, print/export, approval/locking-related flows. Current snapshot has 1 assessment score row but 0 rows in the official CBT academic and subject result tables. |
| Admissions administration | Existing, partial | Admission letter generation and student admission portal exist. A complete applicant pipeline, document verification and offer tracking need audit/expansion. |
| Roles and permissions | Existing, needs hardening | Role permission maps and profile permissions exist in `src/App.tsx`; needs a complete permission matrix, audit of every endpoint, and central management UI. |
| Attendance | Missing as a dedicated module | No attendance workspace or attendance-specific frontend file is present in the audited source tree. |
| Examination timetable / venue scheduling | Missing as a dedicated module | No timetable workspace or clash-check workflow is present in the audited source tree. |
| School fees and finance | Missing as a dedicated module | No fee ledger, invoices, payment verification, receipts or finance workspace is present in the audited source tree. |
| Academic transcript / GPA / CGPA | Partial / needs verification | Legacy schema includes GPA/CGPA summary structures, but those tables were empty in the production snapshot. A complete transcript workflow over the active CBT data is not evidenced. |
| Academic calendar and notice board | Missing as dedicated modules | No calendar or institutional announcement workspace is present in the audited source tree. |
| Audit logs and backup/restore | Partial / platform-specific | CBT audit log exists. Local desktop backup/restore code/tests exist. A unified institutional audit and cloud backup/restore console requires separate verification and design. |

## 4. Role and API permission audit

The frontend `ROLE_PERMISSIONS` map in `src/App.tsx` and the Edge Function `ROLE_PERMISSIONS` map are currently aligned at the baseline level:

| Role | Default permissions in source | Important server-side restrictions |
|---|---|---|
| Super Admin | All permissions by explicit bypass | Sole authority for administrator account management, grade/academic settings, official publish endpoint and result unlock. |
| Admin | Students, courses, assessments, results, admissions, CBT | Can approve/publish/lock via results workflow; account management and academic settings remain Super Admin only. |
| Exam Officer | Students, assessments, results, CBT | Course/level assignments are required; can approve/publish/lock via workflow. |
| CBT Coordinator | Students, assessments, results, CBT | Scoped by assigned course/department/levels where configured. |
| Admissions Officer | Students, admissions | Admissions actions are additionally checked against assigned course/department. |
| Lecturer | Students, assessments, results | Score entry requires active subject allocation; student/course/level scope is checked. |
| Department Admin | Students, courses, assessments, results, admissions | Scoped by department/course and assigned levels where configured. |
| Provost | Students, courses, assessments, results, admissions | Important mismatch: role map grants results visibility, but the result workflow approve/publish/lock allow-list excludes Provost. |

### Permission findings to resolve before Phase 1

1. **Provost approval authority mismatch:** The college workflow previously specified Provost approval, but the current `admin/academic/results/workflow` endpoint only permits `super_admin`, `admin`, and `exam_officer` for approve/publish/lock. Provost is excluded. Confirm the intended chain of authority and implement one consistent workflow; do not silently widen privileges.
2. **Two official publish paths:** The result workflow route permits Admin and Exam Officer to publish, while the separate `admin/academic/results/publish` route is Super Admin-only. Consolidate or explicitly define the two paths so the UI cannot expose conflicting authority.
3. **Explicit permission overrides:** The Edge Function honours boolean values in each profile's `permissions` object before falling back to role defaults. Keep Super Admin-only operations protected by explicit role checks, not only a permission flag.
4. **Scope enforcement:** The backend checks assigned course, department, level, Exam Officer assignments and lecturer subject allocations on several sensitive routes. Phase 1 must preserve server-side checks; hiding a menu item is not authorization.
5. **Invitation/admin creation:** Staff registration invitations and administrator account management are Super Admin-only in the Edge Function. Preserve this server-side enforcement.

## 5. Priority findings requiring repair or explicit decisions

1. **Migration history must remain protected.** Production has 42 migration ledger entries; GitHub main has 31 SQL migration files. Only 6 timestamps match exactly; 36 production versions and 25 repository filenames need content-level mapping. Do not treat timestamp mismatch as proof of missing SQL. Reconcile versions and SQL contents individually before any migration operation. Do not reset, blindly push, or edit migration history.
2. **Authoritative academic records.** The legacy Result Portal schema exists but is empty in the live row-count snapshot. Active student/course/subject records are in CBT tables. Define the official system of record and safe mapping before building transcript, attendance, finance or promotion.
3. **Student registration/enrolment and profile completeness.** Live `cbt_candidates` has 55 active records, while `cbt_student_registrations` and `cbt_candidate_subjects` each have 0 rows. In the same snapshot, all 55 candidate rows have empty photo URL, phone and email fields. Inspect the current registration approval and selected-subject storage flow, then verify which imported candidates need profile completion. Do not infer that the 55 candidate records are unregistered or bulk-migrate them without a mapping audit.
4. **Staff profile completeness and teaching assignments.** Production has one active admin profile and no stored profile photo path; there are 0 active lecturer subject allocations and 0 Exam Officer course/level assignments. Confirm whether staff invitations/accounts are pending or simply not yet created, then design profile completion and allocation setup without fabricating staff data.
5. **Results gap.** There are 93 assessments and 1 assessment score row, but 0 rows in `cbt_academic_results` and `cbt_subject_results`. Establish a tested, auditable route from score entry/CBT submissions to approved official results before enabling transcript and finance integrations.
6. **RLS review.** All public tables have RLS enabled and there are no `anon` table grants. Seven policies exist. The 35 no-policy advisor findings currently correspond to service-role-only grants; verify every Edge Function's authorization and service-role use before adding policies or changing grants.
7. **Leaked-password protection.** Current Supabase Security Advisor reports leaked-password protection disabled. This is an Auth configuration hardening item; it was not changed during this read-only audit.
8. **Performance advisor.** Advisor reports 77 unused indexes. This is informational for a newly evolving system; do not drop indexes until production query patterns and workload evidence justify it.
9. **Scoring policy.** Preserve the currently approved policy: C/A maximum 20, Semester Exam maximum 80, total 100. Historical columns such as CA1/CA2 may remain in the database for compatibility but must not reappear in the official result UI.
10. **Academic session defaults.** The audited AcademicWorkspace source includes a 2026/2027 default, while previously approved records are associated with 2025/2026. Make session selection configuration-driven and avoid silently changing existing records or the active session.
11. **Authentication presentation.** The audited App source contains a prefilled administrator email value. Remove any prefilled identity from the login form in a separately tested security/UI change; do not change account credentials or access policy as part of this documentation audit.
12. **Print fix.** PR #126 is merged as commit `447710739ee5e7b946d820fb3a72e59cc851dd0d`; Build and GitHub Pages Publish both completed successfully. Real Android PDF preview and physical A4 print verification remain outstanding.

## 6. Proposed CMIS architecture

Keep one authenticated Super Admin shell and register modules behind a central role/permission matrix. Existing workspaces should be integrated incrementally rather than rewritten.

- **Core / Identity:** accounts, staff profiles, student profiles, roles, permissions, session and audit history.
- **Academic Registry:** faculties, departments, programmes, courses, curriculum, academic sessions, semesters, student enrolment, promotion and carryover.
- **Teaching & Assessment:** lecturer assignments, attendance, assessment setup, CBT packages, examination timetable and venue allocation.
- **Results & Certification:** score entry, moderation, approval, locking, publication, notice-board results, individual statements, transcript, GPA/CGPA and certification.
- **Admissions:** applicants, screening, admission decisions, admission letters, document verification and onboarding.
- **Finance:** fee schedules, student accounts, invoices, payment records, receipts, balances and reconciliation.
- **Student Services:** student portal, profile/document access, attendance, timetable, fee status, results, transcript requests and notices.
- **Institutional Operations:** calendar, notices, staff workload, analytics, exports, backup/restore and system configuration.

## 7. Implementation phases

| Phase | Deliverables | Gate before proceeding |
|---|---|---|
| 0 — Stabilisation | Migration reconciliation; current schema inventory; role/API map; end-to-end test plan; update documentation; verify PR #126 deployment | No destructive DB operation; production state and backup verified |
| 1 — Unified shell and profiles | Central navigation, role/permission matrix, complete student and staff profile views, profile photo/document handling | Existing login, refresh restore, registration and CBT regressions pass |
| 2 — Academic registry | Faculty/department/programme catalogue, curriculum, sessions/semesters, enrolment, promotion and carryovers | Existing CHEW records and current 2025/2026 records preserved |
| 3 — Examination and results | Timetable, venues, attendance at exams, result moderation/approval/locking, transcript and GPA/CGPA | C/A 20 + Exam 80; official result output regression passes |
| 4 — College operations | Attendance, calendar, notices, lecturer allocation and workload | Role-based access and report exports pass |
| 5 — Finance | Fee schedules, invoices, payment verification, receipts, balances and reports | Financial audit trail and reconciliation tests pass |
| 6 — Student services and intelligence | Complete student portal, notifications, analytics, institutional reports, backups and restore drills | Privacy, RLS, permissions and restore tests pass |
| 7 — Acceptance and release | Mobile/desktop testing, end-to-end workflows, user acceptance, production release | College acceptance and rollback plan recorded |

## 8. Regression and acceptance checklist

- [ ] Super Admin login, refresh restoration, logout and role permissions.
- [ ] Staff invitation, approval/rejection, profile photo and role scope.
- [ ] Student registration, duplicate-record handling, PIN setup/reset and passport photo privacy.
- [ ] Course/subject selection for the correct programme, level, session and semester.
- [ ] Assessment creation, question/answer security, approval and CBT package generation.
- [ ] Windows CBT Online, Offline and Both modes; import/export and retry recovery.
- [ ] Paper score entry and CBT score import without duplicate result records.
- [ ] C/A 20 + Exam 80 calculation and grade policy.
- [ ] Result moderation, approval, locking, publication and student-specific access.
- [ ] Notice Board Results and Individual Statement remain separate.
- [ ] Statement print/PDF on Android and desktop; physical A4 print.
- [ ] Admission letter retrieval and print.
- [ ] Attendance, timetable, fees, transcript, GPA/CGPA and notice workflows after implementation.
- [ ] RLS, API authorization, audit logs, backup integrity and restore drill.
- [ ] GitHub Actions build, validation and GitHub Pages publish.

## 9. Explicit non-goals for Phase 0

Phase 0 is an audit and stabilisation phase. It must not bulk-edit student records, replace curriculum, reset production, re-seed data, change official scoring rules, rotate credentials, or launch new finance/attendance tables before their requirements and schema ownership are approved.
