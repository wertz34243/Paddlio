begin;
-- Server-only bridge. The private schema remains non-exposed and has no new grants.
-- Caller identity is validated in the account-privacy Edge handler with auth.getUser().
create function public.paddlio_account_export_private_500(target_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if auth.role() is distinct from 'service_role' or target_user_id is null or
     not exists (select 1 from auth.users u where u.id = target_user_id) then
    raise exception 'account_export_not_authorized' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'registration_club_intents_500', coalesce((
      select jsonb_agg(jsonb_build_object('club_id',i.club_id,'created_at',i.created_at) order by i.created_at)
        from paddlio_private.registration_club_intents_500 i where i.user_id=target_user_id
    ), '[]'::jsonb),
    'staff_assignments_500', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',a.id,'club_id',a.club_id,'group_id',a.group_id,'staff_role',a.staff_role,
        'direction',case when a.staff_id=target_user_id then 'staff' when a.athlete_id=target_user_id then 'athlete' else 'granted' end,
        'created_at',a.created_at) order by a.created_at,a.id)
        from paddlio_private.staff_assignments_500 a
        where a.staff_id=target_user_id or a.athlete_id=target_user_id or a.granted_by=target_user_id
    ), '[]'::jsonb)
  );
end;
$function$;
revoke all on function public.paddlio_account_export_private_500(uuid) from public,anon,authenticated,service_role,supabase_auth_admin;
grant execute on function public.paddlio_account_export_private_500(uuid) to service_role;
commit;