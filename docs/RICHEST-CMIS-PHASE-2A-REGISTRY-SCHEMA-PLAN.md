# RICHEST CMIS Phase 2A — Academic Registry Schema Plan

**Status:** Design proposal; not applied to production.  
**Production project:** `qqvbsykhkxwarsdjantc`  
**Baseline branch:** `main` at `03e33ff4a72aed1779121892bce141871af78126`  
**Scope:** Faculty, Department, Programme, Academic Session, and Semester registry foundations.

## 1. Safety decision

The production schema already contains normalized `departments`, `programs`, `regulations`, `batches`, and `semesters` tables. The latest live schema inspection reports zero rows in the normalized academic tables. There is no `faculties` table and no `academic_sessions` table.

Do not create replacement tables for departments, programmes, regulations, batches, or semesters. Extend the existing normalized model. Do not copy CBT data or roster drafts into normalized student tables as part of this phase.

The production migration ledger currently contains 43 entries while the repository contains fewer SQL migration files, with migration names that do not all match. Do not run `db reset`, blind `db push`, or edit migration history. Before a production DDL migration, reconcile the actual SQL migration files against the live ledger and confirm the intended migration version is absent.

## 2. Existing normalized registry

| Table | Current role | Proposed treatment |
|---|---|---|
| `departments` | Department code, name, short name, status | Retain; add nullable `faculty_id` only after migration review |
| `programs` | Programme code/name, degree type, duration, department FK | Retain; no duplicate programme master |
| `regulations` | Regulation code and effective batch-year range | Retain; keep distinct from academic sessions |
| `batches` | Student intake/cohort year range | Retain; do not rename or repurpose as academic sessions |
| `semesters` | Semester number, label, display order | Retain; do not create a second semester catalogue |
| `curriculum_mappings` | Programme/regulation/batch/semester/subject mapping | Retain; preserve all current foreign-key relationships |
| `students` | Legacy normalized student identity and academic FKs | Do not bulk-import or mutate in this phase |

CBT catalogue data in `cbt_courses` and `cbt_subjects` remains the operational source for the current CBT workflows. It must not be silently merged with normalized `programs` and `subjects`.

## 3. Proposed additive model

### 3.1 Faculties

Proposed new table: `public.faculties`.

- `id uuid primary key default gen_random_uuid()`
- `code text not null unique`
- `name text not null`
- `short_name text not null default ''`
- `status text not null default 'ACTIVE'`, constrained to `ACTIVE` or `INACTIVE`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

Add `departments.faculty_id uuid null references faculties(id)`. Keep it nullable during rollout so no existing department requires a guessed faculty assignment. Make it mandatory only in a later approved data-quality migration after all official department-to-faculty mappings are confirmed.

### 3.2 Academic sessions

Proposed new table: `public.academic_sessions`.

- `id uuid primary key default gen_random_uuid()`
- `code text not null unique` (for example, `2025/2026`)
- `label text not null`
- `start_date date null`
- `end_date date null`
- `status text not null default 'PLANNED'`, constrained to `PLANNED`, `ACTIVE`, or `CLOSED`
- `is_current boolean not null default false`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

A partial unique index should enforce at most one current session. Date ordering should be validated when both dates are supplied. The table should not be seeded with 2025/2026 until the College confirms its official start/end dates and which session is current.

Academic session is not the same concept as a student batch/intake. Keep `batches` and `academic_sessions` separate.

### 3.3 Semester catalogue

Continue using `public.semesters`. Do not duplicate it or impose a universal two-semester assumption. Existing rows and constraints remain authoritative until the College confirms its semester structure.

## 4. Access-control model

- Keep all new tables in `public` with RLS enabled.
- Do not grant `anon` or `authenticated` direct table access as a shortcut.
- Continue routing reads and writes through the authenticated Edge Function, using the service role only on the server.
- Require an explicit `super_admin` role check for Faculty, Department, Programme, Academic Session, and Semester master-data mutations.
- Keep all authorization checks server-side; hiding navigation items is not authorization.
- Record create/update/deactivate actions in the existing audit mechanism.
- Do not add blanket RLS policies merely to silence the Security Advisor. The existing service-role-only pattern must be preserved unless a separately reviewed user-scoped access path is designed.

## 5. Implementation sequence

1. **Migration reconciliation:** compare all repository SQL files with the live 43-entry ledger; identify missing, renamed, or combined migration content. No ledger edits.
2. **Schema-only migration:** create `faculties` and `academic_sessions`; add nullable `departments.faculty_id`; add constraints, indexes, timestamps, RLS, and explicit grants/revokes. No data backfill.
3. **Server endpoints:** Super Admin-only list/create/update/deactivate routes for faculties and academic sessions; add faculty assignment to department routes. Validate unique codes, status transitions, date order, and current-session uniqueness.
4. **Registry UI:** add Faculty and Academic Session management to the existing Super Admin Academic Registry. Reuse current horizontal navigation and responsive layout; no sidebar.
5. **Department and Programme integration:** show faculty association and normalized programme metadata without replacing the current CBT course catalogue.
6. **Verification:** test Super Admin allow path, every non-Super-Admin deny path, duplicate codes, invalid date ranges, current-session uniqueness, audit events, and existing CBT/score/result flows.
7. **Data mapping:** only after College-approved source mappings and a verified backup. Never auto-import the 72 roster staging rows or infer missing BCH/ND programme metadata.

## 6. Release gates

A production migration is not ready until all of the following are true:

- Migration history has been reconciled against the live database.
- The exact SQL diff has been reviewed and is additive.
- A backup/restore point and rollback plan are confirmed.
- New tables have RLS enabled and no unintended Data API grants.
- Edge Function authorization tests cover Super Admin and non-Super-Admin roles.
- Existing CBT catalogue, assessments, packages, 20/80 results, student profiles, and staff workflows pass regression checks.
- No existing IDs, PINs, marks, published results, or roster drafts are changed.

## 7. Explicit non-goals

This phase does not create sample faculties, invent department assignments, create missing programme curricula, change student registration, migrate student records, change grading, or alter CBT and result publication workflows.

## 8. Current production observations

The refreshed production inspection confirms the normalized academic registry tables are empty. The normalized `departments`, `programs`, `regulations`, `batches`, and `semesters` tables exist with their current constraints and foreign keys. The live migration ledger contains 43 entries. Security Advisor currently reports RLS-enabled tables without policies and leaked-password protection disabled; these findings require targeted review, not blanket policy grants or unrelated schema changes.
