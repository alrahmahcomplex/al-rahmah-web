-- The Enrollments page (#825): one Enrollment year's students who are
-- Enrolled, or who hold a First instalment or Deposit Seat priority.
--
-- 1. enrollment_holders(year): internal. Who is listed, with what the
--    payments say. A year of null reads every year, for the year list.
-- 2. year_enrollments(year): the page's one read, as jsonb, so a year of any
--    size comes in one answer. Needs leads.view, and holds only students of
--    the caller's schools (staff_classes(), ADR 0011).
--    The money needs payments.view. Without it the answer has no key for an
--    amount, the discount, an instalment or how the student enrolled, and
--    its status is Enrolled or Holding a seat, never which Seat priority.
--    "Fee waived" would give the 100% discount away, and "Payment" that the
--    fee was paid, so how a student enrolled goes with the money.
--    The rows come newest student first, an order that says nothing of the
--    money. The stream's name is in the answer because seat_placements is
--    readable only with payments.view; that policy stays as it is.
-- 3. enrollment_year_counts(): the years with anyone listed, and how many.
-- 4. request_access takes the page's key, 'enrollments', for its No access
--    state.
--
-- The amounts are the student's record's own: lead_fee_amounts,
-- lead_seat_priority, lead_fee_crossings and lead_fee_profiles, which
-- lead_school_fee reads too. The one new rule is the next instalment: the
-- first one Total paid does not cover.
--
-- Rollback: drop year_enrollments, enrollment_year_counts and
-- enrollment_holders. Delete or repoint access_requests with page
-- 'enrollments', put the page check back as
-- 20270306100100_school_split_request_pages.sql made it and request_access as
-- 20270308100100_delete_records_permission.sql made it.

do $migration$
begin
    perform public.set_audit_actor('system');

    -- -----------------------------------------------------------------------
    -- 1. Who is listed.
    -- -----------------------------------------------------------------------

    -- Every student who is Enrolled, and every one holding a First instalment
    -- or Deposit Seat priority who is not Enrolled yet, of the caller's
    -- schools. Declined are left out; so is a current student whose seat no
    -- payment holds. As in ranked_seat_holders, the payments are read only for
    -- a lead with a payment that can count (not a Pre-Form One fee): without
    -- one lead_seat_priority answers none. An Enrolled student is listed
    -- whatever they paid, so theirs are read only when `with_paid` asks.
    create function public.enrollment_holders(schedule_year integer, with_paid boolean)
    returns table (
        lead_id uuid,
        enrollment_year integer,
        enrolled boolean,
        total_paid bigint,
        priority public.seat_priority,
        reached_on date
    )
    language sql
    stable
    set search_path = ''
    as $fn$
        with candidates as materialized (
            select l.id, l.enrollment_year, l.status = 'Enrolled' as enrolled,
                   exists (
                       select 1 from public.school_fee_payments p
                       where p.lead_id = l.id and p.payment_type <> 'pre_form_one_fee'
                   ) as paid
            from public.leads l
            where (enrollment_holders.schedule_year is null or l.enrollment_year = enrollment_holders.schedule_year)
              and l.status <> 'Declined'
              and l.class_name = any ((select public.staff_classes())::public.lead_class[])
        )
        select c.id, c.enrollment_year, c.enrolled, coalesce(seat.total_paid, 0), seat.priority, seat.reached_on
        from candidates c
        left join lateral (
            -- offset 0 keeps the subquery, so the gate is checked before the call.
            select sp.total_paid, sp.priority, sp.reached_on
            from public.lead_seat_priority(c.id) sp
            where c.paid and (enrollment_holders.with_paid or not c.enrolled)
            offset 0
        ) seat on true
        where c.enrolled or seat.priority in ('First instalment', 'Deposit');
    $fn$;
    revoke execute on function public.enrollment_holders(integer, boolean) from public, anon, authenticated, service_role;

    -- -----------------------------------------------------------------------
    -- 2. The page's read.
    -- -----------------------------------------------------------------------

    -- { has_schedule, streams, students }. `streams` are the names the
    -- Stream filter offers: the year's streams in the caller's schools, one
    -- with no label by its class. forbidden without leads.view.
    create function public.year_enrollments(schedule_year integer)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        money boolean;
        students jsonb;
        stream_names jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'forbidden';
        end if;
        money := public.has_permission('payments.view');

        select coalesce(jsonb_agg(named.name order by named.name), '[]'::jsonb)
        into stream_names
        from (
            select distinct coalesce(s.label, s.class_name::text) as name
            from public.streams s
            where s.enrollment_year = year_enrollments.schedule_year
              and s.class_name = any ((select public.staff_classes())::public.lead_class[])
        ) named;

        select coalesce(
            jsonb_agg(
                jsonb_build_object(
                    'lead_id', l.id,
                    'admission_number', l.admission_number,
                    'student_name', l.student_name,
                    'class_name', l.class_name,
                    'day_or_boarding', l.day_or_boarding,
                    'gender', l.gender,
                    'stream', case when s.id is not null then coalesce(s.label, s.class_name::text) end,
                    'closure', l.closure,
                    'imported', l.imported_as_enrolled,
                    'status', case
                        when h.enrolled then 'Enrolled'
                        when money then h.priority::text
                        else 'Holding a seat'
                    end,
                    'since', case
                        when h.enrolled then coalesce(
                            profile.enrolled_on,
                            case when l.enrolled_by_import then (batch.imported_at at time zone 'Africa/Dar_es_Salaam')::date end
                        )
                        when money then h.reached_on
                        else held.since
                    end
                )
                || case when money then jsonb_build_object(
                    'enrolled_by', case
                        when not h.enrolled then null
                        when profile.enrolled_trigger = 'academic_year_start' then 'academic_year_start'
                        when profile.enrolled_trigger = 'payment' then case when trigger_payment.payment_type = 'fee_waived' then 'fee_waived' else 'payment' end
                        when l.enrolled_by_import then 'import'
                    end,
                    'school_fee', fee.school_fee,
                    'discount', fee.discount,
                    'discount_percent', fee.discount_percent,
                    'total_paid', case when fee.has_schedule then h.total_paid end,
                    'balance', fee.school_fee - h.total_paid,
                    'next_instalment', upcoming.number,
                    'next_due', upcoming.due
                ) else '{}'::jsonb end
                order by l.created_at desc, l.admission_number desc
            ),
            '[]'::jsonb
        )
        into students
        from public.enrollment_holders(year_enrollments.schedule_year, money) h
        join public.leads l on l.id = h.lead_id
        left join public.seat_placements placed on placed.lead_id = l.id
        left join public.streams s on s.id = placed.stream_id
        left join public.lead_fee_profiles profile on profile.lead_id = l.id and h.enrolled
        left join public.import_batches batch on batch.id = l.import_batch_id
        -- Without the money: the day the seat was first held, whichever line
        -- the payments crossed first.
        left join lateral (
            select least(lines.deposit_on, lines.first_on, lines.full_on) as since
            from public.lead_fee_crossings(l.id) lines
            where not money and not h.enrolled
            offset 0
        ) held on true
        left join lateral (
            select amounts.* from public.lead_fee_amounts(l.id) amounts where money offset 0
        ) fee on true
        left join lateral (
            select e.payment_type
            from public.effective_school_fee_payments(l.id) e
            where money and profile.enrolled_trigger_payment_id is not null and e.payment_id = profile.enrolled_trigger_payment_id
            offset 0
        ) trigger_payment on true
        left join lateral (
            select due.number, due.due
            from (values
                (1, fee.first_amount::bigint, fee.first_due),
                (2, fee.first_amount::bigint + fee.second_amount, fee.second_due),
                (3, fee.school_fee::bigint, fee.third_due)
            ) due (number, by_then, due)
            where due.by_then > h.total_paid
            order by due.number
            limit 1
        ) upcoming on true;

        return jsonb_build_object(
            'has_schedule', exists (
                select 1 from public.fee_schedules f where f.enrollment_year = year_enrollments.schedule_year
            ),
            'streams', stream_names,
            'students', students
        );
    end;
    $fn$;
    revoke execute on function public.year_enrollments(integer) from public, anon, service_role;
    grant execute on function public.year_enrollments(integer) to authenticated;
    comment on function public.year_enrollments(integer) is
        'The Enrollments page''s students of one Enrollment year (#825), of the caller''s schools. Needs leads.view; the money only with payments.view.';

    -- -----------------------------------------------------------------------
    -- 3. The year list.
    -- -----------------------------------------------------------------------

    -- Each year with anyone listed, in the caller's schools, and how many.
    -- forbidden without leads.view.
    create function public.enrollment_year_counts()
    returns table (enrollment_year integer, student_count bigint)
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'forbidden';
        end if;
        return query
            select h.enrollment_year, count(*)
            from public.enrollment_holders(null, false) h
            group by h.enrollment_year
            order by h.enrollment_year;
    end;
    $fn$;
    revoke execute on function public.enrollment_year_counts() from public, anon, service_role;
    grant execute on function public.enrollment_year_counts() to authenticated;

    -- -----------------------------------------------------------------------
    -- 4. Asking for access from the page.
    -- -----------------------------------------------------------------------

    alter table public.access_requests drop constraint access_requests_page_check;
    alter table public.access_requests add constraint access_requests_page_check
        check (page in ('applicants', 'family', 'home', 'interviews', 'follow_ups', 're_applications', 'enrollments'));

    -- request_access, as 20270308100100_delete_records_permission.sql made it,
    -- taking the page 'enrollments' too. Signature and grants unchanged.
    create or replace function public.request_access(page text, needs text[])
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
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
        if request_access.page is null or request_access.page not in ('applicants', 'family', 'home', 'interviews', 'follow_ups', 're_applications', 'enrollments') then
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
    $fn$;
end;
$migration$;
