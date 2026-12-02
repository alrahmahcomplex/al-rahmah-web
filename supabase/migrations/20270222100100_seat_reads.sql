-- Who keeps a seat, the seat reads (#590, slice C1d). The C0 design note
-- (section 3) and the lead's decisions on #590 are the spec; the decisions
-- win where they differ. Reads only: no seat, payment or call changes here.
--
-- 1. stream_seats(stream_id): new columns, so it is dropped and made again
--    with its grants. `over`: the seat is numbered above the stream's places
--    (stream_capacity(seats)), so the child sits over the seats. For an
--    orange seat (kind `occupied`), `call_state` and `promised_on` from
--    orange_seats: protected, not_called, promised or can_go, with the date
--    the latest call gave (a can_go seat with a date missed it; with none,
--    the parent gave no date). Null for every other seat. Neither is a name
--    nor money, so staff with payments.view alone get them; the call's note
--    stays on Follow-ups (leads.view). `parent_name` and `parent_phone`: the
--    parent on file for an orange seat, which Record the call names; only
--    with leads.view, null otherwise and for every other seat.
--    `on_follow_ups`: the orange seat is on Follow-ups' Orange seats, read
--    through orange_seat_on_follow_ups, the one test seat_call_queue uses
--    too (lead, 2026-12-01). The stream page offers the call only then, or
--    once a call was recorded. The desk order: current students who
--    hold their seat (counts_as_current) first, in the order they were
--    placed; then everyone else by when they were placed, then the day the
--    first Seat priority was reached, the first school-fee payment's
--    recorded_at and the Admission Number (decision 12). So the latest
--    arrival sits over the seats, and a current student placed again after
--    losing a seat sorts with the new students. `current_student` stays the
--    lead's mark.
-- 2. year_streams: `over` per stream, greatest(placed - stream_capacity(seats),
--    0); each waiting child gets `lost` (an open lost seat). Names stay as
--    they are: only with leads.view.
-- 3. year_seat_figures: `over` per stream and per class; `free` is
--    stream_capacity(seats) - placed, never below 0.
-- 4. orange_seat_on_follow_ups(state, closure, stream_id): whether an orange
--    seat is on Follow-ups' Orange seats: past protection, an open child, and
--    no empty seat for its side in the class (a Boys or Girls stream when no
--    stream taking that side has one; a Mixed stream when either side has
--    none). seat_call_queue, as 20270221100100 made it, now reads it instead
--    of its own copy; nothing else in it changes.
-- lead_seat_outlook needs no change: it says where a child is placed, never
-- how full the stream is.
--
-- Rollback: a new migration putting back stream_seats (dropped and made
-- again with its old columns and grants), year_streams and
-- year_seat_figures as 20270212100100 made them, and seat_call_queue as
-- 20270221100100 made it, then dropping orange_seat_on_follow_ups.

do $migration$
begin
    perform public.set_audit_actor('system');

    -- -----------------------------------------------------------------------
    -- 0. Whether an orange seat is on Follow-ups' Orange seats.
    -- -----------------------------------------------------------------------

    -- The one test of an Orange seats row, past orange_seats' own (state from
    -- orange_seats, the child's closure, and the stream the seat is in): the
    -- seat could go to the next payer.
    create function public.orange_seat_on_follow_ups(state text, closure public.lead_closure, stream_id uuid)
    returns boolean
    language sql
    stable
    set search_path = ''
    as $fn$
        with seat_stream as (
            select s.enrollment_year, s.class_name, s.takes
            from public.streams s
            where s.id = orange_seat_on_follow_ups.stream_id
        ),
        room as (
            select bool_or(e.takes in ('Boys', 'Mixed') and f.free > 0) as boys_free,
                   bool_or(e.takes in ('Girls', 'Mixed') and f.free > 0) as girls_free
            from seat_stream t
            join public.streams e on e.enrollment_year = t.enrollment_year and e.class_name = t.class_name
            cross join lateral (
                select public.stream_capacity(e.seats) - (select count(*) from public.seat_placements p where p.stream_id = e.id) as free
            ) f
        )
        select coalesce(
            orange_seat_on_follow_ups.state is distinct from 'protected'
            and orange_seat_on_follow_ups.state is not null
            and orange_seat_on_follow_ups.closure is null
            and case t.takes
                    when 'Boys' then not r.boys_free
                    when 'Girls' then not r.girls_free
                    else not (r.boys_free and r.girls_free)
                end,
            false)
        from (select 1) one
        left join seat_stream t on true
        left join room r on true;
    $fn$;
    revoke execute on function public.orange_seat_on_follow_ups(text, public.lead_closure, uuid) from public, anon, authenticated, service_role;

    -- -----------------------------------------------------------------------
    -- 1. One stream's seats.
    -- -----------------------------------------------------------------------

    drop function public.stream_seats(uuid);
    create function public.stream_seats(stream_id uuid)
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

        -- The Seat priority as lead_seat_priority reads it, from one call of
        -- lead_fee_crossings per child. A new student left in a seat for a
        -- moment after a payment is voided, with no priority, is not listed,
        -- as seat_holders leaves them out; a current student holds the seat
        -- with no priority (#581, ADR 0009).
        return query
        with crossed as (
            select l.id, l.admission_number, l.student_name, l.current_student, l.guardian_contact_id, l.closure,
                   public.counts_as_current(l.id) as as_current,
                   p.changed_at as placed_at,
                   fc.school_fee, fc.total_paid,
                   case when not fc.has_schedule or fc.payments = 0 then null
                        when fc.full_on is not null then 'Full'
                        when fc.first_on is not null then 'First instalment'
                        when fc.deposit_on is not null then 'Deposit'
                   end as priority,
                   least(fc.deposit_on, fc.first_on, fc.full_on) as booked_on,
                   (select min(e.recorded_at) from public.effective_school_fee_payments(l.id) e
                    where e.payment_type <> 'pre_form_one_fee') as first_recorded
            from public.seat_placements p
            join public.leads l on l.id = p.lead_id
            cross join lateral public.lead_fee_crossings(l.id) fc
            where p.stream_id = stream_seats.stream_id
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
               coalesce(x.total_paid, 0)::bigint,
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
            where g.stream_id = stream.id
        ) o on x.priority is null
        order by 1;
    end;
    $fn$;
    revoke execute on function public.stream_seats(uuid) from public, anon, authenticated, service_role;
    grant execute on function public.stream_seats(uuid) to authenticated;

    -- -----------------------------------------------------------------------
    -- 2. A year's streams.
    -- -----------------------------------------------------------------------

    -- year_streams, as 20270212100100 made it, with `over` per stream and
    -- `lost` per waiting child.
    create or replace function public.year_streams(schedule_year integer)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        out_classes jsonb := '[]'::jsonb;
        each_class public.lead_class;
        stream_list jsonb;
        waiting jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
            raise exception 'not_permitted';
        end if;

        for each_class in
            select distinct s.class_name from public.streams s where s.enrollment_year = schedule_year order by 1
        loop
            select coalesce(jsonb_agg(jsonb_build_object(
                       'id', s.id, 'label', s.label, 'takes', s.takes, 'seats', s.seats, 'position', s.position,
                       'brought_up_from', s.brought_up_from,
                       'placed', n.placed,
                       'over', greatest(n.placed - public.stream_capacity(s.seats), 0),
                       'boys', (select count(*) from public.seat_placements p join public.leads l on l.id = p.lead_id
                                where p.stream_id = s.id and l.gender = 'Boy'),
                       'girls', (select count(*) from public.seat_placements p join public.leads l on l.id = p.lead_id
                                 where p.stream_id = s.id and l.gender = 'Girl')
                   ) order by s.position), '[]'::jsonb)
            into stream_list
            from public.streams s
            cross join lateral (
                select count(*)::integer as placed from public.seat_placements p where p.stream_id = s.id
            ) n
            where s.enrollment_year = schedule_year and s.class_name = each_class;

            select coalesce(jsonb_agg(jsonb_build_object(
                       'lead_id', l.id, 'admission_number', l.admission_number,
                       'student_name', case when public.has_permission('leads.view') then l.student_name end,
                       'gender', l.gender, 'priority', sh.priority, 'reached_on', sh.reached_on, 'rank', h.place,
                       'current_student', l.current_student, 'old_label', l.moved_up_from_label,
                       'lost', exists (
                           select 1 from public.lost_seats ls
                           where ls.lead_id = l.id and ls.cleared_at is null
                             and ls.enrollment_year = schedule_year and ls.class_name = each_class
                       )
                   ) order by h.place), '[]'::jsonb)
            into waiting
            from public.class_seat_holders(schedule_year, each_class) h
            join public.leads l on l.id = h.lead_id
            join public.seat_holders(schedule_year) sh on sh.lead_id = h.lead_id
            left join public.seat_placements p on p.lead_id = h.lead_id
            where p.stream_id is null;

            out_classes := out_classes || jsonb_build_object(
                'class_name', each_class,
                'streams', stream_list,
                'free_for_boy', public.stream_fit(schedule_year, each_class, 'Boy', false, null) is not null,
                'free_for_girl', public.stream_fit(schedule_year, each_class, 'Girl', false, null) is not null,
                'free_for_any', public.stream_fit(schedule_year, each_class, null, true, null) is not null,
                'waiting', waiting
            );
        end loop;

        return jsonb_build_object(
            'mode', public.seat_mode(),
            'enrollment_year', schedule_year,
            'classes', out_classes,
            'requests', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'id', r.id, 'class_name', r.class_name, 'need', r.need,
                    'lead_id', r.lead_id,
                    'student_name', case when public.has_permission('leads.view') then l.student_name end,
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
    -- 3. Seats by class: Seats, Home's Seats chart and Reports.
    -- -----------------------------------------------------------------------

    -- year_seat_figures, as 20270212100100 made it, with `over` per stream
    -- and per class, and free seats counted from stream_capacity, never
    -- below 0.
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

        with holders as (
            select h.lead_id, h.class_name, h.priority, p.stream_id
            from public.seat_holders(schedule_year) h
            left join public.seat_placements p on p.lead_id = h.lead_id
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
                       'full', (select count(*) from holders x where x.stream_id = s.id and x.priority = 'Full'),
                       'first_instalment', (select count(*) from holders x where x.stream_id = s.id and x.priority = 'First instalment'),
                       'deposit', (select count(*) from holders x where x.stream_id = s.id and x.priority = 'Deposit'),
                       'occupied', (select count(*) from holders x where x.stream_id = s.id and x.priority is null),
                       'free', s.free,
                       'over', s.over
                   ) order by s.position) as streams,
                   sum(s.over)::integer as over
            from counted s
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
                   'full', (select count(*) from holders x where x.class_name = c.class_name and x.priority = 'Full'),
                   'first_instalment', (select count(*) from holders x where x.class_name = c.class_name and x.priority = 'First instalment'),
                   'deposit', (select count(*) from holders x where x.class_name = c.class_name and x.priority = 'Deposit'),
                   'occupied', (select count(*) from holders x where x.class_name = c.class_name and x.priority is null),
                   'over', coalesce(r.over, 0),
                   'waiting', case when r.streams is null then 0
                                   else (select count(*) from holders x where x.class_name = c.class_name and x.stream_id is null) end
               ) order by c.class_name), '[]'::jsonb)
        into out_classes
        from classes c
        left join stream_rows r on r.class_name = c.class_name;

        return jsonb_build_object('enrollment_year', schedule_year, 'classes', out_classes);
    end;
    $fn$;


    -- -----------------------------------------------------------------------
    -- 4. Follow-ups' list reads the same test.
    -- -----------------------------------------------------------------------

    -- seat_call_queue, as 20270221100100 made it, with its Orange seats test
    -- read from orange_seat_on_follow_ups.
    create or replace function public.seat_call_queue()
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        orange jsonb;
        lost jsonb;
        sees_money boolean := public.has_permission('payments.view');
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;

        with listed as (
            select o.*, l.admission_number, l.student_name, l.enrollment_year, l.class_name,
                   s.label as stream_label, s.takes as stream_takes,
                   g.full_name as parent_name, g.phone as parent_phone,
                   k.note, k.recorded_at as called_at, k.called_by, m.full_name as called_by_name,
                   fs.first_due
            from (select distinct x.enrollment_year from public.streams x) y
            cross join lateral public.orange_seats(y.enrollment_year, null) o
            join public.leads l on l.id = o.lead_id
            join public.streams s on s.id = o.stream_id
            join public.fee_schedules fs on fs.enrollment_year = s.enrollment_year
            left join public.guardian_contacts g on g.id = l.guardian_contact_id
            left join public.seat_calls k on k.id = o.call_id
            left join public.staff_members m on m.id = k.called_by
            where public.orange_seat_on_follow_ups(o.state, l.closure, o.stream_id)
        )
        select coalesce(jsonb_agg(jsonb_build_object(
                   'lead_id', x.lead_id, 'admission_number', x.admission_number, 'student_name', x.student_name,
                   'enrollment_year', x.enrollment_year, 'class_name', x.class_name,
                   'stream_id', x.stream_id, 'stream_label', x.stream_label, 'stream_takes', x.stream_takes,
                   'state', x.state, 'can_go_since', x.can_go_since, 'first_due', x.first_due,
                   'parent_name', x.parent_name, 'parent_phone', x.parent_phone,
                   'call', case when x.call_id is null then null else jsonb_build_object(
                       'id', x.call_id, 'outcome', x.outcome, 'promised_on', x.promised_on, 'note', x.note,
                       'called_at', x.called_at, 'called_by', x.called_by, 'called_by_name', x.called_by_name
                   ) end
               ) order by case x.state when 'not_called' then 0 when 'can_go' then 1 else 2 end,
                          x.can_go_since, x.promised_on, x.enrollment_year, x.class_name, x.admission_number), '[]'::jsonb)
        into orange
        from listed x;

        select coalesce(jsonb_agg(jsonb_build_object(
                   'lost_seat_id', x.id, 'lead_id', x.lead_id, 'admission_number', l.admission_number,
                   'student_name', l.student_name, 'current_student', l.current_student,
                   'enrollment_year', x.enrollment_year, 'class_name', x.class_name,
                   'stream_id', x.stream_id, 'stream_label', x.stream_label, 'stream_takes', x.stream_takes,
                   'lost_at', x.lost_at, 'rule', x.rule,
                   'paid', coalesce(f.total_paid > 0, false),
                   'total_paid', case when sees_money then coalesce(f.total_paid, 0) end,
                   'parent_name', g.full_name, 'parent_phone', g.phone,
                   'call', case when k.id is null then null else jsonb_build_object(
                       'id', k.id, 'outcome', k.outcome, 'promised_on', k.promised_on, 'note', k.note,
                       'called_at', k.recorded_at, 'called_by', k.called_by, 'called_by_name', m.full_name
                   ) end
               ) order by x.lost_at, l.admission_number), '[]'::jsonb)
        into lost
        from public.lost_seats x
        join public.leads l on l.id = x.lead_id
        left join lateral (select c.total_paid from public.lead_fee_crossings(x.lead_id) c) f on true
        left join public.guardian_contacts g on g.id = l.guardian_contact_id
        left join lateral (
            select c.* from public.seat_calls c
            where c.lost_seat_id = x.id
            order by c.recorded_at desc, c.id desc
            limit 1
        ) k on true
        left join public.staff_members m on m.id = k.called_by
        where x.cleared_at is null
          and l.status <> 'Declined'
          and l.closure is null;

        return jsonb_build_object(
            'orange', orange,
            'lost', lost,
            'waiting_calls',
                (select count(*) from jsonb_array_elements(orange) e where e -> 'call' = 'null'::jsonb)
                + (select count(*) from jsonb_array_elements(lost) e where e -> 'call' = 'null'::jsonb)
        );
    end;
    $fn$;
    revoke execute on function public.seat_call_queue() from public, anon, authenticated, service_role;
    grant execute on function public.seat_call_queue() to authenticated;

    perform set_config('audit.actor_kind', '', true);
end;
$migration$;
