const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const migration = readFileSync(path.join(__dirname, '../supabase/migrations/20261209200000_private_student_photo_storage.sql'), 'utf8');
const edge = readFileSync(path.join(__dirname, '../supabase/functions/richest-cbt/index.ts'), 'utf8');
const registration = readFileSync(path.join(__dirname, '../src/StudentRegistration.tsx'), 'utf8');

test('student passport storage is private and removes public-read policy', () => {
  assert.ok(migration.includes('SET public = false'));
  assert.ok(migration.includes('DROP POLICY IF EXISTS cbt_student_photos_public_read'));
});

test('anonymous student photo uploads are limited to the expected path, type and size', () => {
  assert.ok(migration.includes('file_size_limit = 3145728'));
  assert.ok(migration.includes("ARRAY['image/jpeg','image/png','image/webp']"));
  assert.ok(migration.includes("name ~ '^[A-Z0-9_-]{1,80}/[0-9a-f-]{36}"));
});

test('student registration stores a private object path and API responses use signed URLs', () => {
  assert.ok(registration.includes('photoUrl:objectPath'));
  assert.ok(!registration.includes('getPublicUrl'));
  assert.ok(edge.includes('createSignedUrl(path, 3600)'));
  assert.ok(edge.includes('validPhotoPath'));
  assert.ok(edge.includes('photo_url:await signedStudentPhoto(r.photo_url)'));
});
