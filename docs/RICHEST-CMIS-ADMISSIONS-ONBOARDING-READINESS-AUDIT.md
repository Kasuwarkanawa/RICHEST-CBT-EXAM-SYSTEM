# RICHEST CMIS — Admissions and Student Onboarding Readiness Audit

**Audit date:** 26 December 2026  
**Environment:** Production Supabase project `qqvbsykhkxwarsdjantc` and GitHub Pages application  
**Scope:** Existing candidate records, self-registration, staff review, student portal activation, admission letters, and roster staging.  
**Safety:** Read-only audit. No production rows, student PINs, accounts, admission letters, or enrolments were changed.

## 1. Production record snapshot

| Record group | Current count / status |
|---|---:|
| Active CBT candidate records | 55 |
| Student self-registration requests | 0 |
| Admission letters | 2 Issued |
| Student roster staging records | 72 |
| Roster rows imported | 55 |
| Roster rows needing review | 16 |
| Roster draft rows | 1 |
| Previously identified unmatched roster rows | 17 |
| Previously identified duplicate registration numbers in roster staging | 7 |
| Normalized academic student records | 0 |
| Student-subject enrolment records | 0 |

The 55 active candidates are existing CBT student records, not new admission applicants. Prior production audit placed 42 in 100L and 13 in 200L, all in academic session/year 2025/2026. No 300L candidates were present in that snapshot.

All 55 current candidate records were missing date of birth, gender, phone number, email, and passport photo at this audit snapshot. Do not fabricate these fields or infer them from names.

## 2. Existing workflows found

### A. Public student self-registration

Backend route: `POST /public/student-registration`.

This is a re-registration / portal setup workflow for a person who already exists in `cbt_candidates`. It:
- verifies registration number, active status, official name, course, level, session and academic year against the existing candidate;
- requires a four-digit PIN, valid email, phone, passport image and selected curriculum subjects;
- stores the photo in the private `cbt-student-photos` bucket;
- hashes the PIN with a salt;
- creates a pending row in `cbt_student_registrations`.

It is **not** a full new-applicant admission application workflow. A new applicant cannot register unless a matching active candidate record already exists.

### B. Staff registration review

Routes:
- `GET /admin/academic/student-registrations`
- `PUT /admin/academic/student-registrations/:id`

Staff with the required `students` permission and assigned course/level scope can review requests. Approval creates a Supabase Auth account, activates/upserts the candidate record, links the student portal profile, and creates selected subject enrolments. The route removes the temporary PIN hash/salt from the registration request after decision and records an audit event.

Operational risk to address before expanding this workflow: approval crosses Auth user creation, candidate upsert, portal profile linking and subject enrolment. Failure at an intermediate step needs a visible reconciliation state and safe retry path. Do not approve duplicate requests to work around an uncertain partial result.

### C. Student Portal and admission letters

- The Student Portal PIN login uses `POST /student/portal-login`.
- For student-PIN access, the response includes issued admission letters belonging to that candidate.
- The portal displays academic information, finance information and issued admission letters from the same student session.
- The legacy `GET /student/admission-letter` route still uses Supabase Auth and `cbt_student_portal_profiles` email-linked identity.

The legacy email-auth route is a second access path. Keep it until all consumers and account parity are verified; do not delete it just because the visible duplicate Admission Letters navigation entry was removed. PR #155 fixed the student-facing Admission Letter Portal to use the PIN login flow. PR #164 consolidated the duplicate visible navigation while preserving legacy code.

## 3. Duplicate surfaces and disposition

| Surface | Finding | Decision |
|---|---|---|
| Student Portal vs Admission Letter Portal | Both can expose student admission-letter information through different login contracts | One visible Student Portal is canonical; keep the legacy authenticated endpoint temporarily for compatibility; remove only after consumer audit |
| Student Records vs Student Registration & Subjects | Staff registration review and student profile management overlap in purpose but have distinct actions | Student Records is the staff-facing canonical entry; keep self-registration as a separate student-facing workflow |
| Candidate register vs normalized academic Students table | Existing CBT candidate identity and future normalized academic enrolment are not yet synchronized | Keep both data models during staged migration; no blind import or destructive replacement |
| Roster staging vs live candidates | 17 unmatched and 7 duplicate registration numbers were previously identified in staging | Keep staging separate; require row-by-row review and reconciliation before import |
| Admission letters vs admission applications | Issued-letter records exist, but no dedicated applicant/application tables were found in the production public schema inventory | Do not treat an issued letter as a complete admissions application lifecycle |

## 4. Gaps before a full Admissions module

1. No dedicated applicant/application master table was found.
2. No documented application-number generation, application fee, screening checklist, admission decision history, offer acceptance, or applicant-to-student conversion lifecycle was found.
3. Student registration is constrained to existing active candidates; it is not a new-applicant intake workflow.
4. The current student registration table has zero production requests, so approval and failure-recovery paths have not been exercised against real pending requests.
5. Existing candidate profile data is incomplete: 55/55 missing DOB, gender, phone, email and photo in this snapshot.
6. Normalized academic Students and student-subject enrolments remain empty; do not assume a successful CBT candidate account is a fully normalized academic enrolment.

## 5. Safe next implementation plan

**Step A — Student Records readiness**
- Provide a single verification queue for candidate identity, contact details, date of birth, gender and private photo.
- Show missing fields and verification status clearly.
- Keep PINs, hashes, salts and authentication secrets out of all tables and exports.
- Retain role/course/level scoping and Super Admin-only sensitive actions.

**Step B — Registration review hardening**
- Add explicit processing states and reconciliation visibility for partial approval outcomes.
- Add safe idempotency checks for Auth account creation and portal profile linking.
- Add a clear review history with actor, decision, note and timestamp.
- Test approve/reject, duplicate submit, existing Auth email, partial failure and retry using disposable test records only.

**Step C — New Applicant Admissions (separate design)**
- Design applicant, application, document, screening, decision, offer and acceptance entities only after the College confirms the official admission requirements and fee rules.
- Keep applicant IDs distinct from student registration numbers until an authorised admission decision converts the applicant.
- Link a successful applicant to the existing student/candidate model through an audited conversion process; never auto-create CBT access before admission approval.

**Step D — Academic enrolment integration**
- Only after official intake batch and academic regulation are confirmed, map accepted students into normalized academic student and curriculum enrolment tables.
- Do not use the academic session label as an intake batch.
- Do not auto-import the 72 roster staging rows.

## 6. Explicit non-changes

This audit did not:
- insert, update, merge or delete students, candidates, roster drafts, admission letters or registrations;
- create fake DOB, gender, email, phone, photos, applicants or admissions decisions;
- expose private photo paths, PIN hashes, salts or account credentials;
- change RLS, grants, API routes, permissions, CBT packages, scores or published results.

## 7. Source references

- PR #153 — Student Profile Verification.
- PR #154 — College Operations audit and admission/registration inventory.
- PR #155 — Student Admission Letter Portal PIN authentication fix.
- PR #163 — CPanel duplicate-feature audit and consolidation.
- PR #164 — Student Records and duplicate CPanel navigation consolidation.
- Current source: `supabase/functions/richest-cbt/index.ts`, `src/StudentPortal.tsx`, `src/StudentAdmissionPortal.tsx`, `src/AcademicWorkspace.tsx`.
