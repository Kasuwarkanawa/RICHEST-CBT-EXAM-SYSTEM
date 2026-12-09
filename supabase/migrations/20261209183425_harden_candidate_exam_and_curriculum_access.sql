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


-- Align direct authenticated reads with the same course/department/level
-- restrictions enforced by the Edge Function.
DROP POLICY IF EXISTS cbt_candidates_admin_read ON public.cbt_candidates;
CREATE POLICY cbt_candidates_admin_read
ON public.cbt_candidates FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.cbt_admin_profiles p
    JOIN public.cbt_courses c ON c.name = cbt_candidates.course_of_study
    WHERE p.user_id = (SELECT auth.uid())
      AND p.status = 'active'
      AND (
        p.role = 'super_admin'
        OR (
          COALESCE(
            p.permissions -> 'students' = 'true'::jsonb,
            p.role = ANY (ARRAY['admin','exam_officer','cbt_coordinator','admissions_officer','lecturer','department_admin','provost'])
          )
          AND (p.assigned_course_id IS NULL OR p.assigned_course_id = c.id)
          AND (COALESCE(p.assigned_department, '') = '' OR p.assigned_department = cbt_candidates.department OR p.assigned_department = c.department)
          AND (COALESCE(array_length(p.assigned_levels, 1), 0) = 0 OR cbt_candidates.level = ANY(p.assigned_levels))
          AND (
            p.role <> 'exam_officer'
            OR EXISTS (
              SELECT 1 FROM public.cbt_exam_officer_assignments a
              WHERE a.user_id = p.user_id AND a.course_id = c.id AND a.level = cbt_candidates.level
            )
          )
        )
      )
  )
);

DROP POLICY IF EXISTS cbt_assessments_admin_read ON public.cbt_assessments;
CREATE POLICY cbt_assessments_admin_read
ON public.cbt_assessments FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.cbt_admin_profiles p
    JOIN public.cbt_courses c ON c.id = cbt_assessments.course_id
    WHERE p.user_id = (SELECT auth.uid())
      AND p.status = 'active'
      AND (
        p.role = 'super_admin'
        OR (
          COALESCE(
            p.permissions -> 'assessments' = 'true'::jsonb,
            p.role = ANY (ARRAY['admin','exam_officer','cbt_coordinator','lecturer','department_admin','provost'])
          )
          AND (p.assigned_course_id IS NULL OR p.assigned_course_id = cbt_assessments.course_id)
          AND (COALESCE(p.assigned_department, '') = '' OR p.assigned_department = c.department)
          AND (COALESCE(array_length(p.assigned_levels, 1), 0) = 0 OR cbt_assessments.level = ANY(p.assigned_levels))
          AND (
            p.role <> 'exam_officer'
            OR EXISTS (
              SELECT 1 FROM public.cbt_exam_officer_assignments a
              WHERE a.user_id = p.user_id AND a.course_id = cbt_assessments.course_id AND a.level = cbt_assessments.level
            )
          )
        )
      )
  )
);

DROP POLICY IF EXISTS cbt_assessment_scores_admin_read ON public.cbt_assessment_scores;
CREATE POLICY cbt_assessment_scores_admin_read
ON public.cbt_assessment_scores FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.cbt_admin_profiles p
    JOIN public.cbt_assessments a ON a.id = cbt_assessment_scores.assessment_id
    JOIN public.cbt_courses c ON c.id = a.course_id
    JOIN public.cbt_candidates s ON s.id = cbt_assessment_scores.student_id
    WHERE p.user_id = (SELECT auth.uid())
      AND p.status = 'active'
      AND (
        p.role = 'super_admin'
        OR (
          COALESCE(
            p.permissions -> 'results' = 'true'::jsonb,
            p.role = ANY (ARRAY['admin','exam_officer','cbt_coordinator','lecturer','department_admin'])
          )
          AND (p.assigned_course_id IS NULL OR p.assigned_course_id = a.course_id)
          AND (COALESCE(p.assigned_department, '') = '' OR p.assigned_department = c.department)
          AND (COALESCE(array_length(p.assigned_levels, 1), 0) = 0 OR a.level = ANY(p.assigned_levels))
          AND s.level = a.level
          AND s.course_of_study = c.name
          AND (
            p.role <> 'exam_officer'
            OR EXISTS (
              SELECT 1 FROM public.cbt_exam_officer_assignments x
              WHERE x.user_id = p.user_id AND x.course_id = a.course_id AND x.level = a.level
            )
          )
        )
      )
  )
);

DROP POLICY IF EXISTS cbt_academic_results_admin_read ON public.cbt_academic_results;
CREATE POLICY cbt_academic_results_admin_read
ON public.cbt_academic_results FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.cbt_admin_profiles p
    JOIN public.cbt_courses c ON c.id = cbt_academic_results.course_id
    JOIN public.cbt_candidates s ON s.id = cbt_academic_results.student_id
    WHERE p.user_id = (SELECT auth.uid())
      AND p.status = 'active'
      AND (
        p.role = 'super_admin'
        OR (
          COALESCE(
            p.permissions -> 'results' = 'true'::jsonb,
            p.role = ANY (ARRAY['admin','exam_officer','cbt_coordinator','lecturer','department_admin'])
          )
          AND (p.assigned_course_id IS NULL OR p.assigned_course_id = cbt_academic_results.course_id)
          AND (COALESCE(p.assigned_department, '') = '' OR p.assigned_department = c.department)
          AND (COALESCE(array_length(p.assigned_levels, 1), 0) = 0 OR cbt_academic_results.level = ANY(p.assigned_levels))
          AND s.level = cbt_academic_results.level
          AND s.course_of_study = c.name
          AND (
            p.role <> 'exam_officer'
            OR EXISTS (
              SELECT 1 FROM public.cbt_exam_officer_assignments x
              WHERE x.user_id = p.user_id AND x.course_id = cbt_academic_results.course_id AND x.level = cbt_academic_results.level
            )
          )
        )
      )
  )
);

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
