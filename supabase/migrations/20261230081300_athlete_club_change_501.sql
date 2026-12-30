
-- DEV candidate: athlete club changes require explicit authenticated request and scoped approval.
-- Existing registration approval remains unchanged. No roles are elevated and no rows are deleted.
CREATE TABLE public.club_change_requests_501 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  source_club_id uuid REFERENCES public.clubs(id),
  target_club_id uuid NOT NULL REFERENCES public.clubs(id),
  keep_old_membership boolean NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decision_txid bigint,
  CHECK (source_club_id IS DISTINCT FROM target_club_id)
);
CREATE UNIQUE INDEX club_change_one_pending_501 ON public.club_change_requests_501(user_id) WHERE status='pending';
CREATE INDEX club_change_target_status_501 ON public.club_change_requests_501(target_club_id,status);
ALTER TABLE public.club_change_requests_501 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.club_change_requests_501 FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.club_change_requests_501 TO service_role;
-- Narrow API: existing confirmed, active athlete only. No caller-supplied user id or role.
CREATE FUNCTION public.paddlio_request_club_change_501(p_target uuid,p_keep_old boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE p public.profiles; v_source uuid; v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR p_target IS NULL OR p_keep_old IS NULL THEN RAISE EXCEPTION 'club_change_forbidden' USING ERRCODE='42501'; END IF;
  SELECT * INTO p FROM public.profiles WHERE id=auth.uid() FOR UPDATE;
  IF NOT FOUND OR p.status<>'active' OR NOT ('Athlete'=ANY(p.roles)) OR NOT (p.roles <@ ARRAY['Athlete']::text[])
    OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p.id AND u.email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'club_change_athlete_only' USING ERRCODE='42501';
  END IF;
  v_source:=p.club_id;
  IF v_source IS NULL THEN p_keep_old:=true; END IF;
  IF p.active_club_id IS NOT NULL AND p.active_club_id IS DISTINCT FROM v_source THEN RAISE EXCEPTION 'club_change_profile_conflict'; END IF;
  IF v_source=p_target THEN RAISE EXCEPTION 'club_change_already_member'; END IF;
  IF v_source IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.club_memberships m WHERE m.user_id=p.id AND m.club_id=v_source AND m.status='active' AND m.role='Athlete') THEN
    RAISE EXCEPTION 'club_change_legacy_assignment';
  END IF;
  IF EXISTS(SELECT 1 FROM public.club_join_requests_500 r WHERE r.user_id=p.id AND r.status='pending') THEN RAISE EXCEPTION 'club_change_registration_pending'; END IF;
  PERFORM 1 FROM public.clubs WHERE id=p_target AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'club_change_invalid_club'; END IF;
  IF EXISTS(SELECT 1 FROM public.club_memberships m WHERE m.user_id=p.id AND m.club_id=p_target AND (m.status='active' OR m.role<>'Athlete')) THEN
    RAISE EXCEPTION 'club_change_already_member';
  END IF;
  SELECT id INTO v_id FROM public.club_change_requests_501 WHERE user_id=p.id AND status='pending' AND target_club_id=p_target AND keep_old_membership=p_keep_old;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  IF EXISTS(SELECT 1 FROM public.club_change_requests_501 WHERE user_id=p.id AND status='pending') THEN RAISE EXCEPTION 'club_change_pending_exists'; END IF;
  INSERT INTO public.club_change_requests_501(user_id,source_club_id,target_club_id,keep_old_membership)
  VALUES(p.id,v_source,p_target,CASE WHEN v_source IS NULL THEN true ELSE p_keep_old END) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
CREATE FUNCTION public.paddlio_list_club_changes_501()
RETURNS TABLE(id uuid,user_id uuid,source_club_name text,target_club_id uuid,target_club_name text,applicant_name text,status text,keep_old_membership boolean,can_review boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT r.id,r.user_id,s.name,r.target_club_id,c.name,p.display_name,r.status,r.keep_old_membership,
        r.user_id<>auth.uid() AND public.paddlio_can_review_join_500(r.target_club_id)
 FROM public.club_change_requests_501 r
 JOIN public.clubs c ON c.id=r.target_club_id
 LEFT JOIN public.clubs s ON s.id=r.source_club_id
 JOIN public.profiles p ON p.id=r.user_id
 WHERE auth.uid() IS NOT NULL AND (r.user_id=auth.uid() OR public.paddlio_can_review_join_500(r.target_club_id))
 ORDER BY r.created_at DESC;
$$;
CREATE FUNCTION public.paddlio_withdraw_club_change_501(p_request_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'club_change_forbidden' USING ERRCODE='42501'; END IF;
 UPDATE public.club_change_requests_501 SET status='withdrawn' WHERE id=p_request_id AND user_id=auth.uid() AND status='pending';
 RETURN FOUND;
END $$;
-- Preserve original registration guard and add only a reviewed, transaction-bound athlete approval.
CREATE OR REPLACE FUNCTION paddlio_private.guard_membership_management_500()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE actor uuid:=auth.uid(); subject uuid; global_admin boolean; change_approved boolean:=false;
BEGIN
  IF actor IS NULL OR coalesce(auth.jwt()->>'role','')='service_role' THEN
    IF tg_op='DELETE' THEN RETURN old; ELSE RETURN new; END IF;
  END IF;
  subject:=CASE WHEN tg_op='DELETE' THEN old.user_id ELSE new.user_id END;
  SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND status='active' AND 'Admin'=ANY(roles)) INTO global_admin;
  IF tg_op='INSERT' THEN
    IF subject=actor THEN RAISE EXCEPTION 'membership_self_assignment_forbidden' USING ERRCODE='42501'; END IF;
  ELSIF tg_op='UPDATE' THEN
    IF new.user_id<>old.user_id OR new.club_id<>old.club_id THEN RAISE EXCEPTION 'membership_identity_change_forbidden' USING ERRCODE='42501'; END IF;
    IF subject=actor AND (new.role IS DISTINCT FROM old.role OR new.status IS DISTINCT FROM old.status) THEN RAISE EXCEPTION 'membership_self_assignment_forbidden' USING ERRCODE='42501'; END IF;
  END IF;
  IF NOT global_admin THEN
    IF tg_op<>'INSERT' AND old.role IN ('ClubAdmin','Admin') THEN RAISE EXCEPTION 'membership_admin_required' USING ERRCODE='42501'; END IF;
    IF tg_op<>'DELETE' AND new.role IN ('ClubAdmin','Admin') THEN RAISE EXCEPTION 'membership_admin_required' USING ERRCODE='42501'; END IF;
  END IF;
  IF tg_op<>'DELETE' AND new.status='active' AND EXISTS(
    SELECT 1 FROM public.club_join_requests_500 WHERE user_id=subject AND (status<>'approved' OR club_id<>new.club_id)) THEN
    IF new.role='Athlete' AND subject<>actor AND public.paddlio_can_review_join_500(new.club_id) THEN
      SELECT EXISTS(SELECT 1 FROM public.club_change_requests_501 r
        JOIN public.profiles p ON p.id=r.user_id
        WHERE r.user_id=subject AND r.target_club_id=new.club_id AND r.status='approved'
          AND r.reviewed_by=actor AND r.decision_txid=txid_current()
          AND p.roles <@ ARRAY['Athlete']::text[]) INTO change_approved;
    END IF;
    IF NOT change_approved AND tg_op='UPDATE' AND old.status='active' AND subject<>actor AND public.paddlio_can_review_join_500(new.club_id) THEN
      -- Preserve scoped staff management of an already accepted active membership; no reactivation without a fresh approval.
      SELECT EXISTS(SELECT 1 FROM public.club_change_requests_501 r WHERE r.user_id=subject
        AND r.target_club_id=new.club_id AND r.status='approved') INTO change_approved;
    END IF;
    IF NOT change_approved THEN RAISE EXCEPTION 'membership_join_approval_required' USING ERRCODE='42501'; END IF;
  END IF;
  IF tg_op='DELETE' THEN RETURN old; ELSE RETURN new; END IF;
END $$;
-- Existing normalizer continues to protect roles, status, email, arbitrary club assignment.
-- Only a member with Athlete-only role may select one of their already approved active clubs.
CREATE OR REPLACE FUNCTION public.paddlio_normalize_profile_roles_0034()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE actor_is_admin boolean:=false; actor_is_service boolean:=coalesce(auth.jwt()->>'role','')='service_role';
BEGIN
  new.email:=lower(trim(coalesce(new.email,'')));
  IF auth.uid() IS NOT NULL THEN
    SELECT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND 'Admin'=ANY(p.roles) AND p.status='active') INTO actor_is_admin;
  END IF;
  IF actor_is_admin OR actor_is_service THEN
    new.roles:=ARRAY(SELECT DISTINCT role_name FROM unnest(coalesce(new.roles,ARRAY['Athlete']::text[])||ARRAY['Athlete']::text[]) role_name
      WHERE role_name IN ('Athlete','Coach','TeamAdmin','ClubAdmin','Admin') ORDER BY role_name);
  ELSIF tg_op='UPDATE' THEN
    new.roles:=old.roles; new.status:=old.status; new.primary_role:=old.primary_role;
    IF auth.uid() IS NOT NULL THEN
      new.email:=old.email;
      IF NOT (auth.uid()=old.id AND old.status='active' AND 'Athlete'=ANY(old.roles)
         AND old.roles <@ ARRAY['Athlete']::text[] AND new.club_id IS NOT NULL
         AND new.active_club_id IS NOT DISTINCT FROM new.club_id AND EXISTS(
           SELECT 1 FROM public.club_memberships m JOIN public.clubs c ON c.id=m.club_id
           WHERE m.user_id=old.id AND m.club_id=new.club_id AND m.status='active' AND m.role='Athlete' AND c.status='active')) THEN
        new.club_id:=old.club_id; new.active_club_id:=old.active_club_id;
      END IF;
    END IF;
  ELSE
    new.roles:=ARRAY['Athlete']::text[]; new.primary_role:='Athlete'; new.status:='active'; new.club_id:=null; new.active_club_id:=null;
  END IF;
  new.updated_at:=now();
  RETURN new;
END $$;
-- Only the reviewed transfer transaction can set a different applicant's club via trigger.
CREATE FUNCTION paddlio_private.apply_club_change_profile_501()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_target uuid;
BEGIN
  SELECT r.target_club_id INTO v_target FROM public.club_change_requests_501 r
  JOIN public.club_memberships m ON m.user_id=r.user_id AND m.club_id=r.target_club_id
  WHERE r.user_id=old.id AND r.source_club_id IS NOT DISTINCT FROM old.club_id
    AND r.status='approved' AND r.decision_txid=txid_current() AND r.reviewed_by=auth.uid()
    AND r.reviewed_by<>r.user_id AND m.role='Athlete' AND m.status='active'
    AND old.roles <@ ARRAY['Athlete']::text[] AND public.paddlio_can_review_join_500(r.target_club_id);
  IF v_target IS NOT NULL THEN
    new.club_id:=v_target; new.active_club_id:=v_target; new.roles:=old.roles;
    new.primary_role:=old.primary_role; new.status:=old.status;
  END IF;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION paddlio_private.apply_club_change_profile_501() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER zzz_apply_club_change_profile_501 BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION paddlio_private.apply_club_change_profile_501();
CREATE FUNCTION public.paddlio_review_club_change_501(p_request_id uuid,p_decision text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE r public.club_change_requests_501; p public.profiles; v_subject uuid;
BEGIN
  IF auth.uid() IS NULL OR p_decision IS NULL OR p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'club_change_forbidden' USING ERRCODE='42501'; END IF;
  SELECT user_id INTO v_subject FROM public.club_change_requests_501 WHERE id=p_request_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'club_change_forbidden' USING ERRCODE='42501'; END IF;
  SELECT * INTO p FROM public.profiles WHERE id=v_subject FOR UPDATE;
  SELECT * INTO r FROM public.club_change_requests_501 WHERE id=p_request_id FOR UPDATE;
  IF NOT FOUND OR r.user_id=auth.uid() OR NOT public.paddlio_can_review_join_500(r.target_club_id) THEN RAISE EXCEPTION 'club_change_forbidden' USING ERRCODE='42501'; END IF;
  IF r.status=p_decision THEN RETURN r.status; END IF;
  IF r.status<>'pending' THEN RAISE EXCEPTION 'club_change_already_decided'; END IF;
  IF p_decision='rejected' THEN
    UPDATE public.club_change_requests_501 SET status='rejected',reviewed_at=now(),reviewed_by=auth.uid(),decision_txid=txid_current() WHERE id=r.id;
    RETURN 'rejected';
  END IF;
  IF p.status<>'active' OR NOT ('Athlete'=ANY(p.roles)) OR NOT (p.roles <@ ARRAY['Athlete']::text[])
    OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p.id AND u.email_confirmed_at IS NOT NULL)
    OR p.club_id IS DISTINCT FROM r.source_club_id
    OR (p.active_club_id IS NOT NULL AND p.active_club_id IS DISTINCT FROM p.club_id) THEN
    RAISE EXCEPTION 'club_change_profile_conflict';
  END IF;
  IF r.source_club_id IS NOT NULL THEN
    PERFORM 1 FROM public.club_memberships m WHERE m.user_id=p.id AND m.club_id=r.source_club_id AND m.status='active' AND m.role='Athlete' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'club_change_legacy_assignment'; END IF;
  END IF;
  PERFORM 1 FROM public.clubs WHERE id=r.target_club_id AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'club_change_invalid_club'; END IF;
  IF EXISTS(SELECT 1 FROM public.club_memberships m WHERE m.user_id=p.id AND m.club_id=r.target_club_id AND (m.status='active' OR m.role<>'Athlete')) THEN RAISE EXCEPTION 'club_change_already_member'; END IF;
  UPDATE public.club_change_requests_501 SET status='approved',reviewed_at=now(),reviewed_by=auth.uid(),decision_txid=txid_current() WHERE id=r.id;
  INSERT INTO public.club_memberships(user_id,club_id,role,status) VALUES(p.id,r.target_club_id,'Athlete','active')
    ON CONFLICT (club_id,user_id) DO UPDATE SET status='active',updated_at=now()
    WHERE public.club_memberships.role='Athlete' AND public.club_memberships.status<>'active';
  IF NOT EXISTS(SELECT 1 FROM public.club_memberships m WHERE m.user_id=p.id AND m.club_id=r.target_club_id AND m.role='Athlete' AND m.status='active') THEN RAISE EXCEPTION 'club_change_membership_conflict'; END IF;
  UPDATE public.profiles SET club_id=r.target_club_id,active_club_id=r.target_club_id WHERE id=p.id;
  IF NOT EXISTS(SELECT 1 FROM public.profiles q WHERE q.id=p.id AND q.club_id=r.target_club_id AND q.active_club_id=r.target_club_id AND q.roles=p.roles AND q.status=p.status) THEN
    RAISE EXCEPTION 'club_change_profile_conflict';
  END IF;
  IF NOT r.keep_old_membership AND r.source_club_id IS NOT NULL THEN
    UPDATE public.club_memberships SET status='inactive',updated_at=now() WHERE user_id=p.id AND club_id=r.source_club_id AND role='Athlete' AND status='active';
    UPDATE public.group_members gm SET status='inactive',updated_at=now() FROM public.training_groups g
      WHERE gm.group_id=g.id AND g.club_id=r.source_club_id AND COALESCE(gm.user_id,gm.athlete_id)=p.id AND COALESCE(gm.status,'active')='active';
    UPDATE public.group_memberships gm SET status='inactive',updated_at=now() FROM public.training_groups g
      WHERE gm.group_id=g.id AND g.club_id=r.source_club_id AND gm.user_id=p.id AND gm.status='active';
    IF EXISTS(SELECT 1 FROM public.club_memberships m WHERE m.user_id=p.id AND m.club_id=r.source_club_id AND m.status='active') THEN RAISE EXCEPTION 'club_change_source_membership_conflict'; END IF;
  END IF;
  RETURN 'approved';
END $$;
CREATE FUNCTION public.paddlio_switch_athlete_club_501(p_target uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE p public.profiles;
BEGIN
 IF auth.uid() IS NULL OR p_target IS NULL THEN RAISE EXCEPTION 'club_change_forbidden' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM public.profiles WHERE id=auth.uid() FOR UPDATE;
 IF NOT FOUND OR p.status<>'active' OR NOT ('Athlete'=ANY(p.roles)) OR NOT (p.roles <@ ARRAY['Athlete']::text[])
   OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p.id AND u.email_confirmed_at IS NOT NULL)
   OR NOT EXISTS(SELECT 1 FROM public.club_memberships m JOIN public.clubs c ON c.id=m.club_id
     WHERE m.user_id=p.id AND m.club_id=p_target AND m.status='active' AND m.role='Athlete' AND c.status='active') THEN RAISE EXCEPTION 'club_change_forbidden' USING ERRCODE='42501'; END IF;
 UPDATE public.profiles SET club_id=p_target,active_club_id=p_target WHERE id=p.id;
 IF NOT EXISTS(SELECT 1 FROM public.profiles q WHERE q.id=p.id AND q.club_id=p_target AND q.active_club_id=p_target AND q.roles=p.roles AND q.status=p.status) THEN RAISE EXCEPTION 'club_change_profile_conflict'; END IF;
 RETURN p_target;
END $$;
-- A former group membership (now inactive) cannot keep access to new group messages.
-- Own historical sent messages and authorized staff access remain unchanged.
CREATE POLICY club_change_group_message_read_501 ON public.group_messages AS RESTRICTIVE FOR SELECT TO authenticated USING (
 sender_id=auth.uid() OR (public.paddlio_member_of_club_500(auth.uid(),club_id) AND (
  EXISTS(SELECT 1 FROM public.group_members gm WHERE gm.group_id=group_messages.group_id
    AND COALESCE(gm.user_id,gm.athlete_id)=auth.uid() AND COALESCE(gm.status,'active')='active')
  OR EXISTS(SELECT 1 FROM public.group_memberships gm WHERE gm.group_id=group_messages.group_id
    AND gm.user_id=auth.uid() AND gm.status='active')
 )) OR public.paddlio_can_manage_club_415(club_id)
 OR public.paddlio_assigned_group_500(group_id,'TeamAdmin') OR public.paddlio_assigned_group_500(group_id,'Coach')
);
CREATE POLICY club_change_group_message_insert_501 ON public.group_messages AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (
 (public.paddlio_member_of_club_500(auth.uid(),club_id) AND (
  EXISTS(SELECT 1 FROM public.group_members gm WHERE gm.group_id=group_messages.group_id
    AND COALESCE(gm.user_id,gm.athlete_id)=auth.uid() AND COALESCE(gm.status,'active')='active')
  OR EXISTS(SELECT 1 FROM public.group_memberships gm WHERE gm.group_id=group_messages.group_id
    AND gm.user_id=auth.uid() AND gm.status='active')
 )) OR public.paddlio_can_manage_club_415(club_id)
 OR public.paddlio_assigned_group_500(group_id,'TeamAdmin') OR public.paddlio_assigned_group_500(group_id,'Coach')
);
CREATE POLICY club_change_group_message_update_501 ON public.group_messages AS RESTRICTIVE FOR UPDATE TO authenticated USING (
 (public.paddlio_member_of_club_500(auth.uid(),club_id) AND (
  EXISTS(SELECT 1 FROM public.group_members gm WHERE gm.group_id=group_messages.group_id
    AND COALESCE(gm.user_id,gm.athlete_id)=auth.uid() AND COALESCE(gm.status,'active')='active')
  OR EXISTS(SELECT 1 FROM public.group_memberships gm WHERE gm.group_id=group_messages.group_id
    AND gm.user_id=auth.uid() AND gm.status='active')
 )) OR public.paddlio_can_manage_club_415(club_id)
 OR public.paddlio_assigned_group_500(group_id,'TeamAdmin') OR public.paddlio_assigned_group_500(group_id,'Coach')
) WITH CHECK (
 (public.paddlio_member_of_club_500(auth.uid(),club_id) AND (
  EXISTS(SELECT 1 FROM public.group_members gm WHERE gm.group_id=group_messages.group_id
    AND COALESCE(gm.user_id,gm.athlete_id)=auth.uid() AND COALESCE(gm.status,'active')='active')
  OR EXISTS(SELECT 1 FROM public.group_memberships gm WHERE gm.group_id=group_messages.group_id
    AND gm.user_id=auth.uid() AND gm.status='active')
 )) OR public.paddlio_can_manage_club_415(club_id)
 OR public.paddlio_assigned_group_500(group_id,'TeamAdmin') OR public.paddlio_assigned_group_500(group_id,'Coach')
);
REVOKE ALL ON FUNCTION public.paddlio_request_club_change_501(uuid,boolean), public.paddlio_list_club_changes_501(), public.paddlio_withdraw_club_change_501(uuid), public.paddlio_review_club_change_501(uuid,text), public.paddlio_switch_athlete_club_501(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.paddlio_request_club_change_501(uuid,boolean), public.paddlio_list_club_changes_501(), public.paddlio_withdraw_club_change_501(uuid), public.paddlio_review_club_change_501(uuid,text), public.paddlio_switch_athlete_club_501(uuid) TO authenticated;
