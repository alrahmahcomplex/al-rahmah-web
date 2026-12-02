-- School split, part 1 of 7: the foundation (#615, spec #614, ADR 0011).
--
-- The school runs two schools: primary (DAY CARE, KG 1, KG 2, STD 1 to
-- STD 7) and secondary (FORM 1 to FORM 4). Two permissions will decide
-- which school's students a role sees. This migration adds them and the
-- helpers that answer "which classes may the caller see", but nothing reads
-- the helpers yet: part 2 scopes the data. Nobody sees anything different.
--
--   1. The permissions school.primary and school.secondary.
--   2. Day one: both schools on every role holding leads.view or
--      payments.view, so nothing changes until the owner clears one.
--   3. Until part 7 shows the boxes on Staff and roles, a role that gains
--      leads.view or payments.view and holds no school gains both, so roles
--      made from templates, seeds, tests or the Roles page keep seeing what
--      they see today. Part 7 drops this trigger.
--   4. school_of_class, staff_classes and staff_sees_all.
--   5. A role has at most one managing role, and management has no cycles.
--      Both are checked on new writes only, so the migration cannot fail on
--      old rows (production has neither today).

select public.set_audit_actor('system');

-- ---------------------------------------------------------------------------
-- 1. The two permissions.
-- ---------------------------------------------------------------------------

insert into public.permissions (position, name, label)
select coalesce(max(position), 0) + 1, 'school.primary', 'Access primary school data'
from public.permissions;

insert into public.permissions (position, name, label)
select coalesce(max(position), 0) + 1, 'school.secondary', 'Access secondary school data'
from public.permissions;

-- ---------------------------------------------------------------------------
-- 2. Day one. Retired roles too, so a role brought back sees what it saw.
--    The Super Admin's row holds nothing and passes every check anyway.
--    Each role changed gets its own system audit row through
--    audit_row_change.
-- ---------------------------------------------------------------------------

update public.roles
set permissions = permissions || array['school.primary', 'school.secondary']
where id <> public.super_admin_role_id()
  and (permissions && array['leads.view', 'payments.view'])
  and not (permissions && array['school.primary', 'school.secondary']);

-- ---------------------------------------------------------------------------
-- 3. Until part 7: viewing applicants or payments brings both schools.
--    Named to run after imply_role_permissions (which may add leads.view or
--    payments.view) and before normalize_role_permissions (which sorts).
-- ---------------------------------------------------------------------------

create function public.imply_role_schools()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if new.permissions && array['leads.view', 'payments.view']
       and not (new.permissions && array['school.primary', 'school.secondary']) then
        new.permissions := new.permissions || array['school.primary', 'school.secondary'];
    end if;
    return new;
end;
$$;

revoke execute on function public.imply_role_schools() from public, anon, authenticated;

comment on function public.imply_role_schools() is
    'Temporary (school split parts 1 to 6): a role viewing applicants or payments with no school gets both. Part 7 drops it.';

create trigger imply_role_schools
    before insert or update of permissions on public.roles
    for each row
    execute function public.imply_role_schools();

-- ---------------------------------------------------------------------------
-- 4. The helpers.
-- ---------------------------------------------------------------------------

-- Which school a class belongs to. Read from fee_band_of, so the class
-- list lives in one place: the secondary fee band is the secondary school,
-- every other band the primary school.
create function public.school_of_class(class_name public.lead_class)
returns text
language sql
immutable
set search_path = ''
as $$
    select case public.fee_band_of(class_name)
        when 'secondary' then 'secondary'
        else 'primary'
    end
    where class_name is not null;
$$;

revoke execute on function public.school_of_class(public.lead_class) from public, anon;
grant execute on function public.school_of_class(public.lead_class) to authenticated, service_role;

-- The classes the signed-in staff member may see: every class for the
-- active Super Admin, otherwise the classes of each school their unretired
-- role holds. Empty for anyone else (agents, families, a deactivated
-- account). Policies call it as (select public.staff_classes()), so it runs
-- once per statement. Every school rule goes through it: replacing its body
-- with "every class" switches the split off.
create function public.staff_classes()
returns public.lead_class[]
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(array_agg(c order by c), '{}')
    from unnest(enum_range(null::public.lead_class)) as c
    where exists (
        select 1
        from public.staff_members s
        join public.roles r on r.id = s.role_id
        where s.id = public.current_staff_id()
          and s.active
          and not r.retired
          and (r.id = public.super_admin_role_id()
               or ('school.' || public.school_of_class(c)) = any (r.permissions))
    );
$$;

revoke execute on function public.staff_classes() from public, anon;
grant execute on function public.staff_classes() to authenticated;

-- True when the caller may see every class, so a policy can skip the
-- per-row look-up.
create function public.staff_sees_all()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select cardinality(public.staff_classes()) = cardinality(enum_range(null::public.lead_class));
$$;

revoke execute on function public.staff_sees_all() from public, anon;
grant execute on function public.staff_sees_all() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. One managing role, and no cycles. Access requests go to the people in
--    the one role that manages the asker's role, and a head may change the
--    roles they manage (part 5), so management must be a tree.
-- ---------------------------------------------------------------------------

-- Before any row of a statement is written: one writer at a time, so two
-- saves can't each pass the checks against the other's missing row.
create function public.lock_managed_sets()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    perform pg_advisory_xact_lock(hashtext('public.role_managed_roles'));
    return null;
end;
$$;

revoke execute on function public.lock_managed_sets() from public, anon, authenticated;

-- After-row checks run once the statement has written all its rows, so each
-- check sees every row the statement wrote.
create function public.check_managed_set_shape()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    other_manager text;
begin
    if not new.active then
        return null;
    end if;

    select r.name into other_manager
    from public.role_managed_roles m
    join public.roles r on r.id = m.role_id
    where m.managed_role_id = new.managed_role_id
      and m.role_id <> new.role_id
      and m.active
    limit 1;
    if found then
        raise exception 'already_managed' using detail = jsonb_build_object(
            'role', (select r.name from public.roles r where r.id = new.managed_role_id),
            'manager', other_manager
        )::text;
    end if;

    -- The new manager must not already be managed, directly or through
    -- other roles, by the role it is about to manage.
    if exists (
        with recursive below (role_id) as (
            select m.managed_role_id from public.role_managed_roles m
            where m.role_id = new.managed_role_id and m.active
            union
            select m.managed_role_id from public.role_managed_roles m
            join below b on m.role_id = b.role_id
            where m.active
        )
        select 1 from below where role_id = new.role_id
    ) then
        raise exception 'management_cycle' using detail = jsonb_build_object(
            'role', (select r.name from public.roles r where r.id = new.managed_role_id),
            'manager', (select r.name from public.roles r where r.id = new.role_id)
        )::text;
    end if;

    return null;
end;
$$;

revoke execute on function public.check_managed_set_shape() from public, anon, authenticated;

create trigger lock_managed_sets
    before insert or update on public.role_managed_roles
    for each statement
    execute function public.lock_managed_sets();

create trigger require_managed_set_tree
    after insert or update on public.role_managed_roles
    for each row
    execute function public.check_managed_set_shape();

select set_config('audit.actor_kind', '', true);
