-- Student passport photographs contain personal data. Keep the bucket private
-- and expose photos only through short-lived signed URLs returned by the Edge API.
UPDATE storage.buckets
SET public = false,
    file_size_limit = 3145728,
    allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp']::text[]
WHERE id = 'cbt-student-photos';

DROP POLICY IF EXISTS cbt_student_photos_public_read ON storage.objects;
DROP POLICY IF EXISTS cbt_student_photos_anon_upload ON storage.objects;

-- Anonymous registration may upload only a randomly named image beneath the
-- sanitized registration-number folder. Bucket MIME and size limits apply too.
CREATE POLICY cbt_student_photos_anon_upload
ON storage.objects
FOR INSERT TO anon
WITH CHECK (
  bucket_id = 'cbt-student-photos'
  AND name ~ '^[A-Z0-9_-]{1,80}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
);

-- Convert existing public object URLs to object paths so the API can sign them
-- after the bucket becomes private. Non-bucket/external references are retained
-- for review and are not treated as private bucket paths by the API.
UPDATE public.cbt_candidates
SET photo_url = split_part(photo_url, '/storage/v1/object/public/cbt-student-photos/', 2)
WHERE photo_url LIKE '%/storage/v1/object/public/cbt-student-photos/%';

UPDATE public.cbt_student_registrations
SET photo_url = split_part(photo_url, '/storage/v1/object/public/cbt-student-photos/', 2)
WHERE photo_url LIKE '%/storage/v1/object/public/cbt-student-photos/%';
