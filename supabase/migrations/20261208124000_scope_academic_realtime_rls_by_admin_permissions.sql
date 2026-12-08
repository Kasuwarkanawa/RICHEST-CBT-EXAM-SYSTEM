-- Restrict direct Supabase Data API and Realtime reads to each active administrator's assigned scope.
-- The Edge Function continues to use the service role after its own permission checks.
drop policy if exists cbt_courses_admin_read on public.cbt_courses;
create policy cbt_courses_admin_read on public.cbt_courses for select to authenticated using (
 exists(select 1 from public.cbt_admin_profiles p where p.user_id=(select auth.uid()) and p.status='active'
 and (p.role='super_admin' or ((p.assigned_course_id is null or p.assigned_course_id=cbt_courses.id)
 and (coalesce(p.assigned_department,'')='' or p.assigned_department=cbt_courses.department)
 and coalesce((p.permissions->>'courses')::boolean,p.role in ('admin','department_admin')))));
drop policy if exists cbt_candidates_admin_read on public.cbt_candidates;
create policy cbt_candidates_admin_read on public.cbt_candidates for select to authenticated using (
 exists(select 1 from public.cbt_admin_profiles p where p.user_id=(select auth.uid()) and p.status='active'
 and (p.role='super_admin' or ((p.assigned_course_id is null or exists(select 1 from public.cbt_courses c where c.id=p.assigned_course_id and c.name=cbt_candidates.course_of_study))
 and (coalesce(p.assigned_department,'')='' or p.assigned_department=cbt_candidates.department)
 and coalesce((p.permissions->>'students')::boolean,p.role in ('admin','exam_officer','cbt_coordinator','admissions_officer','lecturer','department_admin')))));
drop policy if exists cbt_assessments_admin_read on public.cbt_assessments;
create policy cbt_assessments_admin_read on public.cbt_assessments for select to authenticated using (
 exists(select 1 from public.cbt_admin_profiles p join public.cbt_courses c on c.id=cbt_assessments.course_id
 where p.user_id=(select auth.uid()) and p.status='active'
 and (p.role='super_admin' or ((p.assigned_course_id is null or p.assigned_course_id=cbt_assessments.course_id)
 and (coalesce(p.assigned_department,'')='' or p.assigned_department=c.department)
 and coalesce((p.permissions->>'assessments')::boolean,p.role in ('admin','exam_officer','cbt_coordinator','lecturer','department_admin')))));
drop policy if exists cbt_assessment_scores_admin_read on public.cbt_assessment_scores;
create policy cbt_assessment_scores_admin_read on public.cbt_assessment_scores for select to authenticated using (
 exists(select 1 from public.cbt_admin_profiles p join public.cbt_assessments a on a.id=cbt_assessment_scores.assessment_id
 join public.cbt_courses c on c.id=a.course_id join public.cbt_candidates s on s.id=cbt_assessment_scores.student_id
 where p.user_id=(select auth.uid()) and p.status='active'
 and (p.role='super_admin' or ((p.assigned_course_id is null or p.assigned_course_id=a.course_id)
 and (coalesce(p.assigned_department,'')='' or p.assigned_department=c.department)
 and coalesce((p.permissions->>'results')::boolean,p.role in ('admin','exam_officer','cbt_coordinator','lecturer','department_admin')))));
drop policy if exists cbt_academic_results_admin_read on public.cbt_academic_results;
create policy cbt_academic_results_admin_read on public.cbt_academic_results for select to authenticated using (
 exists(select 1 from public.cbt_admin_profiles p join public.cbt_courses c on c.id=cbt_academic_results.course_id
 join public.cbt_candidates s on s.id=cbt_academic_results.student_id
 where p.user_id=(select auth.uid()) and p.status='active'
 and (p.role='super_admin' or ((p.assigned_course_id is null or p.assigned_course_id=cbt_academic_results.course_id)
 and (coalesce(p.assigned_department,'')='' or p.assigned_department=c.department)
 and coalesce((p.permissions->>'results')::boolean,p.role in ('admin','exam_officer','cbt_coordinator','lecturer','department_admin')))));
drop policy if exists cbt_admission_letters_admin_read on public.cbt_admission_letters;
create policy cbt_admission_letters_admin_read on public.cbt_admission_letters for select to authenticated using (
 exists(select 1 from public.cbt_admin_profiles p join public.cbt_courses c on c.id=cbt_admission_letters.course_id
 join public.cbt_candidates s on s.id=cbt_admission_letters.student_id
 where p.user_id=(select auth.uid()) and p.status='active'
 and (p.role='super_admin' or ((p.assigned_course_id is null or p.assigned_course_id=cbt_admission_letters.course_id)
 and (coalesce(p.assigned_department,'')='' or p.assigned_department=c.department)
 and coalesce((p.permissions->>'admissions')::boolean,p.role in ('admin','admissions_officer','department_admin')))));
grant select on public.cbt_admin_profiles,public.cbt_courses,public.cbt_candidates,public.cbt_exams,public.cbt_assessments,public.cbt_assessment_scores,public.cbt_academic_results,public.cbt_admission_letters to authenticated;
revoke all on public.cbt_admin_profiles,public.cbt_courses,public.cbt_candidates,public.cbt_exams,public.cbt_assessments,public.cbt_assessment_scores,public.cbt_academic_results,public.cbt_admission_letters from anon;
