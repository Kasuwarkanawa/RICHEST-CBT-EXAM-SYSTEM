-- Seed the official RICHEST faculty / department / programme hierarchy supplied by the college.
-- Faculty codes FNM, FCHS and FAHS are internal registry keys derived from faculty names;
-- programme and department codes below follow the college's supplied catalogue.
-- This migration does not infer intake batches or academic regulations.
-- It does not modify CBT course/subject rows or student/assessment/result data.

DO $$
BEGIN
  -- Stop rather than silently re-label an existing master record.
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('FNM','Faculty of Nursing and Midwifery'),
      ('FCHS','Faculty of Community Health Sciences'),
      ('FAHS','Faculty of Allied Health Sciences')
    ) v(code,name)
    JOIN public.faculties f ON f.code=v.code
    WHERE f.name <> v.name
  ) THEN
    RAISE EXCEPTION 'Faculty code conflict; reconcile the existing faculty record first.';
  END IF;

  INSERT INTO public.faculties(code,name,short_name,status)
  VALUES
    ('FNM','Faculty of Nursing and Midwifery','FNM','ACTIVE'),
    ('FCHS','Faculty of Community Health Sciences','FCHS','ACTIVE'),
    ('FAHS','Faculty of Allied Health Sciences','FAHS','ACTIVE')
  ON CONFLICT (code) DO NOTHING;

  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('NS','Nursing Science','FNM'),
      ('MW','Midwifery','FNM'),
      ('CHE','Community Health','FCHS'),
      ('PH','Public Health Technology','FCHS'),
      ('MLT','Medical Laboratory','FAHS'),
      ('PHT','Pharmacy Technician','FAHS'),
      ('EVH','Environmental Health','FAHS'),
      ('HIM','Health Information Management','FAHS'),
      ('DNT','Dental Health','FAHS')
    ) v(code,name,faculty_code)
    JOIN public.departments d ON d.code=v.code
    JOIN public.faculties f ON f.id=d.faculty_id
    WHERE d.name <> v.name OR f.code <> v.faculty_code
  ) THEN
    RAISE EXCEPTION 'Department code/name/faculty conflict; reconcile before seeding.';
  END IF;

  INSERT INTO public.departments(code,name,short_name,faculty_id,status)
  SELECT v.code,v.name,v.code,f.id,'ACTIVE'
  FROM (VALUES
    ('NS','Nursing Science','FNM'),
    ('MW','Midwifery','FNM'),
    ('CHE','Community Health','FCHS'),
    ('PH','Public Health Technology','FCHS'),
    ('MLT','Medical Laboratory','FAHS'),
    ('PHT','Pharmacy Technician','FAHS'),
    ('EVH','Environmental Health','FAHS'),
    ('HIM','Health Information Management','FAHS'),
    ('DNT','Dental Health','FAHS')
  ) v(code,name,faculty_code)
  JOIN public.faculties f ON f.code=v.faculty_code
  ON CONFLICT (code) DO NOTHING;

  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('ND-NS','National Diploma in Nursing Science','ND','NS',6),
      ('ND-MW','National Diploma in Midwifery','ND','MW',6),
      ('CHEW','Community Health Extension Worker','Diploma','CHE',6),
      ('JCHEW','Junior Community Health Extension Worker','Certificate','CHE',4),
      ('PH','Public Health Technology','ND','PH',6),
      ('MLT','Medical Laboratory Technician','ND','MLT',6),
      ('PHT','Pharmacy Technician','Diploma','PHT',6),
      ('EVT','Environmental Health Technology','ND','EVH',6),
      ('HIM','Health Information Management','ND','HIM',4),
      ('DNT','Dental Therapy','ND','DNT',6)
    ) v(code,name,degree_type,department_code,duration)
    JOIN public.programs p ON p.code=v.code
    JOIN public.departments d ON d.id=p.department_id
    WHERE p.name <> v.name
       OR p.degree_type <> v.degree_type
       OR p.duration_in_semesters <> v.duration
       OR d.code <> v.department_code
  ) THEN
    RAISE EXCEPTION 'Programme code/name/qualification/duration/department conflict; reconcile before seeding.';
  END IF;

  INSERT INTO public.programs(code,name,short_name,degree_type,duration_in_semesters,department_id,status)
  SELECT v.code,v.name,v.code,v.degree_type,v.duration,d.id,'ACTIVE'
  FROM (VALUES
    ('ND-NS','National Diploma in Nursing Science','ND','NS',6),
    ('ND-MW','National Diploma in Midwifery','ND','MW',6),
    ('CHEW','Community Health Extension Worker','Diploma','CHE',6),
    ('JCHEW','Junior Community Health Extension Worker','Certificate','CHE',4),
    ('PH','Public Health Technology','ND','PH',6),
    ('MLT','Medical Laboratory Technician','ND','MLT',6),
    ('PHT','Pharmacy Technician','Diploma','PHT',6),
    ('EVT','Environmental Health Technology','ND','EVH',6),
    ('HIM','Health Information Management','ND','HIM',4),
    ('DNT','Dental Therapy','ND','DNT',6)
  ) v(code,name,degree_type,department_code,duration)
  JOIN public.departments d ON d.code=v.department_code
  ON CONFLICT (code) DO NOTHING;

  IF EXISTS (
    SELECT 1 FROM (VALUES
      (1,'First Semester'),(2,'Second Semester'),
      (3,'Third Semester'),(4,'Fourth Semester'),
      (5,'Fifth Semester'),(6,'Sixth Semester')
    ) v(number,label)
    JOIN public.semesters s ON s.number=v.number
    WHERE s.label <> v.label OR s.display_order <> v.number
  ) THEN
    RAISE EXCEPTION 'Semester number/label conflict; reconcile before seeding.';
  END IF;

  INSERT INTO public.semesters(number,label,display_order,is_active)
  VALUES
    (1,'First Semester',1,true),
    (2,'Second Semester',2,true),
    (3,'Third Semester',3,true),
    (4,'Fourth Semester',4,true),
    (5,'Fifth Semester',5,true),
    (6,'Sixth Semester',6,true)
  ON CONFLICT (number) DO NOTHING;

  IF EXISTS (
    SELECT 1 FROM public.academic_sessions
    WHERE code='2025/2026' AND label<>'2025/2026'
  ) THEN
    RAISE EXCEPTION 'Academic session code 2025/2026 already exists with a different label.';
  END IF;

  INSERT INTO public.academic_sessions(code,label,status,is_current)
  VALUES ('2025/2026','2025/2026','ACTIVE',false)
  ON CONFLICT (code) DO NOTHING;
END $$;
