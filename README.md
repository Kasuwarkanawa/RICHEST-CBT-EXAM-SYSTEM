# RICHEST CBT & Examination Results System

**HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY KANO (RICHEST)**

Independent project repository: `Kasuwarkanawa/RICHEST-CBT-EXAM-SYSTEM`.

## Current implemented preview features
- One Super Admin control panel; admin email allowlist: `wizardmaster979@gmail.com`.
- Email + password form with no OTP. **Current password check is a frontend preview stub, not secure authentication.**
- Create examinations/tests, add MCQs, set duration/pass mark and assign candidate registration numbers.
- Candidate CBT entry by registration number only. No student, staff or provost portal.
- Timed MCQ preview with automatic submission and local scoring.
- Export a published exam as a RICHEST JSON package for transfer to an offline computer.
- Import that exam package into the CBT client; package includes correct answers and must be kept confidential.
- Export completed CBT results as a JSON transfer file and import matching records into the admin result register.
- Printable individual result slips, CSV result export and printable admission letter preview.
- Electron Windows NSIS installer is built by GitHub Actions and uploaded as the workflow artifact `RICHEST-CBT-Windows-Installer`.

## Offline package workflow (preview)
1. On the admin computer, register candidates and create an exam.
2. Add the MCQ questions and correct answers, assign candidates, then publish the exam.
3. In the Examinations table, choose **CBT package** for that exam. Keep the JSON file private; it contains the answer key.
4. Transfer the package to the Windows CBT computer using a USB drive or another approved method.
5. Open the installed RICHEST CBT app, choose **Open Candidate CBT Exam Entry**, import the JSON package, then enter the candidate registration number and start the assigned exam.
6. After the candidate submits, export the result transfer JSON from the candidate entry screen.
7. On the admin computer, open Results & Reports and import the result transfer file. Check the candidate and examination match before treating the record as official.

## Important limitations — not yet approved for official examinations
- The current web app uses browser `localStorage`. Admin and CBT computers do not share a central database.
- Exam package import/export is manual file transfer; LAN distribution and automatic result synchronization are not implemented.
- The admin password is currently only checked for non-empty input in the browser. Do not use a real confidential password or official student records.
- The offline package contains correct answers for local automatic scoring. Protect it from candidates before and during the examination.
- The current Electron shell is not a locked-down kiosk. Candidates may still access operating-system controls.
- No anti-cheating controls, signed exam packages, secure server-side time enforcement, central backups or audit logs are implemented.
- Grading policy remains subject to official school approval; no GPA/CGPA or grade boundaries are assumed.


## Local wireless-network CBT server (foundation added)
The repository now includes a Node.js LAN server in `server/index.cjs`. It is designed to run on one designated school computer connected to the school's wireless router. Candidate computers on the same Wi-Fi can reach the server at `http://<SERVER-LAN-IP>:47821`, even when the router has no internet connection.

### Start the local server
1. Install Node.js 20 or later on the designated server computer.
2. Download/clone this repository and run `npm install`.
3. Generate a password hash locally: `npm run server:hash -- "YOUR-STRONG-PASSWORD"` (use at least 12 characters). Copy the printed hash; do not put the password itself in a source file or GitHub.
4. Set environment variables in the server computer's terminal:
   - `RICHEST_ADMIN_EMAIL=wizardmaster979@gmail.com`
   - `RICHEST_ADMIN_PASSWORD_HASH=scrypt:<salt-hex>:<hash-hex>` (paste the generated value)
   - Optional: `RICHEST_PORT=47821`, `RICHEST_DATA_DIR=./richest-data`
5. Run `npm run server:start`. Allow Node.js through the computer's private-network firewall only.
6. Find the server computer's Wi-Fi IPv4 address (for example, `192.168.1.20`) and test `http://192.168.1.20:47821/api/health` from another device on the same Wi-Fi.

### LAN API foundation
- `GET /api/health`: local server health.
- `POST /api/admin/login`: email/password login; returns an 8-hour in-memory bearer session.
- `GET /api/admin/data`: authenticated admin data snapshot.
- `POST /api/admin/candidates`: add a candidate.
- `POST /api/admin/exams`: create/update an exam with MCQs and assigned registration numbers.
- `GET /api/candidate/exams?registrationNumber=...`: list published exams assigned to a registration number.
- `POST /api/candidate/attempt/start`: start an assigned exam; answer keys are not sent to the candidate.
- `POST /api/candidate/attempt/:attemptId/submit`: submit answers for server-side scoring.

### Current LAN foundation limitations
This is the first backend foundation, not a completed production deployment. The existing React admin and candidate screens have not yet been switched over to these API routes. The current exam import/export preview still exists separately. Online cloud synchronization, a LAN discovery screen, Windows server packaging, server-side auto-submit for abandoned attempts, TLS, role/audit administration UI, automated backup/restore, and full end-to-end multi-PC testing remain outstanding. Keep the school Wi-Fi private and restrict firewall access to the examination network. Candidate access by registration number alone is intentionally limited and is not strong identity verification.

## Build
- Web preview: `npm install` then `npm run build` (also checks local server JavaScript syntax).
- Local LAN server: `npm run server:start` after setting the admin password hash as described above.
- Windows installer: `npm run desktop:win`.
- GitHub Actions runs both web build and Windows installer packaging on pushes to `main`. Download the installer from the workflow run's Artifacts section.
