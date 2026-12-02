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


## School wireless-network CBT server
The repository now includes a Node.js Local Server in `server/index.cjs`. It serves the built website and CBT API from one designated school computer. When all computers connect to the same Wi-Fi router, the website and CBT can be used locally without internet access.

### First-time server setup
1. Install Node.js 20 or later on the designated server computer.
2. Download/clone this repository and run `npm install`.
3. Build the web app: `npm run build`.
4. Generate an admin password hash locally: `npm run server:hash -- "YOUR-STRONG-PASSWORD"` (at least 12 characters). Copy the generated `scrypt:...` hash; do not put the plain password or hash in GitHub.
5. Set these environment variables in the server computer's terminal:
   - `RICHEST_ADMIN_EMAIL=wizardmaster979@gmail.com`
   - `RICHEST_ADMIN_PASSWORD_HASH=scrypt:<salt-hex>:<hash-hex>` (paste the generated value)
   - Optional: `RICHEST_PORT=47821`, `RICHEST_DATA_DIR=./richest-data`
6. Run `npm run server:start` and allow Node.js through the computer's private-network firewall.
7. Find the server computer's Wi-Fi IPv4 address, then open `http://<SERVER-LAN-IP>:47821` on the admin computer and candidate computers. The Local Server serves the website itself; no internet connection is required on the school Wi-Fi.
8. On the admin sign-in screen, enter the same Local Server address, admin email and password. Candidate entry uses the same server address and registration number.

### LAN API foundation
- `GET /api/health`: server health.
- `POST /api/admin/login`: email/password authentication; issues an 8-hour in-memory bearer session.
- `GET /api/admin/data`: authenticated central candidates, exams, results and audit snapshot.
- `POST /api/admin/candidates`: add a candidate.
- `POST /api/admin/exams`: create/update an assessment, questions and candidate assignments.
- `GET /api/candidate/lookup?registrationNumber=...`: validate candidate and list assigned published exams.
- `POST /api/candidate/attempt/start`: start an assigned assessment; answer keys are not sent to the candidate.
- `POST /api/candidate/attempt/:attemptId/answer`: save each selected answer to the server.
- `POST /api/candidate/attempt/:attemptId/submit`: submit for server-side scoring; the server also auto-submits at the deadline.

### Current limitations — not yet approved for official examinations
- The React admin and candidate flows are being connected to the Local Server; verify each workflow on multiple school computers before using official examinations.
- The Local Server database currently uses a local JSON file in the server computer's data directory. Backups, recovery testing and database hardening remain required.
- Admin sessions are held in server memory and expire after eight hours; restarting the server invalidates active sessions and in-progress attempt state.
- Online synchronization to an internet-hosted central system is not implemented yet. The current Local Server works offline on the school's Wi-Fi.
- Use a private WPA2/WPA3-protected school network and restrict the server firewall to that network. LAN traffic is currently HTTP, not TLS; do not expose this server to the public internet.
- Candidate access by registration number alone is intentionally limited and is not strong identity verification.
- The Windows CBT installer is built separately by GitHub Actions; the LAN server currently requires Node.js and a separate server start command on the designated computer.
- No locked-down kiosk mode, anti-cheating controls, signed exam packages or verified backup/restore process are implemented.
- Official grade boundaries, GPA/CGPA rules and course-unit policy remain subject to College approval.

## Build
- Web preview: `npm install` then `npm run build` (also checks local server JavaScript syntax).
- Local LAN server: `npm run server:start` after setting the admin password hash as described above.
- Windows installer: `npm run desktop:win`.
- GitHub Actions runs both web build and Windows installer packaging on pushes to `main`. Download the installer from the workflow run's Artifacts section.
