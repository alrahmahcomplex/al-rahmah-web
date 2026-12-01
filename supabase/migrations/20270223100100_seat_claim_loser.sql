-- Who keeps a seat, what Record payment says about the child who loses one
-- (#590, slice C2). The approved prototype's review names why the seat can
-- go: for an orange seat, what the parent said ("gave no date on 2 Dec",
-- "missed the date, 2 Dec"); for the whole fee at 50, how much the child
-- paid of their School fee (the share decides who goes, owner 2026-12-01).
--
-- seat_claim_json(plan) is made again with the same signature and grants.
-- Its `loser` gains:
-- - `total_paid` and `school_fee` (lead_fee_crossings, as seat_claim_plan
--   ranks them), only for staff with payments.view; null otherwise.
-- - `call` and `call_on` for an orange seat: `no_date` with the day that
--   call was recorded (Tanzania), or `missed` with the date the parent gave.
--   Read from the child's latest orange call of the year, so the answer is
--   the same before the claim (preview) and after it (record), when the
--   child no longer sits in the seat. Null for every other case.
-- Names stay as they were: only with leads.view (decision 6).
--
-- lead_seat_outlook, as 20270220100100 made it, gains `whole_fee_only`: the
-- child holds no seat, the whole fee can seat them and a deposit can't (no
-- empty seat, no orange seat that can go, every stream that takes them at 50
-- once the waiting children take their places). Record payment's refusal at
-- 50 reads it, so the screen never decides the seat order itself.
--
-- Rollback: a new migration putting back seat_claim_json and
-- lead_seat_outlook as 20270220100100 made them.

do $migration$
begin
    perform public.set_audit_actor('system');

    create or replace function public.seat_claim_json(plan jsonb)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        stream public.streams;
        loser public.leads;
        paid bigint;
        fee integer;
        call_outcome text;
        call_promised date;
        call_at timestamptz;
        money boolean := public.has_permission('payments.view');
    begin
        select * into stream from public.streams s where s.id = (plan ->> 'stream_id')::uuid;
        select * into loser from public.leads l where l.id = (plan ->> 'loser_lead_id')::uuid;
        if loser.id is not null and money then
            select f.total_paid, f.school_fee into paid, fee from public.lead_fee_crossings(loser.id) f;
        end if;
        if loser.id is not null and plan ->> 'case' = 'orange' then
            select k.outcome, k.promised_on, k.recorded_at into call_outcome, call_promised, call_at
            from public.seat_calls k
            where k.lead_id = loser.id and k.kind = 'orange' and k.enrollment_year = loser.enrollment_year
            order by k.recorded_at desc, k.id desc
            limit 1;
        end if;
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
                'student_name', case when public.has_permission('leads.view') then loser.student_name end,
                'total_paid', paid,
                'school_fee', fee,
                'call', case call_outcome when 'no_date' then 'no_date' when 'pays_by_date' then 'missed' end,
                'call_on', case call_outcome
                    when 'no_date' then (call_at at time zone 'Africa/Dar_es_Salaam')::date
                    when 'pays_by_date' then call_promised
                end
            ) end
        );
    end;
    $fn$;
    revoke execute on function public.seat_claim_json(jsonb) from public, anon, authenticated, service_role;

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
        whole_fee_only boolean := false;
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
                -- The whole fee can seat the child, the deposit can't: no
                -- empty seat, no orange seat that can go, no place below 50.
                whole_fee_only := not refused
                    and public.seat_claim_plan(child.id, 'Deposit', public.tanzania_today(), false, false) ->> 'case' = 'refused';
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
            'whole_fee_only', whole_fee_only,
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
