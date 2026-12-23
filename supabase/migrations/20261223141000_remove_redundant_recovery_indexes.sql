-- Remove only redundant indexes introduced by the first recovery pass.
-- The original unique constraints remain in place and continue enforcing upserts.
drop index if exists public.cbt_assessment_scores_assessment_student_uidx;
drop index if exists public.cbt_subject_results_student_subject_scope_uidx;
