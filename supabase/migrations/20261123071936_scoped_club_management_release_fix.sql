-- Local release fix. No data updates and no change to existing policy/ACL grants.
begin;
create or replace function public.paddlio_can_manage_club_415(target_club_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id=auth.uid() and p.status='active'
      and ('Admin'=any(p.roles)
        or ('ClubAdmin'=any(p.roles) and (
          p.club_id=target_club_id
          or exists (select 1 from public.club_memberships cm
            where cm.user_id=p.id and cm.club_id=target_club_id
              and cm.status='active' and cm.role='ClubAdmin')
        )))
  );
$$;
comment on function public.paddlio_can_manage_club_415(uuid) is
  'Active global Admin, or ClubAdmin with canonical club or explicit active ClubAdmin membership; Athlete membership never grants management.';

-- Existing RLS permits club managers to write membership rows. Protect role
-- delegation as well: only an active global Admin can appoint/change managers.
create function paddlio_private.guard_membership_management_500()
returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); subject uuid; global_admin boolean;
begin
  -- Internal maintenance / Auth service operations retain their existing rights.
  if actor is null or coalesce(auth.jwt()->>'role','')='service_role' then
    if tg_op='DELETE' then return old; else return new; end if;
  end if;
  subject:=case when tg_op='DELETE' then old.user_id else new.user_id end;
  select exists(select 1 from public.profiles where id=actor and status='active'
    and 'Admin'=any(roles)) into global_admin;
  if tg_op='INSERT' then
    if subject=actor then raise exception 'membership_self_assignment_forbidden' using errcode='42501'; end if;
  elsif tg_op='UPDATE' then
    if new.user_id<>old.user_id or new.club_id<>old.club_id then
      raise exception 'membership_identity_change_forbidden' using errcode='42501';
    end if;
    if subject=actor and (new.role is distinct from old.role or new.status is distinct from old.status) then
      raise exception 'membership_self_assignment_forbidden' using errcode='42501';
    end if;
  end if;
  if not global_admin then
    if tg_op<>'INSERT' and old.role in ('ClubAdmin','Admin') then
      raise exception 'membership_admin_required' using errcode='42501';
    end if;
    if tg_op<>'DELETE' and new.role in ('ClubAdmin','Admin') then
      raise exception 'membership_admin_required' using errcode='42501';
    end if;
  end if;
  if tg_op<>'DELETE' and new.status='active' and exists(
    select 1 from public.club_join_requests_500 where user_id=subject
      and (status<>'approved' or club_id<>new.club_id)) then
    raise exception 'membership_join_approval_required' using errcode='42501';
  end if;
  if tg_op='DELETE' then return old; else return new; end if;
end;
$$;
revoke all on function paddlio_private.guard_membership_management_500() from public,anon,authenticated;
create trigger guard_membership_management_500 before insert or update or delete
  on public.club_memberships for each row execute function paddlio_private.guard_membership_management_500();
notify pgrst,'reload schema';
commit;
