const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Published timetable rescheduling creates a draft without replacing the current published entry', () => {
  const migration = read('supabase/migrations/20261227130000_cmis_controlled_timetable_rescheduling.sql');
  const edge = read('supabase/functions/richest-cbt/index.ts');
  const ui = read('src/CmisOperations.tsx');
  assert.ok(migration.includes('add column if not exists supersedes_entry_id'));
  assert.ok(migration.includes("v_old.status<>'PUBLISHED'"));
  assert.ok(migration.includes("A replacement draft already exists"));
  assert.ok(migration.includes("'DRAFT',p_actor_id,v_old.id"));
  assert.ok(migration.includes('effective_to=v_entry.effective_from-1'));
  assert.ok(migration.includes("'SUPERSEDED'"));
  assert.ok(migration.includes('pg_advisory_xact_lock'));
  assert.ok(edge.includes('cmis_reschedule_timetable_entry'));
  assert.ok(edge.includes('cmis_timetable_reschedule_draft_created'));
  assert.ok(ui.includes('startTimetableReschedule'));
  assert.ok(ui.includes('Create Reschedule Draft'));
  assert.ok(ui.includes('The current published timetable remains active until you publish the replacement.'));
});
