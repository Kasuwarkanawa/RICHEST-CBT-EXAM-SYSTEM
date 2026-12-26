-- Import only the 13 active CBT subjects explicitly tagged 2025/2026.
-- This is a one-way copy into the normalized Subject Master.
-- It deliberately does not alter cbt_subjects, CBT assessments, students, scores or results.
-- It does not create curriculum mappings: programme/batch/regulation/semester master
-- records must first be populated and verified by the college.

DO $$
DECLARE
  source_count integer;
  existing_count integer;
  inserted_count integer;
BEGIN
  SELECT count(*)
    INTO source_count
  FROM public.cbt_subjects
  WHERE is_active = true
    AND academic_session = '2025/2026';

  IF source_count <> 13 THEN
    RAISE EXCEPTION 'Expected exactly 13 active 2025/2026 CBT subjects; found %', source_count;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.cbt_subjects src
    JOIN public.subjects dst
      ON upper(btrim(dst.code)) = upper(btrim(src.subject_code))
    WHERE src.is_active = true
      AND src.academic_session = '2025/2026'
      AND dst.name <> src.subject_name
  ) THEN
    RAISE EXCEPTION 'A normalized subject code already exists with a different name; manual reconciliation required.';
  END IF;

  SELECT count(*)
    INTO existing_count
  FROM public.cbt_subjects src
  JOIN public.subjects dst
    ON upper(btrim(dst.code)) = upper(btrim(src.subject_code))
   AND dst.name = src.subject_name
  WHERE src.is_active = true
    AND src.academic_session = '2025/2026';

  INSERT INTO public.subjects (
    code,
    name,
    short_name,
    subject_type,
    credits,
    internal_max,
    external_max,
    total_max,
    has_internal,
    has_external,
    is_active
  )
  SELECT
    btrim(src.subject_code),
    btrim(src.subject_name),
    '',
    btrim(src.subject_type),
    src.credit_units::numeric,
    20,
    80,
    100,
    true,
    true,
    true
  FROM public.cbt_subjects src
  WHERE src.is_active = true
    AND src.academic_session = '2025/2026'
    AND NOT EXISTS (
      SELECT 1
      FROM public.subjects dst
      WHERE upper(btrim(dst.code)) = upper(btrim(src.subject_code))
    );

  GET DIAGNOSTICS inserted_count = ROW_COUNT;

  IF inserted_count <> source_count - existing_count THEN
    RAISE EXCEPTION 'Subject import count mismatch: expected %, inserted %',
      source_count - existing_count, inserted_count;
  END IF;
END $$;
