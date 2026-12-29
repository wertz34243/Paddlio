begin;
-- Only historical grant provenance is anonymized on account deletion.
-- Assignment staff/athlete/club/group/role identities and RLS remain unchanged.
do $preflight$
begin
 if not exists(
   select 1 from pg_constraint c
   where c.conrelid='paddlio_private.staff_assignments_500'::regclass
     and c.conname='staff_assignments_500_granted_by_fkey'
     and c.contype='f' and c.confdeltype='a'
     and pg_get_constraintdef(c.oid)='FOREIGN KEY (granted_by) REFERENCES profiles(id)'
 ) or not exists(
   select 1 from pg_attribute a
   where a.attrelid='paddlio_private.staff_assignments_500'::regclass
     and a.attname='granted_by' and a.attnotnull and not a.attisdropped
 ) then raise exception 'Unexpected staff grantor schema; stop migration';end if;
end $preflight$;
alter table paddlio_private.staff_assignments_500 alter column granted_by drop not null;
alter table paddlio_private.staff_assignments_500 drop constraint staff_assignments_500_granted_by_fkey;
alter table paddlio_private.staff_assignments_500 add constraint staff_assignments_500_granted_by_fkey
 foreign key (granted_by) references public.profiles(id) on delete set null;
comment on column paddlio_private.staff_assignments_500.granted_by is 'Granting account while it exists; anonymized on account deletion. Not authorization scope.';
commit;
