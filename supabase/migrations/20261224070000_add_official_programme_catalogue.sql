alter table public.cbt_courses
  add column if not exists faculty_name text,
  add column if not exists department_code text,
  add column if not exists official_programme_code text,
  add column if not exists qualification text,
  add column if not exists duration_years integer;

alter table public.cbt_subjects
  add column if not exists subject_type text;

update public.cbt_courses set faculty_name='Faculty of Community Health Sciences', department_code='CHE', official_programme_code='CHEW', qualification='Diploma', duration_years=3 where name='Community Health Extension Worker';
update public.cbt_courses set faculty_name='Faculty of Allied Health Sciences', department_code='MLT', official_programme_code='MLT', qualification='ND', duration_years=3 where name='Medical Laboratory Technician';
update public.cbt_courses set faculty_name='Faculty of Allied Health Sciences', department_code='PHT', official_programme_code='PHT', qualification='Diploma', duration_years=3 where name='Pharmacy Technician';
update public.cbt_courses set faculty_name='Faculty of Community Health Sciences', department_code='PH', official_programme_code='PH', qualification='ND', duration_years=3 where name='Public Health Technology';
update public.cbt_courses set faculty_name='Faculty of Allied Health Sciences', department_code='EVH', official_programme_code='EVT', qualification='ND', duration_years=3 where name='Environmental Health Technology';
update public.cbt_courses set faculty_name='Faculty of Allied Health Sciences', department_code='HIM', official_programme_code='HIM', qualification='ND', duration_years=2 where name='Health Information Management';
update public.cbt_courses set faculty_name='Faculty of Allied Health Sciences', department_code='DNT', official_programme_code='DNT', qualification='ND', duration_years=3 where name='Dental Health Technician';

insert into public.cbt_courses (code,name,department,description,levels,is_active,faculty_name,department_code,official_programme_code,qualification,duration_years)
values
('ND-NS','Nursing Science','Nursing Science','National Diploma in Nursing Science','{100L,200L,300L}',true,'Faculty of Nursing and Midwifery','NS','ND-NS','ND',3),
('ND-MW','Midwifery','Midwifery','Basic Midwifery Programme','{100L,200L,300L}',true,'Faculty of Nursing and Midwifery','MW','ND-MW','ND',3),
('JCHEW','Junior Community Health Extension Worker','Community Health','Junior Community Health Extension Workers','{100L,200L}',true,'Faculty of Community Health Sciences','CHE','JCHEW','Certificate',2)
on conflict (code) do update set
 name=excluded.name, department=excluded.department, description=excluded.description,
 levels=excluded.levels, is_active=true, faculty_name=excluded.faculty_name,
 department_code=excluded.department_code, official_programme_code=excluded.official_programme_code,
 qualification=excluded.qualification, duration_years=excluded.duration_years, updated_at=now();

with course_map as (
 select id, official_programme_code from public.cbt_courses
 where official_programme_code in ('ND-NS','ND-MW','CHEW','JCHEW','MLT','PHT','PH','EVT','HIM','DNT')
),
new_subjects(course_code,subject_code,subject_name,level,semester,credit_units,subject_type) as (
 values
 ('ND-NS','NUR 101','Foundations of Professional Nursing','100L','First Semester',3,'Core'),
 ('ND-NS','ANA 101','Human Anatomy & Histology I','100L','First Semester',3,'Core'),
 ('ND-NS','PHS 101','Medical Physiology I','100L','First Semester',3,'Core'),
 ('ND-NS','BIO 101','General Biology & Genetics','100L','First Semester',2,'General'),
 ('ND-NS','CHM 101','Medical Chemistry & Biochemistry','100L','First Semester',2,'General'),
 ('ND-NS','GNS 101','Use of English & Communication Skills','100L','First Semester',2,'General'),
 ('ND-NS','CLN 101','Basic Nursing Clinical Skills & Lab','100L','First Semester',3,'Clinical'),
 ('ND-NS','NUR 201','Medical-Surgical Nursing I','200L','First Semester',4,'Core'),
 ('ND-NS','MCB 201','Medical Microbiology & Parasitology','200L','First Semester',3,'Core'),
 ('ND-NS','CLN 201','Hospital Clinical Posting I (AKTH)','200L','First Semester',4,'Clinical'),
 ('CHEW','CHE 101','Introduction to Primary Health Care','100L','First Semester',3,'Core'),
 ('MLT','MLT 101','Introduction to Medical Laboratory Science','100L','First Semester',3,'Core'),
 ('PHT','PHT 101','Introduction to Pharmacology & Dispensing','100L','First Semester',3,'Core')
)
insert into public.cbt_subjects (course_id,subject_code,subject_name,level,academic_session,semester,credit_units,is_active,subject_type)
select cm.id, ns.subject_code, ns.subject_name, ns.level, '2025/2026', ns.semester, ns.credit_units, true, ns.subject_type
from new_subjects ns
join course_map cm on cm.official_programme_code=ns.course_code
on conflict (course_id,level,academic_session,semester,subject_code)
do update set subject_name=excluded.subject_name, credit_units=excluded.credit_units, is_active=true, subject_type=excluded.subject_type, updated_at=now();
