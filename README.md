# RICHEST CBT & Examination System

**HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY, KANO (RICHEST)**

- Website: https://kasuwarkanawa.github.io/RICHEST-CBT-EXAM-SYSTEM/
- Repository: https://github.com/Kasuwarkanawa/RICHEST-CBT-EXAM-SYSTEM

## Application structure

- The GitHub Pages website provides the public homepage, the Super Admin control panel, and permission-scoped workspaces for approved staff roles.
- The public website includes student self-registration, a registration-number and 4-digit-PIN student portal, and an admission-letter portal.
- The current student portal provides a personal/academic profile, registered-subject information, financial account information (invoices, verified payments, receipts, balances and printable statements), issued admission letters, approved attendance history, the published weekly timetable, current programme/level notices, and published academic results across available sessions and semesters.
- Students authenticate with registration number and 4-digit PIN. Parent scratch-card access remains read-only and does not expose student-only account controls. The portal shows only published timetable/notices/results and approved/locked attendance records. Students sit CBT examinations through the RICHEST Windows CBT application.
- The Windows application uses an internal, loopback-only service for local persistence. Its database file is encrypted with AES-256-GCM; the encryption key is protected by the operating system's secure storage. The service is not a school network server and does not require LAN, Wi-Fi addresses, or a school server address.
- Online records use the secure RICHEST CBT cloud API. The CBT database tables are separate from the existing Result Portal tables.

## Windows installer modes

The GitHub Actions workflow **Build RICHEST CBT** supports three installer modes:

1. **Offline** — the CBT application stores candidates, exams, answers, and results on that Windows computer. It does not need internet or a school network.
2. **Online** — the CBT application uses the normal internet connection and the secure cloud API.
3. **Both** — the application uses cloud services when available and can use its local CBT data package and local storage when offline. Cloud attempts are retained locally while connectivity is interrupted and can be retried when internet access returns.

The selected mode is embedded in the Windows installer at build time. A push to `main` runs the web build and tests; it does **not** build a Windows installer. Installer jobs run only through manual workflow dispatch when `build_installers` is explicitly enabled. Keep that option disabled until every module has been completed, tested, and formally accepted.

## Assessment approval and CBT packages

- Saving a Classwork, Test (CA), or Semester Exam creates a package request in **Pending Approval**.
- The Super Admin reviews and approves the assessment in **CBT Packages**. An assessment cannot be packaged before approval.
- Use the built-in CBT Question Builder in the assessment form to enter each question, five answer options (A–E), and mark the correct option. The answer key remains protected in the admin database and is excluded from the online student question screen.
- Package generation selects active students matching the assessment course and level, then includes each student's registration number, name, course, level, session, academic year. It also includes exam instructions, timer, questions, answer key, operating mode, and target Windows versions.
- The generated JSON is the assessment data package. Import it into the installed RICHEST CBT desktop application before the students start. The executable installer is downloaded separately from the GitHub Actions artifacts.
- Online packages use the normal internet connection and cloud API; Offline packages use local computer storage; Both supports the online and offline application modes.

## Windows compatibility

- **Windows 10/11:** modern installer built with the current Electron runtime.
- **Windows 7/8/8.1:** separate legacy installer built with Electron 22. Electron 22 is end-of-life and no longer receives security fixes. Use only on isolated legacy computers after the College formally accepts the security risk. It is not recommended for internet-connected or sensitive live examinations.
- These installer artifacts target 64-bit Windows. A successful CI package build does not prove compatibility with every physical PC; test on the actual school computers before an examination.

## Offline data transfer

- An administrator can export candidates and published examinations as a CBT data package.
- Sign in to the Windows application's local administrator workspace, open System Settings, and import that package before the examination. Students cannot import or replace examination packages from the student entry screen.
- Each offline computer stores its own attempts and results; offline computers do not automatically share records.
- For offline administration, the College administrator must sign in from the Windows application with the authorised administrator email and create the local password-protected administrator profile before students use that computer. Do not leave first-time setup for students.
- From the signed-in local administrator's Results Centre, export completed offline results and import the result-transfer JSON file into the website's Results Centre.
- Review imported results before treating them as official school records.

## Database migration history

- The connected Supabase project already contains historical migrations that are not all represented by the SQL files in this repository. The current live history contains 27 applied versions, while this checkout contains 16 historical migration files before this change and 17 after it.
- Do not run a database reset or assume this repository alone can recreate the current production schema. Reconcile the historical migration baseline with `supabase db pull` and review it before creating a fresh environment.
- CBT schema changes in this repository are restricted to `cbt_*` tables and the `cbt-student-photos` bucket. Existing Result Portal tables are not changed by the CBT hardening migration.

## Online administration and security

- The web dashboard supports the Super Admin and approved staff roles. Student portal login uses the registration number and 4-digit PIN; the student portal exposes only the student-facing profile, subject, finance, and admission-letter features described above. CBT examination entry remains in the Windows application.
- Candidate records are returned through the authenticated Edge Function. Direct candidate table access is restricted to non-credential columns, and direct exam-table access is revoked so answer keys are not exposed through PostgREST.
- Student passport photos are stored in a private Storage bucket. The Edge Function uploads them after verifying the official student record and returns short-lived signed URLs only to authorised staff.
- The first administrator account is restricted to the authorised college administrator email.
- First-time account creation may require confirming the email verification link if Supabase email confirmation is enabled. No OTP is used.
- Student exam payloads exclude correct-answer fields. Scoring is performed by the cloud service for online attempts. Each cloud attempt receives a random session token; subsequent answer, activity, recovery and submission requests must present that token.
- CBT tables have Row Level Security enabled and direct public/authenticated table access revoked. Privileged RLS scope helpers live in the non-exposed `cbt_private` schema, with execution restricted to authenticated sessions. The Edge Function accesses CBT data with its server-side service role key; that key is never placed in the website or Windows client.
- Live remote monitoring and pause/suspend controls require internet connectivity. Offline-only exams cannot be monitored remotely.

## Build and verification

The GitHub Actions workflow runs automated validation and builds the website on the normal push/PR path. Windows installer packaging is a separate manual workflow dispatch and must be explicitly enabled with `build_installers`. A successful CI build does not prove installer compatibility or replace a real installation and supervised examination test on the College's Windows computers. Each Windows installer embeds its selected mode (Offline, Online, or Both) during packaging.

Installer artifacts are retained by GitHub Actions for 30 days. Open the repository's Actions tab and download **RICHEST-CBT-Windows-10-11** or **RICHEST-CBT-Windows-7-8-8.1-Legacy** from the successful **Build RICHEST CBT** run.

## Live environment and migration safety

- The connected Supabase project currently reports 27 recorded migration versions. This repository tracks 17 versioned migration files; older history is not fully represented here.
- The `20261209210000_harden_cbt_rls_and_private_student_photos.sql` hardening SQL has been applied directly to the live schema. Direct SQL execution does not add a row to `supabase_migrations.schema_migrations`; the live migration history therefore still needs controlled reconciliation.
- Do not run `supabase db reset` or `supabase db push` until the remote/local migration histories have been reconciled and reviewed. The migration is idempotent, but that does not replace history reconciliation.
- Supabase Auth's leaked-password protection remains disabled at project level. Enable it in the Supabase Dashboard under Authentication password security if available for this project.
