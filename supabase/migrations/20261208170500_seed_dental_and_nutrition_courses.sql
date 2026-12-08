insert into public.cbt_courses (code,name,department,description,levels,is_active)
values
('DHT','Dental Health Technician','Dental Health','Dental Health Technician programme',array['100L','200L','300L']::text[],true),
('ND','Nutrition & Dietetics','Nutrition and Dietetics','Nutrition and Dietetics programme',array['100L','200L','300L']::text[],true)
on conflict (code) do nothing;