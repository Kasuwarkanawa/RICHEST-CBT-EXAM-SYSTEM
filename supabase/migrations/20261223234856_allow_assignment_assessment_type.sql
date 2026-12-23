-- Allow Assignment to use the existing assessment and score tables.
-- C/A mark-budget enforcement is performed transactionally by the trusted Edge Function.
ALTER TABLE public.cbt_assessments
  DROP CONSTRAINT IF EXISTS cbt_assessments_assessment_type_check;

ALTER TABLE public.cbt_assessments
  ADD CONSTRAINT cbt_assessments_assessment_type_check
  CHECK (assessment_type = ANY (ARRAY['Classwork'::text, 'Assignment'::text, 'Test (CA)'::text, 'Semester Exam'::text]));
