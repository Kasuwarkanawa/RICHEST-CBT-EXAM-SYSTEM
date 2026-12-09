const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const migration = readFileSync(path.join(__dirname, '../supabase/migrations/20261209210000_harden_cbt_rls_and_private_student_photos.sql'), 'utf8');
const edge = readFileSync(path.join(__dirname, '../supabase/functions/richest-cbt/index.ts'), 'utf8');
const registration = readFileSync(path.join(__dirname, '../src/StudentRegistration.tsx'), 'utf8');

test('student passport bucket is private and anonymous direct uploads are revoked', () => {
  assert.ok(migration.includes("UPDATE storage.buckets SET public = false"));
  assert.ok(migration.includes("file_size_limit = 3145728"));
  assert.ok(migration.includes("allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp']"));
  assert.ok(migration.includes('DROP POLICY IF EXISTS cbt_student_photos_public_read'));
  assert.ok(migration.includes('DROP POLICY IF EXISTS cbt_student_photos_anon_upload'));
});

test('student registration sends validated photo bytes to the server, not public Storage URLs', () => {
  assert.ok(registration.includes('photoBase64'));
  assert.ok(registration.includes('photoMime'));
  assert.ok(!registration.includes('getPublicUrl'));
  assert.ok(!registration.includes('supabase.storage'));
  assert.ok(edge.includes('photoBase64.length>4194304'));
  assert.ok(edge.includes('binary.length>3*1024*1024'));
  assert.ok(edge.includes('upload(photoPath,photoBytes'));
  assert.ok(edge.includes('validImage'));
});

test('student photo reads are signed and limited to this Supabase Storage bucket', () => {
  assert.ok(edge.includes('function studentPhotoPath'));
  assert.ok(edge.includes("url.origin!==new URL(SUPABASE_URL).origin"));
  assert.ok(edge.includes('createSignedUrl(objectPath,300)'));
});
