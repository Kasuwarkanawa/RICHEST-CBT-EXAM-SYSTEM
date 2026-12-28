-- Allow uploaded HTML document templates in the private CPanel samples bucket.
-- Keep the bucket private and preserve the existing 20 MB limit.
update storage.buckets
set allowed_mime_types = array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'text/html',
  'image/png',
  'image/jpeg'
]
where id = 'cpanel-samples'
  and public = false
  and file_size_limit = 20971520;
