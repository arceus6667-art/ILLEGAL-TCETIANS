create table public.tcet_departments (
  code text primary key,
  name text not null unique,
  category text not null,
  sort_order integer not null
);
alter table public.tcet_departments enable row level security;
revoke all on public.tcet_departments from public, anon, authenticated;
grant select on public.tcet_departments to authenticated;
create policy department_read on public.tcet_departments for select to authenticated
  using ((select portal_private.is_student()) or (select portal_private.is_admin()));

insert into public.tcet_departments values
  ('computer','Computer Engineering','Engineering',10),
  ('it','Information Technology','Engineering',20),
  ('extc','Electronics & Telecommunication Engineering','Engineering',30),
  ('ecs','Electronics and Computer Science','Engineering',40),
  ('mech','Mechanical Engineering','Engineering',50),
  ('civil','Civil Engineering','Engineering',60),
  ('aids','Artificial Intelligence and Data Science','Engineering',70),
  ('iot','Computer Science and Engineering (IoT)','Engineering',80),
  ('aiml','Artificial Intelligence and Machine Learning','Engineering',90),
  ('cyber','Computer Science and Engineering (Cyber Security)','Engineering',100),
  ('mme','Mechanical and Mechatronics Engineering (Additive Manufacturing)','Engineering',110),
  ('wp-computer','Computer Engineering (Working Professionals)','Working Professionals',120),
  ('wp-aids','Artificial Intelligence and Data Science (Working Professionals)','Working Professionals',130),
  ('bca','Bachelor of Computer Applications (BCA)','Computer Applications',140),
  ('bba','Bachelor of Business Administration (BBA)','Management',150),
  ('bv-aids','B.Voc Artificial Intelligence and Data Science','Vocational',160),
  ('bv-software','B.Voc Software Development','Vocational',170),
  ('bv-animation','B.Voc Animation & Graphic Designing','Vocational',180),
  ('bv-data','B.Voc Data Analytics','Vocational',190);

alter table public.tcet_enrollment
  drop constraint tcet_enrollment_branch_check,
  add constraint tcet_enrollment_branch_check check (char_length(branch) between 2 and 120),
  alter column semester drop not null,
  alter column division drop not null,
  add column academic_year smallint check (academic_year between 1 and 4),
  add column department_code text references public.tcet_departments(code),
  add constraint tcet_enrollment_academic_details check ((academic_year is null) = (department_code is null));

drop policy enrollment_request on public.tcet_enrollment;
revoke insert (branch,semester,division) on public.tcet_enrollment from authenticated;

create function portal_private.complete_student_onboarding(p_year smallint,p_department text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_department_name text;
begin
  if v_user is null or not portal_private.is_student() then raise insufficient_privilege; end if;
  select name into v_department_name from public.tcet_departments where code = p_department;
  if p_year is null or p_year not between 1 and 4 or v_department_name is null then
    raise invalid_parameter_value using message = 'Select a valid TCET year and department.';
  end if;
  insert into public.tcet_enrollment(user_id,branch,status,academic_year,department_code)
  values(v_user,v_department_name,'approved',p_year,p_department)
  on conflict (user_id) do update set
    branch = excluded.branch, status = 'approved', academic_year = excluded.academic_year,
    department_code = excluded.department_code
  where tcet_enrollment.status <> 'suspended';
  if not found then raise insufficient_privilege using message = 'This account is suspended.'; end if;
end $$;
revoke all on function portal_private.complete_student_onboarding(smallint,text) from public;
grant execute on function portal_private.complete_student_onboarding(smallint,text) to authenticated;
create function public.tcet_complete_onboarding(p_year smallint,p_department text)
returns void language sql security invoker set search_path = ''
as $$ select portal_private.complete_student_onboarding(p_year,p_department) $$;
revoke all on function public.tcet_complete_onboarding(smallint,text) from public;
grant execute on function public.tcet_complete_onboarding(smallint,text) to authenticated;

create or replace function public.tcet_access() returns text
language sql stable security invoker set search_path = ''
as $$
  select case when portal_private.is_admin() then 'admin'
    when portal_private.is_student() then coalesce((
      select case when status = 'suspended' then 'suspended'
        when status = 'approved' and academic_year is not null then 'approved'
        else 'student' end
      from public.tcet_enrollment where user_id = auth.uid()
    ),'student') else 'ineligible' end
$$;

create or replace function portal_private.is_approved() returns boolean
language sql stable security definer set search_path = ''
as $$
  select portal_private.is_student() and exists (
    select 1 from public.tcet_enrollment
    where user_id = auth.uid() and status = 'approved' and academic_year is not null
  )
$$;
