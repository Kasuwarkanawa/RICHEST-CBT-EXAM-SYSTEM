# RICHEST CBT & Examination Results System

**HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY KANO (RICHEST)**

Repository: `Kasuwarkanawa/RICHEST-CBT-EXAM-SYSTEM`

This project contains the RICHEST web administration interface, a Windows Electron client, and a Node.js Local Server for school Wi-Fi CBT operation.

## Access model

- One Super Admin control panel. Configured admin email: `wizardmaster979@gmail.com`.
- Admin signs in with email/username and password. No OTP is used.
- Candidate exam entry uses the assigned registration number only.
- There are no separate student, staff, or provost portals.
- Do not add real candidate records until the College has approved the system and the school server has been secured.

## Implemented application features

### Administration
- Dashboard and navigation for Overview, Examinations, Candidates, Results & Reports, Admission Letters, and System Settings.
- Create and manage examinations/tests, MCQ questions, answer options, correct answers, duration, pass mark, publication status, and candidate assignments.
- Register and manage candidate records.
- Enter marks manually and calculate percentage and pass/fail.
- Configurable A–F grade thresholds; the College must approve the official grading policy.
- Filter results by assessment, export CSV, and print individual result slips and result reports.
- Create and print branded admission letters.
- Configure the Local Server address, test connectivity, sign in to the Local Server, and refresh central records.
- Download a protected full Local Server backup when authenticated.

### Candidate CBT
- Candidate lookup by registration number and assigned published assessment.
- Timed MCQ attempt with answers saved to the Local Server as the candidate works.
- Server-side scoring and deadline-based automatic submission.
- Recovery of a saved active attempt after a browser refresh, network interruption, or Local Server restart.
- Repeated submission is idempotent: it returns the existing result instead of creating a duplicate.

### Local Server
The Node.js Local Server serves the built web application and API from one designated school computer. Computers connected to the same school Wi-Fi can use the application without internet access.

- Candidate, examination, result, approved grade-scale, audit, and CBT attempt data are persisted in a local JSON database.
- Active attempts are restored when the server restarts; their original deadline is retained.
- Admin bearer sessions are held in memory, expire after eight hours, and are invalidated on server restart or logout.
- Full backup endpoint: `GET /api/admin/backup` (admin bearer token required). The backup contains candidates, exams, results, the configured grade scale, audit events, and saved CBT attempts.

## Online and offline deployment modes

The Windows build workflow now accepts a `build_mode` choice: `offline`, `online`, or `both`. Open **Actions → Build RICHEST CBT → Run workflow** and select the required mode before downloading the generated `RICHEST-CBT-Windows-Installer` artifact. A normal push build defaults to `both`.

- **Offline:** use a school-hosted Local Server on the school Wi-Fi/LAN. Keep its data directory on the school computer. No cloud sync is performed by this mode.
- **Online:** the same Node.js API must be hosted on an internet-reachable server behind HTTPS. Set `VITE_RICHEST_API_URL` at build time to that API URL and set `RICHEST_ALLOWED_ORIGINS` on the API host to the exact website origin(s), comma-separated. Set `RICHEST_MODE=online` on that server. For GitHub Actions builds, add a repository Actions variable named `RICHEST_API_URL` containing the HTTPS API base URL; the workflow passes it to the web and Windows builds.
- **Both:** build with both capabilities. Keep the offline Local Server and online API deployments separate, with separate `RICHEST_DATA_DIR` values, so offline records are not mixed into the website's online records. Do not point an offline school server at the online database.

GitHub Pages is static hosting and cannot itself receive or store exam submissions. Online results and live monitoring require the separate HTTPS Node.js API to be deployed and reachable. The current workflow builds the selected installer; it does not provision that API server or publish a secure API credential into the website. Never put an admin token, GitHub token, or server secret in frontend code.

### Exam malpractice and anti-cheat signals

During a server-connected online/LAN attempt, the candidate page now blocks browser copy, cut, paste, right-click context menu, print, view-source, and common developer-tools shortcuts. It reports tab-hidden, browser-window blur, and fullscreen-exit signals to the attempt heartbeat. The server records activity against the attempt and creates persistent alerts for the supervisor. Alerts remain visible to the candidate and in the Admin monitor until an authenticated Admin dismisses them. Admin can pause, resume, or suspend the attempt.

These signals are evidence for review, not conclusive proof of cheating. Browser software cannot reliably detect a second phone, another computer, all screenshots, external notes, remote desktop, or activity outside the browser. Keyboard shortcuts and context menus can also be triggered accidentally or by accessibility tools. The system must not automatically mark a candidate guilty or fail an exam from a browser signal alone. Use invigilators, candidate identity checks, controlled exam-room rules, and a documented review/appeal process. Full kiosk lockdown requires managed school computers and a separately configured operating-system kiosk policy.

### Live supervision

The authenticated Admin API includes `GET /api/admin/monitor`, `POST /api/admin/attempts/:id/control` with `pause`, `resume`, or `suspend`, and `POST /api/admin/alerts/:id/dismiss`. Candidate heartbeat reports tab-hidden, window-blur, and fullscreen-exit signals. Those signals create persistent supervisor alerts until Admin dismisses them. They are browser activity indicators, not definitive proof of cheating; browser restrictions cannot provide full anti-cheat or observe activity outside the CBT page.

Candidate records support profile photo, course of study, level, session, and academic year. Keep photo files small; the current form accepts JPG/PNG images up to 350 KB.

## Set up the school Local Server

1. Install Node.js 20 or later on the designated server computer.
2. Download/clone this repository and run `npm install`.
3. Build the application: `npm run build`.
4. Run the Windows setup helper from PowerShell:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\\Setup-RICHEST-Server.ps1
   ```

   Enter the admin email and a NEW private password of at least 12 characters when prompted. The helper generates a scrypt hash without placing the password in the command line, saves the hash under `%LOCALAPPDATA%\\RICHEST-CBT` (not in the GitHub repository), registers a Windows Task Scheduler task, and starts the Local Server. Never commit the local configuration or password hash to GitHub.
   Run PowerShell as **Administrator** so the helper can also create the inbound Windows Firewall rule for TCP port `47821` on Domain/Private network profiles. If you run it without administrator rights, the helper warns that other school computers may be blocked until the firewall rule is added by an administrator.

5. The helper configures the server to start automatically when the designated Windows account signs in after a reboot. To start it manually, run:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\\Start-RICHEST-Server.ps1
   ```

   To diagnose a server that is unavailable, run:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\\Check-RICHEST-Server.ps1
   ```

   The diagnostic checks the TCP listener, HTTP health endpoint, startup task, and recent server logs. To check it manually, open `http://localhost:47821/api/health`. The server log is stored at `%LOCALAPPDATA%\\RICHEST-CBT\\server.log`, and the Local Server database is stored at `%LOCALAPPDATA%\\RICHEST-CBT\\data` so it remains separate from downloaded source folders.

6. Keep the designated server computer powered on and signed in throughout examinations. The setup helper opens TCP port `47821` for trusted Domain/Private network profiles when run as Administrator.
7. Find the server computer's Wi-Fi IPv4 address. On each school computer, open `http://<SERVER-LAN-IP>:47821`.
8. The admin enters the Local Server address, configured email, and password. Candidates use the same server address and their registration numbers.

Keep the designated server computer powered on throughout the examination. Use a protected school Wi-Fi network and restrict firewall access to that network.

## Local Server API

| Endpoint | Purpose |
|---|---|
| `GET /api/health` | Health check |
| `POST /api/admin/login` | Admin email/password login; issues an 8-hour bearer session |
| `POST /api/admin/logout` | Revoke admin session and record logout audit event |
| `GET /api/admin/data` | Authenticated admin data snapshot, including the saved grade scale |
| `PUT /api/admin/settings/grades` | Validate and persist College-approved A–F grade thresholds |
| `GET /api/admin/backup` | Authenticated full JSON backup |
| `POST /api/admin/candidates` | Add/update candidate |
| `POST /api/admin/exams` | Add/update assessment and assignments |
| `POST /api/admin/results` | Save a validated manual result or an authenticated offline CBT result import |
| `GET /api/candidate/lookup?registrationNumber=...` | Candidate lookup and assigned published assessments |
| `POST /api/candidate/attempt/start` | Start an assigned assessment |
| `POST /api/candidate/attempt/:attemptId/answer` | Save a candidate answer |
| `POST /api/candidate/attempt/:attemptId/submit` | Submit and score an attempt |

## Backup procedure

1. Sign in as admin while connected to the Local Server.
2. Open System Settings and choose **Download full server backup**.
3. Store the downloaded `RICHEST-Local-Server-Backup-YYYY-MM-DD.json` file securely on a separate device or approved backup drive.
4. Keep backup files private because they contain student records and examination data.

A command-line restore utility is available. First validate a backup without changing data:

```bash
npm run server:restore -- --check ./RICHEST-Local-Server-Backup.json
```

To restore, stop the Local Server first (close its terminal with Ctrl+C), then run:

```bash
npm run server:restore -- ./RICHEST-Local-Server-Backup.json
```

The utility checks the backup format, version, school identity, and core record structure. It refuses to restore if the configured Local Server port is already occupied. If a current database exists, it creates a timestamped `.pre-restore-*.bak` safety copy before atomically replacing the database. After restore, restart the Local Server, sign in again, and verify candidates, exams, results, and active attempts before reconnecting candidates. Keep both the original backup and safety copy securely.

This is a supervised command-line restore, not an in-dashboard restore feature. Automated scheduled backups are still not implemented. Do not manually overwrite the live database file while the server is running.

## Build and test

```bash
npm install
npm test
npm run build
npm run server:start
```

Build the Windows NSIS installer:

```bash
npm run desktop:win
```

GitHub Actions runs the automated server integration test, web build, and Windows installer packaging. Download the installer from the successful workflow run's Artifacts section; the artifact is named `RICHEST-CBT-Windows-Installer`.

## Verification status

- Automated Local Server integration test covers admin login/logout, protected admin data and backup, candidate/exam creation, candidate lookup, CBT attempt start, answer persistence, server restart recovery, deadline preservation, scoring, and duplicate-submit protection.
- GitHub Actions run [46867477711](https://github.com/Kasuwarkanawa/RICHEST-CBT-EXAM-SYSTEM/actions/runs/46867477711) completed successfully for both the web build and Windows installer jobs before the latest Windows startup and manual-result changes; those later changes still require a fresh CI run.
- The successful CI build is not a substitute for a supervised installation and multi-computer test on the College's actual Wi-Fi network.

## Important limitations and security requirements

- The Local Server uses a JSON file database, not a production-grade database. Maintain external backups and test recovery before official use.
- A validated command-line backup restore is implemented; an in-dashboard restore workflow, automated backup scheduling, kiosk lockdown, and anti-cheating controls are not implemented.
- The Windows installer packages the Electron client; it does not automatically install the separate Node.js Local Server. The designated server computer needs Node.js, and the Windows setup helper must be run once to configure the Local Server and its logon startup task.
- LAN communication currently uses HTTP, not TLS. Never expose the Local Server to the public internet.
- Candidate registration-number-only access is the requested workflow, but it does not strongly verify candidate identity.
- Exam answer keys are held by the server and are not returned in the candidate attempt response. Any separately exported exam package containing answer keys must be kept confidential.
- Online cloud synchronization is not implemented. Current offline operation is limited to computers that can reach the designated Local Server over the school network.
- Official grade boundaries, GPA/CGPA calculations, and course-unit rules require College approval before implementation as official policy.
- Do not treat the system as approved for official examinations until the College completes acceptance testing, security review, backup/restore testing, and a supervised LAN pilot.

## School identity

All official print layouts must use the exact College name:

**HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY KANO (RICHEST)**
