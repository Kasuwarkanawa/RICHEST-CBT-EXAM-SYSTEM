# RICHEST CMIS — Student Registry Readiness and Curriculum Session Controls

Audit date: 2026-12-26  
Production project: `qqvbsykhkxwarsdjantc`

## Safety

Read-only SQL checks only. No student, roster, course, subject, curriculum, assessment, score, result, schema, or migration-ledger records were changed.

## Student roster staging

Exact production inventory:

| Roster state | Level | Rows |
|---|---|---:|
| imported | 100L | 42 |
| imported | 200L | 13 |
| needs_review | 100L | 16 |
| draft | 100L | 1 |
| **Total** | | **72** |

All 72 draft rows have a registration number, full name, level and course_id. 55 rows contain an address. No duplicate registration-number groups were found among the 55 current CBT candidates.

The roster draft schema has no date-of-birth, academic-session, programme-regulation, batch, or semester columns. The normalized `students` table requires DOB and non-null academic foreign keys. Therefore:
- Do not copy roster drafts directly into `students`.
- Do not infer DOB, regulation, semester or academic batch.
- Keep 16 `needs_review` rows and the one `draft` row in staging until an authorised reviewer resolves them.
- Imported roster state is not proof that every normalized academic identity field exists.
- Design an explicit review/import workflow with duplicate detection and a row-level audit trail.

## CBT candidate identity

- 55 current candidates.
- Zero duplicate registration-number groups.
- Current candidate records include session, academic year, contact fields and account/PIN security fields.
- Preserve candidate UUIDs and existing authentication/PIN state.
- Any bridge to normalized `students` must be deterministic and reversible, keyed by a verified registration-number mapping plus explicit source UUID references. Never reset PINs as a side effect of academic registry import.

## Course metadata readiness

Of 12 courses, 10 have all five metadata fields populated: faculty name, department code, official programme code, qualification and duration. Two records need authoritative review:

| Course code | Missing metadata |
|---|---|
| BCH | Faculty, department code, official programme code, qualification, duration |
| ND | Faculty, department code, official programme code, qualification, duration |

Do not fill these fields from assumptions. BCH is the Basic Studies placeholder and its curriculum fields must remain blank until official details are supplied. ND refers to Nutrition and Dietetics in the college catalogue; confirm its approved faculty, department code, qualification, official programme code and duration before changing production.

## Curriculum session distribution

The active subject catalogue currently contains:
- CHEW: 46 active subjects across 100L, 200L and 300L; most are labelled `All Sessions`, with one 100L 2025/2026 subject.
- ND-NS: 10 active subjects for 2025/2026 across 100L and 200L.
- MLT: 1 active subject for 100L 2025/2026.
- PT: 1 active subject for 100L 2025/2026.
- Other listed courses have no active subjects in the current snapshot.

`All Sessions` is a legacy wildcard, not a real academic session. Preserve its current display and compatibility behavior until a controlled curriculum-version migration defines how wildcard subjects map to a particular session. Never duplicate those subjects into 2025/2026 automatically.

## Student Registry implementation gates

1. Define a normalized student identity bridge with source candidate UUID and unique verified registration number.
2. Add an explicit missing-data queue for DOB, regulation, batch and current semester.
3. Require Super Admin or authorised Admissions Officer review before final import.
4. Keep roster staging statuses and import audit events; no automatic promotion from draft/needs_review.
5. Detect duplicate candidate, normalized student and roster identities before writes.
6. Preserve PIN hashes, PIN lock state, profile photos and current candidate portal access.
7. Test import, rollback and duplicate prevention on staging with representative 100L/200L/300L cases.
8. Only then execute a production migration with a verified backup and reconciliation report.

## Explicit non-actions

- No data import or update.
- No course metadata guesses.
- No curriculum session conversion.
- No student PIN or authentication changes.
- No new production schema objects.
