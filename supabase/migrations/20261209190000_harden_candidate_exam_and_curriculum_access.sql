-- Restrict direct PostgREST access to sensitive CBT data.
-- The Edge Function uses the service role and performs explicit permission checks.

-- Candidate records remain readable to authorized authenticated staff, but
-- password hashes and salts are never selectable through the public Data API.
REVOKE SELECT ON TABLE public.cbt_candidates FROM anon, authenticated;
REVOKE SELECT (password_hash, password_salt)
  ON TABLE public.cbt_candidates FROM anon, authenticated;
GRANT SELECT (
  id, reg_no, full_name, department, course_of_study, level, session,
  academic_year, photo_url, is_active, created_at, updated_at,
  phone_number, email
) ON TABLE public.cbt_candidates TO authenticated;

-- Exam question JSON can contain correct answers. All application exam access
-- already goes through the authenticated Edge Function, so direct table reads
-- are disabled for anon/authenticated roles.
REVOKE SELECT ON TABLE public.cbt_exams FROM anon, authenticated;
REVOKE SELECT (questions) ON TABLE public.cbt_exams FROM anon, authenticated;
DROP POLICY IF EXISTS cbt_exams_admin_read ON public.cbt_exams;

-- Curriculum totals are writable only by administrators who have the courses
-- permission and whose course/department/level assignment covers the row.
DROP POLICY IF EXISTS "Admins manage curriculum semester totals"
  ON public.cbt_curriculum_semester_totals;

CREATE POLICY cbt_curriculum_totals_scoped_admin
ON public.cbt_curriculum_semester_totals
FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.cbt_admin_profiles p
    JOIN public.cbt_courses c ON c.id = cbt_curriculum_semester_totals.course_id
    WHERE p.user_id = (SELECT auth.uid())
      AND p.status = 'active'
      AND (
        p.role = 'super_admin'
        OR (
          COALESCE(
            p.permissions -> 'courses' = 'true'::jsonb,
            p.role = ANY (ARRAY['admin','department_admin','provost'])
          )
          AND (p.assigned_course_id IS NULL OR p.assigned_course_id = cbt_curriculum_semester_totals.course_id)
          AND (COALESCE(p.assigned_department, '') = '' OR p.assigned_department = c.department)
          AND (
            COALESCE(array_length(p.assigned_levels, 1), 0) = 0
            OR cbt_curriculum_semester_totals.level = ANY(p.assigned_levels)
          )
        )
      )
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.cbt_admin_profiles p
    JOIN public.cbt_courses c ON c.id = cbt_curriculum_semester_totals.course_id
    WHERE p.user_id = (SELECT auth.uid())
      AND p.status = 'active'
      AND (
        p.role = 'super_admin'
        OR (
          COALESCE(
            p.permissions -> 'courses' = 'true'::jsonb,
            p.role = ANY (ARRAY['admin','department_admin','provost'])
          )
          AND (p.assigned_course_id IS NULL OR p.assigned_course_id = cbt_curriculum_semester_totals.course_id)
          AND (COALESCE(p.assigned_department, '') = '' OR p.assigned_department = c.department)
          AND (
            COALESCE(array_length(p.assigned_levels, 1), 0) = 0
            OR cbt_curriculum_semester_totals.level = ANY(p.assigned_levels)
          )
        )
      )
  )
);
