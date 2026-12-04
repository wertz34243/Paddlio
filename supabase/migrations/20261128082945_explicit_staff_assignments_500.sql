-- Local release candidate only. No legacy assignments are inferred or backfilled.
begin;

create table paddlio_private.staff_assignments_500 (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.profiles(id) on delete cascade,
  club_id uuid not null references public.clubs(id) on delete cascade,
  group_id uuid references public.training_groups(id) on delete cascade,
  athlete_id uuid references public.profiles(id) on delete cascade,
  staff_role text not null check(staff_role in ('Coach','TeamAdmin')),
  granted_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  check ((group_id is not null)::int + (athlete_id is not null)::int = 1),
  check (staff_role='Coach' or group_id is not null),
  check (staff_id<>granted_by and staff_id is distinct from athlete_id)
);
create unique index staff_group_assignment_500 on paddlio_private.staff_assignments_500(staff_id,group_id,staff_role) where group_id is not null;
create unique index staff_athlete_assignment_500 on paddlio_private.staff_assignments_500(staff_id,athlete_id,staff_role) where athlete_id is not null;
create index staff_assignment_group_500 on paddlio_private.staff_assignments_500(group_id);
create index staff_assignment_athlete_500 on paddlio_private.staff_assignments_500(athlete_id);
alter table paddlio_private.staff_assignments_500 enable row level security;
revoke all on paddlio_private.staff_assignments_500 from public,anon,authenticated;

create function public.paddlio_member_of_club_500(subject uuid, target_club uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=subject and p.status='active'
 and (p.club_id=target_club or exists(select 1 from public.club_memberships m
 where m.user_id=p.id and m.club_id=target_club and m.status='active')));
$$;

-- The club-only helpers must never turn a group or athlete assignment into
-- club-wide authority. Membership scopes Athlete reads, not staff privileges.
create or replace function public.current_user_is_club_manager(target_club_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.paddlio_can_manage_club_415(target_club_id);
$$;
create or replace function public.paddlio_user_has_club_role_0024(target_club_id uuid, allowed_roles text[])
returns boolean language sql stable security definer set search_path='' as $$
 select public.has_role('Admin')
 or ('ClubAdmin'=any(allowed_roles) and public.paddlio_can_manage_club_415(target_club_id))
 or ('Athlete'=any(allowed_roles) and public.has_role('Athlete') and public.paddlio_member_of_club_500(auth.uid(),target_club_id));
$$;
create or replace function public.paddlio_user_has_club_role_0031(target_club_id text, allowed_roles text[])
returns boolean language sql stable security definer set search_path='' as $$
 select public.has_role('Admin') or exists(select 1 from public.clubs c where c.id::text=target_club_id
 and public.paddlio_user_has_club_role_0024(c.id,allowed_roles));
$$;
create function public.paddlio_assigned_group_500(target_group uuid, required_role text)
returns boolean language sql stable security definer set search_path='' as $$
 select public.has_role(required_role) and exists (
 select 1 from paddlio_private.staff_assignments_500 a join public.training_groups g on g.id=a.group_id
 where a.staff_id=auth.uid() and a.group_id=target_group and a.staff_role=required_role
 and g.club_id=a.club_id and g.status='active' and public.paddlio_member_of_club_500(auth.uid(),g.club_id));
$$;
create or replace function public.paddlio_can_manage_group_415(target_group_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.has_role('Admin') or exists(select 1 from public.training_groups g where g.id=target_group_id
 and (public.paddlio_can_manage_club_415(g.club_id) or public.paddlio_assigned_group_500(g.id,'TeamAdmin')));
$$;
create function public.paddlio_can_staff_athlete_500(target_athlete uuid, target_club uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.has_role('Admin') or (public.paddlio_member_of_club_500(target_athlete,target_club) and (
 public.paddlio_can_manage_club_415(target_club)
 or (public.has_role('Coach') and public.paddlio_member_of_club_500(auth.uid(),target_club)
 and exists(select 1 from paddlio_private.staff_assignments_500 a where a.staff_id=auth.uid()
 and a.athlete_id=target_athlete and a.club_id=target_club and a.staff_role='Coach'))
 or exists(select 1 from public.training_groups g where g.club_id=target_club and g.status='active'
 and (public.paddlio_assigned_group_500(g.id,'TeamAdmin') or public.paddlio_assigned_group_500(g.id,'Coach'))
 and (exists(select 1 from public.group_memberships m where m.group_id=g.id and m.user_id=target_athlete and m.role='Athlete' and m.status='active')
 or exists(select 1 from public.group_members m where m.group_id=g.id and coalesce(m.user_id,m.athlete_id)=target_athlete and m.role='Athlete' and m.status='active')))));
$$;

create function public.paddlio_set_staff_assignment_500(target_staff uuid, target_club uuid,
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
   or not public.paddlio_member_of_club_500(target_staff,target_club)
   or (target_athlete is not null and not public.paddlio_member_of_club_500(target_athlete,target_club))
   then raise exception 'assignment_profile_scope' using errcode='42501'; end if;
   insert into paddlio_private.staff_assignments_500(staff_id,club_id,group_id,athlete_id,staff_role,granted_by)
   values(target_staff,target_club,target_group,target_athlete,assignment_role,auth.uid()) on conflict do nothing;
 else
   delete from paddlio_private.staff_assignments_500 where staff_id=target_staff and club_id=target_club
   and group_id is not distinct from target_group and athlete_id is not distinct from target_athlete and staff_role=assignment_role;
 end if;
end;
$$;

-- Prevent legacy coach_id and normal membership writes from granting roles.
create function paddlio_private.protect_group_identity_500()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if current_setting('role',true) in ('anon','authenticated') then
  if tg_op='INSERT' and new.coach_id is not null then raise exception 'separate_staff_assignment_required' using errcode='42501'; end if;
  if tg_op='UPDATE' and (new.id<>old.id or new.club_id is distinct from old.club_id or new.coach_id is distinct from old.coach_id)
  then raise exception 'group_identity_immutable' using errcode='42501'; end if;
 end if;
 return new;
end;
$$;
create trigger protect_group_identity_500 before insert or update on public.training_groups
for each row execute function paddlio_private.protect_group_identity_500();

create function public.paddlio_set_group_members_500(target_group uuid, athlete_ids uuid[])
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
  if not public.paddlio_member_of_club_500(subject,club) then raise exception 'athlete_outside_group_club' using errcode='42501'; end if;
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

create function public.paddlio_set_athlete_groups_500(target_athlete uuid, group_ids uuid[])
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
   if not public.paddlio_member_of_club_500(target_athlete,g.club_id) then raise exception 'athlete_outside_group_club' using errcode='42501'; end if;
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

-- DML goes through atomic RPCs; no direct client delete/upsert can bypass them.
revoke insert,update,delete on public.group_members,public.group_memberships from authenticated;
alter policy training_groups_write_415 on public.training_groups
using(public.paddlio_can_manage_group_415(id))
with check(public.paddlio_can_manage_club_415(club_id) or public.paddlio_assigned_group_500(id,'TeamAdmin'));
alter policy training_groups_read_415 on public.training_groups using (
 public.paddlio_can_manage_group_415(id) or public.paddlio_assigned_group_500(id,'Coach')
 or exists(select 1 from public.group_memberships m where m.group_id=training_groups.id and m.user_id=auth.uid() and m.status='active'));

revoke all on function paddlio_private.protect_group_identity_500() from public,anon,authenticated;
revoke all on function public.paddlio_member_of_club_500(uuid,uuid),public.paddlio_assigned_group_500(uuid,text),
 public.paddlio_can_staff_athlete_500(uuid,uuid),public.paddlio_set_staff_assignment_500(uuid,uuid,text,uuid,uuid,boolean),
 public.paddlio_set_group_members_500(uuid,uuid[]),public.paddlio_set_athlete_groups_500(uuid,uuid[]) from public,anon;
grant execute on function public.paddlio_member_of_club_500(uuid,uuid),public.paddlio_assigned_group_500(uuid,text),
 public.paddlio_can_staff_athlete_500(uuid,uuid),public.paddlio_set_staff_assignment_500(uuid,uuid,text,uuid,uuid,boolean),
 public.paddlio_set_group_members_500(uuid,uuid[]),public.paddlio_set_athlete_groups_500(uuid,uuid[]) to authenticated;

-- Trainer identity on a record is descriptive, never sufficient authorization.
create or replace function public.paddlio_can_read_training_item_0024(item public.training_plan_items)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and status='active') and (
 public.paddlio_can_manage_club_415(item.club_id)
 or item.assigned_athlete_id=auth.uid()
 or (item.owner_id=auth.uid() and item.assigned_athlete_id is null and item.assigned_group_id is null)
 or (item.assigned_athlete_id is not null and public.paddlio_can_staff_athlete_500(item.assigned_athlete_id,item.club_id))
 or (item.assigned_group_id is not null and (public.paddlio_assigned_group_500(item.assigned_group_id,'Coach')
 or public.paddlio_assigned_group_500(item.assigned_group_id,'TeamAdmin')
 or exists(select 1 from public.group_memberships m where m.group_id=item.assigned_group_id and m.user_id=auth.uid() and m.status='active')
 or exists(select 1 from public.group_members m where m.group_id=item.assigned_group_id and coalesce(m.user_id,m.athlete_id)=auth.uid() and m.status='active'))));
$$;
create or replace function public.paddlio_can_write_training_item_0024(item public.training_plan_items)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and status='active') and (
 public.paddlio_can_manage_club_415(item.club_id)
 or item.assigned_athlete_id=auth.uid()
 or (item.owner_id=auth.uid() and item.assigned_athlete_id is null and item.assigned_group_id is null)
 or (item.assigned_athlete_id is not null and public.paddlio_can_staff_athlete_500(item.assigned_athlete_id,item.club_id))
 or (item.assigned_group_id is not null and (public.paddlio_assigned_group_500(item.assigned_group_id,'Coach')
 or public.paddlio_assigned_group_500(item.assigned_group_id,'TeamAdmin'))));
$$;
create or replace function public.paddlio_can_author_trainer_feedback_0041(target_training_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.training_plan_items t where t.id=target_training_id
 and (public.paddlio_can_manage_club_415(t.club_id)
 or (public.has_role('Coach') and (
 (t.assigned_athlete_id is not null and public.paddlio_can_staff_athlete_500(t.assigned_athlete_id,t.club_id))
 or (t.assigned_group_id is not null and public.paddlio_assigned_group_500(t.assigned_group_id,'Coach'))))));
$$;
create or replace function public.paddlio_can_read_training_feedback_0024(item public.training_feedback)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and status='active') and (
 public.has_role('Admin') or item.athlete_id=auth.uid()
 or exists(select 1 from public.training_plan_items t where t.id=item.training_plan_item_id
 and (public.paddlio_can_manage_club_415(t.club_id) or public.paddlio_can_staff_athlete_500(item.athlete_id,t.club_id))));
$$;

-- BEGIN legacy scope delta
alter policy beta_feedback_release_read on public.beta_feedback using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (user_id=auth.uid() or (public.paddlio_can_manage_club_415(club_id))));
alter policy beta_testers_release_read on public.beta_testers using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (user_id=auth.uid() or (public.paddlio_can_manage_club_415(club_id))));
alter policy boats_release_read on public.boats using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (coalesce(owner_id,user_id)=auth.uid() or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_can_staff_athlete_500(coalesce(owner_id,user_id),club_id)))));
alter policy boats_release_write on public.boats using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (coalesce(owner_id,user_id)=auth.uid() or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_can_staff_athlete_500(coalesce(owner_id,user_id),club_id))))) with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (coalesce(owner_id,user_id)=auth.uid() or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_can_staff_athlete_500(coalesce(owner_id,user_id),club_id)))));
alter policy club_material_release_read on public.club_material using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (coalesce(owner_id,user_id)=auth.uid() or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_can_staff_athlete_500(coalesce(owner_id,user_id),club_id)))));
alter policy club_material_release_write on public.club_material using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (coalesce(owner_id,user_id)=auth.uid() or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_can_staff_athlete_500(coalesce(owner_id,user_id),club_id))))) with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (coalesce(owner_id,user_id)=auth.uid() or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_can_staff_athlete_500(coalesce(owner_id,user_id),club_id)))));
alter policy club_events_release_read on public.club_events using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (((public.paddlio_can_manage_club_415(club_id) or public.paddlio_assigned_group_500(group_id,'TeamAdmin') or public.paddlio_assigned_group_500(group_id,'Coach')))));
alter policy club_events_release_write on public.club_events using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (((public.paddlio_can_manage_club_415(club_id) or public.paddlio_assigned_group_500(group_id,'TeamAdmin') or public.paddlio_assigned_group_500(group_id,'Coach'))))) with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (((public.paddlio_can_manage_club_415(club_id) or public.paddlio_assigned_group_500(group_id,'TeamAdmin') or public.paddlio_assigned_group_500(group_id,'Coach')))));
alter policy club_documents_release_read on public.club_documents using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (owner_id=auth.uid() or created_by=auth.uid() or (visibility='club' and (public.paddlio_can_manage_club_415(club_id)))));
alter policy club_documents_release_write on public.club_documents using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and ((public.paddlio_can_manage_club_415(club_id)))) with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and ((public.paddlio_can_manage_club_415(club_id))));
alter policy club_settings_release_read on public.club_settings using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and ((public.paddlio_can_manage_club_415(club_id))));
alter policy club_settings_release_write on public.club_settings using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and ((public.paddlio_can_manage_club_415(club_id)))) with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and ((public.paddlio_can_manage_club_415(club_id))));
alter policy external_training_sessions_release_read on public.external_training_sessions using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (coalesce(owner_id,user_id)=auth.uid() or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_can_staff_athlete_500(coalesce(owner_id,user_id),club_id)))));
alter policy personal_bests_release_read on public.personal_bests using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (coalesce(owner_id,user_id)=auth.uid() or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_can_staff_athlete_500(coalesce(owner_id,user_id),club_id)))));
alter policy personal_bests_release_write on public.personal_bests using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (coalesce(owner_id,user_id)=auth.uid() or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_can_staff_athlete_500(coalesce(owner_id,user_id),club_id))))) with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (coalesce(owner_id,user_id)=auth.uid() or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_can_staff_athlete_500(coalesce(owner_id,user_id),club_id)))));
alter policy result_imports_release_read on public.result_imports using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (coalesce(owner_id,user_id)=auth.uid() or (public.paddlio_can_manage_club_415(club_id))));
alter policy result_imports_release_write on public.result_imports using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (coalesce(owner_id,user_id)=auth.uid() or (public.paddlio_can_manage_club_415(club_id)))) with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (coalesce(owner_id,user_id)=auth.uid() or (public.paddlio_can_manage_club_415(club_id))));
alter policy group_messages_release_read on public.group_messages using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (sender_id=auth.uid() or exists (select 1 from public.group_members gm where gm.group_id=group_messages.group_id and gm.athlete_id=auth.uid()) or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_assigned_group_500(group_id,'TeamAdmin') or public.paddlio_assigned_group_500(group_id,'Coach')))));
alter policy group_messages_release_write on public.group_messages using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (sender_id=auth.uid() and exists (select 1 from public.training_groups g where g.id=group_messages.group_id and g.club_id=group_messages.club_id) and (exists (select 1 from public.group_members gm where gm.group_id=group_messages.group_id and gm.athlete_id=auth.uid()) or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_assigned_group_500(group_id,'TeamAdmin') or public.paddlio_assigned_group_500(group_id,'Coach')))))) with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (sender_id=auth.uid() and exists (select 1 from public.training_groups g where g.id=group_messages.group_id and g.club_id=group_messages.club_id) and (exists (select 1 from public.group_members gm where gm.group_id=group_messages.group_id and gm.athlete_id=auth.uid()) or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_assigned_group_500(group_id,'TeamAdmin') or public.paddlio_assigned_group_500(group_id,'Coach'))))));
alter policy tasks_release_read on public.tasks using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (created_by=auth.uid() or (public.paddlio_can_manage_club_415(club_id)) or (club_id = public.current_user_club_id() or exists (select 1 from public.club_memberships cm where cm.club_id=tasks.club_id and cm.user_id=auth.uid() and cm.status='active'))));
alter policy tasks_release_write on public.tasks using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (created_by=auth.uid() and (public.paddlio_can_manage_club_415(club_id)))) with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (created_by=auth.uid() and (public.paddlio_can_manage_club_415(club_id))));
alter policy training_attendance_release_read on public.training_attendance using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (athlete_id=auth.uid() or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_can_staff_athlete_500(athlete_id,club_id)))));
alter policy training_attendance_release_write on public.training_attendance using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (athlete_id=auth.uid() or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_can_staff_athlete_500(athlete_id,club_id))))) with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (athlete_id=auth.uid() or ((public.paddlio_can_manage_club_415(club_id) or public.paddlio_can_staff_athlete_500(athlete_id,club_id)))));
alter policy club_posts_release_write on public.club_posts using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (author_id=auth.uid() and ((public.paddlio_can_manage_club_415(club_id) or (target_type='athlete' and public.paddlio_can_staff_athlete_500(target_user_id,club_id)) or (target_type='group' and (public.paddlio_assigned_group_500(target_group_id,'TeamAdmin') or public.paddlio_assigned_group_500(target_group_id,'Coach'))))))) with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (author_id=auth.uid() and ((public.paddlio_can_manage_club_415(club_id) or (target_type='athlete' and public.paddlio_can_staff_athlete_500(target_user_id,club_id)) or (target_type='group' and (public.paddlio_assigned_group_500(target_group_id,'TeamAdmin') or public.paddlio_assigned_group_500(target_group_id,'Coach')))))));
alter policy club_messages_release_write on public.club_messages using (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (sender_id=auth.uid() and ((public.paddlio_can_manage_club_415(club_id) or (target_type='athlete' and public.paddlio_can_staff_athlete_500(target_user_id,club_id)) or (target_type='group' and (public.paddlio_assigned_group_500(target_group_id,'TeamAdmin') or public.paddlio_assigned_group_500(target_group_id,'Coach'))))))) with check (exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='active') and (sender_id=auth.uid() and ((public.paddlio_can_manage_club_415(club_id) or (target_type='athlete' and public.paddlio_can_staff_athlete_500(target_user_id,club_id)) or (target_type='group' and (public.paddlio_assigned_group_500(target_group_id,'TeamAdmin') or public.paddlio_assigned_group_500(target_group_id,'Coach')))))));
-- Validate new references, not merely the visible row's club label.
create or replace function paddlio_private.protect_release_scope_identity()
returns trigger language plpgsql security definer set search_path = '' as $guard$
declare old_data jsonb; new_data jsonb := to_jsonb(new); k text;
begin
 if current_setting('role',true) not in ('anon','authenticated') then return new; end if;
 if tg_op='UPDATE' then
   old_data:=to_jsonb(old);
   foreach k in array ARRAY['id','club_id','owner_id','user_id','created_by','athlete_id','sender_id','author_id','target_user_id','target_group_id','target_type','group_id','task_id','assigned_to','owner_user_id','created_for_user_id','training_id'] loop
     if new_data->k is distinct from old_data->k then
       raise exception 'Record identity/scope is immutable' using errcode='42501';
     end if;
   end loop;
 end if;
 if new_data->>'owner_id' is not null and new_data->>'user_id' is not null
    and new_data->>'owner_id' <> new_data->>'user_id' then
   raise exception 'Conflicting owner identifiers' using errcode='42501';
 end if;

 if tg_op='INSERT' and not public.has_role('Admin') then
   if new_data->>'club_id' is not null and not exists (
     select 1 from public.profiles p where p.id=auth.uid() and p.status='active'
       and (p.club_id=(new_data->>'club_id')::uuid or p.active_club_id=(new_data->>'club_id')::uuid
         or exists(select 1 from public.club_memberships cm where cm.user_id=p.id and cm.club_id=(new_data->>'club_id')::uuid and cm.status='active'))
   ) then raise exception 'Cannot insert into another club' using errcode='42501'; end if;
   if tg_table_name <> 'task_assignments' then
     foreach k in array ARRAY['owner_id','user_id','athlete_id','owner_user_id','created_for_user_id'] loop
       if new_data->>k is not null and (new_data->>k)::uuid <> auth.uid() and not (
         public.paddlio_can_staff_athlete_500((new_data->>k)::uuid,(new_data->>'club_id')::uuid)
         and exists(select 1 from public.profiles p where p.id=(new_data->>k)::uuid and p.status='active'
           and (p.club_id=(new_data->>'club_id')::uuid or p.active_club_id=(new_data->>'club_id')::uuid
             or exists(select 1 from public.club_memberships cm where cm.user_id=p.id and cm.club_id=(new_data->>'club_id')::uuid and cm.status='active')))
       ) then raise exception 'Referenced account is outside actor scope' using errcode='42501'; end if;
     end loop;
   end if;
 end if;
 if tg_table_name='training_attendance' and new_data->>'user_id' is not null
    and new_data->>'user_id' is distinct from new_data->>'athlete_id'
 then raise exception 'Conflicting attendance identity' using errcode='42501'; end if;
 if tg_table_name='task_assignments' and new_data->>'user_id' is not null
    and new_data->>'user_id' is distinct from new_data->>'assigned_to'
 then raise exception 'Conflicting task recipient identity' using errcode='42501'; end if;

 if tg_op='INSERT' and tg_table_name='task_assignments' then
   if not exists (
     select 1 from public.tasks t join public.profiles recipient on recipient.id=(new_data->>'assigned_to')::uuid
     where t.id=(new_data->>'task_id')::uuid and recipient.status='active'
       and (recipient.club_id=t.club_id or recipient.active_club_id=t.club_id
            or exists(select 1 from public.club_memberships cm where cm.club_id=t.club_id and cm.user_id=recipient.id and cm.status='active'))
   ) then raise exception 'Task recipient is outside task club' using errcode='42501'; end if;
 end if;
 if tg_op='INSERT' and tg_table_name in ('club_posts','club_messages') then
   if new_data->>'target_type'='athlete' and not exists (
     select 1 from public.profiles recipient where recipient.id=(new_data->>'target_user_id')::uuid and recipient.status='active'
       and (recipient.club_id=(new_data->>'club_id')::uuid or recipient.active_club_id=(new_data->>'club_id')::uuid
            or exists(select 1 from public.club_memberships cm where cm.club_id=(new_data->>'club_id')::uuid and cm.user_id=recipient.id and cm.status='active'))
   ) then raise exception 'Message recipient is outside sender club' using errcode='42501'; end if;
   if new_data->>'target_type'='group' and not exists (
     select 1 from public.training_groups g where g.id=(new_data->>'target_group_id')::uuid and g.club_id=(new_data->>'club_id')::uuid
   ) then raise exception 'Message group is outside sender club' using errcode='42501'; end if;
 end if;
 if tg_op='INSERT' and tg_table_name='training_attendance' then
   if not exists (
     select 1 from public.training_plan_items t where t.id=(new_data->>'training_id')::uuid
     and t.club_id is not distinct from (new_data->>'club_id')::uuid
     and (t.owner_id=auth.uid() or t.coach_id=auth.uid() or t.assigned_athlete_id=auth.uid()
       or exists(select 1 from public.group_members gm where gm.group_id=t.assigned_group_id and gm.athlete_id=auth.uid())
       or public.paddlio_can_write_training_item_0024(t)
       or public.has_role('Admin'))
     and (
       t.assigned_athlete_id=(new_data->>'athlete_id')::uuid
       or t.owner_id=(new_data->>'athlete_id')::uuid
       or exists(select 1 from public.group_members gm where gm.group_id=t.assigned_group_id and gm.athlete_id=(new_data->>'athlete_id')::uuid)
       or (public.paddlio_can_staff_athlete_500((new_data->>'athlete_id')::uuid,t.club_id)
           and exists(select 1 from public.profiles recipient where recipient.id=(new_data->>'athlete_id')::uuid and recipient.club_id=t.club_id))
     )
   ) then raise exception 'Attendance does not match an accessible training and athlete' using errcode='42501'; end if;
 end if;
 return new;
end;
$guard$;

-- END legacy scope delta

-- The existing form saves details AND Athlete membership in a single transaction.
create function public.paddlio_save_group_500(target_group uuid, details jsonb, athlete_ids uuid[])
returns public.training_groups language plpgsql security definer set search_path='' as $$
declare g public.training_groups; original_club uuid;
begin
 if auth.uid() is null or details is null or jsonb_typeof(details)<>'object'
 or athlete_ids is null or array_position(athlete_ids,null) is not null
 then raise exception 'invalid_group_request' using errcode='22023'; end if;
 if exists(select 1 from jsonb_object_keys(details) k where k not in
 ('club_id','name','description','age_category','boat_classes','training_focus','color','status'))
 then raise exception 'group_field_not_editable' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(500,1);
 perform 1 from public.profiles where id=auth.uid() or id=any(athlete_ids) order by id for update;
 if target_group is null then
  g:=jsonb_populate_record(null::public.training_groups,jsonb_build_object('status','active','boat_classes','[]'::jsonb)||details);
  if not public.paddlio_can_manage_club_415(g.club_id) then raise insufficient_privilege; end if;
  insert into public.training_groups(club_id,name,description,age_category,boat_classes,training_focus,color,status)
  values(g.club_id,g.name,g.description,g.age_category,g.boat_classes,g.training_focus,g.color,g.status) returning * into g;
  perform public.paddlio_set_group_members_500(g.id,athlete_ids);
 else
  select * into g from public.training_groups where id=target_group for update;
  if not found or not public.paddlio_can_manage_group_415(g.id) then raise insufficient_privilege; end if;
  original_club:=g.club_id;
  g:=jsonb_populate_record(g,details);
  if g.club_id is distinct from original_club then raise exception 'group_identity_immutable' using errcode='42501'; end if;
  perform public.paddlio_set_group_members_500(g.id,athlete_ids);
  update public.training_groups set name=g.name,description=g.description,age_category=g.age_category,
  boat_classes=g.boat_classes,training_focus=g.training_focus,color=g.color,status=g.status,updated_at=now()
  where id=g.id returning * into g;
 end if;
 return g;
end;
$$;
revoke all on function public.paddlio_save_group_500(uuid,jsonb,uuid[]) from public,anon;
grant execute on function public.paddlio_save_group_500(uuid,jsonb,uuid[]) to authenticated;

-- Full-schema audit: permissive legacy policies coexist with newer policies.
-- Replace/remove each named bypass explicitly; a newer permissive rule alone
-- cannot restrict an older one. Never disable RLS or identity triggers.
create function public.paddlio_can_staff_profile_500(subject uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.has_role('Admin') or exists(select 1 from public.profiles p where p.id=subject and p.status='active'
 and (public.paddlio_can_staff_athlete_500(p.id,p.club_id)
 or exists(select 1 from public.club_memberships m where m.user_id=p.id and m.status='active'
 and public.paddlio_can_staff_athlete_500(p.id,m.club_id))));
$$;
create function public.paddlio_has_staff_scope_500(target_club uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.paddlio_can_manage_club_415(target_club)
 or (public.paddlio_member_of_club_500(auth.uid(),target_club) and exists(
 select 1 from paddlio_private.staff_assignments_500 a where a.staff_id=auth.uid() and a.club_id=target_club
 and public.has_role(a.staff_role) and (
 (a.group_id is not null and public.paddlio_assigned_group_500(a.group_id,a.staff_role))
 or (a.athlete_id is not null and public.paddlio_member_of_club_500(a.athlete_id,target_club)))));
$$;
revoke all on function public.paddlio_can_staff_profile_500(uuid),public.paddlio_has_staff_scope_500(uuid) from public,anon;
grant execute on function public.paddlio_can_staff_profile_500(uuid),public.paddlio_has_staff_scope_500(uuid) to authenticated;

drop policy training_groups_club_coach_or_admin_select on public.training_groups;
drop policy training_groups_coach_or_admin_write on public.training_groups;
drop policy group_members_coach_or_admin_write on public.group_members;
drop policy group_members_related_select on public.group_members;
alter policy group_members_read_415 on public.group_members using (
 coalesce(user_id,athlete_id)=auth.uid() or public.paddlio_can_manage_group_415(group_id) or public.paddlio_assigned_group_500(group_id,'Coach'));
alter policy group_memberships_read_415 on public.group_memberships using (
 user_id=auth.uid() or public.paddlio_can_manage_group_415(group_id) or public.paddlio_assigned_group_500(group_id,'Coach'));
alter policy profiles_self_select on public.profiles using(id=auth.uid() or public.paddlio_can_staff_profile_500(id));
alter policy training_plan_items_scope_select on public.training_plan_items using(public.paddlio_can_read_training_item_0024(training_plan_items));
alter policy training_plan_items_scope_write on public.training_plan_items
using(public.paddlio_can_write_training_item_0024(training_plan_items)) with check(public.paddlio_can_write_training_item_0024(training_plan_items));
alter policy training_feedback_scope_select on public.training_feedback using(public.paddlio_can_read_training_feedback_0024(training_feedback));
alter policy season_goals_scope_select on public.season_goals using(athlete_id=auth.uid() or public.paddlio_can_staff_profile_500(athlete_id));
alter policy season_goals_scope_write on public.season_goals using(athlete_id=auth.uid() or public.paddlio_can_staff_profile_500(athlete_id))
with check(athlete_id=auth.uid() or public.paddlio_can_staff_profile_500(athlete_id));
alter policy training_journal_select_415 on public.training_journal_entries using(athlete_id=auth.uid() or public.paddlio_can_staff_profile_500(athlete_id));
drop policy competitions_coach_or_admin_write on public.competitions;
alter policy competition_results_scope_select on public.competition_results using(athlete_id=auth.uid() or public.paddlio_can_staff_profile_500(athlete_id));
alter policy competition_results_select_own_club_admin_0043 on public.competition_results using(athlete_id=auth.uid() or public.paddlio_can_staff_profile_500(athlete_id));
alter policy competition_results_write_own_club_admin_0043 on public.competition_results
using(athlete_id=auth.uid() or public.paddlio_can_staff_profile_500(athlete_id)) with check(athlete_id=auth.uid() or public.paddlio_can_staff_profile_500(athlete_id));
alter policy training_templates_scope_select on public.training_templates using(owner_id=auth.uid() or public.has_role('Admin')
 or (visibility='club' and public.paddlio_has_staff_scope_500(club_id)));
alter policy training_templates_scope_write on public.training_templates using(owner_id=auth.uid() or public.paddlio_can_manage_club_415(club_id))
with check(owner_id=auth.uid() or public.paddlio_can_manage_club_415(club_id));
alter policy training_attendance_insert on public.training_attendance with check(athlete_id=auth.uid() or public.paddlio_can_staff_athlete_500(athlete_id,club_id));
alter policy training_attendance_update on public.training_attendance using(athlete_id=auth.uid() or public.paddlio_can_staff_athlete_500(athlete_id,club_id))
with check(athlete_id=auth.uid() or public.paddlio_can_staff_athlete_500(athlete_id,club_id));
alter policy training_attendance_delete on public.training_attendance using(public.paddlio_can_staff_athlete_500(athlete_id,club_id)
 and exists(select 1 from public.training_plan_items t where t.id=training_attendance.training_id
 and (t.date+coalesce(t.end_time,t.start_time+make_interval(mins=>greatest(t.duration_minutes,0)),'23:59'::time))<localtimestamp));

-- Staff can create their own tasks, but delegation always checks the recipient.
alter policy tasks_release_write on public.tasks using(created_by=auth.uid() and public.paddlio_has_staff_scope_500(club_id))
with check(created_by=auth.uid() and public.paddlio_has_staff_scope_500(club_id));
alter policy task_assignments_release_write on public.task_assignments using(exists(select 1 from public.tasks t where t.id=task_id
 and t.created_by=auth.uid() and public.paddlio_can_staff_athlete_500(assigned_to,t.club_id)))
with check(exists(select 1 from public.tasks t where t.id=task_id and t.created_by=auth.uid() and public.paddlio_can_staff_athlete_500(assigned_to,t.club_id)));
alter policy task_assignments_release_read on public.task_assignments using(assigned_to=auth.uid() or exists(select 1 from public.tasks t where t.id=task_id
 and (public.paddlio_can_manage_club_415(t.club_id) or (t.created_by=auth.uid() and public.paddlio_can_staff_athlete_500(assigned_to,t.club_id)))));

-- "Coaches" is a shared club audience, not a global-role + Athlete-membership shortcut.
alter policy club_posts_release_read on public.club_posts using(author_id=auth.uid() or public.paddlio_can_manage_club_415(club_id)
 or (public.paddlio_member_of_club_500(auth.uid(),club_id) and (
 target_type='club' or (target_type='coaches' and public.paddlio_has_staff_scope_500(club_id))
 or (target_type='athletes' and public.has_role('Athlete')) or (target_type='athlete' and target_user_id=auth.uid())
 or (target_type='group' and (public.paddlio_assigned_group_500(target_group_id,'Coach') or public.paddlio_assigned_group_500(target_group_id,'TeamAdmin')
 or exists(select 1 from public.group_members m where m.group_id=target_group_id and coalesce(m.user_id,m.athlete_id)=auth.uid() and m.status='active'))))));
alter policy club_messages_release_read on public.club_messages using(sender_id=auth.uid() or public.paddlio_can_manage_club_415(club_id)
 or (public.paddlio_member_of_club_500(auth.uid(),club_id) and (
 target_type='club' or (target_type='coaches' and public.paddlio_has_staff_scope_500(club_id))
 or (target_type='athletes' and public.has_role('Athlete')) or (target_type='athlete' and target_user_id=auth.uid())
 or (target_type='group' and (public.paddlio_assigned_group_500(target_group_id,'Coach') or public.paddlio_assigned_group_500(target_group_id,'TeamAdmin')
 or exists(select 1 from public.group_members m where m.group_id=target_group_id and coalesce(m.user_id,m.athlete_id)=auth.uid() and m.status='active'))))));

create or replace function public.paddlio_visible_contact_profiles_20261002()
returns table(id uuid,first_name text,last_name text,display_name text,club_id uuid,roles text[])
language sql stable security definer set search_path='' as $$
 select c.id,c.first_name,c.last_name,c.display_name,c.club_id,c.roles from public.profiles c
 where c.status='active' and exists(select 1 from public.profiles me where me.id=auth.uid() and me.status='active')
 and (c.id=auth.uid() or public.paddlio_can_staff_profile_500(c.id)
 or exists(select 1 from public.direct_messages d where d.deleted_at is null
 and ((d.sender_id=auth.uid() and d.receiver_id=c.id) or (d.receiver_id=auth.uid() and d.sender_id=c.id)))
 or exists(select 1 from public.group_memberships mine join public.group_memberships theirs on theirs.group_id=mine.group_id
 where mine.user_id=auth.uid() and theirs.user_id=c.id and mine.status='active' and theirs.status='active'))
 order by coalesce(c.display_name,c.first_name,c.last_name,'');
$$;

create function public.paddlio_training_has_athlete_500(target_training uuid, target_athlete uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.training_plan_items t where t.id=target_training and (
 t.assigned_athlete_id=target_athlete
 or (t.assigned_athlete_id is null and t.assigned_group_id is null and t.owner_id=target_athlete)
 or (t.assigned_group_id is not null and (
 exists(select 1 from public.group_memberships m where m.group_id=t.assigned_group_id and m.user_id=target_athlete and m.role='Athlete' and m.status='active')
 or exists(select 1 from public.group_members m where m.group_id=t.assigned_group_id and coalesce(m.user_id,m.athlete_id)=target_athlete and m.role='Athlete' and m.status='active')))));
$$;
revoke all on function public.paddlio_training_has_athlete_500(uuid,uuid) from public,anon;
grant execute on function public.paddlio_training_has_athlete_500(uuid,uuid) to authenticated;
create or replace function public.paddlio_can_write_training_feedback_0024(item public.training_feedback)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and status='active')
 and item.author_id=auth.uid() and public.paddlio_training_has_athlete_500(item.training_plan_item_id,item.athlete_id)
 and ((item.feedback_type='athlete' and item.athlete_id=auth.uid())
 or (item.feedback_type='trainer' and item.coach_id=auth.uid() and public.paddlio_can_author_trainer_feedback_0041(item.training_plan_item_id)));
$$;
alter policy training_feedback_update_0024 on public.training_feedback
using(public.paddlio_can_write_training_feedback_0024(training_feedback))
with check(public.paddlio_can_write_training_feedback_0024(training_feedback));
create function paddlio_private.guard_feedback_identity_500() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if current_setting('role',true) in ('anon','authenticated') and (
 new.id is distinct from old.id or new.training_plan_item_id is distinct from old.training_plan_item_id
 or new.athlete_id is distinct from old.athlete_id or new.author_id is distinct from old.author_id
 or new.coach_id is distinct from old.coach_id or new.feedback_type is distinct from old.feedback_type)
 then raise exception 'feedback_identity_immutable' using errcode='42501'; end if;
 return new;
end;$$;
revoke all on function paddlio_private.guard_feedback_identity_500() from public,anon,authenticated;
create trigger guard_feedback_identity_500 before update on public.training_feedback
for each row execute function paddlio_private.guard_feedback_identity_500();

notify pgrst,'reload schema';
commit;
