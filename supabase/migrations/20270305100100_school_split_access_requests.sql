-- School split, part 5 (#619, spec #614, ADR 0011; amends ADR 0003):
-- access requests, and the people who manage a role changing what it can do.
--
--   * access_requests: a staff member asks for access they lack. One waiting
--     request a person; asking again merges into it. At send time it goes to
--     the role that manages the asker's role when that role holds at least
--     one of the permissions asked for and has someone to answer, else to the
--     Super Admin. Declining records who and when. A save of the role that
--     adds at least one of them marks the request added. Every row change is
--     audited; the bell counts the requests waiting for the caller.
--   * save_role_changes: someone who manages a role may change its
--     permissions, but only with permissions their own role holds, checked
--     against the role's final saved set (the permissions each box selects
--     with it included). Its managed set, its name and retiring it stay the
--     Super Admin's. set_role_permission now goes through save_role_changes.

-- ---------------------------------------------------------------------------
-- The table.

create table public.access_requests (
    id uuid primary key default gen_random_uuid(),
    -- Who asked, and the role they held when they asked.
    staff_id uuid not null references public.staff_members (id),
    role_id uuid not null references public.roles (id),
    -- Where they asked from: a fixed key the screens name.
    page text not null check (page in ('applicants', 'family', 'home')),
    -- The permissions asked for, none of which the role held when asked.
    needs text[] not null check (cardinality(needs) > 0),
    -- The managing role it went to; null when it went to the Super Admin.
    routed_to_role_id uuid references public.roles (id),
    state text not null default 'waiting' check (state in ('waiting', 'declined', 'added')),
    asked_at timestamptz not null default now(),
    decided_at timestamptz,
    decided_by uuid references public.staff_members (id),
    constraint access_requests_decided check ((state = 'waiting') = (decided_at is null)),
    constraint access_requests_decided_by check (state <> 'waiting' or decided_by is null)
);

-- One waiting request a person.
create unique index access_requests_one_waiting on public.access_requests (staff_id) where state = 'waiting';
create index access_requests_waiting_role on public.access_requests (role_id) where state = 'waiting';
create index access_requests_staff_id_idx on public.access_requests (staff_id, asked_at desc);
create index access_requests_routed_to_role_id_idx on public.access_requests (routed_to_role_id);
create index access_requests_decided_by_idx on public.access_requests (decided_by);

insert into public.audit_scopes (table_name, scope) values ('public.access_requests', 'staff_admin');

create trigger audit_row_change
    after insert or update on public.access_requests
    for each row
    execute function public.audit_row_change();

create trigger refuse_delete
    before delete on public.access_requests
    for each row
    execute function public.refuse_delete();

create trigger refuse_truncate
    before truncate on public.access_requests
    for each statement
    execute function public.refuse_delete();

-- ---------------------------------------------------------------------------
-- Who answers, and who a request goes to.

-- The role a request sent to routed_to_role_id waits for now: that role while
-- it still manages role_id, is current and someone who has joined holds it;
-- otherwise null, the Super Admin, so a request never waits for nobody.
create function public.access_request_answerer(routed_to_role_id uuid, role_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
    select r.id
    from public.roles r
    join public.role_managed_roles m
      on m.role_id = r.id and m.managed_role_id = access_request_answerer.role_id and m.active
    where r.id = access_request_answerer.routed_to_role_id
      and not r.retired
      and exists (
          select 1 from public.staff_members s
          where s.role_id = r.id and s.active and not public.staff_member_invited(s.id)
      );
$$;

revoke execute on function public.access_request_answerer(uuid, uuid) from public, anon, authenticated;

-- The caller answers a request routed to their role (they hold it and still
-- manage the asker's role), or, as the Super Admin, one routed to nobody or
-- whose role can no longer answer it.
create function public.answers_access_request(routed_to_role_id uuid, role_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select case
        when public.access_request_answerer(answers_access_request.routed_to_role_id, answers_access_request.role_id) is null
            then public.is_super_admin()
        else exists (
            select 1 from public.staff_members s
            where s.id = public.current_staff_id()
              and s.active
              and s.role_id = answers_access_request.routed_to_role_id
        ) and public.manages_role(answers_access_request.role_id)
    end;
$$;

revoke execute on function public.answers_access_request(uuid, uuid) from public, anon;
grant execute on function public.answers_access_request(uuid, uuid) to authenticated;

-- The role that manages role_id, when it can give at least one of needs and
-- someone who has joined holds it; null sends the request to the Super Admin.
-- It can give a need it holds, unless giving it would also give schools it
-- doesn't hold: until part 7 drops imply_role_schools, a role with no school
-- that gets applicants or payments, or a permission needing them, gets both
-- schools, so only a role holding both can give those.
create function public.access_request_route(role_id uuid, needs text[])
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
    select r.id
    from public.role_managed_roles m
    join public.roles r on r.id = m.role_id
    join public.roles t on t.id = m.managed_role_id
    where m.managed_role_id = access_request_route.role_id
      and m.active
      and not r.retired
      and exists (
          select 1 from unnest(access_request_route.needs) as n (permission)
          where n.permission = any (r.permissions)
            and (
                r.permissions @> array['school.primary', 'school.secondary']
                or t.permissions && array['school.primary', 'school.secondary']
                or n.permission <> all (array[
                    'leads.view', 'payments.view', 'reports.view', 'discount_codes.manage', 'leads.export',
                    'visits.record', 'current_students.manage', 'leads.assign'
                ])
            )
      )
      and exists (
          select 1 from public.staff_members s
          where s.role_id = r.id and s.active and not public.staff_member_invited(s.id)
      )
    order by r.name, r.id
    limit 1;
$$;

revoke execute on function public.access_request_route(uuid, text[]) from public, anon, authenticated;

-- The people a request routed to that role reaches: its joined, active
-- holders, or the Super Admin.
create function public.access_request_receiver_names(routed_to_role_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(array_agg(s.full_name order by s.full_name, s.id), '{}')
    from public.staff_members s
    where s.role_id = coalesce(access_request_receiver_names.routed_to_role_id, public.super_admin_role_id())
      and s.active
      and not public.staff_member_invited(s.id);
$$;

revoke execute on function public.access_request_receiver_names(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row security: the asker reads their own requests, and whoever answers one
-- reads it. Writes go through the functions below.

-- The caller asked for this request, or answers it.
create function public.reads_access_request(staff_id uuid, routed_to_role_id uuid, role_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(reads_access_request.staff_id = public.current_staff_id(), false)
        or public.answers_access_request(reads_access_request.routed_to_role_id, reads_access_request.role_id);
$$;

revoke execute on function public.reads_access_request(uuid, uuid, uuid) from public, anon;
grant execute on function public.reads_access_request(uuid, uuid, uuid) to authenticated;

alter table public.access_requests enable row level security;

create policy "Staff read their own access requests and those sent to them"
    on public.access_requests for select
    to authenticated
    using ((select public.is_active_staff()) and public.reads_access_request(staff_id, routed_to_role_id, role_id));

revoke all on public.access_requests from anon;
revoke insert, update, delete, truncate, references, trigger on public.access_requests from authenticated;

-- ---------------------------------------------------------------------------
-- Asking.

-- Ask for the permissions in needs, from page. Keeps those the asker's role
-- lacks; refuses when it lacks none. A waiting request of the same role takes
-- them in, and is sent again with every permission it now asks for; one of a
-- role the asker no longer holds is replaced. Answers the request's id and
-- the names it went to.
create function public.request_access(page text, needs text[])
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
    if request_access.page is null or request_access.page not in ('applicants', 'family', 'home') then
        raise exception 'unknown_page';
    end if;
    if request_access.needs is null or cardinality(request_access.needs) = 0 or exists (
        select 1 from unnest(request_access.needs) as p (name)
        where p.name is null
           or p.name = 'audit.view'
           or not exists (select 1 from public.permissions x where x.name = p.name)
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

revoke execute on function public.request_access(text, text[]) from public, anon;
grant execute on function public.request_access(text, text[]) to authenticated;

-- The names a request for needs would go to now, for "Send request to ...".
create function public.access_request_receivers(needs text[])
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
    select public.access_request_receiver_names(public.access_request_route(s.role_id, access_request_receivers.needs))
    from public.staff_members s
    where auth.role() = 'authenticated'
      and s.id = public.current_staff_id()
      and s.active
      and s.role_id <> public.super_admin_role_id();
$$;

revoke execute on function public.access_request_receivers(text[]) from public, anon;
grant execute on function public.access_request_receivers(text[]) to authenticated;

-- The caller's newest request for the role they hold: what it asked for,
-- where it stands, who declined or added it and when, and while it waits
-- the names it went to.
create function public.my_access_request()
returns table (
    id uuid,
    state text,
    page text,
    needs text[],
    asked_at timestamptz,
    decided_at timestamptz,
    decided_by_name text,
    sent_to text[]
)
language sql
stable
security definer
set search_path = ''
as $$
    select q.id, q.state, q.page, q.needs, q.asked_at, q.decided_at, d.full_name,
           case
               when q.state = 'waiting'
                   then public.access_request_receiver_names(public.access_request_answerer(q.routed_to_role_id, q.role_id))
               else '{}'::text[]
           end
    from public.access_requests q
    join public.staff_members s on s.id = q.staff_id and s.role_id = q.role_id
    left join public.staff_members d on d.id = q.decided_by
    where auth.role() = 'authenticated'
      and q.staff_id = public.current_staff_id()
      and s.active
    order by q.asked_at desc, q.id desc
    limit 1;
$$;

revoke execute on function public.my_access_request() from public, anon;
grant execute on function public.my_access_request() to authenticated;

-- ---------------------------------------------------------------------------
-- Answering.

-- The requests waiting for the caller, oldest first. A request whose asker
-- has left the role, or the staff, waits for nobody, and so does one the
-- role now answers in full (a save that raced the ask).
create function public.waiting_access_requests()
returns table (
    id uuid,
    staff_id uuid,
    full_name text,
    role_id uuid,
    page text,
    needs text[],
    asked_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
    select q.id, q.staff_id, s.full_name, q.role_id, q.page, q.needs, q.asked_at
    from public.access_requests q
    join public.staff_members s on s.id = q.staff_id
    join public.roles r on r.id = q.role_id
    where auth.role() = 'authenticated'
      and q.state = 'waiting'
      and s.active
      and s.role_id = q.role_id
      and not (q.needs <@ r.permissions)
      and public.answers_access_request(q.routed_to_role_id, q.role_id)
    order by q.asked_at, q.id;
$$;

revoke execute on function public.waiting_access_requests() from public, anon;
grant execute on function public.waiting_access_requests() to authenticated;

-- Decline a request sent to the caller. Answers the asker's name.
create function public.decline_access_request(request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    request public.access_requests;
begin
    if auth.role() is distinct from 'authenticated' then
        raise exception 'forbidden';
    end if;
    select * into request from public.access_requests q where q.id = decline_access_request.request_id for update;
    -- Like waiting_access_requests: a request whose asker has left the staff
    -- or the role waits for nobody.
    if not found
       or not public.answers_access_request(request.routed_to_role_id, request.role_id)
       or not exists (
           select 1 from public.staff_members s
           where s.id = request.staff_id and s.active and s.role_id = request.role_id
       ) then
        raise exception 'not_found';
    end if;
    if request.state <> 'waiting' then
        raise exception 'already_answered';
    end if;
    update public.access_requests q
    set state = 'declined', decided_at = now(), decided_by = public.current_staff_id()
    where q.id = request.id;
    return jsonb_build_object(
        'id', request.id,
        'name', (select s.full_name from public.staff_members s where s.id = request.staff_id)
    );
end;
$$;

revoke execute on function public.decline_access_request(uuid) from public, anon;
grant execute on function public.decline_access_request(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The bell: the access requests waiting for the caller, with the discount
-- and reopening requests it already counted. Its answer gains a column, so
-- it is dropped and made again.

drop function public.staff_bell_counts();

create function public.staff_bell_counts()
returns table (pending_discounts integer, pending_reopenings integer, pending_access_requests integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    is_signed_in boolean := auth.role() is not distinct from 'authenticated';
begin
    return query
    select
        case
            when is_signed_in and public.has_permission('discounts.approve') then
                (select count(*)::integer from public.discount_requests r
                 join public.leads l on l.id = r.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
                 where r.state = 'pending')
        end,
        case
            when is_signed_in and public.has_permission('reopenings.approve') and public.has_permission('leads.view') then
                (select count(*)::integer from public.reopening_requests q
                 join public.leads l on l.id = q.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
                 where q.state = 'pending')
        end,
        case
            when is_signed_in then (select count(*)::integer from public.waiting_access_requests())
        end;
end;
$$;

revoke execute on function public.staff_bell_counts() from public, anon;
grant execute on function public.staff_bell_counts() to authenticated;

-- ---------------------------------------------------------------------------
-- Saving a role.

-- The Super Admin changes any role but their own. Someone who manages a role
-- (ADR 0003, amendment of 2026-12-03) changes only its permissions, and only
-- with permissions their own role holds: every permission the save adds or
-- takes away, counting those a box selects or clears with it, must be one
-- their role holds. The role's managed set stays the Super Admin's.
-- A save that adds at least one of a waiting request's permissions marks it
-- added. Answers the role's id and name, and the names of those whose
-- requests it answered (answered).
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
        -- imply_role_permissions, imply_role_schools and
        -- normalize_role_permissions run on the update, so a pair stays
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

-- One box, by the same rule: a call into save_role_changes.
create or replace function public.set_role_permission(role_id uuid, permission text, granted boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
    if set_role_permission.permission is null
       or set_role_permission.permission = 'audit.view'
       or not exists (select 1 from public.permissions p where p.name = set_role_permission.permission) then
        raise exception 'unknown_permission' using detail = set_role_permission.permission;
    end if;
    -- A missing answer must never fall through to the removal branch.
    if set_role_permission.granted is null then
        raise exception 'granted_required';
    end if;
    return public.save_role_changes(
        set_role_permission.role_id,
        case when set_role_permission.granted then array[set_role_permission.permission] else '{}'::text[] end,
        case when set_role_permission.granted then '{}'::text[] else array[set_role_permission.permission] end,
        '{}'::uuid[],
        '{}'::uuid[]
    ) - 'answered';
end;
$$;
