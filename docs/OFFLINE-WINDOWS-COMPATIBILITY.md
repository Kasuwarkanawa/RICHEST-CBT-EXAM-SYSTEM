# RICHEST College Management System — Offline Windows Edition

## Intended Windows installer matrix

| Windows version | OS architecture | Desktop runtime | Package |
|---|---:|---|---|
| Windows 7 SP1 | 32-bit | Electron 22.3.27 (legacy) | NSIS x86 |
| Windows 7 SP1 | 64-bit | Electron 22.3.27 (legacy) | NSIS x64 |
| Windows 8 / 8.1 | 32-bit | Electron 22.3.27 (legacy) | NSIS x86 |
| Windows 8 / 8.1 | 64-bit | Electron 22.3.27 (legacy) | NSIS x64 |
| Windows 10 | 32-bit | Electron 22.3.27 (legacy) | NSIS x86 |
| Windows 10 | 64-bit | Current Electron | NSIS x64 |
| Windows 11 | 64-bit | Current Electron | NSIS x64 |

Windows 11 is a 64-bit operating system; there is no supported Windows 11 32-bit target. This matrix describes intended build targets, not verified compatibility. Each installer must be built and tested on the corresponding Windows version and architecture before release.

## Legacy Windows security

Electron 22 is end-of-life and no longer receives upstream security fixes. It is the legacy runtime target for Windows 7, 8 and 8.1 and 32-bit Windows 10. Keep those installations offline and use a supported Windows 10/11 64-bit computer for connected administrative work.

## Offline architecture and data protection

The desktop edition starts its own local service and stores its database under the Windows user's application-data directory. The service is bound to the local computer. The offline mode must not require Supabase, a cloud API, or an internet connection for local operations.

The local database is encrypted with AES-256-GCM and its key is protected by Windows secure storage. Portable backups use a separate password, PBKDF2-SHA256 (310,000 iterations), and AES-256-GCM. The password is not stored in the backup; a lost password makes that backup unrecoverable. The encrypted portable backup covers local database collections and attached document files. Document attachments are limited to PDF, JPEG, PNG and WebP, up to 8 MB per file; the encrypted backup packages those files with their issuer records and restores them together. A backup is rejected if a registered attachment is missing or has an invalid file signature.

Local administrator credentials and student PINs are stored as scrypt hashes. Newly created student CBT accounts use initial PIN 0000 and require a PIN change on first login.

## Implemented offline foundations

- Local administrator setup, login and authenticated local APIs.
- CBT examination, test, classwork and assignment package management, candidate assignment, student PIN authentication, attempts and result storage.
- School Main Records: departments, courses, subjects, academic sessions and student records.
- Staff records with unique staff number/email validation, staff login provisioning, forced first-login password changes, password reset and account deactivation.
- Approved admission application conversion into a student record and linked CBT candidate, with the initial PIN 0000 flagged for mandatory change at first login.
- Finance/payment records with amount, status and student-reference validation; editable local school bank details and generated, uniquely numbered invoices linked to student/payment records, with the invoice retaining its payment status at generation time.
- Attendance record entry with student, date and status validation.
- Timetable record entry with course, weekday and valid start/end time checks.
- Official academic result entry using the institutional policy: C/A out of 30 plus semester examination out of 70, total out of 100. Grade bands: A 70–100, B 60–69, C 50–59, D 45–49, E 40–44, F 0–39.
- Academic result draft, submit-for-approval, approve/reject workflow, credit-unit weighted semester GPA and cumulative CGPA, and printable student statement.
- Password-protected encrypted database backup and restore, with integrity/authentication checks before existing data is replaced.
- Offline CBT Coordinator workspace with candidate/assessment registers, live attempt monitoring, pause/resume/suspend controls and malpractice alert dismissal.
- Lecturer subject allocation and a restricted Lecturer dashboard. Lecturer access is filtered server-side to allocated subjects, linked courses/students, matching timetable entries and results for allocated subject IDs; result editing/approval and CBT/finance administration are denied.

## Remaining work before full offline portal parity

This branch is a staged offline conversion, not yet a complete offline copy of every online College Management System module. The following workflows still need implementation and end-to-end verification:

- Public offline new-applicant application form, supporting-document upload, screening and admission offer/letter generation.
- Remaining staff dashboards and workflows for Admin Officer, Exam Officer, Admissions Officer, Accounts Officer and Cashier need further end-to-end verification. Lecturer and CBT Coordinator have dedicated offline workspaces; role-specific access for all roles still needs a complete security review.
- Complete finance workflow: student-facing invoices and account details, payment approval/role separation, fee allocation and reconciliation. The local administrator bank-details and invoice-generation APIs are implemented; invoice presentation and full role-based approval remain to be completed.
- Full attendance sessions, bulk class marking, approval and student-facing attendance views.
- Timetable upload, approval, publication, department/course/level allocation, lecturer assignment and student-facing views.
- Curriculum import and complete academic course/subject allocation workflows.
- CMS/news/notices, sample uploads and complete public/student document access; the local Document Issuer now supports PDF/JPEG/PNG/WebP upload, authenticated preview/download, and encrypted backup/restore of attachments.
- Complete student and staff dashboards, profile editing, notifications and offline document access. Lecturer and CBT Coordinator dashboards are now integrated, but other staff workflows remain incomplete.
- Portable backup/restore of other uploaded files and external assets beyond Document Issuer attachments.

Do not describe these outstanding modules as offline-ready until their local persistence, permissions, UI and offline tests are complete.

## Build and release gates

The normal CI web build does not generate Windows installer artifacts. The Windows installer jobs run only when an authorized Super Admin starts the build workflow with installer generation enabled. A successful web build is not proof that a Windows installer was generated.

Before release, build one consolidated College Management System installer package (not separate module installers), verify installation/uninstallation and database persistence, and test the supported Windows/architecture matrix on actual operating systems. Preserve the existing online production portal and its URL; the offline desktop build is a separate release target.
