# RICHEST Official Academic Catalogue — Normalization and Mapping

Status: design reference for Phase 2; not a database seed script.  
Source: official catalogue supplied by the College owner on 2026-12-24.

## Authoritative faculty and department structure

| Faculty | Department | Department code | Programme code | Award / qualification | Duration |
|---|---|---|---|---|---:|
| Faculty of Nursing and Midwifery | Nursing Science | NS | ND-NS | ND | 3 years |
| Faculty of Nursing and Midwifery | Midwifery | MW | ND-MW | ND | 3 years |
| Faculty of Community Health Sciences | Community Health | CHE | CHEW | Diploma | 3 years |
| Faculty of Community Health Sciences | Community Health | CHE | JCHEW | Certificate | 2 years |
| Faculty of Community Health Sciences | Public Health Technology | PH | PH | ND | 3 years |
| Faculty of Allied Health Sciences | Medical Laboratory Technology | MLT | MLT | ND | 3 years |
| Faculty of Allied Health Sciences | Pharmacy Technician | PHT | PHT | Diploma | 3 years |
| Faculty of Allied Health Sciences | Environmental Health Technology | EVH | EVT | ND | 3 years |
| Faculty of Allied Health Sciences | Health Information Management | HIM | HIM | ND | 2 years |
| Faculty of Allied Health Sciences | Dental Health Therapy | DNT | DNT | ND | 3 years |

The catalogue has 3 faculties, 9 distinct departments and 10 programme offerings (Community Health has CHEW and JCHEW). The same department may own multiple programmes. Programme duration in the existing normalized `programs` table is measured in semesters; conversion for this catalogue is years × 2, yielding 6 semesters for 3-year programmes and 4 semesters for 2-year programmes.

## Curriculum content supplied

| Programme | Supplied course codes |
|---|---|
| ND-NS | NUR 101, ANA 101, PHS 101, BIO 101, CHM 101, GNS 101, CLN 101, NUR 201, MCB 201, CLN 201 |
| CHEW | CHE 101 |
| MLT | MLT 101 |
| PHT | PHT 101 |

The user supplied course details including units/levels/semester/type in the original catalogue. Those details must be carried over verbatim from the authoritative source before any subject seed. Do not invent subjects for programmes where the catalogue explicitly says none added yet. Do not replace the existing CHEW curriculum; preserve it and add only the separately supplied CHE 101 entry as already done.

## Existing production catalogue — mapping must be explicit

Current CBT domain has 12 courses and 58 subjects. The following names/codes are not automatically interchangeable with the official catalogue:

- `ND` currently denotes Nutrition and Dietetics; it is not the same as `ND-NS` or `ND-MW`.
- `PT` and `PHT` both appear in the current CBT course list; the official programme code is `PHT` (Pharmacy Technician). Do not merge these two course records or change their IDs without reviewing their current subjects and historical references.
- `DHT` and `EHT` are existing CBT course codes, while the official catalogue uses `DNT` for Dental Health Therapy and `EVH` as department code with `EVT` programme code for Environmental Health Technology. Treat these as possible legacy aliases only, not confirmed equivalences.
- `BCH` (Basic Studies) and other existing courses not listed in the official 10 programme offerings must remain intact. They may be foundation/special records and must not be deleted or silently recategorized.
- `CHEW`, `MLT`, `PHT`, `ND-NS`, and `ND-MW` are plausible exact programme matches, but each link still requires a uniqueness and curriculum review.

## Normalized schema target using existing production tables

Production already has empty normalized tables `departments` and `programs`. The intended mapping is:

1. Add a normalized `faculties` master table with stable UUID, unique code, name, status and timestamps.
2. Add nullable `faculty_id` to `departments` referencing `faculties`; retain current department IDs and columns.
3. Populate the 3 faculties and 9 departments from the table above, using the department codes shown.
4. Populate 10 programme rows in existing `programs`, with `department_id`, exact programme code, name, award/degree type, and duration in semesters.
5. Add nullable bridge FKs from CBT courses to normalized programmes only after exact code/name matching and duplicate checks. Preserve every existing `cbt_courses.id`, `cbt_subjects.id`, and historical reference.
6. Build registry API/UI through the existing Super Admin CPanel and Edge Function service-role boundary. Do not grant broad direct table access to authenticated users.

## Explicit exclusions and release gates

- Do not create an academic session record from `All Sessions`; preserve it as a legacy wildcard until compatibility behavior is implemented.
- Do not bulk-create students from roster drafts. Student identity requires verified admission data and mandatory normalized foreign keys.
- Do not import subjects for MW, JCHEW, PH, EVT, HIM or DNT until the official course details are supplied.
- Do not map BCH, ND (Nutrition and Dietetics), DHT, EHT or PT by guesswork.
- Before migration, reconcile SQL effects of production-only migration ledger entries with repository migrations; rehearse against staging; confirm constraints, RLS, grants, rollback, and idempotency.
- Seed data must be idempotent and use stable natural keys; migration must not drop/rename existing objects or rewrite migration history.
