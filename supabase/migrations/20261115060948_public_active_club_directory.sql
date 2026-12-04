-- REVIEW PROPOSAL ONLY. Not a migration; DO NOT apply without Tobias's approval.
-- DEV first: nlllqsfdhfiwticrcrnp. No Production authorization.
-- Explicit public directory contract, not access to private club records.
-- SECURITY DEFINER is deliberately limited to these two columns and active rows.
-- No arguments, dynamic SQL, writes, membership or role changes.
BEGIN;
DO $guard$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Review required: expected trusted function creator postgres';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
             WHERE n.nspname='public' AND p.proname='list_registration_clubs') THEN
    RAISE EXCEPTION 'Review required: registration directory function name already exists';
  END IF;
END $guard$;
CREATE FUNCTION public.list_registration_clubs()
RETURNS TABLE(id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT c.id, c.name::text
  FROM public.clubs AS c
  WHERE c.status = 'active'
  ORDER BY c.name, c.id;
$function$;
REVOKE ALL ON FUNCTION public.list_registration_clubs() FROM PUBLIC;
-- Supabase's observed postgres defaults also grant service_role EXECUTE.
-- This new public directory has no backend dependency; keep its ACL minimal.
DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='service_role') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.list_registration_clubs() FROM service_role';
  END IF;
END $guard$;
GRANT EXECUTE ON FUNCTION public.list_registration_clubs() TO anon, authenticated;
DO $guard$
DECLARE f record;
BEGIN
  SELECT p.* INTO STRICT f FROM pg_catalog.pg_proc p WHERE p.oid='public.list_registration_clubs()'::regprocedure;
  IF EXISTS (SELECT 1 FROM pg_catalog.aclexplode(f.proacl) a
             WHERE a.grantee NOT IN (f.proowner, 'anon'::regrole::oid, 'authenticated'::regrole::oid)) THEN
    RAISE EXCEPTION 'Review required: unexpected function grants inherited from default privileges';
  END IF;
  IF f.proowner <> 'postgres'::regrole::oid OR NOT f.prosecdef
     OR ('search_path=""'=ANY(f.proconfig)) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Review required: unexpected function owner or security configuration';
  END IF;
END $guard$;
COMMENT ON FUNCTION public.list_registration_clubs() IS
  'Public active-club directory: id/name only; not proof of membership.';
COMMIT;
-- Existing clubs RLS, is_admin EXECUTE, signup/profile/membership guards unchanged.
-- No CREATE OR REPLACE: a name collision must stop review, not overwrite an API.
-- Before approval/application: verify owner is trusted, privileges, active-only output,
-- no contact columns, anon cannot write clubs or elevate profile/membership privileges.
-- Rollback of this delta alone: DROP FUNCTION public.list_registration_clubs();
