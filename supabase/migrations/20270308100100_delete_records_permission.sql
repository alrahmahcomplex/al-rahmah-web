-- Delete records 1/4 (#645, spec #644, ADR 0012): the permission.
--
--   1. records.delete, "Delete records". Nothing reads it yet: the delete
--      functions come with #646 and #647, and the Roles page shows no box for
--      it until #648.
--   2. permissions.super_admin_only marks a permission only the Super Admin
--      gives to a role or takes away (owner decision of 2026-12-03). Someone
--      who manages a role can't change it, even when their own role holds it.
--      save_role_changes refuses such a save with super_admin_only, and a
--      trigger on roles refuses the same change from any other path a signed-in
--      staff member could reach.
--   3. request_access refuses it, as it refuses audit.view.
--
-- lib/permissions.ts mirrors the list (SUPER_ADMIN_ONLY_PERMISSIONS);
-- tests/integration/delete-records-permission.test.ts fails if they drift.
--
-- Supabase runs these statements one by one, outside a transaction, so the
-- permission, its column and the trigger are one block, and the functions
-- follow as create or replace.

do $migration$
begin
    perform public.set_audit_actor('system');

    alter table public.permissions
        add column super_admin_only boolean not null default false;

    comment on column public.permissions.super_admin_only is
        'Only the Super Admin adds it to a role or takes it away (#644 decision 1). Mirrored by SUPER_ADMIN_ONLY_PERMISSIONS in lib/permissions.ts.';

    insert into public.permissions (position, name, label, super_admin_only)
    select coalesce(max(position), 0) + 1, 'records.delete', 'Delete records', true
    from public.permissions;

    -- A signed-in staff member who is not the Super Admin never changes a
    -- super_admin_only permission on a role, by any path. Named to run after
    -- imply_role_permissions and normalize_role_permissions, so it sees the
    -- final set, a permission a box takes away with another included.
    -- Writes with no staff session (a migration, the secret key) pass, as
    -- they pass every other role check. Security definer: current_staff_id()
    -- and is_super_admin() are revoked from the API roles.
    create function public.refuse_super_admin_only_change()
    returns trigger
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        before_set text[] := '{}';
        changed text[];
    begin
        if public.current_staff_id() is null or public.is_super_admin() then
            return new;
        end if;
        if tg_op = 'UPDATE' then
            before_set := old.permissions;
        end if;
        changed := array(
            select p.name
            from public.permissions p
            where p.super_admin_only
              and (p.name = any (new.permissions)) <> (p.name = any (before_set))
            order by p.name
        );
        if cardinality(changed) > 0 then
            raise exception 'super_admin_only'
                using detail = jsonb_build_object('permissions', to_jsonb(changed))::text;
        end if;
        return new;
    end;
    $fn$;
    revoke execute on function public.refuse_super_admin_only_change() from public, anon, authenticated, service_role;

    create trigger refuse_super_admin_only_change
        before insert or update of permissions on public.roles
        for each row
        execute function public.refuse_super_admin_only_change();

    perform set_config('audit.actor_kind', '', true);
end;
$migration$;

-- ---------------------------------------------------------------------------
-- save_role_changes, as 20270305100100_school_split_access_requests.sql made
-- it, refusing super_admin_only for anyone but the Super Admin before it
-- takes the role's lock. Signature and grants unchanged.
-- ---------------------------------------------------------------------------

-- The Super Admin changes any role but their own. Someone who manages a role
-- (ADR 3, amendment of 2026-12-03) changes only its permissions, and only
-- with permissions their own role holds: every permission the save adds or
-- takes away, counting those a box selects or clears with it, must be one
-- their role holds. A permission marked super_admin_only (records.delete)
-- is never theirs to add or take away, even when they hold it. The role's
-- managed set stays the Super Admin's. A save that adds at least one of a
-- waiting request's permissions marks it added. Answers the role's id and
-- name, and the names of those whose requests it answered (answered).
create or replace function public.save_role_changes(
    role_id uuid,
    add_permissions text[],
    remove_permissions text[],
    add_managed_role_ids uuid[],
    remove_managed_role_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    adds text[] := coalesce(save_role_changes.add_permissions, '{}');
    removes text[] := coalesce(save_role_changes.remove_permissions, '{}');
    manage_adds uuid[] := coalesce(save_role_changes.add_managed_role_ids, '{}');
    manage_removes uuid[] := coalesce(save_role_changes.remove_managed_role_ids, '{}');
    boss boolean := public.is_super_admin();
    held text[];
    target public.roles;
    saved text[];
    final text[];
    added text[];
    not_held text[];
    reserved text[];
    answered text[] := '{}';
    managed_id uuid;
begin
    if not boss then
        -- A manager changes permissions only, of a role they manage, never
        -- their own (a role never manages itself).
        if cardinality(manage_adds) + cardinality(manage_removes) > 0 then
            raise exception 'forbidden';
        end if;
        select r.permissions into held
        from public.staff_members s
        join public.roles r on r.id = s.role_id
        where s.id = public.current_staff_id() and s.active and not r.retired;
        if not found or auth.role() is distinct from 'authenticated' or not public.manages_role(save_role_changes.role_id) then
            raise exception 'forbidden';
        end if;
    end if;

    -- A box can't be both added and taken away in one save.
    if adds && removes or manage_adds && manage_removes then
        raise exception 'conflicting_changes';
    end if;
    if exists (
        select 1 from unnest(adds || removes) as p (name)
        where p.name is null
           or p.name = 'audit.view'
           or not exists (select 1 from public.permissions x where x.name = p.name)
    ) then
        raise exception 'unknown_permission';
    end if;
    if not boss then
        reserved := array(
            select distinct p.name
            from unnest(adds || removes) as p (name)
            join public.permissions x on x.name = p.name
            where x.super_admin_only
            order by p.name
        );
        if cardinality(reserved) > 0 then
            raise exception 'super_admin_only'
                using detail = jsonb_build_object('permissions', to_jsonb(reserved))::text;
        end if;
    end if;
    if array_position(manage_adds || manage_removes, null) is not null then
        raise exception 'not_found';
    end if;

    if cardinality(adds) + cardinality(removes) > 0 then
        -- Locks the role until commit, so two saves of one role run one after
        -- the other and each applies its changes to the other's result.
        select * into target from public.roles r where r.id = save_role_changes.role_id for update;
        if not found or target.id = public.super_admin_role_id() then
            raise exception 'not_found';
        end if;
        if target.retired then
            raise exception 'role_retired' using detail = jsonb_build_object('role', target.name)::text;
        end if;
        saved := array(
            select distinct p from unnest(target.permissions || adds) as p
            where not (p = any (removes))
        );
        -- imply_role_permissions and normalize_role_permissions run on the
        -- update, then refuse_super_admin_only_change, so a pair stays
        -- together and the one audit row shows the final set.
        if not (saved @> target.permissions and target.permissions @> saved) then
            update public.roles r set permissions = saved where r.id = target.id
            returning r.permissions into final;

            if not boss then
                not_held := array(
                    select p from (
                        (select unnest(final) except select unnest(target.permissions))
                        union
                        (select unnest(target.permissions) except select unnest(final))
                    ) as changed (p)
                    where not (p = any (held))
                    order by p
                );
                if cardinality(not_held) > 0 then
                    raise exception 'permission_not_held'
                        using detail = jsonb_build_object('permissions', to_jsonb(not_held))::text;
                end if;
            end if;

            added := array(select unnest(final) except select unnest(target.permissions));
            if cardinality(added) > 0 then
                with done as (
                    update public.access_requests q
                    set state = 'added', decided_at = now(), decided_by = public.current_staff_id()
                    from public.staff_members s
                    where q.role_id = target.id
                      and q.state = 'waiting'
                      and q.needs && added
                      and s.id = q.staff_id
                      and s.active
                      and s.role_id = q.role_id
                    returning s.full_name
                )
                select coalesce(array_agg(done.full_name order by done.full_name), '{}') into answered from done;
            end if;
        end if;
    end if;

    -- As set_role_manages: switching a pair on needs both roles current;
    -- switching one off works on a retired role too.
    foreach managed_id in array manage_adds loop
        perform public.write_managed_pair(save_role_changes.role_id, managed_id, true);
    end loop;
    foreach managed_id in array manage_removes loop
        perform public.write_managed_pair(save_role_changes.role_id, managed_id, false);
    end loop;

    return public.role_names(save_role_changes.role_id) || jsonb_build_object('answered', to_jsonb(answered));
end;
$$;

-- set_role_permission already goes through save_role_changes
-- (20270305100100), so it refuses super_admin_only the same way.

-- ---------------------------------------------------------------------------
-- 3. request_access, as 20270306100100_school_split_request_pages.sql made
--    it, refusing a super_admin_only permission as unknown_permission, as it
--    refuses audit.view. Signature and grants unchanged.
-- ---------------------------------------------------------------------------

-- Ask for the permissions in needs, from page. Keeps those the asker's role
-- lacks; refuses when it lacks none. A waiting request of the same role takes
-- them in, and is sent again with every permission it now asks for; one of a
-- role the asker no longer holds is replaced. Answers the request's id and
-- the names it went to. Nobody asks for audit.view or a super_admin_only
-- permission.
create or replace function public.request_access(page text, needs text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    me public.staff_members;
    held text[];
    wanted text[];
    waiting public.access_requests;
    has_waiting boolean;
    routed uuid;
    request_id uuid;
begin
    if auth.role() is distinct from 'authenticated' then
        raise exception 'forbidden';
    end if;
    select s.* into me from public.staff_members s where s.id = public.current_staff_id() and s.active;
    -- The Super Admin holds everything.
    if not found or me.role_id = public.super_admin_role_id() then
        raise exception 'forbidden';
    end if;
    if request_access.page is null or request_access.page not in ('applicants', 'family', 'home', 'interviews', 'follow_ups', 're_applications') then
        raise exception 'unknown_page';
    end if;
    if request_access.needs is null or cardinality(request_access.needs) = 0 or exists (
        select 1 from unnest(request_access.needs) as p (name)
        where p.name is null
           or p.name = 'audit.view'
           or not exists (select 1 from public.permissions x where x.name = p.name and not x.super_admin_only)
    ) then
        raise exception 'unknown_permission';
    end if;

    -- One ask at a time a person.
    perform pg_advisory_xact_lock(hashtextextended('access_request ' || me.id::text, 0));

    select r.permissions into held from public.roles r where r.id = me.role_id;
    wanted := array(
        select distinct p from unnest(request_access.needs) as p
        where not (p = any (held))
        order by p
    );
    if cardinality(wanted) = 0 then
        raise exception 'nothing_needed';
    end if;

    select * into waiting
    from public.access_requests q
    where q.staff_id = me.id and q.state = 'waiting'
    for update;
    has_waiting := found;
    if has_waiting and waiting.role_id = me.role_id then
        wanted := array(
            select distinct p from unnest(waiting.needs || wanted) as p
            where not (p = any (held))
            order by p
        );
    end if;

    routed := public.access_request_route(me.role_id, wanted);
    if has_waiting then
        update public.access_requests q
        set role_id = me.role_id,
            page = request_access.page,
            needs = wanted,
            routed_to_role_id = routed,
            asked_at = now()
        where q.id = waiting.id;
        request_id := waiting.id;
    else
        insert into public.access_requests (staff_id, role_id, page, needs, routed_to_role_id)
        values (me.id, me.role_id, request_access.page, wanted, routed)
        returning id into request_id;
    end if;

    return jsonb_build_object('id', request_id, 'to', to_jsonb(public.access_request_receiver_names(routed)));
end;
$$;
