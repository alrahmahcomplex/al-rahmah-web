-- School split, part 6a (#621, spec #614, ADR 0011): the asker's side of
-- access requests.
--
--   * Interviews, Follow-ups and Re-applications show the No access state
--     too, so a request may come from them (the lead's call of 2026-12-03).
--     The record and Reopen send `applicants`.
--   * lead_access tells a page whether a student it was asked for is missing
--     (not_found) or in a school the caller can't see (no_access, with the
--     school), so the record shows No access, not "page can't be found".
--     re_application_access does the same for a re-application's student.

alter table public.access_requests drop constraint access_requests_page_check;
alter table public.access_requests add constraint access_requests_page_check
    check (page in ('applicants', 'family', 'home', 'interviews', 'follow_ups', 're_applications'));

-- Ask for the permissions in needs, from page. Keeps those the asker's role
-- lacks; refuses when it lacks none. A waiting request of the same role takes
-- them in, and is sent again with every permission it now asks for; one of a
-- role the asker no longer holds is replaced. Answers the request's id and
-- the names it went to.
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

-- Whether the caller may see the student: nothing for one they see,
-- not_found for a missing one, no_access with the school for one in a school
-- they can't see. Only for staff who may view applicants: anyone else is
-- refused forbidden, so it tells nobody else a school.
create function public.lead_access(lead_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not (public.is_active_staff() and public.has_permission('leads.view')) then
        raise exception 'forbidden';
    end if;
    perform public.require_lead_access(lead_access.lead_id);
end;
$$;

revoke execute on function public.lead_access(uuid) from public, anon;
grant execute on function public.lead_access(uuid) to authenticated;

-- The same for a re-application's student: not_found for a missing
-- re-application.
create function public.re_application_access(re_application_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    student uuid;
begin
    if not (public.is_active_staff() and public.has_permission('leads.view')) then
        raise exception 'forbidden';
    end if;
    select r.lead_id into student
    from public.re_applications r
    where r.id = re_application_access.re_application_id;
    if not found then
        raise exception 'not_found';
    end if;
    perform public.require_lead_access(student);
end;
$$;

revoke execute on function public.re_application_access(uuid) from public, anon;
grant execute on function public.re_application_access(uuid) to authenticated;
