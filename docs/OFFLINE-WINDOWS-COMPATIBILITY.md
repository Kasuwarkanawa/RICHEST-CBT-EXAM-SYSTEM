# RICHEST CBT Windows Offline Edition

## Intended installer matrix

| Windows version | OS architecture | Desktop runtime | Package |
|---|---:|---|---|
| Windows 7 SP1 | 32-bit | Electron 22.3.27 (legacy) | NSIS x86 |
| Windows 7 SP1 | 64-bit | Electron 22.3.27 (legacy) | NSIS x64 |
| Windows 8 / 8.1 | 32-bit | Electron 22.3.27 (legacy) | NSIS x86 |
| Windows 8 / 8.1 | 64-bit | Electron 22.3.27 (legacy) | NSIS x64 |
| Windows 10 | 32-bit | Electron 22.3.27 (legacy) | NSIS x86 |
| Windows 10 | 64-bit | Current Electron 45.x | NSIS x64 |
| Windows 11 | 64-bit | Current Electron 45.x | NSIS x64 |

Windows 11 is a 64-bit operating system; there is no supported Windows 11 32-bit installer target.

## Security note for legacy Windows

Electron 22 is the final Electron major release that runs on Windows 7, 8 and 8.1. That release line is end-of-life and no longer receives upstream security fixes. The x86 legacy runtime is also required for 32-bit Windows because current Electron releases no longer publish Windows ia32 binaries. Keep legacy installations disconnected from the internet and use Windows 10/11 64-bit for connected administrative work.

## Local data and CBT operation

The Windows desktop starts its own local service bound to the local computer. The application stores local records under Electron's per-user application data directory. The database file is encrypted with AES-256-GCM; its key is protected using Windows secure storage. USB backups use a separate user-created password, PBKDF2-SHA256 key derivation (310,000 iterations), and AES-256-GCM so they can be restored on a different Windows computer. The backup password is not stored in the file and cannot be recovered if lost. Local administrator credentials are stored as scrypt hashes. Student initial CBT PINs are 0000, are stored as scrypt hashes, and must be changed on first login.

Offline CBT package creation supports Examination, Test, Classwork and Assignment. Packages, assigned candidate lists, questions, answer keys, attempts and CBT results are saved locally. Candidate login and exam attempts do not require a cloud connection.

## Newly added local college records foundation\n\nThe offline local database includes local collections and administrator-authenticated APIs for faculties, departments, courses, subjects, academic sessions, student records, staff, finance records, attendance, timetable, documents and CMS posts. The desktop School Main Records workspace currently exposes Departments, Courses, Subjects, Academic Sessions, Student Records, Staff Records, Finance & Payments, Attendance and Timetable. Student records link to local CBT candidates with an initial PIN reset requirement. Staff records validate unique staff numbers and email addresses. Finance records validate positive amounts, payment statuses, and optional student registration references. Attendance entries validate student, date and status. Timetable entries validate course, weekday and start/end time. All these records are included in the encrypted database backup and restore envelope. Attendance and timetable are at an initial local-entry stage; bulk attendance sessions, approval workflows, timetable publishing/assignment and student-facing views remain to be implemented. Documents and CMS collections still need their full workflows and user interfaces.\n\n## Scope still required for full College Management System parity

This is the first offline conversion stage, not yet a complete offline copy of every online portal module. The remaining modules need local data models and local API handlers before they can be considered fully offline:

- Department, course, subject, curriculum and academic-session management.
- Complete student registration, profile, admission and document records.
- Staff and administrator records, roles and local permissions.
- Finance, invoices, bank accounts, payment receipts and allocations.
- Full attendance sessions, bulk class marking, approval and audit workflows; timetable publishing, department/course/level allocation, lecturer assignment and student-facing views.
- Official academic assessments, score entry, grade calculation, result approval, publication and statement printing.
- CMS, notice board, news, sample uploads and document issuer.
- Encrypted backup/restore and USB transfer for all of the above records. The current encrypted backup/restore endpoint covers the local CBT database only; it does not yet include the full college-management modules or external files.

Do not describe these remaining modules as offline-ready until their local persistence and offline tests are implemented.
