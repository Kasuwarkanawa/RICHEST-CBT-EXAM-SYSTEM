const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const migration = readFileSync(path.join(__dirname, '../supabase/migrations/20261209200000_private_student_photo_storage.sql'), 'utf8');
const edge = readFileSync(path.join(__dirname, '../supabase/functions/richest-cbt/index.ts'), 'utf8');
const registration = readFileSync(path.join(__dirname, '../src/StudentRegistration.tsx'), 'utf8');

test('student passport storage is private and removes public-read policy', () => {
  assert.match(migration, /SET public = false/i);
  assert.match(migration, /DROP POLICY IF EXISTS cbt_student_photos_public_read/i);
});

test('anonymous student photo uploads are limited to the expected path, type and size', () => {
  assert.match(migration, /file_size_limit = 3145728/i);
  assert.match(migration, /allowed_mime_types = ARRAY\['image\/jpeg','image\/png','image\/webp'\]/i);
  assert.match(migration, /name ~ '\^?\[A-Z0-9_\/-\]/i);
});

test('student registration stores a private object path, never a public storage URL', () => {
  assert.match(registration, /photoUrl:objectPath/);
  assert.doesNotMatch(registration, /getPublicUrl/);
  assert.match(edge, /createSignedUrl\(path, 3600\)/);
  assert.match(edge, /validPhotoPath/);
});
