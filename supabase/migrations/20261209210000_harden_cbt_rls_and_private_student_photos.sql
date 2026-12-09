-- Restrict direct table access to the minimum required by the authenticated dashboard.
-- Sensitive exam keys and candidate credential fields remain accessible only to the server-side Edge Function.

DROP POLICY IF EXISTS cbt_exams_admin_read ON public.cbt_exams;
REVOKE ALL ON TABLE public.cbt_exams FROM anon, authenticated;

-- Candidate data is served through the authenticated Edge Function. Direct SQL access is limited to safe fields.
REVOKE ALL ON TABLE public.cbt_candidates FROM anon, authenticated;
GRANT SELECT (id, reg_no, full_name, department, course_of_study, level, session, academic_year, photo_url, is_active, created_at, updated_at, phone_number, email)
  ON TABLE public.cbt_candidates TO authenticated;

DROP POLICY IF EXISTS cbt_candidates_admin_read ON public.cbt_candidates;
CREATE POLICY cbt_candidates_admin_read ON public.cbt_candidates
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.cbt_admin_profiles p
    WHERE p.user_id = (SELECT auth.uid()) AND p.status = 'active'
      AND (
        p.role = 'super_admin'
        OR (
          (p.assigned_course_id IS NULL OR EXISTS (
            SELECT 1 FROM public.cbt_courses c
            WHERE c.id = p.assigned_course_id AND c.name = public.cbt_candidates.course_of_study
          ))
          AND (COALESCE(p.assigned_department, '') = '' OR p.assigned_department = public.cbt_candidates.department)
          AND (COALESCE(cardinality(p.assigned_levels), 0) = 0 OR public.cbt_candidates.level = ANY(p.assigned_levels))
          AND COALESCE((p.permissions ->> 'students')::boolean,
            p.role = ANY(ARRAY['admin','exam_officer','cbt_coordinator','admissions_officer','lecturer','department_admin','provost']))
        )
      )
  )
);

DROP POLICY IF EXISTS cbt_assessments_admin_read ON public.cbt_assessments;
CREATE POLICY cbt_assessments_admin_read ON public.cbt_assessments
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.cbt_admin_profiles p
    JOIN public.cbt_courses c ON c.id = public.cbt_assessments.course_id
    WHERE p.user_id = (SELECT auth.uid()) AND p.status = 'active'
      AND (
        p.role = 'super_admin'
        OR (
          (p.assigned_course_id IS NULL OR p.assigned_course_id = public.cbt_assessments.course_id)
          AND (COALESCE(p.assigned_department, '') = '' OR p.assigned_department = c.department)
          AND (COALESCE(cardinality(p.assigned_levels), 0) = 0 OR public.cbt_assessments.level = ANY(p.assigned_levels))
          AND COALESCE((p.permissions ->> 'assessments')::boolean,
            p.role = ANY(ARRAY['admin','exam_officer','cbt_coordinator','lecturer','department_admin','provost']))
        )
      )
  )
);

DROP POLICY IF EXISTS cbt_assessment_scores_admin_read ON public.cbt_assessment_scores;
CREATE POLICY cbt_assessment_scores_admin_read ON public.cbt_assessment_scores
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.cbt_admin_profiles p
    JOIN public.cbt_assessments a ON a.id = public.cbt_assessment_scores.assessment_id
    JOIN public.cbt_courses c ON c.id = a.course_id
    WHERE p.user_id = (SELECT auth.uid()) AND p.status = 'active'
      AND (
        p.role = 'super_admin'
        OR (
          (p.assigned_course_id IS NULL OR p.assigned_course_id = a.course_id)
          AND (COALESCE(p.assigned_department, '') = '' OR p.assigned_department = c.department)
          AND (COALESCE(cardinality(p.assigned_levels), 0) = 0 OR a.level = ANY(p.assigned_levels))
          AND COALESCE((p.permissions ->> 'results')::boolean,
            p.role = ANY(ARRAY['admin','exam_officer','cbt_coordinator','lecturer','department_admin','provost']))
        )
      )
  )
);

DROP POLICY IF EXISTS cbt_academic_results_admin_read ON public.cbt_academic_results;
CREATE POLICY cbt_academic_results_admin_read ON public.cbt_academic_results
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.cbt_admin_profiles p
    JOIN public.cbt_courses c ON c.id = public.cbt_academic_results.course_id
    WHERE p.user_id = (SELECT auth.uid()) AND p.status = 'active'
      AND (
        p.role = 'super_admin'
        OR (
          (p.assigned_course_id IS NULL OR p.assigned_course_id = public.cbt_academic_results.course_id)
          AND (COALESCE(p.assigned_department, '') = '' OR p.assigned_department = c.department)
          AND (COALESCE(cardinality(p.assigned_levels), 0) = 0 OR public.cbt_academic_results.level = ANY(p.assigned_levels))
          AND COALESCE((p.permissions ->> 'results')::boolean,
            p.role = ANY(ARRAY['admin','exam_officer','cbt_coordinator','lecturer','department_admin','provost']))
        )
      )
  )
);

DROP POLICY IF EXISTS cbt_admission_letters_admin_read ON public.cbt_admission_letters;
CREATE POLICY cbt_admission_letters_admin_read ON public.cbt_admission_letters
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.cbt_admin_profiles p
    JOIN public.cbt_courses c ON c.id = public.cbt_admission_letters.course_id
    WHERE p.user_id = (SELECT auth.uid()) AND p.status = 'active'
      AND (
        p.role = 'super_admin'
        OR (
          (p.assigned_course_id IS NULL OR p.assigned_course_id = public.cbt_admission_letters.course_id)
          AND (COALESCE(p.assigned_department, '') = '' OR p.assigned_department = c.department)
          AND (COALESCE(cardinality(p.assigned_levels), 0) = 0 OR public.cbt_admission_letters.entry_level = ANY(p.assigned_levels))
          AND COALESCE((p.permissions ->> 'admissions')::boolean,
            p.role = ANY(ARRAY['admin','admissions_officer','department_admin','provost']))
        )
      )
  )
);

-- Curriculum totals are served through the authenticated Edge Function.
DROP POLICY IF EXISTS "Admins manage curriculum semester totals" ON public.cbt_curriculum_semester_totals;
REVOKE ALL ON TABLE public.cbt_curriculum_semester_totals FROM anon, authenticated;

-- Passport images are private; the service-role Edge Function uploads and signs short-lived read URLs.
DROP POLICY IF EXISTS cbt_student_photos_anon_upload ON storage.objects;
DROP POLICY IF EXISTS cbt_student_photos_public_read ON storage.objects;
UPDATE storage.buckets SET public = false WHERE id = 'cbt-student-photos';

-- Index foreign-key columns used by CBT joins and deletes.
CREATE INDEX IF NOT EXISTS cbt_academic_results_course_id_idx ON public.cbt_academic_results(course_id);
CREATE INDEX IF NOT EXISTS cbt_academic_results_updated_by_idx ON public.cbt_academic_results(updated_by);
CREATE INDEX IF NOT EXISTS cbt_admin_profiles_assigned_course_id_idx ON public.cbt_admin_profiles(assigned_course_id);
CREATE INDEX IF NOT EXISTS cbt_admission_letters_course_id_idx ON public.cbt_admission_letters(course_id);
CREATE INDEX IF NOT EXISTS cbt_admission_letters_created_by_idx ON public.cbt_admission_letters(created_by);
CREATE INDEX IF NOT EXISTS cbt_assessment_scores_entered_by_idx ON public.cbt_assessment_scores(entered_by);
CREATE INDEX IF NOT EXISTS cbt_assessments_cbt_approved_by_idx ON public.cbt_assessments(cbt_approved_by);
CREATE INDEX IF NOT EXISTS cbt_assessments_created_by_idx ON public.cbt_assessments(created_by);
CREATE INDEX IF NOT EXISTS cbt_audit_logs_actor_id_idx ON public.cbt_audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS cbt_candidate_subjects_subject_id_idx ON public.cbt_candidate_subjects(subject_id);
CREATE INDEX IF NOT EXISTS cbt_exams_created_by_idx ON public.cbt_exams(created_by);
CREATE INDEX IF NOT EXISTS cbt_packages_approved_by_idx ON public.cbt_packages(approved_by);
CREATE INDEX IF NOT EXISTS cbt_packages_created_by_idx ON public.cbt_packages(created_by);
CREATE INDEX IF NOT EXISTS cbt_results_candidate_id_idx ON public.cbt_results(candidate_id);
CREATE INDEX IF NOT EXISTS cbt_results_exam_id_idx ON public.cbt_results(exam_id);
CREATE INDEX IF NOT EXISTS cbt_settings_updated_by_idx ON public.cbt_settings(updated_by);
CREATE INDEX IF NOT EXISTS cbt_staff_invites_assigned_course_id_idx ON public.cbt_staff_invites(assigned_course_id);
CREATE INDEX IF NOT EXISTS cbt_staff_invites_created_by_idx ON public.cbt_staff_invites(created_by);
CREATE INDEX IF NOT EXISTS cbt_student_registrations_course_id_idx ON public.cbt_student_registrations(course_id);
CREATE INDEX IF NOT EXISTS cbt_student_registrations_reviewed_by_idx ON public.cbt_student_registrations(reviewed_by);
CREATE INDEX IF NOT EXISTS cbt_subject_results_subject_id_idx ON public.cbt_subject_results(subject_id);
