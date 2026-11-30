-- The seat map (#581, slice A2): one stream's seats, desk by desk, for the
-- stream page and the Class picture.
--
-- stream_seats(stream_id), for staff with payments.view. One row per child
-- placed in the stream, in desk order (`seat`, from 1): by when the child
-- booked the seat (the day the first Seat priority was reached), then when
-- the first school-fee payment that still counts was recorded (a voided one
-- and the Pre-Form One fee left out), then the Admission Number.
--   - kind: 'booked' (Seat priority Deposit) or 'taken' (First instalment or
--     Full); `locked` is true for Full.
--   - current_student: false for every row today. Slice B1 will `create or
--     replace` this function to add current students (kind 'occupied',
--     placed first) without changing these columns.
--   - student_name: only for staff who also hold leads.view, otherwise null.
--     The Class picture never reads it: it gets only deskSeats() from
--     lib/seat-map.ts, which keeps the kind, the digits and the padlock.
--   - paid and school_fee: what the child has paid towards the school fee,
--     and the fee, for the seat's popover.
--
-- Refusal codes: not_permitted, stream_not_found.
--
-- Rollback: drop function public.stream_seats(uuid).

do $migration$
begin
    perform public.set_audit_actor('system');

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
        school_fee integer
    )
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        names boolean;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
            raise exception 'not_permitted';
        end if;
        if not exists (select 1 from public.streams s where s.id = stream_seats.stream_id) then
            raise exception 'stream_not_found';
        end if;
        names := public.has_permission('leads.view');

        -- The Seat priority as lead_seat_priority reads it, from one call of
        -- lead_fee_crossings per child. A child left in a seat for a moment
        -- after a payment is voided, with no priority, is not listed, as
        -- seat_holders leaves them out.
        return query
        with crossed as (
            select l.id, l.admission_number, l.student_name, fc.school_fee, fc.total_paid,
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
        )
        select (row_number() over (order by x.booked_on, x.first_recorded nulls last, x.admission_number))::integer,
               x.id,
               x.admission_number,
               case when names then x.student_name end,
               case when x.priority = 'Deposit' then 'booked' else 'taken' end,
               x.priority = 'Full',
               false,
               x.booked_on,
               coalesce(x.total_paid, 0)::bigint,
               x.school_fee
        from crossed x
        where x.priority is not null
        order by 1;
    end;
    $fn$;
    revoke execute on function public.stream_seats(uuid) from public, anon, authenticated, service_role;
    grant execute on function public.stream_seats(uuid) to authenticated;

    perform set_config('audit.actor_kind', '', true);
end;
$migration$;
