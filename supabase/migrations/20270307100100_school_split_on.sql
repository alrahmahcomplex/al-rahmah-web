-- School split, part 7 of 7: the split is switched on (#622, spec #614,
-- ADR 0011).
--
--   1. imply_role_schools goes. A role's schools are now only what the boxes
--      on Staff and roles say.
--   2. View applicants (leads.view) is every staff member's (owner answer A
--      on #614): every role holds it, and a trigger puts it back on any
--      write that leaves it out. What a role sees of applicants is decided
--      by its schools.
--   3. access_request_route loses its interim school rule: a role that
--      manages the asker's role is sent the request when it holds at least
--      one of the permissions asked for.
--
-- On day one every role that views applicants or school-fee payments holds
-- leads.view and both schools (part 1 gave them both), so nobody's access
-- changes. tests/integration/school-split-on.test.ts runs step 2's update
-- over roles shaped like production's.

select public.set_audit_actor('system');

-- ---------------------------------------------------------------------------
-- 1. No more schools by default.
-- ---------------------------------------------------------------------------

drop trigger imply_role_schools on public.roles;
drop function public.imply_role_schools();

-- ---------------------------------------------------------------------------
-- 2. View applicants on every role. Retired roles too, so a role brought
--    back has it. The Super Admin's row holds nothing and passes every
--    check anyway. Each role changed gets its own system audit row through
--    audit_row_change.
-- ---------------------------------------------------------------------------

-- Named to run before imply_role_permissions, so a save that clears
-- View applicants never takes away what needs it. Security definer: the
-- secret key writes roles too, and super_admin_role_id() is revoked from it.
create function public.imply_leads_view()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.id is distinct from public.super_admin_role_id()
       and not ('leads.view' = any (new.permissions)) then
        new.permissions := new.permissions || array['leads.view'];
    end if;
    return new;
end;
$$;

revoke execute on function public.imply_leads_view() from public, anon, authenticated;

comment on function public.imply_leads_view() is
    'Every role holds leads.view (school split part 7, owner answer A on #614); its schools decide which students it sees.';

create trigger imply_leads_view
    before insert or update of permissions on public.roles
    for each row
    execute function public.imply_leads_view();

update public.roles
set permissions = permissions || array['leads.view']
where id <> public.super_admin_role_id()
  and not ('leads.view' = any (permissions));

-- ---------------------------------------------------------------------------
-- 3. Routing: the managing role holds at least one of the permissions asked
--    for, and someone who has joined holds it; else the Super Admin.
-- ---------------------------------------------------------------------------

create or replace function public.access_request_route(role_id uuid, needs text[])
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
    select r.id
    from public.role_managed_roles m
    join public.roles r on r.id = m.role_id
    where m.managed_role_id = access_request_route.role_id
      and m.active
      and not r.retired
      and r.permissions && access_request_route.needs
      and exists (
          select 1 from public.staff_members s
          where s.role_id = r.id and s.active and not public.staff_member_invited(s.id)
      )
    order by r.name, r.id
    limit 1;
$$;

revoke execute on function public.access_request_route(uuid, text[]) from public, anon, authenticated;
