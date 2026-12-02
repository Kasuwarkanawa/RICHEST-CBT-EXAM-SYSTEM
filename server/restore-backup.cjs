'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');

const SCHOOL = 'HAJIYA RAKIYA GERAWA COLLEGE OF HEALTH SCIENCE AND TECHNOLOGY KANO (RICHEST)';
const FORMAT = 'RICHEST_LOCAL_SERVER_BACKUP';
const PORT = Number(process.env.RICHEST_PORT || 47821);
const DATA_DIR = path.resolve(process.env.RICHEST_DATA_DIR || path.join(process.cwd(), 'richest-data'));
const DB_FILE = path.join(DATA_DIR, 'database.json');
const MAX_BACKUP_BYTES = 100 * 1024 * 1024;

function validateBackup(backup) {
  if (!backup || typeof backup !== 'object' || Array.isArray(backup) ||
      backup.format !== FORMAT || backup.version !== 1 || backup.school !== SCHOOL) {
    throw new Error('Unsupported backup format, version, or school identity. No data was changed.');
  }
  const db = backup.database;
  if (!db || typeof db !== 'object' || Array.isArray(db)) {
    throw new Error('Backup database section is missing or invalid. No data was changed.');
  }
  for (const key of ['candidates', 'exams', 'results', 'audit', 'attempts']) {
    if (!Array.isArray(db[key])) {
      throw new Error('Backup database field "' + key + '" is missing or invalid. No data was changed.');
    }
  }
  for (const candidate of db.candidates) {
    if (!candidate || typeof candidate !== 'object' || typeof candidate.regNo !== 'string' || !candidate.regNo.trim() ||
        typeof candidate.name !== 'string' || !candidate.name.trim()) {
      throw new Error('Backup contains an invalid candidate record. No data was changed.');
    }
  }
  for (const exam of db.exams) {
    if (!exam || typeof exam !== 'object' || typeof exam.id !== 'string' ||
        typeof exam.title !== 'string' || !Array.isArray(exam.questions) || !Array.isArray(exam.assigned)) {
      throw new Error('Backup contains an invalid examination record. No data was changed.');
    }
  }
  for (const attempt of db.attempts) {
    if (!attempt || typeof attempt !== 'object' || typeof attempt.id !== 'string' ||
        typeof attempt.examId !== 'string' || typeof attempt.regNo !== 'string' ||
        !Number.isFinite(attempt.endsAt) || typeof attempt.submitted !== 'boolean' ||
        !Array.isArray(attempt.answers)) {
      throw new Error('Backup contains an invalid CBT attempt. No data was changed.');
    }
  }
  // Backward compatibility: older version-1 backups did not include gradeBands.
  if (db.gradeBands === undefined) db.gradeBands = [];
  if (!Array.isArray(db.gradeBands) || db.gradeBands.length > 6) {
    throw new Error('Backup contains an invalid grading scale. No data was changed.');
  }
  const seenGrades = new Set();
  const seenMinimums = new Set();
  for (const item of db.gradeBands) {
    const grade = String(item?.grade || '').trim().toUpperCase();
    const minimum = Number(item?.minimum);
    if (!['A', 'B', 'C', 'D', 'E', 'F'].includes(grade) || seenGrades.has(grade) ||
        !Number.isFinite(minimum) || minimum < 0 || minimum > 100 || seenMinimums.has(minimum)) {
      throw new Error('Backup contains an invalid grading scale. No data was changed.');
    }
    seenGrades.add(grade);
    seenMinimums.add(minimum);
  }
  db.gradeBands = db.gradeBands.map(item => ({
    grade: String(item.grade).trim().toUpperCase(),
    minimum: Number(item.minimum)
  })).sort((a, b) => a.grade.localeCompare(b.grade));
  return db;
}

function ensureServerStopped() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', error => {
      if (error.code === 'EADDRINUSE') {
        reject(new Error('Port ' + PORT + ' is already in use. Stop the RICHEST Local Server before restoring.'));
      } else reject(error);
    });
    probe.listen(PORT, '127.0.0.1', () => probe.close(error => error ? reject(error) : resolve()));
  });
}

function atomicWrite(file, content) {
  const temp = file + '.restore-' + process.pid + '.tmp';
  const previous = file + '.restore-previous-' + process.pid + '.tmp';
  let movedPrevious = false;
  try {
    fs.writeFileSync(temp, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    if (fs.existsSync(file)) {
      fs.renameSync(file, previous);
      movedPrevious = true;
    }
    try {
      fs.renameSync(temp, file);
    } catch (error) {
      if (movedPrevious) {
        fs.renameSync(previous, file);
        movedPrevious = false;
      }
      throw error;
    }
    if (movedPrevious) fs.rmSync(previous, { force: true });
  } catch (error) {
    try { fs.rmSync(temp, { force: true }); } catch {}
    if (movedPrevious && !fs.existsSync(file)) {
      try { fs.renameSync(previous, file); } catch {}
    }
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const checkOnly = args[0] === '--check';
  const backupPath = path.resolve(checkOnly ? args[1] || '' : args[0] || '');
  if (!args.length || !backupPath || backupPath === path.resolve('.')) {
    throw new Error('Usage: npm run server:restore -- <backup-file.json>\n       npm run server:restore -- --check <backup-file.json>');
  }
  const stat = fs.statSync(backupPath);
  if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_BACKUP_BYTES) {
    throw new Error('Backup must be a non-empty file smaller than 100 MB. No data was changed.');
  }
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  const restoredDb = validateBackup(backup);
  console.log('Backup validation passed.');
  console.log('Candidates: ' + restoredDb.candidates.length + ', exams: ' + restoredDb.exams.length +
    ', results: ' + restoredDb.results.length + ', attempts: ' + restoredDb.attempts.length + '.');
  if (checkOnly) {
    console.log('Check-only mode: no files were changed.');
    return;
  }

  await ensureServerStopped();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safetyCopy = DB_FILE + '.pre-restore-' + stamp + '.bak';
    fs.copyFileSync(DB_FILE, safetyCopy, fs.constants.COPYFILE_EXCL);
    console.log('Current database safety copy: ' + safetyCopy);
  }
  atomicWrite(DB_FILE, JSON.stringify(restoredDb, null, 2));
  console.log('Restore completed. Start the Local Server and verify records before allowing candidates to use it.');
}

main().catch(error => {
  console.error('Restore stopped: ' + error.message);
  process.exitCode = 1;
});
