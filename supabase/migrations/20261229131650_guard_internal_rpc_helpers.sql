
-- Candidate for isolated synthetic testing; do not deploy without review.
-- Preserve authorization semantics; raw arbitrary-membership lookup is owner-only.
-- The old public membership signature remains callable for own membership and its two policies.
begin;

do $guard$
declare expected record; actual record; member_callers text[]; training_callers text[]; member_policies text[];
begin
  for expected in select * from (values
    ('public.paddlio_member_of_club_500(uuid,uuid)', 'de49003a2fb4cebae4ef287724dc5772'),
    ('public.paddlio_training_has_athlete_500(uuid,uuid)', '90f0c01e85b7a4d9594f2ffdb3da2c31'),
    ('public.paddlio_can_staff_athlete_500(uuid,uuid)', '522e58b23b26f83ed43500d8239ce075'),
    ('public.paddlio_set_staff_assignment_500(uuid,uuid,text,uuid,uuid,boolean)', '56cbd6ed4c4e41dd0ea9037b1300d6ff'),
    ('public.paddlio_set_group_members_500(uuid,uuid[])', '6adf196a3c8b5a7498a988353f20c843'),
    ('public.paddlio_set_athlete_groups_500(uuid,uuid[])', 'af0614069feee15d800dbc089cb96604'),
    ('public.paddlio_has_staff_scope_500(uuid)', '18d03930291d6f14b13e0a726bd2d525'),
    ('public.paddlio_can_write_training_feedback_0024(public.training_feedback)', '1c60b8bb9e6ddb495491644990e41eab')
  ) as v(signature, body_hash)
  loop
    select p.prosrc,p.prosecdef,p.proowner,p.proconfig
      into actual from pg_catalog.pg_proc p
      where p.oid=pg_catalog.to_regprocedure(expected.signature);
    if not found or not actual.prosecdef
       or actual.proowner <> 'postgres'::pg_catalog.regrole
       or not coalesce('search_path=""'=any(actual.proconfig),false)
       or pg_catalog.md5(pg_catalog.regexp_replace(actual.prosrc,'[[:space:]]','','g'))<>expected.body_hash
    then raise exception 'Unexpected helper source/owner/config: %',expected.signature; end if;
  end loop;
  select pg_catalog.array_agg(n.nspname||'.'||p.proname order by n.nspname,p.proname)
    into member_callers from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
    where n.nspname not in ('pg_catalog','information_schema') and p.prosrc like '%public.paddlio_member_of_club_500(%';
  if member_callers is distinct from array[
    'public.paddlio_assigned_group_500','public.paddlio_can_staff_athlete_500','public.paddlio_has_staff_scope_500',
    'public.paddlio_set_athlete_groups_500','public.paddlio_set_group_members_500','public.paddlio_set_staff_assignment_500',
    'public.paddlio_user_has_club_role_0024']::text[]
    then raise exception 'Unexpected membership helper callers: %',member_callers; end if;
  select pg_catalog.array_agg(n.nspname||'.'||p.proname order by n.nspname,p.proname)
    into training_callers from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
    where n.nspname not in ('pg_catalog','information_schema') and p.prosrc like '%public.paddlio_training_has_athlete_500(%';
  if training_callers is distinct from array['public.paddlio_can_write_training_feedback_0024']::text[]
    then raise exception 'Unexpected training helper callers: %',training_callers; end if;
  select pg_catalog.array_agg(n.nspname||'.'||c.relname||'.'||p.polname order by n.nspname,c.relname,p.polname)
    into member_policies from pg_catalog.pg_policy p
    join pg_catalog.pg_class c on c.oid=p.polrelid
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where coalesce(pg_catalog.pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid),'')
      like '%paddlio_member_of_club_500%';
  if member_policies is distinct from array['public.club_messages.club_messages_release_read','public.club_posts.club_posts_release_read']::text[]
    then raise exception 'Unexpected direct membership policies: %',member_policies; end if;
  if exists(select 1 from pg_catalog.pg_policy p
    where (coalesce(pg_catalog.pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid),'')) like '%paddlio_training_has_athlete_500%')
    then raise exception 'Unexpected direct training-helper policy'; end if;
  if exists(select 1 from pg_catalog.pg_policy p
    where p.polname in ('club_messages_release_read','club_posts_release_read')
    and pg_catalog.regexp_replace(pg_catalog.pg_get_expr(p.polqual,p.polrelid),'[[:space:]]','','g') not like '%paddlio_member_of_club_500(auth.uid(),club_id)%')
    then raise exception 'Unexpected non-self member policy'; end if;
end;
$guard$;

create function paddlio_private.paddlio_member_of_club_500(subject uuid, target_club uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=subject and p.status='active'
 and (p.club_id=target_club or exists(select 1 from public.club_memberships m
 where m.user_id=p.id and m.club_id=target_club and m.status='active')));
$$;

-- No direct execution of the raw lookup, even through private schema SQL.
revoke all on function paddlio_private.paddlio_member_of_club_500(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.paddlio_member_of_club_500(subject uuid, target_club uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when auth.uid() is not null and subject=auth.uid()
        then paddlio_private.paddlio_member_of_club_500(subject,target_club)
        else false end;
$$;
revoke all on function public.paddlio_member_of_club_500(uuid,uuid) from public,anon;
grant execute on function public.paddlio_member_of_club_500(uuid,uuid) to authenticated, service_role;

create or replace function public.paddlio_can_staff_athlete_500(target_athlete uuid, target_club uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.has_role('Admin') or (paddlio_private.paddlio_member_of_club_500(target_athlete,target_club) and (
 public.paddlio_can_manage_club_415(target_club)
 or (public.has_role('Coach') and paddlio_private.paddlio_member_of_club_500(auth.uid(),target_club)
 and exists(select 1 from paddlio_private.staff_assignments_500 a where a.staff_id=auth.uid()
 and a.athlete_id=target_athlete and a.club_id=target_club and a.staff_role='Coach'))
 or exists(select 1 from public.training_groups g where g.club_id=target_club and g.status='active'
 and (public.paddlio_assigned_group_500(g.id,'TeamAdmin') or public.paddlio_assigned_group_500(g.id,'Coach'))
 and (exists(select 1 from public.group_memberships m where m.group_id=g.id and m.user_id=target_athlete and m.role='Athlete' and m.status='active')
 or exists(select 1 from public.group_members m where m.group_id=g.id and coalesce(m.user_id,m.athlete_id)=target_athlete and m.role='Athlete' and m.status='active')))));
$$;

create or replace function public.paddlio_set_staff_assignment_500(target_staff uuid, target_club uuid,
 assignment_role text, target_group uuid default null, target_athlete uuid default null, enabled boolean default true)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.paddlio_can_manage_club_415(target_club) or target_staff=auth.uid()
 then raise exception 'staff_assignment_forbidden' using errcode='42501'; end if;
 if assignment_role not in ('Coach','TeamAdmin') or enabled is null
 or (target_group is not null)::int+(target_athlete is not null)::int<>1
 or (assignment_role='TeamAdmin' and target_group is null) or target_staff=target_athlete
 then raise exception 'invalid_staff_assignment' using errcode='22023'; end if;
 -- Shared with membership replacements: serialize assignment/revocation and
 -- replacements before their permission checks. No session flags bypass guards.
 perform pg_catalog.pg_advisory_xact_lock(500,1);
 perform 1 from public.profiles where id in (auth.uid(),target_staff,target_athlete) order by id for update;
 if not public.paddlio_can_manage_club_415(target_club) then raise insufficient_privilege; end if;
 if target_group is not null then
   perform 1 from public.training_groups where id=target_group and club_id=target_club for update;
   if not found then raise exception 'assignment_group_scope' using errcode='42501'; end if;
 end if;
 if enabled then
   if not exists(select 1 from public.profiles where id=target_staff and status='active' and assignment_role=any(roles))
   or not paddlio_private.paddlio_member_of_club_500(target_staff,target_club)
   or (target_athlete is not null and not paddlio_private.paddlio_member_of_club_500(target_athlete,target_club))
   then raise exception 'assignment_profile_scope' using errcode='42501'; end if;
   insert into paddlio_private.staff_assignments_500(staff_id,club_id,group_id,athlete_id,staff_role,granted_by)
   values(target_staff,target_club,target_group,target_athlete,assignment_role,auth.uid()) on conflict do nothing;
 else
   delete from paddlio_private.staff_assignments_500 where staff_id=target_staff and club_id=target_club
   and group_id is not distinct from target_group and athlete_id is not distinct from target_athlete and staff_role=assignment_role;
 end if;
end;
$$;

create or replace function public.paddlio_set_group_members_500(target_group uuid, athlete_ids uuid[])
returns void language plpgsql security definer set search_path='' as $$
declare club uuid; subject uuid;
begin
 if auth.uid() is null or athlete_ids is null or array_position(athlete_ids,null) is not null
 then raise exception 'invalid_membership_request' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(500,1);
 perform 1 from public.profiles where id=auth.uid() or id=any(athlete_ids) order by id for update;
 select club_id into club from public.training_groups where id=target_group for update;
 if not found or not public.paddlio_can_manage_group_415(target_group) then raise exception 'group_management_forbidden' using errcode='42501'; end if;
 foreach subject in array athlete_ids loop
  if not paddlio_private.paddlio_member_of_club_500(subject,club) then raise exception 'athlete_outside_group_club' using errcode='42501'; end if;
  if exists(select 1 from public.group_memberships where group_id=target_group and user_id=subject and role<>'Athlete')
  or exists(select 1 from public.group_members where group_id=target_group and coalesce(user_id,athlete_id)=subject and role<>'Athlete')
  then raise exception 'staff_membership_must_be_preserved' using errcode='42501'; end if;
 end loop;
 delete from public.group_members where group_id=target_group and role='Athlete' and not (coalesce(user_id,athlete_id)=any(athlete_ids));
 delete from public.group_memberships where group_id=target_group and role='Athlete' and not (user_id=any(athlete_ids));
 insert into public.group_memberships(group_id,user_id,role,status)
 select target_group,s,'Athlete','active' from (select distinct unnest(athlete_ids) s) ids
 on conflict(group_id,user_id) do update set status='active';
 insert into public.group_members(group_id,athlete_id,user_id,role,status)
 select target_group,s,s,'Athlete','active' from (select distinct unnest(athlete_ids) s) ids
 where not exists(select 1 from public.group_members m where m.group_id=target_group and coalesce(m.user_id,m.athlete_id)=s);
 update public.group_members set status='active' where group_id=target_group and role='Athlete' and coalesce(user_id,athlete_id)=any(athlete_ids);
end;
$$;

create or replace function public.paddlio_set_athlete_groups_500(target_athlete uuid, group_ids uuid[])
returns void language plpgsql security definer set search_path='' as $$
declare g record;
begin
 if auth.uid() is null or target_athlete is null or group_ids is null or array_position(group_ids,null) is not null
 then raise exception 'invalid_membership_request' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(500,1);
 perform 1 from public.profiles where id in (auth.uid(),target_athlete) order by id for update;
 if exists(select 1 from unnest(group_ids) id where not exists(select 1 from public.training_groups t where t.id=id)
 or not public.paddlio_can_manage_group_415(id)) then raise exception 'group_management_forbidden' using errcode='42501'; end if;
 -- Only replace Athlete memberships in groups the caller can manage. An empty
 -- selection never removes assignments in other groups or staff memberships.
 for g in select t.id,t.club_id from public.training_groups t where public.paddlio_can_manage_group_415(t.id)
 and (t.id=any(group_ids) or exists(select 1 from public.group_memberships m where m.group_id=t.id and m.user_id=target_athlete and m.role='Athlete')
 or exists(select 1 from public.group_members m where m.group_id=t.id and coalesce(m.user_id,m.athlete_id)=target_athlete and m.role='Athlete')) order by t.id for update loop
  if not public.paddlio_can_manage_group_415(g.id) then raise insufficient_privilege; end if;
  if g.id=any(group_ids) then
   if not paddlio_private.paddlio_member_of_club_500(target_athlete,g.club_id) then raise exception 'athlete_outside_group_club' using errcode='42501'; end if;
   if exists(select 1 from public.group_memberships where group_id=g.id and user_id=target_athlete and role<>'Athlete')
   or exists(select 1 from public.group_members where group_id=g.id and coalesce(user_id,athlete_id)=target_athlete and role<>'Athlete')
   then raise exception 'staff_membership_must_be_preserved' using errcode='42501'; end if;
   insert into public.group_memberships(group_id,user_id,role,status) values(g.id,target_athlete,'Athlete','active')
   on conflict(group_id,user_id) do update set status='active';
   insert into public.group_members(group_id,athlete_id,user_id,role,status)
   select g.id,target_athlete,target_athlete,'Athlete','active'
   where not exists(select 1 from public.group_members where group_id=g.id and coalesce(user_id,athlete_id)=target_athlete);
   update public.group_members set status='active' where group_id=g.id and coalesce(user_id,athlete_id)=target_athlete and role='Athlete';
  else
   delete from public.group_members where group_id=g.id and coalesce(user_id,athlete_id)=target_athlete and role='Athlete';
   delete from public.group_memberships where group_id=g.id and user_id=target_athlete and role='Athlete';
  end if;
 end loop;
end;
$$;

create or replace function public.paddlio_has_staff_scope_500(target_club uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.paddlio_can_manage_club_415(target_club)
 or (paddlio_private.paddlio_member_of_club_500(auth.uid(),target_club) and exists(
 select 1 from paddlio_private.staff_assignments_500 a where a.staff_id=auth.uid() and a.club_id=target_club
 and public.has_role(a.staff_role) and (
 (a.group_id is not null and public.paddlio_assigned_group_500(a.group_id,a.staff_role))
 or (a.athlete_id is not null and paddlio_private.paddlio_member_of_club_500(a.athlete_id,target_club)))));
$$;

-- The feedback authorization definer (postgres) retains its internal call.
-- service_role already held EXECUTE and is privileged; preserve that grant.
revoke all on function public.paddlio_training_has_athlete_500(uuid,uuid) from public,anon,authenticated;

do $postflight$
begin
  if pg_catalog.has_function_privilege('anon','public.paddlio_member_of_club_500(uuid,uuid)','EXECUTE') 
  or not pg_catalog.has_function_privilege('authenticated','public.paddlio_member_of_club_500(uuid,uuid)','EXECUTE')
  or pg_catalog.has_function_privilege('anon','public.paddlio_training_has_athlete_500(uuid,uuid)','EXECUTE')
  or pg_catalog.has_function_privilege('authenticated','public.paddlio_training_has_athlete_500(uuid,uuid)','EXECUTE')
  or pg_catalog.has_function_privilege('authenticated','paddlio_private.paddlio_member_of_club_500(uuid,uuid)','EXECUTE')
  or pg_catalog.has_function_privilege('anon','paddlio_private.paddlio_member_of_club_500(uuid,uuid)','EXECUTE')
  or pg_catalog.has_function_privilege('service_role','paddlio_private.paddlio_member_of_club_500(uuid,uuid)','EXECUTE')
  then raise exception 'Unexpected helper execute privilege after migration'; end if;
end;
$postflight$;
notify pgrst,'reload schema';
commit;
