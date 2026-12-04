-- Stage A only: additive, no backfill and no changes to existing memberships.
begin;
create schema if not exists paddlio_private;

-- Immutable signup intent. Never read mutable Auth metadata again on login.
create table paddlio_private.registration_club_intents_500 (
  user_id uuid primary key references auth.users(id) on delete cascade,
  club_id uuid not null references public.clubs(id),
  created_at timestamptz not null default now()
);
revoke all on paddlio_private.registration_club_intents_500 from public, anon, authenticated;
alter table paddlio_private.registration_club_intents_500 enable row level security;

create table public.club_join_requests_500 (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  club_id uuid not null references public.clubs(id),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  decision_txid bigint,
  check ((status='pending' and reviewed_at is null and decision_txid is null)
      or (status<>'pending' and reviewed_at is not null and decision_txid is not null))
);
alter table public.club_join_requests_500 enable row level security;
revoke all on public.club_join_requests_500 from public, anon, authenticated;
grant select (id,user_id,club_id,status,created_at,reviewed_at) on public.club_join_requests_500 to authenticated;

-- Independent of paddlio_can_manage_club_415: an Athlete membership is NOT authority.
create function public.paddlio_can_review_join_500(p_club_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p join auth.users u on u.id=p.id
    where p.id=auth.uid() and p.status='active' and u.email_confirmed_at is not null
      and ('Admin'=any(p.roles)
        or ('ClubAdmin'=any(p.roles) and p.club_id=p_club_id)
        or ('ClubAdmin'=any(p.roles) and exists (select 1 from public.club_memberships m
          where m.user_id=p.id and m.club_id=p_club_id
            and m.status='active' and m.role='ClubAdmin')))
  );
$$;
revoke all on function public.paddlio_can_review_join_500(uuid) from public, anon, authenticated;
grant execute on function public.paddlio_can_review_join_500(uuid) to authenticated;
create policy club_join_read_500 on public.club_join_requests_500 for select to authenticated
  using (user_id=auth.uid() or public.paddlio_can_review_join_500(club_id));

create function paddlio_private.registration_join_500()
returns trigger language plpgsql security definer set search_path = '' as $$
declare selected text; target uuid;
begin
  if tg_op='INSERT' then
    selected := nullif(trim(new.raw_user_meta_data->>'clubId'),'');
    if selected is not null then
      if selected !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
        raise exception 'club_join_invalid_club' using errcode='22023';
      end if;
      target := selected::uuid;
      perform 1 from public.clubs where id=target and status='active' for share;
      if not found then raise exception 'club_join_invalid_club' using errcode='22023'; end if;
      insert into paddlio_private.registration_club_intents_500(user_id,club_id) values(new.id,target);
    end if;
  end if;
  if new.email_confirmed_at is null then return new; end if;
  select club_id into target from paddlio_private.registration_club_intents_500 where user_id=new.id;
  if target is null then return new; end if; -- No backfill of existing accounts.
  perform 1 from public.clubs where id=target and status='active' for share;
  if not found then raise exception 'club_join_invalid_club' using errcode='22023'; end if;
  -- Confirmation and request creation are one transaction: failure cannot be hidden.
  insert into public.club_join_requests_500(user_id,club_id) values(new.id,target)
    on conflict (user_id) do nothing;
  return new;
end;
$$;
revoke all on function paddlio_private.registration_join_500() from public, anon, authenticated;
-- Alphabetically after on_auth_user_created, so the canonical profile already exists.
create trigger z_registration_join_insert_500 after insert on auth.users
  for each row execute function paddlio_private.registration_join_500();
create trigger z_registration_join_confirm_500 after update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function paddlio_private.registration_join_500();

-- Narrow bridge after the existing profile protection trigger. Only a decision in
-- THIS transaction can fill empty club fields; no configurable bypass or JWT spoofing.
create function paddlio_private.apply_join_profile_500()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  if old.club_id is not null or old.active_club_id is not null then return new; end if;
  select r.club_id into target from public.club_join_requests_500 r
    join public.club_memberships m on m.user_id=r.user_id and m.club_id=r.club_id
    where r.user_id=old.id and r.status='approved' and r.decision_txid=txid_current()
      and r.reviewed_by=auth.uid() and r.reviewed_by<>r.user_id
      and m.role='Athlete' and m.status='active'
      and public.paddlio_can_review_join_500(r.club_id);
  if target is not null then
    new.club_id:=target;
    new.active_club_id:=target;
    -- Never alter roles/status through the join path, even for a global admin.
    new.roles:=old.roles;
    new.primary_role:=old.primary_role;
    new.status:=old.status;
  end if;
  return new;
end;
$$;
revoke all on function paddlio_private.apply_join_profile_500() from public, anon, authenticated;
create trigger zz_apply_join_profile_500 before update on public.profiles
  for each row execute function paddlio_private.apply_join_profile_500();

create function public.paddlio_review_join_500(p_request_id uuid,p_decision text)
returns text language plpgsql security definer set search_path = '' as $$
declare r public.club_join_requests_500; p public.profiles; confirmed boolean;
begin
  if auth.uid() is null then raise exception 'club_join_forbidden' using errcode='42501'; end if;
  if p_decision not in ('approved','rejected') or p_decision is null then
    raise exception 'club_join_invalid_decision' using errcode='22023';
  end if;
  select * into r from public.club_join_requests_500 where id=p_request_id for update;
  if not found then raise exception 'club_join_forbidden' using errcode='42501'; end if;
  if r.user_id=auth.uid() or not public.paddlio_can_review_join_500(r.club_id) then
    raise exception 'club_join_forbidden' using errcode='42501';
  end if;
  if r.status=p_decision then return r.status; end if; -- Safe retry / same decision.
  if r.status<>'pending' then raise exception 'club_join_already_decided' using errcode='40001'; end if;
  select * into p from public.profiles where id=r.user_id for update;
  if not found or p.status<>'active' then raise exception 'club_join_account_inactive'; end if;
  select email_confirmed_at is not null into confirmed from auth.users where id=r.user_id;
  if confirmed is distinct from true then raise exception 'club_join_email_unconfirmed'; end if;
  if p_decision='approved' then
    perform 1 from public.clubs where id=r.club_id and status='active' for share;
    if not found then raise exception 'club_join_invalid_club'; end if;
    -- Never reinterpret or overwrite existing membership, including inactive/pending.
    if p.club_id is not null or p.active_club_id is not null
      or exists(select 1 from public.club_memberships where user_id=r.user_id) then
      raise exception 'club_join_existing_assignment' using errcode='23505';
    end if;
  end if;
  update public.club_join_requests_500 set status=p_decision,reviewed_at=now(),
    reviewed_by=auth.uid(),decision_txid=txid_current() where id=r.id;
  if p_decision='approved' then
    insert into public.club_memberships(user_id,club_id,role,status)
      values(r.user_id,r.club_id,'Athlete','active');
    update public.profiles set club_id=r.club_id,active_club_id=r.club_id where id=r.user_id;
    if not exists(select 1 from public.profiles where id=r.user_id and club_id=r.club_id
      and active_club_id=r.club_id and roles=p.roles and status=p.status) then
      raise exception 'club_join_profile_conflict'; -- Rolls the entire decision back.
    end if;
  end if;
  return p_decision;
end;
$$;
revoke all on function public.paddlio_review_join_500(uuid,text) from public, anon, authenticated;
grant execute on function public.paddlio_review_join_500(uuid,text) to authenticated;

-- Only minimal public labels; no directory/profile access expansion for applicants.
create function public.paddlio_list_join_requests_500()
returns table(id uuid,user_id uuid,club_id uuid,club_name text,applicant_name text,status text,can_review boolean)
language sql stable security definer set search_path = '' as $$
  select r.id,r.user_id,r.club_id,c.name,p.display_name,r.status,
    r.user_id<>auth.uid() and public.paddlio_can_review_join_500(r.club_id)
  from public.club_join_requests_500 r join public.clubs c on c.id=r.club_id
    join public.profiles p on p.id=r.user_id
  where auth.uid() is not null and (r.user_id=auth.uid() or public.paddlio_can_review_join_500(r.club_id))
  order by r.created_at desc;
$$;
revoke all on function public.paddlio_list_join_requests_500() from public, anon, authenticated;
grant execute on function public.paddlio_list_join_requests_500() to authenticated;
notify pgrst,'reload schema';
commit;
