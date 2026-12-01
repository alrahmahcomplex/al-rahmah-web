-- Who keeps a seat, part 2 (#590, slice C1b): the order in which a paying
-- child takes a seat. The issue's five steps, the C0 design note and the
-- lead's decisions on #590 are the spec; the decisions win where they
-- differ. ADR 0010 records the order.
--
-- 1. counts_as_current(lead): a Current student who has not lost their seat
--    in their class and year (a move to another starts clean). A
--    current student who lost their seat stops holding one for free: they
--    leave class_seat_holders and seat_holders unless a payment gives them a
--    Seat priority, and they lose the current-student first rank in the
--    seat sync and its forecasts (decision 9, owner: "like any late payer").
--    reconcile_class_seats, free_seats_after_waiting and lead_gender_outlook
--    read it; lead_gender_outlook also counts free seats as
--    stream_capacity(seats) - placed, as the sync does (left for C1b by C1a).
-- 2. reconcile_class_seats clears an open whole_fee lost seat (no_priority)
--    when it lets a waiting child go who no longer holds a seat (decision
--    12).
-- 3. seat_claim_plan(lead, priority_after, reached_after, holder_before,
--    placed_before): the one reading of what a school-fee payment does to
--    the child's seat. case: none, empty, orange, over, whole_fee, waits or
--    refused; the stream, the child who loses a seat, and the waiting
--    children seated over the seats first. Reads only.
--    seat_claim_outlook(lead, payment_type, amount, paid_on) asks it for a
--    payment not yet recorded (decision 9).
-- 4. claim_seat(child, payment, plan) does what the plan says, under the
--    seat lock. A child whose row is busy refuses the payment `seat_busy`.
-- 5. check_school_fee_payment refuses `needs_new_stream` where it refused
--    `no_class`; payment_needs_stream is retired. preview_school_fee_payment
--    returns the plan as `seat`. record_school_fee_payment is dropped and
--    made again with two defaulted parameters, expected_case and
--    expected_loser_lead_id, and refuses `seat_outcome_changed` when the
--    plan under the lock differs from the review (decision 7). Names of the
--    child who loses a seat go only to staff with leads.view (decision 6).
-- 6. lead_seat_outlook: `blocked` now means no school-fee payment can seat
--    the child, not even the whole fee; `no_empty_seat` keeps the old
--    meaning (no empty seat, for a child who holds none); `waiting` leaves
--    out a current student who lost their seat and has no priority.
--
-- Refusal codes added: needs_new_stream (replaces no_class), seat_busy,
-- seat_outcome_changed.
--
-- Rollback: a new migration dropping counts_as_current, seat_claim_plan,
-- seat_claim_outlook, seat_claim_json and claim_seat; making
-- record_school_fee_payment again with its five parameters; and putting back
-- payment_needs_stream, check_school_fee_payment, record_school_fee_payment,
-- lead_seat_outlook, class_seat_holders, seat_holders and
-- lead_gender_outlook as 20270212100100 made them, preview_school_fee_payment
-- as 20270116100100 made it, free_seats_after_waiting as 20270214100100 made
-- it and reconcile_class_seats as 20270217100100 made it.

do $migration$
begin
    perform public.set_audit_actor('system');

    -- -----------------------------------------------------------------------
    -- 1. A current student who lost their seat.
    -- -----------------------------------------------------------------------

    -- A Current student who has not lost their seat: holds a seat with no
    -- payment and ranks before every new student. A lost seat counts, open
    -- or cleared, for the class and year it was lost in: there the child
    -- holds a seat only with a Seat priority and ranks with the new students,
    -- placed again or not (owner: they come back only by paying, like any
    -- late payer). A move to another class or year starts clean.
    create function public.counts_as_current(lead_id uuid)
    returns boolean
    language sql
    stable
    set search_path = ''
    as $fn$
        select coalesce(l.current_student, false)
           and not exists (
               select 1 from public.lost_seats s
               where s.lead_id = l.id
                 and s.enrollment_year = l.enrollment_year
                 and s.class_name = l.class_name
                 and s.cleared_cause is distinct from 'moved'
           )
        from (select 1) one
        left join public.leads l on l.id = counts_as_current.lead_id;
    $fn$;
    revoke execute on function public.counts_as_current(uuid) from public, anon, authenticated, service_role;

    -- class_seat_holders, as 20270212100100 made it: a current student who
    -- lost their seat holds one only with a Seat priority, and ranks with the
    -- new students. Same columns.
    create or replace function public.class_seat_holders(schedule_year integer, class public.lead_class)
    returns table (lead_id uuid, gender public.student_gender, place bigint)
    language sql
    stable
    set search_path = ''
    as $fn$
        select l.id, l.gender,
               row_number() over (
                   order by c.as_current desc, seat.priority desc nulls last, seat.reached_on nulls last, l.admission_number
               )
        from public.leads l
        cross join lateral (select public.counts_as_current(l.id) as as_current) c
        cross join lateral public.lead_seat_priority(l.id) seat
        where l.enrollment_year = class_seat_holders.schedule_year
          and l.class_name = class_seat_holders.class
          and l.status <> 'Declined'
          and (c.as_current
               or (l.id in (select p.lead_id from public.school_fee_payments p) and seat.priority is not null));
    $fn$;

    -- seat_holders, as 20270212100100 made it: the same rule. Same columns.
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
               seat.priority, seat.reached_on
        from public.leads l
        cross join lateral public.lead_seat_priority(l.id) seat
        where l.enrollment_year = seat_holders.schedule_year
          and l.status <> 'Declined'
          and (public.counts_as_current(l.id)
               or (l.id in (select p.lead_id from public.school_fee_payments p) and seat.priority is not null));
    $$;

    -- free_seats_after_waiting, as 20270217100100 made it: current students
    -- first means those who have not lost their seat.
    create or replace function public.free_seats_after_waiting(
        schedule_year integer, class public.lead_class, leaving_out uuid, asker_current boolean
    )
    returns jsonb
    language plpgsql
    stable
    set search_path = ''
    as $fn$
    declare
        free_seats jsonb;
        holder record;
        target uuid;
    begin
        select jsonb_object_agg(s.id::text, public.stream_capacity(s.seats) - (
                   select count(*) from public.seat_placements p where p.stream_id = s.id
               ))
        into free_seats
        from public.streams s
        where s.enrollment_year = schedule_year and s.class_name = class;
        if free_seats is null then
            return null;
        end if;

        -- The sync's order (reconcile_class_seats, step 3): current students,
        -- then the children already waiting, then the rest. A request's retry
        -- is no turn.
        for holder in
            select h.lead_id, h.gender, hl.moved_up_from_label as label
            from public.class_seat_holders(schedule_year, class) h
            join public.leads hl on hl.id = h.lead_id
            cross join lateral (select public.counts_as_current(h.lead_id) as as_current) c
            left join public.seat_placements p on p.lead_id = h.lead_id
            where p.stream_id is null and h.lead_id is distinct from leaving_out
              and (not asker_current or c.as_current)
            order by c.as_current desc, coalesce(
                exists (
                    select 1 from public.seat_sync_queue q
                    where q.retry and not q.for_request
                      and q.lead_id = h.lead_id and q.retry_year = schedule_year and q.retry_class = class
                )
                or (p.waiting_year = schedule_year and p.waiting_class = class),
                false
            ) desc,
            h.place
        loop
            select s.id into target
            from public.streams s
            where s.enrollment_year = schedule_year and s.class_name = class
              and public.stream_takes_child(s.takes, holder.gender)
              and (free_seats ->> s.id::text)::integer > 0
            order by coalesce(lower(s.label) = lower(holder.label), false) desc, s.position
            limit 1;
            if target is not null then
                free_seats := jsonb_set(free_seats, array[target::text], to_jsonb((free_seats ->> target::text)::integer - 1));
            end if;
        end loop;
        return free_seats;
    end;
    $fn$;

    -- The three-argument form, as 20270214100100 made it: the child asking
    -- asks as a current student only while they have not lost their seat.
    create or replace function public.free_seats_after_waiting(schedule_year integer, class public.lead_class, leaving_out uuid)
    returns jsonb
    language sql
    stable
    set search_path = ''
    as $fn$
        select public.free_seats_after_waiting(
            free_seats_after_waiting.schedule_year,
            free_seats_after_waiting.class,
            free_seats_after_waiting.leaving_out,
            leaving_out is not null and public.counts_as_current(free_seats_after_waiting.leaving_out)
        );
    $fn$;

    -- reconcile_class_seats, as 20270217100100 made it: current students
    -- first means those who have not lost their seat, and a child who stops
    -- waiting because they no longer hold a seat leaves Lost seats when the
    -- whole fee took their seat (decision 12).
    create or replace function public.reconcile_class_seats(
        schedule_year integer,
        class public.lead_class,
        causes jsonb,
        default_cause text,
        retried text[]
    )
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        free_seats jsonb := '{}'::jsonb;
        holder record;
        placed record;
        stale record;
        target uuid;
        settled uuid[] := '{}';
        why text;
        this_xact xid8 := pg_current_xact_id();
        holders jsonb;
    begin
        if not exists (
            select 1 from public.streams s
            where s.enrollment_year = schedule_year and s.class_name = class
        ) then
            -- No streams here: no seats to give, and nobody waits here.
            for stale in
                select p.lead_id from public.seat_placements p
                where p.waiting_year = schedule_year and p.waiting_class = class
            loop
                if not public.set_seat_placement(stale.lead_id, null, null, null,
                        coalesce(causes ->> stale.lead_id::text, default_cause)) then
                    perform public.queue_seat_retry(stale.lead_id, schedule_year, class);
                end if;
            end loop;
            perform public.resolve_stream_requests(schedule_year, class);
            return;
        end if;

        select coalesce(jsonb_agg(jsonb_build_object(
                   'lead_id', h.lead_id, 'gender', h.gender, 'place', h.place, 'label', l.moved_up_from_label,
                   'is_current', public.counts_as_current(h.lead_id)
               )), '[]'::jsonb)
        into holders
        from public.class_seat_holders(schedule_year, class) h
        join public.leads l on l.id = h.lead_id;

        -- 1. Seats no longer held, or in a stream that no longer takes the child.
        for placed in
            select p.lead_id, s.takes, h.lead_id is not null as holds, h.gender
            from public.seat_placements p
            join public.streams s on s.id = p.stream_id
            left join jsonb_to_recordset(holders) as h (lead_id uuid, gender public.student_gender, place bigint) on h.lead_id = p.lead_id
            where s.enrollment_year = schedule_year and s.class_name = class
            order by p.lead_id
        loop
            if placed.holds and public.stream_takes_child(placed.takes, placed.gender) then
                settled := settled || placed.lead_id;
            elsif not public.set_seat_placement(placed.lead_id, null, null, null,
                    case when placed.holds then 'gender'
                         else coalesce(causes ->> placed.lead_id::text, default_cause) end) then
                -- Busy: the seat stays counted until the retry clears it.
                settled := settled || placed.lead_id;
                perform public.queue_seat_retry(placed.lead_id, schedule_year, class);
            end if;
        end loop;

        -- 2. Waiting here, but no longer holding a seat here. A child the
        -- whole fee took a seat from stops waiting for it too (decision 12);
        -- cleared only once their row is held, so nothing waits for it.
        for stale in
            select p.lead_id from public.seat_placements p
            where p.waiting_year = schedule_year and p.waiting_class = class
              and not exists (
                  select 1 from jsonb_to_recordset(holders) as h (lead_id uuid, gender public.student_gender, place bigint)
                  where h.lead_id = p.lead_id
              )
        loop
            if not public.set_seat_placement(stale.lead_id, null, null, null,
                    coalesce(causes ->> stale.lead_id::text, default_cause)) then
                perform public.queue_seat_retry(stale.lead_id, schedule_year, class);
            elsif exists (
                select 1 from public.lost_seats ls
                where ls.lead_id = stale.lead_id and ls.cleared_at is null and ls.rule = 'whole_fee'
            ) then
                perform public.clear_lost_seat(stale.lead_id, 'no_priority');
            end if;
        end loop;

        select coalesce(jsonb_object_agg(s.id::text, public.stream_capacity(s.seats) - (
                   select count(*) from public.seat_placements p where p.stream_id = s.id
               )), '{}'::jsonb)
        into free_seats
        from public.streams s
        where s.enrollment_year = schedule_year and s.class_name = class;

        -- 3. Children already waiting here first, then the rest; each group
        -- in rank order.
        for holder in
            select h.lead_id, h.gender, h.label
            from jsonb_to_recordset(holders) as h (
                lead_id uuid, gender public.student_gender, place bigint, label text, is_current boolean
            )
            left join public.seat_placements p on p.lead_id = h.lead_id
            where not (h.lead_id = any (settled))
            -- coalesce: a child with no row has no waiting, and a null
            -- would sort first under desc. A current student comes before
            -- every new student, one already waiting included (#581): a desk
            -- that opens as a current student loses theirs is theirs. One who
            -- lost their seat to a payment ranks as a new student (#590).
            order by h.is_current desc, coalesce(
                (h.lead_id::text || '|' || schedule_year || '|' || class) = any (coalesce(retried, '{}'))
                or exists (
                    select 1 from public.seat_sync_queue q
                    where q.retry and not q.for_request
                      and q.lead_id = h.lead_id and q.retry_year = schedule_year and q.retry_class = class
                )
                or (p.waiting_year = schedule_year and p.waiting_class = class and p.waiting_xid <> this_xact),
                false
            ) desc,
            h.place
        loop
            why := coalesce(causes ->> holder.lead_id::text, default_cause);
            select s.id into target
            from public.streams s
            where s.enrollment_year = schedule_year and s.class_name = class
              and public.stream_takes_child(s.takes, holder.gender)
              and (free_seats ->> s.id::text)::integer > 0
            order by coalesce(lower(s.label) = lower(holder.label), false) desc, s.position
            limit 1;

            if target is not null then
                -- The seat is counted as taken whether or not the row was
                -- free, so a busy child is never passed.
                free_seats := jsonb_set(free_seats, array[target::text], to_jsonb((free_seats ->> target::text)::integer - 1));
            end if;
            if not public.set_seat_placement(
                holder.lead_id, target,
                case when target is null then schedule_year end,
                case when target is null then class end,
                why
            ) then
                perform public.queue_seat_retry(holder.lead_id, schedule_year, class);
            end if;
        end loop;

        -- Requests its seats now answer (slice 4b).
        perform public.resolve_stream_requests(schedule_year, class);
    end;
    $fn$;

    -- lead_gender_outlook, as 20270212100100 made it: free seats are
    -- stream_capacity(seats) - placed, and current students first means
    -- those who have not lost their seat.
    create or replace function public.lead_gender_outlook(lead_id uuid, gender public.student_gender)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        child public.leads;
        placed public.streams;
        fit public.streams;
        moves boolean := false;
        free_seats jsonb;
        holder record;
        target uuid;
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('leads.view')
           or not public.has_permission('leads.edit') then
            raise exception 'forbidden';
        end if;
        select * into child from public.leads l where l.id = lead_gender_outlook.lead_id;
        if not found then
            raise exception 'not_found';
        end if;

        if public.seat_mode() = 'named' then
            select s.* into placed from public.seat_placements p join public.streams s on s.id = p.stream_id
            where p.lead_id = child.id;
        end if;
        if placed.id is not null and not public.stream_takes_child(placed.takes, lead_gender_outlook.gender) then
            moves := true;
            -- Free seats with the child's own seat given back.
            select jsonb_object_agg(s.id::text, public.stream_capacity(s.seats) - (
                       select count(*) from public.seat_placements p where p.stream_id = s.id
                   ) + case when s.id = placed.id then 1 else 0 end)
            into free_seats
            from public.streams s
            where s.enrollment_year = child.enrollment_year and s.class_name = child.class_name;

            -- reconcile_class_seats' step 3: children already waiting here
            -- first, then the rest, each in rank order; the child, unplaced by
            -- the correction, is one of the rest.
            for holder in
                select h.lead_id, hl.moved_up_from_label as label,
                       case when h.lead_id = child.id then lead_gender_outlook.gender else h.gender end as gender
                from public.class_seat_holders(child.enrollment_year, child.class_name) h
                join public.leads hl on hl.id = h.lead_id
                left join public.seat_placements p on p.lead_id = h.lead_id
                where p.stream_id is null or h.lead_id = child.id
                order by public.counts_as_current(h.lead_id) desc, coalesce(
                    h.lead_id <> child.id and (
                        exists (
                            select 1 from public.seat_sync_queue q
                            where q.retry and not q.for_request
                              and q.lead_id = h.lead_id and q.retry_year = child.enrollment_year and q.retry_class = child.class_name
                        )
                        or (p.waiting_year = child.enrollment_year and p.waiting_class = child.class_name)
                    ),
                    false
                ) desc,
                h.place
            loop
                select s.id into target
                from public.streams s
                where s.enrollment_year = child.enrollment_year and s.class_name = child.class_name
                  and public.stream_takes_child(s.takes, holder.gender)
                  and (free_seats ->> s.id::text)::integer > 0
                order by coalesce(lower(s.label) = lower(holder.label), false) desc, s.position
                limit 1;
                if holder.lead_id = child.id then
                    select s.* into fit from public.streams s where s.id = target;
                    exit;
                end if;
                if target is not null then
                    free_seats := jsonb_set(free_seats, array[target::text], to_jsonb((free_seats ->> target::text)::integer - 1));
                end if;
            end loop;
        end if;

        return jsonb_build_object(
            'placed', case when placed.id is null then null else jsonb_build_object(
                'id', placed.id, 'class_name', placed.class_name, 'label', placed.label, 'takes', placed.takes
            ) end,
            'moves', moves,
            'would_take', case when fit.id is null then null else jsonb_build_object(
                'id', fit.id, 'class_name', fit.class_name, 'label', fit.label, 'takes', fit.takes
            ) end
        );
    end;
    $fn$;

    -- -----------------------------------------------------------------------
    -- 2. The plan: what a school-fee payment does to the child's seat.
    -- -----------------------------------------------------------------------

    -- seat_claim_plan(lead, priority_after, reached_after, holder_before,
    -- placed_before): `priority_after` and `reached_after` are the child's
    -- Seat priority once the payment counts; `holder_before` says the child
    -- held a seat before it (a priority, or a current student who has not
    -- lost theirs) and `placed_before` that they sat in a stream. Read under
    -- the seat lock, after the sync, by record_school_fee_payment; read
    -- before it by seat_claim_outlook for the review. Returns
    --   case none: the payment changes no seat (no streams, the child sat
    --     already, a Pre-Form One fee, or a payment that books nothing while
    --     a seat is empty for the child);
    --   case empty (step 1): an empty seat, `stream_id`;
    --   case orange (step 2): the orange seat that could go earliest, then by
    --     stream order, in a stream that takes the child; `loser_lead_id`;
    --   case over (step 3): over the seats of the stream with the fewest
    --     children that takes the child, below 50 (ties by stream order),
    --     `over_by`; children with a Seat priority who wait in the class and
    --     fit that stream are seated there first, ahead of a newcomer and of
    --     a waiting child they rank before (`seat_first`, decision 4);
    --   case whole_fee (step 4): a payment that makes the child Full when
    --     every stream that takes them has 50: the seat of the child who paid
    --     the smallest share of their School fee, then who paid last, then
    --     the higher Admission Number. Never a padlock (Full or Fee waived),
    --     an orange seat, or from the Academic-year start an Enrolled child;
    --   case waits: nothing fits and the child held a seat before, so the
    --     payment is kept and they go on waiting;
    --   case refused (step 5): nothing fits a child who held no seat. A
    --     payment that gives no priority never takes an orange seat or goes
    --     over the seats.
    -- Reads only. Granted to no API role.
    create function public.seat_claim_plan(
        lead_id uuid,
        priority_after public.seat_priority,
        reached_after date,
        holder_before boolean,
        placed_before boolean
    )
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        child public.leads;
        placed_now uuid;
        fit uuid;
        child_current boolean;
        counts jsonb;
        target public.streams;
        ahead jsonb;
        seated jsonb := '[]'::jsonb;
        taken uuid[] := '{}';
        waiter record;
        pick record;
        start_on date;
    begin
        select * into child from public.leads l where l.id = seat_claim_plan.lead_id;
        if not found
           or public.seat_mode() <> 'named'
           or child.status = 'Declined'
           or not exists (
               select 1 from public.streams s
               where s.enrollment_year = child.enrollment_year and s.class_name = child.class_name
           ) then
            return jsonb_build_object('case', 'none');
        end if;

        select p.stream_id into placed_now from public.seat_placements p where p.lead_id = child.id and p.stream_id is not null;
        if placed_now is not null then
            return case when seat_claim_plan.placed_before
                        then jsonb_build_object('case', 'none')
                        else jsonb_build_object('case', 'empty', 'stream_id', placed_now) end;
        end if;

        child_current := public.counts_as_current(child.id);
        fit := public.stream_fit(child.enrollment_year, child.class_name, child.gender, false, child.id);

        -- A payment that gives no priority books nothing.
        if seat_claim_plan.priority_after is null then
            if child_current or seat_claim_plan.holder_before then
                return jsonb_build_object('case', 'waits');
            end if;
            return jsonb_build_object('case', case when fit is null then 'refused' else 'none' end);
        end if;

        -- 1. An empty seat.
        if fit is not null then
            return jsonb_build_object('case', 'empty', 'stream_id', fit);
        end if;

        -- 2. An orange seat that can go (orange_seats keeps it until the day
        -- after the first instalment's due date, and while a promised date is
        -- still to come). The one that could go earliest, then stream order.
        select o.lead_id, o.stream_id into pick
        from public.orange_seats(child.enrollment_year, null) o
        join public.streams s on s.id = o.stream_id
        join public.leads ol on ol.id = o.lead_id
        where s.class_name = child.class_name
          and o.state = 'can_go'
          and o.lead_id <> child.id
          and public.stream_takes_child(s.takes, child.gender)
        order by o.can_go_since, s.position, ol.admission_number
        limit 1;
        if found then
            return jsonb_build_object('case', 'orange', 'stream_id', pick.stream_id, 'loser_lead_id', pick.lead_id);
        end if;

        -- 3. Over the seats, up to 50. The waiting children with a Seat
        -- priority who come before the child, in rank order: every one for a
        -- newcomer, those ranked ahead for a child already waiting.
        select coalesce(jsonb_object_agg(s.id::text, (
                   select count(*) from public.seat_placements p where p.stream_id = s.id
               )), '{}'::jsonb)
        into counts
        from public.streams s
        where s.enrollment_year = child.enrollment_year and s.class_name = child.class_name;

        select coalesce(jsonb_agg(jsonb_build_object('lead_id', w.lead_id, 'gender', w.gender) order by w.place), '[]'::jsonb)
        into ahead
        from (
            select h.lead_id, h.gender, h.place, public.counts_as_current(h.lead_id) as as_current,
                   hs.priority, hs.reached_on, hl.admission_number
            from public.class_seat_holders(child.enrollment_year, child.class_name) h
            join public.leads hl on hl.id = h.lead_id
            cross join lateral public.lead_seat_priority(h.lead_id) hs
            where h.lead_id <> child.id
              and hs.priority is not null
              and not exists (select 1 from public.seat_placements p where p.lead_id = h.lead_id and p.stream_id is not null)
        ) w
        where not seat_claim_plan.holder_before
           or (w.as_current and not child_current)
           or (w.as_current = child_current and (
                  w.priority > seat_claim_plan.priority_after
                  or (w.priority = seat_claim_plan.priority_after and (
                         w.reached_on < seat_claim_plan.reached_after
                         or (w.reached_on = seat_claim_plan.reached_after and w.admission_number < child.admission_number)
                     ))
              ));

        loop
            select s.* into target
            from public.streams s
            where s.enrollment_year = child.enrollment_year and s.class_name = child.class_name
              and public.stream_takes_child(s.takes, child.gender)
              and (counts ->> s.id::text)::integer < 50
            order by (counts ->> s.id::text)::integer, s.position
            limit 1;
            exit when not found;

            -- The first waiting child, in rank order, who fits this stream
            -- takes this place; then the fewest is picked again. A child with
            -- no Boy or girl answer fits Mixed streams only.
            select (e.a ->> 'lead_id')::uuid as lead_id into waiter
            from jsonb_array_elements(ahead) with ordinality as e (a, n)
            where not ((e.a ->> 'lead_id')::uuid = any (taken))
              and public.stream_takes_child(target.takes, (e.a ->> 'gender')::public.student_gender) is true
            order by e.n
            limit 1;
            if not found then
                return jsonb_build_object(
                    'case', 'over',
                    'stream_id', target.id,
                    'over_by', greatest((counts ->> target.id::text)::integer + 1 - target.seats, 0),
                    'seat_first', seated
                );
            end if;
            seated := seated || jsonb_build_object('lead_id', waiter.lead_id, 'stream_id', target.id);
            taken := taken || waiter.lead_id;
            counts := jsonb_set(counts, array[target.id::text], to_jsonb((counts ->> target.id::text)::integer + 1));
        end loop;

        -- 4. The whole fee, when every stream that takes the child has 50,
        -- the waiting children seated first counted: they keep those places.
        if seat_claim_plan.priority_after = 'Full' then
            select f.academic_year_start into start_on from public.fee_schedules f where f.enrollment_year = child.enrollment_year;

            select p.lead_id, p.stream_id into pick
            from public.seat_placements p
            join public.streams s on s.id = p.stream_id
            join public.leads l on l.id = p.lead_id
            cross join lateral public.lead_fee_crossings(l.id) fee
            cross join lateral (
                select max(e.paid_on) as last_on, max(e.recorded_at) as last_at
                from public.effective_school_fee_payments(l.id) e
                where e.payment_type <> 'pre_form_one_fee'
            ) paid
            where s.enrollment_year = child.enrollment_year and s.class_name = child.class_name
              and public.stream_takes_child(s.takes, child.gender)
              -- A Seat priority (no orange seat) without a padlock (Full,
              -- Fee waived included).
              and fee.has_schedule and fee.payments > 0
              and fee.full_on is null
              and (fee.first_on is not null or fee.deposit_on is not null)
              -- From the Academic-year start an Enrolled child stays, one who
              -- reached the First instalment included before the day's sweep
              -- marks them Enrolled.
              and not ((l.status = 'Enrolled' or fee.first_on is not null)
                       and start_on is not null and start_on <= public.tanzania_today())
            order by fee.total_paid::numeric / nullif(fee.school_fee, 0) nulls last,
                     paid.last_on desc nulls last, paid.last_at desc nulls last, l.admission_number desc
            limit 1;
            if found then
                return jsonb_build_object(
                    'case', 'whole_fee', 'stream_id', pick.stream_id, 'loser_lead_id', pick.lead_id, 'seat_first', seated
                );
            end if;
        end if;

        -- 5. Nothing fits.
        return jsonb_build_object('case', case when seat_claim_plan.holder_before then 'waits' else 'refused' end);
    end;
    $fn$;
    revoke execute on function public.seat_claim_plan(uuid, public.seat_priority, date, boolean, boolean)
        from public, anon, authenticated, service_role;

    -- What the plan is for a payment not yet recorded (decision 9). Never
    -- for the Pre-Form One fee.
    create function public.seat_claim_outlook(lead_id uuid, payment_type text, amount numeric, paid_on date)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        now_seat record;
        after_seat record;
        placed boolean;
        holder boolean;
    begin
        if seat_claim_outlook.payment_type = 'pre_form_one_fee' then
            return jsonb_build_object('case', 'none');
        end if;
        select * into now_seat from public.lead_seat_priority(seat_claim_outlook.lead_id);
        select * into after_seat
        from public.lead_seat_priority(seat_claim_outlook.lead_id, seat_claim_outlook.amount::integer, seat_claim_outlook.paid_on);
        placed := exists (
            select 1 from public.seat_placements p where p.lead_id = seat_claim_outlook.lead_id and p.stream_id is not null
        );
        holder := not placed and (now_seat.priority is not null or public.counts_as_current(seat_claim_outlook.lead_id));
        return public.seat_claim_plan(seat_claim_outlook.lead_id, after_seat.priority, after_seat.reached_on, holder, placed)
               || jsonb_build_object('held_seat', holder);
    end;
    $fn$;
    revoke execute on function public.seat_claim_outlook(uuid, text, numeric, date) from public, anon, authenticated, service_role;

    -- The plan as staff see it: the case, the stream with how far over its
    -- seats the child sits, how many waiting children are seated first, and
    -- the child who loses a seat: Admission Number for everyone, the name
    -- only with leads.view (decision 6).
    create function public.seat_claim_json(plan jsonb)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        stream public.streams;
        loser public.leads;
    begin
        select * into stream from public.streams s where s.id = (plan ->> 'stream_id')::uuid;
        select * into loser from public.leads l where l.id = (plan ->> 'loser_lead_id')::uuid;
        return jsonb_build_object(
            'case', plan ->> 'case',
            'stream', case when stream.id is null then null else jsonb_build_object(
                'id', stream.id, 'class_name', stream.class_name, 'label', stream.label, 'takes', stream.takes,
                'seats', stream.seats
            ) end,
            'over_by', coalesce((plan ->> 'over_by')::integer, 0),
            -- The child held a seat before the payment, waiting for one: a
            -- payment that moves no seat is kept and they go on waiting.
            'held_seat', coalesce((plan ->> 'held_seat')::boolean, false),
            'seated_first', coalesce(jsonb_array_length(plan -> 'seat_first'), 0),
            'loser', case when loser.id is null then null else jsonb_build_object(
                'lead_id', loser.id,
                'admission_number', loser.admission_number,
                'student_name', case when public.has_permission('leads.view') then loser.student_name end
            ) end
        );
    end;
    $fn$;
    revoke execute on function public.seat_claim_json(jsonb) from public, anon, authenticated, service_role;

    -- claim_seat(child, payment, plan): does what the plan says, under the
    -- seat lock the caller holds. A child whose row another transaction holds
    -- (often their own family paying now) refuses the payment `seat_busy`, to
    -- try again: waiting would deadlock, and taking the next child could cost
    -- a seat to a family paying to keep it. Every seat it writes says
    -- `payment`. Granted to no API role.
    create function public.claim_seat(child_id uuid, payment_id uuid, plan jsonb)
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        kind text := plan ->> 'case';
        stream public.streams;
        loser uuid := (plan ->> 'loser_lead_id')::uuid;
        first jsonb;
    begin
        if kind not in ('orange', 'over', 'whole_fee') then
            return;
        end if;
        select * into stream from public.streams s where s.id = (plan ->> 'stream_id')::uuid;

        -- The waiting children seated over the seats first.
        for first in select e.value from jsonb_array_elements(coalesce(plan -> 'seat_first', '[]'::jsonb)) e loop
            if not public.set_seat_placement((first ->> 'lead_id')::uuid, (first ->> 'stream_id')::uuid, null, null, 'payment') then
                raise exception 'seat_busy';
            end if;
        end loop;

        if loser is not null then
            -- An orange seat's child holds no seat now; the whole fee's waits
            -- for one in the class.
            if not public.set_seat_placement(
                loser, null,
                case when kind = 'whole_fee' then stream.enrollment_year end,
                case when kind = 'whole_fee' then stream.class_name end,
                'payment'
            ) then
                raise exception 'seat_busy';
            end if;
            insert into public.lost_seats (
                lead_id, enrollment_year, class_name, stream_id, stream_label, stream_takes,
                taken_by_lead_id, taken_by_payment_id, rule
            ) values (
                loser, stream.enrollment_year, stream.class_name, stream.id, stream.label, stream.takes,
                claim_seat.child_id, claim_seat.payment_id, case when kind = 'whole_fee' then 'whole_fee' else 'orange' end
            );
        end if;

        if not public.set_seat_placement(claim_seat.child_id, stream.id, null, null, 'payment') then
            raise exception 'seat_busy';
        end if;

        -- Stream requests for the children now seated are answered, as the
        -- sync does.
        perform public.resolve_stream_requests(stream.enrollment_year, stream.class_name);
    end;
    $fn$;
    revoke execute on function public.claim_seat(uuid, uuid, jsonb) from public, anon, authenticated, service_role;

    -- -----------------------------------------------------------------------
    -- 3. Payments.
    -- -----------------------------------------------------------------------

    -- check_school_fee_payment, as 20270212100100 made it: a school-fee
    -- payment no step can give a seat to is refused `needs_new_stream`.
    create or replace function public.check_school_fee_payment(
        lead_id uuid,
        payment_type text,
        amount numeric,
        paid_on date
    )
    returns void
    language plpgsql
    stable
    set search_path = ''
    as $fn$
    declare
        current_result public.interview_result;
        current_from_import boolean;
        lead_year integer;
        from_workbook boolean;
        is_current boolean;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.record') then
            raise exception 'not_permitted';
        end if;

        select l.enrollment_year, l.imported_as_enrolled, l.current_student into lead_year, from_workbook, is_current
        from public.leads l where l.id = check_school_fee_payment.lead_id;
        if not found then
            raise exception 'not_found';
        end if;
        perform public.assert_lead_open(check_school_fee_payment.lead_id);

        select i.result, i.import_batch_id is not null into current_result, current_from_import
        from public.interviews i
        where i.lead = check_school_fee_payment.lead_id
        order by i.registered_at desc, i.serial_number desc
        limit 1;
        -- The workbook pass holds only while the current interview is still the
        -- one the import registered, with no result. A retake after a reopening,
        -- or a result recorded on the imported interview, puts the lead back
        -- under the usual rule.
        if (current_result is null or current_result not in ('Passed', 'Conditional'))
           and not is_current
           and not public.reopened_to_enrol(check_school_fee_payment.lead_id)
           and not (from_workbook and coalesce(current_from_import, false) and current_result is null) then
            raise exception 'not_passed';
        end if;

        if not exists (select 1 from public.fee_schedules s where s.enrollment_year = lead_year) then
            raise exception 'no_schedule';
        end if;

        if payment_type is null or payment_type not in (
            'full_payment', 'initial_deposit', 'first_instalment', 'second_instalment', 'third_instalment', 'fee_waived',
            'pre_form_one_fee'
        ) then
            raise exception 'invalid_type';
        end if;

        if payment_type = 'pre_form_one_fee'
           and not (select p.applies from public.lead_pre_form_one(check_school_fee_payment.lead_id) p) then
            raise exception 'not_pre_form_one';
        end if;

        if payment_type = 'fee_waived' then
            if not exists (
                select 1 from public.discount_requests r
                where r.lead_id = check_school_fee_payment.lead_id and r.kind = 'qualified_orphan' and r.state = 'granted'
            ) then
                raise exception 'not_waivable';
            end if;
            if amount is not null then
                raise exception 'amount_not_allowed';
            end if;
            if exists (
                select 1 from public.effective_school_fee_payments(check_school_fee_payment.lead_id) e
                where e.payment_type = 'fee_waived'
            ) then
                raise exception 'already_waived';
            end if;
        else
            if amount is null or amount <= 0 then
                raise exception 'amount_not_positive';
            end if;
            if amount <> trunc(amount) then
                raise exception 'amount_not_whole';
            end if;
            if amount > 2147483647 then
                raise exception 'amount_too_large';
            end if;
        end if;

        if paid_on is null then
            raise exception 'date_missing';
        end if;
        if paid_on > public.tanzania_today() then
            raise exception 'date_in_future';
        end if;

        -- Who keeps a seat (#590): a school-fee payment by a child no step of
        -- the seat order can seat, who held no seat before, is refused. Never
        -- the Pre-Form One fee.
        if payment_type <> 'pre_form_one_fee'
           and public.seat_claim_outlook(check_school_fee_payment.lead_id, payment_type, amount, paid_on) ->> 'case' = 'refused' then
            raise exception 'needs_new_stream';
        end if;
    end;
    $fn$;

    drop function public.payment_needs_stream(uuid);

    -- preview_school_fee_payment, as 20270116100100 made it, with what the
    -- payment does to the seat (`seat`, seat_claim_json).
    create or replace function public.preview_school_fee_payment(
        lead_id uuid,
        payment_type text,
        amount numeric,
        paid_on date
    )
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        now_seat record;
        after_seat record;
        programme record;
        for_programme boolean := preview_school_fee_payment.payment_type = 'pre_form_one_fee';
        programme_paid_after bigint;
    begin
        perform public.check_school_fee_payment(lead_id, payment_type, amount, paid_on);

        select * into now_seat from public.lead_seat_priority(preview_school_fee_payment.lead_id);
        if for_programme then
            after_seat := now_seat;
        else
            select * into after_seat
            from public.lead_seat_priority(preview_school_fee_payment.lead_id, amount::integer, paid_on);
        end if;
        select * into programme from public.lead_pre_form_one(preview_school_fee_payment.lead_id);
        programme_paid_after := programme.paid + case when for_programme then amount::bigint else 0 end;

        return jsonb_build_object(
            'school_fee', after_seat.school_fee,
            'total_paid', now_seat.total_paid,
            'total_paid_after', after_seat.total_paid,
            'balance_after', after_seat.school_fee - after_seat.total_paid,
            'priority', now_seat.priority,
            'priority_after', after_seat.priority,
            'priority_reached_on_after', after_seat.reached_on,
            'pre_form_one_fee', programme.fee,
            'pre_form_one_paid', programme.paid,
            'pre_form_one_paid_after', programme_paid_after,
            'pre_form_one_balance_after', programme.fee - programme_paid_after,
            'seat', public.seat_claim_json(public.seat_claim_outlook(
                preview_school_fee_payment.lead_id, payment_type, amount, paid_on
            ))
        );
    end;
    $fn$;

    -- record_school_fee_payment, as 20270212100100 made it, with the seat
    -- order: after the payment and the sync, under the seat lock, the plan
    -- decides; `refused` rolls the whole payment back (`needs_new_stream`).
    -- The review's case comes back as `expected_case` and
    -- `expected_loser_lead_id`; a plan that differs is refused
    -- `seat_outcome_changed`. A caller that sends no case accepts no seat
    -- move: a child who held a seat (waiting) goes on waiting, and a payment
    -- that would seat anyone over the seats or cost anyone a seat is
    -- refused `seat_outcome_changed`.
    drop function public.record_school_fee_payment(uuid, text, numeric, date, uuid);
    create function public.record_school_fee_payment(
        lead_id uuid,
        payment_type text,
        amount numeric,
        paid_on date,
        request_id uuid,
        expected_case text default null,
        expected_loser_lead_id uuid default null
    )
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        staff_id uuid;
        new_id uuid;
        seat record;
        earlier public.school_fee_payments;
        had_priority boolean;
        placed_before boolean;
        holder_before boolean;
        plan jsonb;
        seat_json jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.record') then
            raise exception 'not_permitted';
        end if;
        if record_school_fee_payment.request_id is null then
            raise exception 'request_missing';
        end if;
        perform public.lock_lead_family(record_school_fee_payment.lead_id);
        perform 1 from public.leads l where l.id = record_school_fee_payment.lead_id for update;

        -- A retry of a payment already recorded: hand back that payment instead
        -- of recording it again. The lead's row lock above makes two retries
        -- take turns, so the second sees the first. The same id with a different
        -- payment is a caller's mistake, refused rather than guessed at.
        select * into earlier from public.school_fee_payments p
        where p.request_id = record_school_fee_payment.request_id;
        if found then
            if earlier.lead_id <> record_school_fee_payment.lead_id
                or earlier.payment_type::text <> record_school_fee_payment.payment_type
                or earlier.amount is distinct from record_school_fee_payment.amount
                or earlier.paid_on <> record_school_fee_payment.paid_on
            then
                raise exception 'request_reused';
            end if;
            select * into seat from public.lead_seat_priority(record_school_fee_payment.lead_id);
            return jsonb_build_object(
                'payment_id', earlier.id,
                'total_paid', seat.total_paid,
                'priority', seat.priority
            );
        end if;

        perform public.check_school_fee_payment(lead_id, payment_type, amount, paid_on);
        -- The child's seat before the payment. Their row is held, so no seat
        -- write can change these until the commit.
        had_priority := (select s.priority from public.lead_seat_priority(record_school_fee_payment.lead_id) s) is not null;
        placed_before := exists (
            select 1 from public.seat_placements p where p.lead_id = record_school_fee_payment.lead_id and p.stream_id is not null
        );
        holder_before := not placed_before and (had_priority or public.counts_as_current(record_school_fee_payment.lead_id));

        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        insert into public.school_fee_payments (lead_id, payment_type, amount, paid_on, recorded_by, request_id)
        values (
            record_school_fee_payment.lead_id,
            record_school_fee_payment.payment_type::public.school_fee_payment_type,
            record_school_fee_payment.amount::integer,
            record_school_fee_payment.paid_on,
            staff_id,
            record_school_fee_payment.request_id
        )
        returning id into new_id;

        perform public.recompute_lead_fee(record_school_fee_payment.lead_id, 'payment');

        -- Who keeps a seat (#590): after the sync, under the seat lock, so two
        -- payments never take the same place or seat. Lock order: Family,
        -- the child's row, the flush, the staff member, the seat lock.
        if record_school_fee_payment.payment_type <> 'pre_form_one_fee' and public.seat_mode() = 'named' then
            perform public.flush_seat_queue();
            perform 1 from public.staff_members s where s.id = staff_id for key share;
            perform public.seat_lock();

            select * into seat from public.lead_seat_priority(record_school_fee_payment.lead_id);
            plan := public.seat_claim_plan(
                record_school_fee_payment.lead_id, seat.priority, seat.reached_on, holder_before, placed_before
            );
            if plan ->> 'case' = 'refused' then
                raise exception 'needs_new_stream';
            end if;
            if record_school_fee_payment.expected_case is not null then
                if plan ->> 'case' is distinct from record_school_fee_payment.expected_case
                   or (plan ->> 'loser_lead_id')::uuid is distinct from record_school_fee_payment.expected_loser_lead_id then
                    raise exception 'seat_outcome_changed';
                end if;
            elsif plan ->> 'case' in ('orange', 'over', 'whole_fee') then
                -- No case sent means the review showed no seat move: a child
                -- who held a seat goes on waiting, as before Build 2; any
                -- other is refused.
                if not holder_before then
                    raise exception 'seat_outcome_changed';
                end if;
                plan := jsonb_build_object('case', 'waits');
            end if;
            plan := plan || jsonb_build_object('held_seat', holder_before);
            perform public.claim_seat(record_school_fee_payment.lead_id, new_id, plan);
            seat_json := public.seat_claim_json(plan);
        end if;

        select * into seat from public.lead_seat_priority(record_school_fee_payment.lead_id);

        return jsonb_build_object(
            'payment_id', new_id,
            'total_paid', seat.total_paid,
            'priority', seat.priority,
            'seat', seat_json
        );
    end;
    $fn$;
    revoke execute on function public.record_school_fee_payment(uuid, text, numeric, date, uuid, text, uuid)
        from public, anon, authenticated, service_role;
    grant execute on function public.record_school_fee_payment(uuid, text, numeric, date, uuid, text, uuid) to authenticated;

    -- -----------------------------------------------------------------------
    -- 4. The child's seat, for Record payment.
    -- -----------------------------------------------------------------------

    -- lead_seat_outlook, as 20270212100100 made it. `blocked`: no school-fee
    -- payment can seat the child, not even the whole fee (step 5), now that
    -- one may take an orange seat, go over the seats or, at 50, take a seat. `no_empty_seat`: what
    -- `blocked` meant before, no empty seat for a child who holds none.
    -- `waiting` leaves out a current student who lost their seat and has no
    -- priority: they hold none.
    create or replace function public.lead_seat_outlook(lead_id uuid)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        child public.leads;
        fee record;
        seat record;
        schedule public.fee_schedules;
        placed public.streams;
        fit public.streams;
        first_amount bigint;
        books bigint;
        books_kind text;
        has_streams boolean;
        request jsonb;
        holds boolean;
        waiting boolean;
        refused boolean := false;
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('leads.view')
           or not public.has_permission('payments.view') then
            raise exception 'forbidden';
        end if;
        select * into child from public.leads l where l.id = lead_seat_outlook.lead_id;
        if not found then
            raise exception 'not_found';
        end if;

        select * into fee from public.lead_fee_amounts(child.id);
        select * into seat from public.lead_seat_priority(child.id);
        select * into schedule from public.fee_schedules s where s.enrollment_year = child.enrollment_year;
        if fee.has_schedule then
            first_amount := ceil(fee.school_fee::numeric * schedule.first_share / 100);
            books := least(schedule.minimum_deposit::bigint, first_amount, fee.school_fee::bigint);
            books_kind := case
                when fee.school_fee = 0 then 'waived'
                when books = schedule.minimum_deposit then 'deposit'
                when books = fee.school_fee then 'full'
                else 'first_share'
            end;
        end if;

        select exists (
            select 1 from public.streams s where s.enrollment_year = child.enrollment_year and s.class_name = child.class_name
        ) into has_streams;
        select s.* into placed from public.seat_placements p join public.streams s on s.id = p.stream_id
        where p.lead_id = child.id;
        holds := seat.priority is not null or public.counts_as_current(child.id);
        waiting := has_streams and placed.id is null and holds and child.status <> 'Declined';
        if has_streams and placed.id is null then
            select s.* into fit from public.streams s
            where s.id = public.stream_fit(child.enrollment_year, child.class_name, child.gender, false, child.id);
            -- Not even the whole fee can seat the child (step 5).
            if public.seat_mode() = 'named' and not holds and child.status <> 'Declined' then
                refused := public.seat_claim_plan(child.id, 'Full', public.tanzania_today(), false, false) ->> 'case' = 'refused';
            end if;
        end if;

        select jsonb_build_object(
                   'id', r.id, 'need', r.need, 'requested_by_name', s.full_name, 'requested_at', r.requested_at,
                   'resolved_at', r.resolved_at
               )
        into request
        from public.stream_requests r
        join public.staff_members s on s.id = r.requested_by
        where r.lead_id = child.id
        order by r.resolved_at nulls first, r.requested_at desc
        limit 1;

        return jsonb_build_object(
            'mode', public.seat_mode(),
            'has_streams', has_streams,
            'gender', child.gender,
            'priority', seat.priority,
            'total_paid', seat.total_paid,
            'placed', case when placed.id is null then null else jsonb_build_object(
                'id', placed.id, 'class_name', placed.class_name, 'label', placed.label, 'takes', placed.takes
            ) end,
            'waiting', waiting,
            'current_student', child.current_student,
            'would_take', case when fit.id is null then null else jsonb_build_object(
                'id', fit.id, 'class_name', fit.class_name, 'label', fit.label, 'takes', fit.takes
            ) end,
            'blocked', refused,
            'no_empty_seat', public.seat_mode() = 'named' and has_streams and placed.id is null and not holds
                             and fit.id is null,
            'books_at', books,
            'books_kind', books_kind,
            'request', request
        );
    end;
    $fn$;

    perform set_config('audit.actor_kind', '', true);
end;
$migration$;
