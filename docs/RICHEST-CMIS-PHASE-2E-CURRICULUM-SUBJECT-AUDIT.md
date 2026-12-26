# RICHEST CMIS Phase 2E — Curriculum and Subject Registry Audit

## Scope
This audit prepares the normalized curriculum and subject registry. It does not import data, create registry records, alter CBT subjects, or change student/results data.

## Production snapshot
Supabase project: `qqvbsykhkxwarsdjantc`.

At the inspected production snapshot:
- `cbt_courses`: 12 rows.
- `cbt_subjects`: 58 rows.
- `subjects`: 0 rows.
- `curriculum_mappings`: 0 rows.
- `semesters`: 0 rows.
- `programs`: 0 rows.
- `departments`: 0 rows.
- `faculties`: 0 rows.
- `academic_sessions`: 0 rows.

The existing CBT subject registry is populated and in use. It is keyed by course, level, academic_session, semester and subject_code. It must remain the operational source for existing CBT workflows until explicit, validated mappings are introduced.

## Existing normalized schema
- `subjects`: subject code/name/short name/type, credits, internal/external/total maxima, internal/external flags, active flag.
- `curriculum_mappings`: required batch, programme, regulation, semester and subject foreign keys; sequence number; elective and active flags. Unique key is batch + programme + regulation + semester + subject.
- `semesters`: globally unique semester number and display order (1–20), label, active flag.
- `batches`: unique label and unique start/end year pair.
- `regulations`: unique code, effective-from batch year, optional effective-to batch year, active flag.
- `programs`: normalized programme records linked to departments.
- `departments`: normalized department records, optionally linked to faculties.
- `faculties` and `academic_sessions`: recently introduced institutional masters.

All these normalized tables are currently empty in the audited snapshot. Their RLS is enabled and they are service-role managed; the browser must not access them directly.

## Existing CBT subject distribution
The 58 CBT subject rows are distributed as follows:
- CHEW: 100L (2025/2026 First Semester: 1; All Sessions Second Semester: 11), 200L (All Sessions First Semester: 9; Second Semester: 10), 300L (All Sessions First Semester: 9; Second Semester: 6).
- MLT: 100L, 2025/2026, First Semester: 1.
- Nursing Science: 100L, 2025/2026, First Semester: 7; 200L, 2025/2026, First Semester: 3.
- Pharmacy Technician: 100L, 2025/2026, First Semester: 1.

The CHEW `All Sessions` rows must not be automatically copied or rewritten as 2025/2026. Existing CBT subject IDs, assessment subject references, teacher allocations, student records and result history must be preserved.

## Data and academic-policy constraints
1. Do not infer faculty, department, programme, regulation, intake batch, semester catalogue or course-to-programme relationships from abbreviations alone.
2. Do not create placeholder curriculum subjects or populate the Basic Studies (BCH) curriculum. BCH subject details remain blank until officially supplied.
3. Preserve the existing 20/80 assessment policy in the CBT result pipeline: C/A 20 + Exam 80 = Total 100. Normalized subject maximum fields must be explicitly aligned to institutional policy before any result integration.
4. Distinguish academic session (e.g. 2025/2026) from student intake batch. They are not interchangeable.
5. A programme's duration in semesters does not itself authorize automatic semester creation or subject assignment.
6. Do not map existing `cbt_courses` or `cbt_subjects` to normalized IDs by name/code heuristics without a reviewed, one-to-one mapping report.
7. Do not migrate or reassign students, PINs, assessment scores, published results or teacher allocations as part of registry setup.

## Recommended implementation sequence
### 2E-1 — Registry API and UI
Add Super Admin-only server routes and responsive horizontal-nav UI for:
- Semester Register.
- Regulation Register.
- Intake Batch Register.
- Subject Master Register.
All operations should validate input, reject duplicate codes/keys, use the service-role backend only, and write audit events. Keep inactive records visible but unavailable for new curriculum mappings.

### 2E-2 — Curriculum Mapping
Add a separate Curriculum Mapping workspace requiring an active Programme, Regulation, Intake Batch, Semester and Subject. Support sequence, elective flag, and activation. Prevent duplicate mapping keys. Do not auto-create curriculum rows.

### 2E-3 — Compatibility mapping
Prepare a read-only comparison between existing CBT Courses/Subjects and normalized Programme/Subject/Curriculum records. Require explicit Super Admin confirmation per mapping and preserve all legacy identifiers. Do not perform bulk import without an approved mapping sheet.

### 2E-4 — Validation and release
Test role enforcement, RLS isolation, duplicate handling, inactive-parent handling, audit records, mobile/desktop layout, and backward compatibility with existing CBT assessments, teacher allocations, score entry, and results. Run build and validation CI before merge and deploy only merged main source.

## Security and migration posture
- No DDL or data migration was applied during this audit.
- No RLS policies or authenticated table grants were added.
- No production rows were inserted, updated or deleted.
- No legacy or CBT records were changed.
