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
-- Rollback: a new migration putting back seat_claim_json as 20270220100100
-- made it.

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

    perform set_config('audit.actor_kind', '', true);
end;
$migration$;
