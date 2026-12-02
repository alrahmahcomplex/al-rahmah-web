-- Fewer round trips on the busiest staff screens. Each function answers in
-- one call what a screen used to ask for in several, from the rules that
-- already decide it, and checks the same permissions those reads did.
--
--   - interview_year_counts(): the Interviews year list, each year with its
--     number of registrations. Replaces interview_years() and one count per
--     year. Security invoker, so row-level security on interviews decides
--     what it sees: staff with leads.view get every year, anyone else none.
--   - interview_release_status_of_year(enrollment_year, page_limit, page_offset):
--     one page of the release statuses of an enrollment year's registrations,
--     ordered by serial number before calling interview_release_status, so the
--     Interviews screen reads it beside the list without repeating whole-year
--     work across pages. Keeps the leads.view check even for an empty year.
--   - staff_bell_counts(): the bell's two numbers, Pending discount requests
--     (Sibling ones included) for discounts.approve, and Pending reopening
--     requests for reopenings.approve with leads.view. Each number is null
--     for a caller without its permissions, as the separate reads refused
--     them.
--   - dashboard_counts(requests): the Reports tiles' counts in one call (up
--     to 50 requests), each through dashboard_count with its own filters. A
--     tile whose filters are refused gets its own error and the others still
--     count.
--
-- No new table, no new grant on any table, and no change to an existing
-- function.

-- ---------------------------------------------------------------------------
-- interview_year_counts
-- ---------------------------------------------------------------------------

create function public.interview_year_counts()
returns table (enrollment_year integer, interview_count bigint)
language sql
stable
security invoker
set search_path = ''
as $$
    select i.serial_year, count(*)
    from public.interviews i
    group by i.serial_year
    order by i.serial_year;
$$;

revoke execute on function public.interview_year_counts() from public, anon;
grant execute on function public.interview_year_counts() to authenticated;

-- ---------------------------------------------------------------------------
-- interview_release_status_of_year: one page of interview_release_status for
-- the registrations of one enrollment year, ordered by serial_number before
-- computing statuses so later pages never repeat earlier work. Security
-- invoker: the year's interviews are the ones the caller may read, and the
-- leads.view check runs before parameter checks so unauthorized callers
-- always get forbidden, even for an empty year.
-- ---------------------------------------------------------------------------

create function public.interview_release_status_of_year(
    enrollment_year integer,
    page_limit integer default 1000,
    page_offset integer default 0
)
returns table (
    interview_id uuid,
    is_current boolean,
    result public.interview_result,
    score numeric,
    last_released_at timestamptz,
    changed_since_sent boolean,
    ready_to_send boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
    if not public.has_permission('leads.view') then
        raise exception 'forbidden';
    end if;
    if interview_release_status_of_year.page_limit is null
        or interview_release_status_of_year.page_limit not between 1 and 1000
        or interview_release_status_of_year.page_offset is null
        or interview_release_status_of_year.page_offset < 0
    then
        raise exception 'invalid';
    end if;

    return query
    select s.interview_id, s.is_current, s.result, s.score, s.last_released_at, s.changed_since_sent, s.ready_to_send
    from public.interview_release_status(array(
        select i.id
        from public.interviews i
        where i.serial_year = interview_release_status_of_year.enrollment_year
        order by i.serial_number
        limit interview_release_status_of_year.page_limit
        offset interview_release_status_of_year.page_offset
    )) s;
end;
$$;

revoke execute on function public.interview_release_status_of_year(integer, integer, integer) from public, anon;
grant execute on function public.interview_release_status_of_year(integer, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- staff_bell_counts: one row. pending_discounts is null without
-- discounts.approve, as pending_discount_requests and
-- pending_sibling_requests refuse it; pending_reopenings is null without
-- reopenings.approve and leads.view, as pending_reopening_request_count
-- refuses it. Every kind of discount request counts: the ones the discount
-- queue lists and the Sibling ones beside them.
-- ---------------------------------------------------------------------------

create function public.staff_bell_counts()
returns table (pending_discounts integer, pending_reopenings integer)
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
                (select count(*)::integer from public.discount_requests r where r.state = 'pending')
        end,
        case
            when is_signed_in and public.has_permission('reopenings.approve') and public.has_permission('leads.view') then
                (select count(*)::integer from public.reopening_requests q where q.state = 'pending')
        end;
end;
$$;

revoke execute on function public.staff_bell_counts() from public, anon;
grant execute on function public.staff_bell_counts() to authenticated;

-- ---------------------------------------------------------------------------
-- dashboard_counts(requests): requests is a JSON array of
-- {metric, period_kind, anchor, enrollment_year}, as dashboard_count takes
-- them. One row per request, by its position from 0: the count, or the error
-- dashboard_count raised for it (its SQLSTATE and message), so each tile
-- keeps its own answer. Security invoker, as dashboard_count is. Without
-- leads.view the whole call is refused, as every tile would be.
-- ---------------------------------------------------------------------------

create function public.dashboard_counts(requests jsonb)
returns table (request_index integer, metric_count bigint, error_code text, error_message text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
    request jsonb;
    at_index integer := 0;
begin
    if not public.has_permission('leads.view') then
        raise exception 'forbidden';
    end if;
    if jsonb_typeof(requests) is distinct from 'array'
        or jsonb_array_length(requests) > 50
    then
        raise exception 'invalid';
    end if;

    for request in select value from jsonb_array_elements(requests)
    loop
        request_index := at_index;
        metric_count := null;
        error_code := null;
        error_message := null;
        begin
            metric_count := public.dashboard_count(
                request ->> 'metric',
                request ->> 'period_kind',
                (request ->> 'anchor')::date,
                (request ->> 'enrollment_year')::integer
            );
        exception when others then
            error_code := sqlstate;
            error_message := sqlerrm;
        end;
        return next;
        at_index := at_index + 1;
    end loop;
end;
$$;

revoke execute on function public.dashboard_counts(jsonb) from public, anon;
grant execute on function public.dashboard_counts(jsonb) to authenticated;
