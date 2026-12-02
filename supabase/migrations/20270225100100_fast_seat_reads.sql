-- Faster seat reads. Home and Seats timed out in production (Postgres
-- statement timeout, 8 seconds for a signed-in session) once a year held a
-- few hundred applicants and the imported current students: year_streams
-- read the whole year's seat holders once per class, worked out every
-- holder's Seat priority from their payments, unpaid or not, and asked
-- stream_fit three times per class, each asking free_seats_after_waiting,
-- which read the class's seat holders again. Same answers, same signatures
-- and grants; only the work changes.
--
-- 1. ranked_seat_holders(year, class): the one reading of who holds a seat
--    in a year (class null) or one class, with the class rank. A lead with
--    no school-fee payment other than a Pre-Form One fee has no Seat
--    priority (lead_fee_crossings counts no payment, so lead_seat_priority
--    returns none; an adjustment never moves a payment in or out of
--    pre_form_one_fee, and no refund exists without a payment), so the
--    priority is read only for leads with such a payment. A lead that is
--    neither a current student holding their seat nor paid is left out
--    before any priority is read. counts_as_current's test is written in.
--    class_seat_holders and seat_holders read it; their columns are the
--    same.
-- 2. year_streams: the holders, placements and counts read once for the
--    year; leads.view checked once. free_for_boy, free_for_girl and
--    free_for_any come from one free_seats_after_waiting per class where a
--    child waits and a stream has a free seat, and otherwise from each
--    stream's places minus its children: with nobody waiting
--    free_seats_after_waiting changes nothing, and waiting children only
--    take seats, so a class with none free stays with none. stream_fit's
--    answer with no child asking is whether such a stream has a free seat,
--    which is what is checked here.
-- 3. year_seat_figures: the holders read once, counted by stream and by
--    class in two grouped reads.
-- 4. orange_seats: a placed current student with no such payment has no
--    Seat priority, so it is not read for them.
-- 5. stream_seats: the fee crossings are read only for children with such a
--    payment; the others take their School fee from lead_fee_amounts, with
--    nothing paid. An orange seat's call is read only for an orange seat.
-- 6. lost_seats gets an index on (lead_id, enrollment_year, class_name), the
--    lookup of counts_as_current's test.
--
-- Rollback: a new migration putting back class_seat_holders and
-- seat_holders as 20270220100100 made them, stream_seats, year_streams and
-- year_seat_figures as 20270222100100 made them and orange_seats as
-- 20270217100100 made it, then dropping ranked_seat_holders and
-- lost_seats_lead_year_class_idx.

do $migration$
begin
    perform public.set_audit_actor('system');

    create index lost_seats_lead_year_class_idx on public.lost_seats (lead_id, enrollment_year, class_name);

    -- -----------------------------------------------------------------------
    -- 1. Who holds a seat.
    -- -----------------------------------------------------------------------

    -- The seat holders of a year, or of one class when `class` is given:
    -- current students who hold their seat (counts_as_current) and children
    -- with a Seat priority, not Declined. `place` ranks them within their
    -- class: current students first, then Full, First instalment, Deposit,
    -- then the day the priority was reached, then the Admission Number.
    create function public.ranked_seat_holders(schedule_year integer, class public.lead_class)
    returns table (
        lead_id uuid,
        class_name public.lead_class,
        gender public.student_gender,
        as_current boolean,
        priority public.seat_priority,
        reached_on date,
        place bigint
    )
    language sql
    stable
    set search_path = ''
    as $fn$
        with candidates as materialized (
            select l.id, l.class_name, l.gender, l.admission_number,
                   coalesce(l.current_student, false) and not exists (
                       select 1 from public.lost_seats s
                       where s.lead_id = l.id
                         and s.enrollment_year = l.enrollment_year
                         and s.class_name = l.class_name
                   ) as as_current,
                   exists (
                       select 1 from public.school_fee_payments p
                       where p.lead_id = l.id and p.payment_type <> 'pre_form_one_fee'
                   ) as paid
            from public.leads l
            where l.enrollment_year = ranked_seat_holders.schedule_year
              and (ranked_seat_holders.class is null or l.class_name = ranked_seat_holders.class)
              and l.status <> 'Declined'
        ),
        held as (
            select c.id, c.class_name, c.gender, c.admission_number, c.as_current, seat.priority, seat.reached_on
            from candidates c
            left join lateral (
                -- Read only for a paid lead: c.paid gates the call (offset 0
                -- keeps the subquery, so the gate is checked before the call).
                select sp.priority, sp.reached_on from public.lead_seat_priority(c.id) sp where c.paid offset 0
            ) seat on true
            where c.as_current or c.paid
        )
        select h.id, h.class_name, h.gender, h.as_current, h.priority, h.reached_on,
               row_number() over (
                   partition by h.class_name
                   order by h.as_current desc, h.priority desc nulls last, h.reached_on nulls last, h.admission_number
               )
        from held h
        where h.as_current or h.priority is not null;
    $fn$;
    revoke execute on function public.ranked_seat_holders(integer, public.lead_class) from public, anon, authenticated, service_role;

    -- class_seat_holders, as 20270220100100 made it, read from
    -- ranked_seat_holders. Same columns and answers.
    create or replace function public.class_seat_holders(schedule_year integer, class public.lead_class)
    returns table (lead_id uuid, gender public.student_gender, place bigint)
    language sql
    stable
    set search_path = ''
    as $fn$
        select h.lead_id, h.gender, h.place
        from public.ranked_seat_holders(class_seat_holders.schedule_year, class_seat_holders.class) h
        where class_seat_holders.class is not null;
    $fn$;

    -- seat_holders, as 20270220100100 made it, read from ranked_seat_holders.
    -- Same columns and answers.
    create or replace function public.seat_holders(schedule_year integer)
    returns table (
        lead_id uuid,
        admission_number text,
        student_name text,
        class_name public.lead_class,
        day_or_boarding public.day_or_boarding,
        closure public.lead_closure,
        priority public.seat_priority,
        reached_on date
    )
    language sql
    stable
    set search_path = ''
    as $$
        select l.id, l.admission_number, l.student_name, l.class_name, l.day_or_boarding, l.closure,
               h.priority, h.reached_on
        from public.ranked_seat_holders(seat_holders.schedule_year, null) h
        join public.leads l on l.id = h.lead_id;
    $$;

    -- -----------------------------------------------------------------------
    -- 2. Orange seats.
    -- -----------------------------------------------------------------------

    -- orange_seats, as 20270217100100 made it: the Seat priority is read only
    -- for a current student with a school-fee payment other than a
    -- Pre-Form One fee; with none, it has none. Same columns and answers.
    create or replace function public.orange_seats(schedule_year integer, only_lead uuid default null)
    returns table (
        lead_id uuid,
        stream_id uuid,
        state text,
        call_id uuid,
        outcome text,
        promised_on date,
        can_go_since timestamptz
    )
    language sql
    stable
    set search_path = ''
    as $fn$
        with due as (
            select f.first_due,
                   ((f.first_due + 1)::timestamp at time zone 'Africa/Dar_es_Salaam') as after_due
            from public.fee_schedules f
            where f.enrollment_year = orange_seats.schedule_year
        ),
        candidates as materialized (
            select p.lead_id, p.stream_id,
                   exists (
                       select 1 from public.school_fee_payments f
                       where f.lead_id = p.lead_id and f.payment_type <> 'pre_form_one_fee'
                   ) as paid
            from public.seat_placements p
            join public.streams s on s.id = p.stream_id
            join public.leads l on l.id = p.lead_id
            where s.enrollment_year = orange_seats.schedule_year
              and (orange_seats.only_lead is null or p.lead_id = orange_seats.only_lead)
              and l.current_student
              and l.status <> 'Declined'
        ),
        placed as (
            select c.lead_id, c.stream_id
            from candidates c
            left join lateral (
                -- Read only for a paid child: c.paid gates the call (offset 0
                -- keeps the subquery, so the gate is checked before the call).
                select sp.priority from public.lead_seat_priority(c.lead_id) sp where c.paid offset 0
            ) seat on true
            where seat.priority is null
        )
        select o.lead_id, o.stream_id,
               case
                   when public.tanzania_today() <= d.first_due then 'protected'
                   when c.id is null then 'not_called'
                   when c.outcome = 'pays_by_date' and c.promised_on >= public.tanzania_today() then 'promised'
                   else 'can_go'
               end,
               c.id, c.outcome, c.promised_on,
               case
                   when public.tanzania_today() <= d.first_due or c.id is null then null
                   when c.outcome = 'no_date' then greatest(c.recorded_at, d.after_due)
                   when c.promised_on < public.tanzania_today()
                       then greatest(((c.promised_on + 1)::timestamp at time zone 'Africa/Dar_es_Salaam'), d.after_due)
               end
        from placed o
        cross join due d
        left join lateral (
            select k.id, k.outcome, k.promised_on, k.recorded_at
            from public.seat_calls k
            where k.lead_id = o.lead_id and k.kind = 'orange' and k.enrollment_year = orange_seats.schedule_year
            order by k.recorded_at desc, k.id desc
            limit 1
        ) c on true;
    $fn$;

    -- -----------------------------------------------------------------------
    -- 3. One stream's seats.
    -- -----------------------------------------------------------------------

    -- stream_seats, as 20270222100100 made it: the fee crossings only for a
    -- child with a school-fee payment other than a Pre-Form One fee (one
    -- without has no Seat priority and nothing paid, and takes the School
    -- fee from lead_fee_amounts, as lead_fee_crossings does); the orange
    -- seat's call only for an orange seat. Same columns, order and answers.
    create or replace function public.stream_seats(stream_id uuid)
    returns table (
        seat integer,
        lead_id uuid,
        admission_number text,
        student_name text,
        kind text,
        locked boolean,
        current_student boolean,
        booked_on date,
        paid bigint,
        school_fee integer,
        over boolean,
        call_state text,
        promised_on date,
        parent_name text,
        parent_phone text,
        on_follow_ups boolean
    )
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        names boolean;
        stream public.streams;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
            raise exception 'not_permitted';
        end if;
        select * into stream from public.streams s where s.id = stream_seats.stream_id;
        if not found then
            raise exception 'stream_not_found';
        end if;
        names := public.has_permission('leads.view');

        return query
        with placed as materialized (
            select l.id, l.admission_number, l.student_name, l.current_student, l.guardian_contact_id, l.closure,
                   coalesce(l.current_student, false) and not exists (
                       select 1 from public.lost_seats s
                       where s.lead_id = l.id
                         and s.enrollment_year = l.enrollment_year
                         and s.class_name = l.class_name
                   ) as as_current,
                   p.changed_at as placed_at,
                   exists (
                       select 1 from public.school_fee_payments f
                       where f.lead_id = l.id and f.payment_type <> 'pre_form_one_fee'
                   ) as has_paid
            from public.seat_placements p
            join public.leads l on l.id = p.lead_id
            where p.stream_id = stream_seats.stream_id
        ),
        crossed as (
            select x.id, x.admission_number, x.student_name, x.current_student, x.guardian_contact_id, x.closure,
                   x.as_current, x.placed_at,
                   coalesce(fc.school_fee, fa.school_fee) as school_fee,
                   coalesce(fc.total_paid, 0) as total_paid,
                   case when not fc.has_schedule or fc.payments = 0 then null
                        when fc.full_on is not null then 'Full'
                        when fc.first_on is not null then 'First instalment'
                        when fc.deposit_on is not null then 'Deposit'
                   end as priority,
                   least(fc.deposit_on, fc.first_on, fc.full_on) as booked_on,
                   (select min(e.recorded_at) from public.effective_school_fee_payments(x.id) e
                    where x.has_paid and e.payment_type <> 'pre_form_one_fee') as first_recorded
            from placed x
            left join lateral (
                select c.* from public.lead_fee_crossings(x.id) c where x.has_paid offset 0
            ) fc on true
            left join lateral (
                select a.school_fee from public.lead_fee_amounts(x.id) a where not x.has_paid offset 0
            ) fa on true
        ),
        listed as (
            select x.*,
                   (row_number() over (
                       order by x.as_current desc,
                                x.placed_at,
                                case when not x.as_current then x.booked_on end,
                                case when not x.as_current then x.first_recorded end nulls last,
                                x.admission_number
                   ))::integer as desk
            from crossed x
            where x.priority is not null or x.current_student
        )
        select x.desk,
               x.id,
               x.admission_number,
               case when names then x.student_name end,
               case when x.priority = 'Deposit' then 'booked' when x.priority is null then 'occupied' else 'taken' end,
               coalesce(x.priority = 'Full', false),
               x.current_student,
               x.booked_on,
               x.total_paid::bigint,
               x.school_fee,
               x.desk > public.stream_capacity(stream.seats),
               o.state,
               o.promised_on,
               case when names and x.priority is null then gc.full_name end,
               case when names and x.priority is null then gc.phone end,
               coalesce(public.orange_seat_on_follow_ups(o.state, x.closure, stream.id), false)
        from listed x
        left join public.guardian_contacts gc on gc.id = x.guardian_contact_id
        left join lateral (
            select g.state, g.promised_on
            from public.orange_seats(stream.enrollment_year, x.id) g
            where x.priority is null and g.stream_id = stream.id
            offset 0
        ) o on true
        order by 1;
    end;
    $fn$;

    -- -----------------------------------------------------------------------
    -- 4. A year's streams.
    -- -----------------------------------------------------------------------

    -- year_streams, as 20270222100100 made it, read once for the year. Same
    -- answer.
    create or replace function public.year_streams(schedule_year integer)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        sees_names boolean;
        out_classes jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
            raise exception 'not_permitted';
        end if;
        sees_names := public.has_permission('leads.view');

        with year_list as materialized (
            select s.id, s.label, s.takes, s.seats, s.position, s.brought_up_from, s.class_name,
                   coalesce(n.placed, 0) as placed, coalesce(n.boys, 0) as boys, coalesce(n.girls, 0) as girls
            from public.streams s
            left join (
                select p.stream_id,
                       count(*)::integer as placed,
                       count(*) filter (where l.gender = 'Boy') as boys,
                       count(*) filter (where l.gender = 'Girl') as girls
                from public.seat_placements p
                join public.streams ps on ps.id = p.stream_id
                join public.leads l on l.id = p.lead_id
                where ps.enrollment_year = year_streams.schedule_year
                group by p.stream_id
            ) n on n.stream_id = s.id
            where s.enrollment_year = year_streams.schedule_year
        ),
        -- The year's seat holders not in a stream, ranked within their class.
        waiting as materialized (
            select h.lead_id, h.class_name, h.gender, h.priority, h.reached_on, h.place,
                   l.admission_number, l.student_name, l.current_student, l.moved_up_from_label
            from public.ranked_seat_holders(year_streams.schedule_year, null) h
            join public.leads l on l.id = h.lead_id
            left join public.seat_placements p on p.lead_id = h.lead_id
            where p.stream_id is null
        ),
        -- free_seats_after_waiting only where a child waits and a stream has
        -- a free seat. With nobody waiting it would give each stream its
        -- places minus its children; with no free seat, waiting children
        -- take none, so nothing is free either way.
        class_list as materialized (
            select c.class_name,
                   case when exists (select 1 from waiting w where w.class_name = c.class_name)
                         and exists (
                             select 1 from year_list y
                             where y.class_name = c.class_name and public.stream_capacity(y.seats) - y.placed > 0
                         )
                        then public.free_seats_after_waiting(year_streams.schedule_year, c.class_name, null, false)
                   end as after_waiting
            from (select distinct y.class_name from year_list y) c
        ),
        free as (
            select y.class_name, y.takes,
                   case when c.after_waiting is null then public.stream_capacity(y.seats) - y.placed
                        else (c.after_waiting ->> y.id::text)::integer
                   end as free
            from year_list y
            join class_list c on c.class_name = y.class_name
        )
        select coalesce(jsonb_agg(jsonb_build_object(
                   'class_name', c.class_name,
                   'streams', (
                       select coalesce(jsonb_agg(jsonb_build_object(
                                  'id', y.id, 'label', y.label, 'takes', y.takes, 'seats', y.seats, 'position', y.position,
                                  'brought_up_from', y.brought_up_from,
                                  'placed', y.placed,
                                  'over', greatest(y.placed - public.stream_capacity(y.seats), 0),
                                  'boys', y.boys,
                                  'girls', y.girls
                              ) order by y.position), '[]'::jsonb)
                       from year_list y
                       where y.class_name = c.class_name
                   ),
                   'free_for_boy', exists (
                       select 1 from free f
                       where f.class_name = c.class_name and public.stream_takes_child(f.takes, 'Boy') and f.free > 0
                   ),
                   'free_for_girl', exists (
                       select 1 from free f
                       where f.class_name = c.class_name and public.stream_takes_child(f.takes, 'Girl') and f.free > 0
                   ),
                   'free_for_any', exists (
                       select 1 from free f where f.class_name = c.class_name and f.free > 0
                   ),
                   'waiting', (
                       select coalesce(jsonb_agg(jsonb_build_object(
                                  'lead_id', w.lead_id, 'admission_number', w.admission_number,
                                  'student_name', case when sees_names then w.student_name end,
                                  'gender', w.gender, 'priority', w.priority, 'reached_on', w.reached_on, 'rank', w.place,
                                  'current_student', w.current_student, 'old_label', w.moved_up_from_label,
                                  'lost', exists (
                                      select 1 from public.lost_seats ls
                                      where ls.lead_id = w.lead_id and ls.cleared_at is null
                                        and ls.enrollment_year = year_streams.schedule_year and ls.class_name = c.class_name
                                  )
                              ) order by w.place), '[]'::jsonb)
                       from waiting w
                       where w.class_name = c.class_name
                   )
               ) order by c.class_name), '[]'::jsonb)
        into out_classes
        from class_list c;

        return jsonb_build_object(
            'mode', public.seat_mode(),
            'enrollment_year', schedule_year,
            'classes', out_classes,
            'requests', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'id', r.id, 'class_name', r.class_name, 'need', r.need,
                    'lead_id', r.lead_id,
                    'student_name', case when sees_names then l.student_name end,
                    'requested_by_name', s.full_name, 'requested_by_role', ro.name,
                    'requested_at', r.requested_at, 'resolved_at', r.resolved_at,
                    'resolved_by_stream_id', r.resolved_by_stream_id
                ) order by r.resolved_at nulls first, r.requested_at)
                from public.stream_requests r
                join public.staff_members s on s.id = r.requested_by
                left join public.roles ro on ro.id = s.role_id
                left join public.leads l on l.id = r.lead_id
                where r.enrollment_year = schedule_year
            ), '[]'::jsonb)
        );
    end;
    $fn$;

    -- -----------------------------------------------------------------------
    -- 5. Seats by class: Seats, Home's Seats chart and Reports.
    -- -----------------------------------------------------------------------

    -- year_seat_figures, as 20270222100100 made it, with the holders read
    -- once and counted by stream and by class. Same answer.
    create or replace function public.year_seat_figures(schedule_year integer)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        out_classes jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
            raise exception 'not_permitted';
        end if;

        with holders as materialized (
            select h.lead_id, h.class_name, h.priority, p.stream_id
            from public.ranked_seat_holders(schedule_year, null) h
            left join public.seat_placements p on p.lead_id = h.lead_id
        ),
        by_stream as (
            select x.stream_id,
                   count(*) filter (where x.priority = 'Full') as full_count,
                   count(*) filter (where x.priority = 'First instalment') as first_count,
                   count(*) filter (where x.priority = 'Deposit') as deposit_count,
                   count(*) filter (where x.priority is null) as occupied_count
            from holders x
            where x.stream_id is not null
            group by x.stream_id
        ),
        by_class as (
            select x.class_name,
                   count(*) filter (where x.priority = 'Full') as full_count,
                   count(*) filter (where x.priority = 'First instalment') as first_count,
                   count(*) filter (where x.priority = 'Deposit') as deposit_count,
                   count(*) filter (where x.priority is null) as occupied_count,
                   count(*) filter (where x.stream_id is null) as waiting_count
            from holders x
            group by x.class_name
        ),
        counted as (
            select s.*, n.placed,
                   greatest(public.stream_capacity(s.seats) - n.placed, 0) as free,
                   greatest(n.placed - public.stream_capacity(s.seats), 0) as over
            from public.streams s
            cross join lateral (
                select count(*)::integer as placed from public.seat_placements p where p.stream_id = s.id
            ) n
            where s.enrollment_year = schedule_year
        ),
        stream_rows as (
            select s.class_name,
                   jsonb_agg(jsonb_build_object(
                       'id', s.id, 'label', s.label, 'takes', s.takes, 'seats', s.seats, 'position', s.position,
                       'full', coalesce(b.full_count, 0),
                       'first_instalment', coalesce(b.first_count, 0),
                       'deposit', coalesce(b.deposit_count, 0),
                       'occupied', coalesce(b.occupied_count, 0),
                       'free', s.free,
                       'over', s.over
                   ) order by s.position) as streams,
                   sum(s.over)::integer as over
            from counted s
            left join by_stream b on b.stream_id = s.id
            group by s.class_name
        ),
        classes as (
            select class_name from stream_rows
            union
            select class_name from holders
        )
        select coalesce(jsonb_agg(jsonb_build_object(
                   'class_name', c.class_name,
                   'streams', coalesce(r.streams, '[]'::jsonb),
                   'full', coalesce(k.full_count, 0),
                   'first_instalment', coalesce(k.first_count, 0),
                   'deposit', coalesce(k.deposit_count, 0),
                   'occupied', coalesce(k.occupied_count, 0),
                   'over', coalesce(r.over, 0),
                   'waiting', case when r.streams is null then 0 else coalesce(k.waiting_count, 0) end
               ) order by c.class_name), '[]'::jsonb)
        into out_classes
        from classes c
        left join stream_rows r on r.class_name = c.class_name
        left join by_class k on k.class_name = c.class_name;

        return jsonb_build_object('enrollment_year', schedule_year, 'classes', out_classes);
    end;
    $fn$;

    perform set_config('audit.actor_kind', '', true);
end;
$migration$;
