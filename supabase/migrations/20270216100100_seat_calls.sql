-- Who keeps a seat, part 1 (#590, slice C1a): the 50 limit, calls about
-- orange seats, Lost seats and the Follow-ups list of both. No payment and
-- no screen changes here; the claim that takes a seat comes in C1b. The
-- design note and the lead's decisions on #590 are the spec.
--
-- 1. A stream holds at most 50. `streams.seats <= 50` is added not valid and
--    validated only when no stream is above it, so this migration cannot fail
--    on old data. open_stream, change_stream (its three seat arguments) and
--    edit_stream refuse more than 50 with `too_many_seats` (the field in
--    the detail). change_stream and
--    edit_stream let a stream holding more children than its seats keep
--    seats >= least(placed, seats), so it can be renamed or changed without
--    raising them (decision 8). The seat sync and its forecast count free
--    seats as least(seats, 50) - placed (stream_capacity).
-- 2. A constraint trigger on seat_placements refuses a 51st child in a
--    stream (`stream_full`): a backstop behind the seat lock. Two placements
--    in one stream take turns on the stream's row before counting.
-- 3. lost_seats: a child whose seat went to another family. Opened only by
--    the claim (C1b). One open row per child. Cleared by a trigger when the
--    child is placed again (`placed`), Declined (`declined`) or moved to
--    another class or year (`moved`); C1b and C1c clear it with
--    `no_priority` and `refunded` through clear_lost_seat. stream_id is
--    nullable, with the stream's label and who it took kept, and
--    delete_stream lets go of it (decision 8).
-- 4. seat_calls: what a parent said when called about an orange seat or a
--    lost one. Append-only, audited in the lead's history. The outcome is
--    checked against the kind, and a lost call names its lost seat, so a
--    second lost seat starts clean (decision 11). Written only by
--    record_seat_call (follow_ups.record), which takes the child's row for
--    key share, the staff member's, then the seat lock, and checks the seat
--    again before it writes (`seat_gone`; decision 3).
-- 5. orange_seats(year, lead): every Orange seat, a placed Current student
--    with no Seat priority, and its state, derived, never stored: protected
--    until the year's first instalment due date in the Fee schedule; after
--    it not called, promised (the latest call gave a date still to come) or
--    can go (the latest call gave no date, or its date has passed). The
--    latest call wins, so a new date keeps the seat again. `can_go_since`
--    orders the seats that can go: the one that could go earliest first.
-- 6. seat_call_queue() (leads.view): Follow-ups' Orange seats (after the due
--    date, open children, in a class with no empty seat for them) and Lost
--    seats, each with its latest call, and how many have no call yet. No
--    money and never the family who took the seat; C1c adds refunds.
--
-- Refusal codes: not_permitted, not_found, invalid (field in the detail),
-- too_many_seats (field in the detail), lead_closed, seat_gone, conflict,
-- stream_full, busy (delete_stream).
--
-- Rollback: a new migration dropping record_seat_call, seat_call_queue,
-- orange_seats, clear_lost_seat, the triggers and tables here and the
-- constraint, and putting back open_stream, change_stream, delete_stream,
-- reconcile_class_seats and free_seats_after_waiting as 20270202100100,
-- 20270212100100 and 20270214100100 made them, and edit_stream as
-- 20270104100100 made it.

do $migration$
begin
    perform public.set_audit_actor('system');

    -- -----------------------------------------------------------------------
    -- 1. At most 50 in a stream.
    -- -----------------------------------------------------------------------

    alter table public.streams add constraint streams_seats_at_most_50 check (seats <= 50) not valid;
    if not exists (select 1 from public.streams s where s.seats > 50) then
        alter table public.streams validate constraint streams_seats_at_most_50;
    end if;

    -- The places a stream gives: its seats, never more than 50. Free seats
    -- are this minus the children placed, and may be below zero for a stream
    -- holding children over its seats.
    create function public.stream_capacity(seats integer)
    returns integer
    language sql
    immutable
    set search_path = ''
    as $fn$
        select least(seats, 50);
    $fn$;
    revoke execute on function public.stream_capacity(integer) from public, anon, authenticated, service_role;

    -- -----------------------------------------------------------------------
    -- 2. No 51st child in a stream.
    -- -----------------------------------------------------------------------

    create function public.refuse_full_stream()
    returns trigger
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        placed integer;
    begin
        -- Placements in one stream take turns here, so the count is never
        -- read before another's commit. Every writer already holds the seat
        -- lock; this does not lean on it.
        perform 1 from public.streams s where s.id = new.stream_id for no key update;
        select count(*) into placed from public.seat_placements p where p.stream_id = new.stream_id;
        if placed > 50 then
            raise exception 'stream_full' using detail = jsonb_build_object('stream_id', new.stream_id, 'placed', placed)::text;
        end if;
        return null;
    end;
    $fn$;
    revoke execute on function public.refuse_full_stream() from public, anon, authenticated, service_role;

    create constraint trigger refuse_full_stream
        after insert or update of stream_id on public.seat_placements
        for each row
        when (new.stream_id is not null)
        execute function public.refuse_full_stream();

    -- -----------------------------------------------------------------------
    -- 3. Lost seats.
    -- -----------------------------------------------------------------------

    create table public.lost_seats (
        id uuid primary key default gen_random_uuid(),
        lead_id uuid not null references public.leads (id),
        -- Where the seat was lost.
        enrollment_year integer not null,
        class_name public.lead_class not null,
        -- Null once the stream is deleted; its label and who it took stay.
        stream_id uuid references public.streams (id),
        stream_label text,
        stream_takes public.stream_takes not null,
        lost_at timestamptz not null default now(),
        -- The child and the payment that took the seat. Never shown on
        -- Follow-ups.
        taken_by_lead_id uuid not null references public.leads (id),
        taken_by_payment_id uuid not null references public.school_fee_payments (id),
        -- orange: the seat of a current student who had not paid; whole_fee:
        -- the seat of the child who paid least, taken by the whole fee.
        rule text not null check (rule in ('orange', 'whole_fee')),
        cleared_at timestamptz,
        cleared_cause text check (cleared_cause in ('placed', 'declined', 'moved', 'refunded', 'no_priority')),
        check ((cleared_at is null) = (cleared_cause is null))
    );
    comment on table public.lost_seats is
        'Children whose seat went to another family (#590). Open while cleared_at is null; one open row per child. Opened by the claim (C1b), cleared when the child is placed again, Declined, moved, refunded or left with no priority.';
    create unique index lost_seats_one_open on public.lost_seats (lead_id) where cleared_at is null;
    create index lost_seats_stream_id_idx on public.lost_seats (stream_id);
    create index lost_seats_taken_by_lead_id_idx on public.lost_seats (taken_by_lead_id);
    create index lost_seats_taken_by_payment_id_idx on public.lost_seats (taken_by_payment_id);

    alter table public.lost_seats enable row level security;
    create policy "Staff who may view leads or payments read lost seats"
        on public.lost_seats for select to authenticated
        using ((select public.has_permission('leads.view')) or (select public.has_permission('payments.view')));
    revoke insert, update, delete, truncate on public.lost_seats from anon, authenticated, service_role;

    insert into public.audit_scopes (table_name, scope, lead_id_column) values
        ('public.lost_seats', 'payment', 'lead_id');
    create trigger audit_row_change after insert or update on public.lost_seats
        for each row execute function public.audit_row_change();
    create trigger refuse_delete before delete on public.lost_seats
        for each row execute function public.refuse_delete();
    create trigger refuse_truncate before truncate on public.lost_seats
        for each statement execute function public.refuse_delete();

    -- A lost seat is cleared once, and its stream may only be let go of.
    -- Nothing else in the row ever changes.
    create function public.guard_lost_seat()
    returns trigger
    language plpgsql
    set search_path = ''
    as $fn$
    begin
        if (new.id, new.lead_id, new.enrollment_year, new.class_name, new.stream_label, new.stream_takes, new.lost_at,
            new.taken_by_lead_id, new.taken_by_payment_id, new.rule)
           is distinct from
           (old.id, old.lead_id, old.enrollment_year, old.class_name, old.stream_label, old.stream_takes, old.lost_at,
            old.taken_by_lead_id, old.taken_by_payment_id, old.rule)
           or (new.stream_id is distinct from old.stream_id and new.stream_id is not null)
           or (old.cleared_at is not null
               and (new.cleared_at, new.cleared_cause) is distinct from (old.cleared_at, old.cleared_cause)) then
            raise exception 'update_refused' using detail = tg_table_name;
        end if;
        return new;
    end;
    $fn$;
    revoke execute on function public.guard_lost_seat() from public, anon, authenticated, service_role;
    create trigger guard_lost_seat before update on public.lost_seats
        for each row execute function public.guard_lost_seat();

    -- Clears the child's open lost seat, if any, with `cause`. The one
    -- writer of cleared_at.
    create function public.clear_lost_seat(lead_id uuid, cause text)
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    begin
        update public.lost_seats s
        set cleared_at = now(), cleared_cause = clear_lost_seat.cause
        where s.lead_id = clear_lost_seat.lead_id and s.cleared_at is null;
    end;
    $fn$;
    revoke execute on function public.clear_lost_seat(uuid, text) from public, anon, authenticated, service_role;

    -- Placed again: no longer lost. Runs inside the placement, which holds
    -- the child's row.
    create function public.clear_lost_seat_on_placement()
    returns trigger
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    begin
        perform public.clear_lost_seat(new.lead_id, 'placed');
        return null;
    end;
    $fn$;
    revoke execute on function public.clear_lost_seat_on_placement() from public, anon, authenticated, service_role;
    create trigger clear_lost_seat_on_placement
        after insert or update of stream_id on public.seat_placements
        for each row
        when (new.stream_id is not null)
        execute function public.clear_lost_seat_on_placement();

    -- Declined, or moved to another class or year: off Lost seats.
    create function public.clear_lost_seat_on_lead_change()
    returns trigger
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    begin
        perform public.clear_lost_seat(
            new.id,
            case when new.status = 'Declined' and old.status is distinct from 'Declined' then 'declined' else 'moved' end
        );
        return null;
    end;
    $fn$;
    revoke execute on function public.clear_lost_seat_on_lead_change() from public, anon, authenticated, service_role;
    create trigger clear_lost_seat_on_lead_change
        after update of status, class_name, enrollment_year on public.leads
        for each row
        when (
            (new.status = 'Declined' and old.status is distinct from 'Declined')
            or old.class_name is distinct from new.class_name
            or old.enrollment_year is distinct from new.enrollment_year
        )
        execute function public.clear_lost_seat_on_lead_change();

    -- -----------------------------------------------------------------------
    -- 4. Calls about a seat.
    -- -----------------------------------------------------------------------

    create table public.seat_calls (
        id uuid primary key default gen_random_uuid(),
        lead_id uuid not null references public.leads (id),
        -- The child's year when called; an orange seat's state reads the
        -- calls of its year.
        enrollment_year integer not null,
        kind text not null check (kind in ('orange', 'lost')),
        outcome text not null,
        -- The day the parent said they will pay, for the two date outcomes.
        promised_on date,
        note text check (note is null or (note = btrim(note) and char_length(note) between 1 and 500)),
        -- The lost seat a lost call is about.
        lost_seat_id uuid references public.lost_seats (id),
        called_by uuid not null references public.staff_members (id),
        -- Set after the seat lock, so the latest call is the last recorded.
        recorded_at timestamptz not null default clock_timestamp(),
        -- A retried save hands back this call.
        request_id uuid not null unique,
        constraint seat_calls_outcome_check check (
            (kind = 'orange' and outcome in ('pays_by_date', 'no_date'))
            or (kind = 'lost' and outcome in ('whole_fee_by_date', 'pays_by_date', 'refund', 'leaves'))
        ),
        constraint seat_calls_date_check check ((outcome in ('pays_by_date', 'whole_fee_by_date')) = (promised_on is not null)),
        constraint seat_calls_lost_seat_check check ((kind = 'lost') = (lost_seat_id is not null))
    );
    comment on table public.seat_calls is
        'What a parent said when called about an orange seat or a lost one (#590). Append-only; written by record_seat_call.';
    create index seat_calls_lead_idx on public.seat_calls (lead_id, kind, recorded_at desc);
    create index seat_calls_lost_seat_id_idx on public.seat_calls (lost_seat_id);
    create index seat_calls_called_by_idx on public.seat_calls (called_by);

    alter table public.seat_calls enable row level security;
    create policy "Staff who may view leads read seat calls"
        on public.seat_calls for select to authenticated
        using ((select public.has_permission('leads.view')));
    revoke insert, update, delete, truncate on public.seat_calls from anon, authenticated, service_role;

    insert into public.audit_scopes (table_name, scope, lead_id_column) values
        ('public.seat_calls', 'lead', 'lead_id');
    create trigger refuse_update before update on public.seat_calls
        for each row execute function public.refuse_follow_up_update();
    create trigger audit_row_change after insert or update on public.seat_calls
        for each row execute function public.audit_row_change();
    create trigger refuse_delete before delete on public.seat_calls
        for each row execute function public.refuse_delete();
    create trigger refuse_truncate before truncate on public.seat_calls
        for each statement execute function public.refuse_delete();

    -- -----------------------------------------------------------------------
    -- 5. Orange seats and their state.
    -- -----------------------------------------------------------------------

    -- orange_seats(year, only_lead): the year's Orange seats (a Current
    -- student placed in a stream, not Declined, with no Seat priority), or
    -- only `only_lead`'s when given. state: protected (Tanzania today is on
    -- or before the year's first instalment due date), not_called, promised
    -- (the latest orange call of the year gave a date still to come) or
    -- can_go (it gave no date, or its date has passed). can_go_since, for a
    -- seat that can go: from when, never before the day after the due date.
    create function public.orange_seats(schedule_year integer, only_lead uuid default null)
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
        placed as (
            select p.lead_id, p.stream_id
            from public.seat_placements p
            join public.streams s on s.id = p.stream_id
            join public.leads l on l.id = p.lead_id
            cross join lateral public.lead_seat_priority(l.id) seat
            where s.enrollment_year = orange_seats.schedule_year
              and (orange_seats.only_lead is null or p.lead_id = orange_seats.only_lead)
              and l.current_student
              and l.status <> 'Declined'
              and seat.priority is null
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
    revoke execute on function public.orange_seats(integer, uuid) from public, anon, authenticated, service_role;

    -- -----------------------------------------------------------------------
    -- 6. Recording a call.
    -- -----------------------------------------------------------------------

    -- record_seat_call(lead, kind, outcome, promised_on, note, request_id):
    -- what the parent said. kind orange: the child's seat is orange now;
    -- outcome pays_by_date (with the day, today or later, within a year) or
    -- no_date. kind lost: the child has an open lost seat; outcome
    -- whole_fee_by_date or pays_by_date (with the day), refund, or leaves (a
    -- current student only). A retry with the same request_id hands back the
    -- call already recorded. Needs follow_ups.record.
    create function public.record_seat_call(
        lead_id uuid,
        kind text,
        outcome text,
        promised_on date,
        note text,
        request_id uuid
    )
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        staff uuid := public.current_staff_id();
        clean_note text := nullif(btrim(record_seat_call.note), '');
        child public.leads;
        lost public.lost_seats;
        made public.seat_calls;
        dated boolean := record_seat_call.outcome in ('pays_by_date', 'whole_fee_by_date');
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('follow_ups.record') or staff is null then
            raise exception 'not_permitted';
        end if;
        if record_seat_call.lead_id is null or record_seat_call.request_id is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'call')::text;
        end if;
        if record_seat_call.kind is null or record_seat_call.kind not in ('orange', 'lost') then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'kind')::text;
        end if;
        if record_seat_call.outcome is null
           or (record_seat_call.kind = 'orange' and record_seat_call.outcome not in ('pays_by_date', 'no_date'))
           or (record_seat_call.kind = 'lost'
               and record_seat_call.outcome not in ('whole_fee_by_date', 'pays_by_date', 'refund', 'leaves')) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'outcome')::text;
        end if;
        -- Whether the day is still to come is checked after a retry is
        -- answered: a retried save hands back its call even once its day has
        -- passed.
        if (dated and record_seat_call.promised_on is null)
           or (not dated and record_seat_call.promised_on is not null) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'promised_on')::text;
        end if;
        if char_length(clean_note) > 500 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'note')::text;
        end if;

        -- Rows a key check touches come before the seat lock, as
        -- request_stream: the child's (its year read from the locked row) and
        -- the staff member's.
        select * into child from public.leads l where l.id = record_seat_call.lead_id for key share;
        if not found then
            raise exception 'not_found';
        end if;
        perform 1 from public.staff_members s where s.id = staff for key share;

        -- A claim on the same seat and this call take turns.
        perform public.seat_lock();

        select * into made from public.seat_calls c where c.request_id = record_seat_call.request_id;
        if found then
            -- The same request with anything else in it is another call.
            if made.lead_id <> record_seat_call.lead_id
               or made.kind <> record_seat_call.kind
               or made.outcome <> record_seat_call.outcome
               or made.promised_on is distinct from record_seat_call.promised_on
               or made.note is distinct from clean_note then
                raise exception 'conflict';
            end if;
            return to_jsonb(made);
        end if;

        if dated and (record_seat_call.promised_on < public.tanzania_today()
                      or record_seat_call.promised_on > public.tanzania_today() + 365) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'promised_on')::text;
        end if;

        -- Read again after the wait.
        select * into child from public.leads l where l.id = record_seat_call.lead_id;
        perform public.assert_lead_open(child.id);

        if record_seat_call.kind = 'orange' then
            if not exists (select 1 from public.orange_seats(child.enrollment_year, child.id)) then
                raise exception 'seat_gone';
            end if;
        else
            select * into lost from public.lost_seats s where s.lead_id = child.id and s.cleared_at is null;
            if not found then
                raise exception 'seat_gone';
            end if;
            if record_seat_call.outcome = 'leaves' and not child.current_student then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'outcome')::text;
            end if;
        end if;

        insert into public.seat_calls (
            lead_id, enrollment_year, kind, outcome, promised_on, note, lost_seat_id, called_by, recorded_at, request_id
        ) values (
            child.id, child.enrollment_year, record_seat_call.kind, record_seat_call.outcome,
            record_seat_call.promised_on, clean_note, lost.id, staff, clock_timestamp(), record_seat_call.request_id
        )
        returning * into made;
        return to_jsonb(made);
    end;
    $fn$;
    revoke execute on function public.record_seat_call(uuid, text, text, date, text, uuid) from public, anon, authenticated, service_role;
    grant execute on function public.record_seat_call(uuid, text, text, date, text, uuid) to authenticated;

    -- -----------------------------------------------------------------------
    -- 7. Follow-ups' two lists.
    -- -----------------------------------------------------------------------

    -- seat_call_queue(): for staff with leads.view.
    --   orange: every orange seat that is no longer protected, of an open
    --     child, in a class with no empty seat for it (a Boys or Girls stream
    --     when no stream of the class taking that side has an empty seat; a
    --     Mixed stream when either side has none). Not called first, then
    --     the seats that can go (the earliest first), then the promised ones.
    --   lost: every open lost seat of an open child, oldest first.
    --   waiting_calls: the rows of both lists with no call yet.
    -- Each row carries the child, the stream, the parent on file and the
    -- latest call (outcome, date, note, when and who). Never money, never
    -- the family who took a seat.
    create function public.seat_call_queue()
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        orange jsonb;
        lost jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;

        with class_room as (
            select s.enrollment_year, s.class_name,
                   bool_or(s.takes in ('Boys', 'Mixed') and s.free > 0) as boys_free,
                   bool_or(s.takes in ('Girls', 'Mixed') and s.free > 0) as girls_free
            from (
                select e.enrollment_year, e.class_name, e.takes,
                       public.stream_capacity(e.seats) - (select count(*) from public.seat_placements p where p.stream_id = e.id) as free
                from public.streams e
            ) s
            group by s.enrollment_year, s.class_name
        ),
        listed as (
            select o.*, l.admission_number, l.student_name, l.enrollment_year, l.class_name,
                   s.label as stream_label, s.takes as stream_takes,
                   g.full_name as parent_name, g.phone as parent_phone,
                   k.note, k.recorded_at as called_at, k.called_by, m.full_name as called_by_name
            from (select distinct x.enrollment_year from public.streams x) y
            cross join lateral public.orange_seats(y.enrollment_year, null) o
            join public.leads l on l.id = o.lead_id
            join public.streams s on s.id = o.stream_id
            join class_room r on r.enrollment_year = s.enrollment_year and r.class_name = s.class_name
            left join public.guardian_contacts g on g.id = l.guardian_contact_id
            left join public.seat_calls k on k.id = o.call_id
            left join public.staff_members m on m.id = k.called_by
            where o.state <> 'protected'
              and l.closure is null
              and case s.takes
                      when 'Boys' then not r.boys_free
                      when 'Girls' then not r.girls_free
                      else not (r.boys_free and r.girls_free)
                  end
        )
        select coalesce(jsonb_agg(jsonb_build_object(
                   'lead_id', x.lead_id, 'admission_number', x.admission_number, 'student_name', x.student_name,
                   'enrollment_year', x.enrollment_year, 'class_name', x.class_name,
                   'stream_id', x.stream_id, 'stream_label', x.stream_label, 'stream_takes', x.stream_takes,
                   'state', x.state, 'can_go_since', x.can_go_since,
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
                   'parent_name', g.full_name, 'parent_phone', g.phone,
                   'call', case when k.id is null then null else jsonb_build_object(
                       'id', k.id, 'outcome', k.outcome, 'promised_on', k.promised_on, 'note', k.note,
                       'called_at', k.recorded_at, 'called_by', k.called_by, 'called_by_name', m.full_name
                   ) end
               ) order by x.lost_at, l.admission_number), '[]'::jsonb)
        into lost
        from public.lost_seats x
        join public.leads l on l.id = x.lead_id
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

    -- -----------------------------------------------------------------------
    -- 8. The stream writers: at most 50, and an over-filled stream keeps its
    --    seats.
    -- -----------------------------------------------------------------------

    -- open_stream as 20270202100100 made it; at most 50 seats.
    create or replace function public.open_stream(
        schedule_year integer,
        class public.lead_class,
        label text,
        takes public.stream_takes,
        seats integer,
        request_id uuid
    )
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        clean_label text := nullif(btrim(open_stream.label), '');
        staff uuid := public.current_staff_id();
        made public.streams;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('academic_years.manage') then
            raise exception 'not_permitted';
        end if;
        if public.seat_mode() <> 'named' then
            raise exception 'seat_mode_legacy';
        end if;
        if class is null or takes is null or request_id is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'stream')::text;
        end if;
        if char_length(clean_label) > 20 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'label')::text;
        end if;
        if seats is null or seats < 1 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'seats')::text;
        end if;
        if seats > 50 then
            raise exception 'too_many_seats' using detail = jsonb_build_object('field', 'seats')::text;
        end if;

        -- Rows a key check touches come before the seat lock.
        perform 1 from public.fee_schedules f where f.enrollment_year = schedule_year for key share;
        if not found then
            raise exception 'no_schedule';
        end if;
        perform 1 from public.staff_members s where s.id = staff for key share;

        perform public.seat_lock();

        select * into made from public.streams s where s.request_id = open_stream.request_id;
        if found then
            return public.stream_json(made);
        end if;

        if public.stream_label_taken(schedule_year, class, clean_label, open_stream.takes, null) then
            raise exception 'label_taken';
        end if;

        insert into public.streams (enrollment_year, class_name, label, takes, seats, position, opened_by, request_id)
        values (
            schedule_year, class, clean_label, open_stream.takes, open_stream.seats,
            coalesce((select max(s.position) from public.streams s
                      where s.enrollment_year = schedule_year and s.class_name = class), 0) + 1,
            staff, open_stream.request_id
        )
        returning * into made;

        perform public.reconcile_class_seats(schedule_year, class, '{}'::jsonb, 'stream_opened', '{}'::text[]);
        return public.stream_json(made);
    end;
    $fn$;

    -- edit_stream as 20270104100100 made it; at most 50 seats, a stream
    -- holding more children than its seats may keep its seats, and a stream
    -- deleted while this waited for the seat lock is not_found, as
    -- change_stream does.
    create or replace function public.edit_stream(stream_id uuid, label text, seats integer)
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        clean_label text := btrim(edit_stream.label);
        current_stream public.streams;
        placed integer;
        least_seats integer;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('academic_years.manage') then
            raise exception 'not_permitted';
        end if;
        if public.seat_mode() <> 'named' then
            raise exception 'seat_mode_legacy';
        end if;
        if clean_label is null or char_length(clean_label) not between 1 and 20 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'label')::text;
        end if;
        if seats is null or seats < 0 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'seats')::text;
        end if;
        if seats > 50 then
            raise exception 'too_many_seats' using detail = jsonb_build_object('field', 'seats')::text;
        end if;

        select * into current_stream from public.streams s where s.id = edit_stream.stream_id;
        if not found then
            raise exception 'not_found';
        end if;
        perform 1 from public.fee_schedules f where f.enrollment_year = current_stream.enrollment_year for key share;
        perform 1 from public.staff_members s where s.id = public.current_staff_id() for key share;

        perform public.seat_lock();

        -- Read again after the wait.
        select * into current_stream from public.streams s where s.id = edit_stream.stream_id;
        if not found then
            raise exception 'not_found';
        end if;
        select count(*) into placed from public.seat_placements p where p.stream_id = current_stream.id;
        least_seats := least(placed, current_stream.seats);
        if seats < least_seats then
            raise exception 'below_placed' using detail = jsonb_build_object('placed', placed, 'least', least_seats)::text;
        end if;
        if exists (
            select 1 from public.streams s
            where s.enrollment_year = current_stream.enrollment_year and s.class_name = current_stream.class_name
              and s.id <> current_stream.id
              and lower(s.label) = lower(clean_label)
              and public.stream_takes_range(s.takes) && public.stream_takes_range(current_stream.takes)
        ) then
            raise exception 'label_taken';
        end if;

        update public.streams s
        set label = clean_label, seats = edit_stream.seats, updated_at = now()
        where s.id = current_stream.id
        returning * into current_stream;

        perform public.reconcile_class_seats(current_stream.enrollment_year, current_stream.class_name, '{}'::jsonb, 'seat_freed', '{}'::text[]);
        return public.stream_json(current_stream);
    end;
    $fn$;

    -- change_stream as 20270202100100 made it; every seat argument at most
    -- 50, and the stream changed or raised may keep seats down to the
    -- smaller of the children who stay and its seats now (decision 8). The
    -- refusal's `placed` stays the children who stay; `least` is that bound.
    create or replace function public.change_stream(
        stream_id uuid,
        label text,
        seats integer,
        takes public.stream_takes,
        open_takes public.stream_takes default null,
        open_label text default null,
        open_seats integer default null,
        open_request uuid default null,
        raise_stream uuid default null,
        raise_seats integer default null
    )
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        clean_label text := nullif(btrim(change_stream.label), '');
        clean_open text := nullif(btrim(change_stream.open_label), '');
        wants_open boolean := change_stream.open_takes is not null or change_stream.open_label is not null
                              or change_stream.open_seats is not null or change_stream.open_request is not null;
        current_stream public.streams;
        raised public.streams;
        opened public.streams;
        staff uuid := public.current_staff_id();
        staying integer;
        raised_placed integer;
        leaving uuid[];
        waited uuid[];
        leaver uuid;
        why text;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('academic_years.manage') then
            raise exception 'not_permitted';
        end if;
        if public.seat_mode() <> 'named' then
            raise exception 'seat_mode_legacy';
        end if;
        if stream_id is null then
            raise exception 'not_found';
        end if;
        if char_length(clean_label) > 20 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'label')::text;
        end if;
        if change_stream.seats is null or change_stream.seats < 0 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'seats')::text;
        end if;
        if change_stream.seats > 50 then
            raise exception 'too_many_seats' using detail = jsonb_build_object('field', 'seats')::text;
        end if;
        if change_stream.takes is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'takes')::text;
        end if;
        if wants_open then
            if change_stream.open_takes is null or change_stream.open_request is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'open')::text;
            end if;
            if char_length(clean_open) > 20 then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'open_label')::text;
            end if;
            if change_stream.open_seats is null or change_stream.open_seats < 1 then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'open_seats')::text;
            end if;
            if change_stream.open_seats > 50 then
                raise exception 'too_many_seats' using detail = jsonb_build_object('field', 'open_seats')::text;
            end if;
        end if;
        if (change_stream.raise_stream is null) <> (change_stream.raise_seats is null)
           or change_stream.raise_seats < 0
           or (wants_open and change_stream.raise_stream is not null) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'raise_seats')::text;
        end if;
        if change_stream.raise_seats > 50 then
            raise exception 'too_many_seats' using detail = jsonb_build_object('field', 'raise_seats')::text;
        end if;

        select * into current_stream from public.streams s where s.id = change_stream.stream_id;
        if not found then
            raise exception 'not_found';
        end if;
        -- Rows a key check touches come before the seat lock, as edit_stream.
        perform 1 from public.fee_schedules f where f.enrollment_year = current_stream.enrollment_year for key share;
        perform 1 from public.staff_members s where s.id = staff for key share;

        perform public.seat_lock();

        -- Read again after the wait; a stream deleted meanwhile is gone.
        select * into current_stream from public.streams s where s.id = change_stream.stream_id;
        if not found then
            raise exception 'not_found';
        end if;

        -- A retry of a save that opened its stream: everything is done already.
        if wants_open and exists (select 1 from public.streams s where s.request_id = change_stream.open_request) then
            select * into opened from public.streams s where s.request_id = change_stream.open_request;
            return jsonb_build_object(
                'stream', public.stream_json(current_stream),
                'opened', public.stream_json(opened),
                'moved', '[]'::jsonb,
                'seated_from_waiting', 0
            );
        end if;

        if change_stream.raise_stream is not null then
            select * into raised from public.streams s
            where s.id = change_stream.raise_stream
              and s.id <> current_stream.id
              and s.enrollment_year = current_stream.enrollment_year
              and s.class_name = current_stream.class_name;
            if not found then
                raise exception 'not_found';
            end if;
            select count(*) into raised_placed from public.seat_placements p where p.stream_id = raised.id;
            if change_stream.raise_seats < least(raised_placed, raised.seats) then
                raise exception 'below_placed' using detail = jsonb_build_object(
                    'placed', raised_placed, 'least', least(raised_placed, raised.seats), 'stream', 'raise'
                )::text;
            end if;
        end if;

        -- The children placed here: who stays and who has to move.
        -- stream_takes_child is null for a child with no Boy or girl answer
        -- outside a Mixed stream: they move.
        select count(*) filter (where coalesce(public.stream_takes_child(change_stream.takes, l.gender), false)),
               coalesce(array_agg(p.lead_id order by p.lead_id)
                        filter (where not coalesce(public.stream_takes_child(change_stream.takes, l.gender), false)), '{}')
        into staying, leaving
        from public.seat_placements p
        join public.leads l on l.id = p.lead_id
        where p.stream_id = current_stream.id;
        if change_stream.seats < least(staying, current_stream.seats) then
            raise exception 'below_placed' using detail = jsonb_build_object(
                'placed', staying, 'least', least(staying, current_stream.seats)
            )::text;
        end if;

        if public.stream_label_taken(current_stream.enrollment_year, current_stream.class_name, clean_label,
                                     change_stream.takes, current_stream.id) then
            raise exception 'label_taken';
        end if;

        -- Children waiting for a seat in this class now, to count who takes one.
        select coalesce(array_agg(p.lead_id), '{}') into waited
        from public.seat_placements p
        where p.waiting_year = current_stream.enrollment_year and p.waiting_class = current_stream.class_name;

        why := case
            when change_stream.takes <> current_stream.takes then 'stream_takes'
            when wants_open then 'stream_opened'
            else 'seat_freed'
        end;

        update public.streams s
        set label = clean_label, seats = change_stream.seats, takes = change_stream.takes, updated_at = now()
        where s.id = current_stream.id
        returning * into current_stream;

        if wants_open then
            if public.stream_label_taken(current_stream.enrollment_year, current_stream.class_name, clean_open,
                                         change_stream.open_takes, null) then
                raise exception 'label_taken' using detail = jsonb_build_object('field', 'open_label')::text;
            end if;
            insert into public.streams (enrollment_year, class_name, label, takes, seats, position, opened_by, request_id)
            values (
                current_stream.enrollment_year, current_stream.class_name, clean_open, change_stream.open_takes, change_stream.open_seats,
                (select max(s.position) from public.streams s
                 where s.enrollment_year = current_stream.enrollment_year and s.class_name = current_stream.class_name) + 1,
                staff, change_stream.open_request
            )
            returning * into opened;
        end if;

        if raised.id is not null then
            update public.streams s
            set seats = change_stream.raise_seats, updated_at = now()
            where s.id = raised.id;
        end if;

        -- The children the stream no longer takes give their seat back first,
        -- so their history says why. A busy row is left to the sync, which
        -- releases it too and retries.
        foreach leaver in array leaving loop
            if not public.set_seat_placement(leaver, null, null, null, 'stream_takes') then
                perform public.queue_seat_retry(leaver, current_stream.enrollment_year, current_stream.class_name);
            end if;
        end loop;

        perform public.reconcile_class_seats(current_stream.enrollment_year, current_stream.class_name, '{}'::jsonb, why, '{}'::text[]);

        select * into current_stream from public.streams s where s.id = current_stream.id;
        if opened.id is not null then
            select * into opened from public.streams s where s.id = opened.id;
        end if;
        return jsonb_build_object(
            'stream', public.stream_json(current_stream),
            'opened', case when opened.id is null then null else public.stream_json(opened) end,
            'moved', coalesce((
                select jsonb_agg(jsonb_build_object('lead_id', m.lead_id, 'stream_id', p.stream_id) order by m.lead_id)
                from unnest(leaving) as m (lead_id)
                left join public.seat_placements p on p.lead_id = m.lead_id
            ), '[]'::jsonb),
            'seated_from_waiting', (
                select count(*)
                from unnest(waited) as w (lead_id)
                join public.seat_placements p on p.lead_id = w.lead_id
                where p.stream_id is not null
            )
        );
    end;
    $fn$;

    -- delete_stream as 20270202100100 made it; a lost seat in the stream lets
    -- go of it, keeping the label and who it took (decision 8).
    create or replace function public.delete_stream(stream_id uuid)
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        gone public.streams;
        gone_json jsonb;
        placed integer;
        actor record;
        later record;
        child uuid;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('academic_years.manage') then
            raise exception 'not_permitted';
        end if;
        if public.seat_mode() <> 'named' then
            raise exception 'seat_mode_legacy';
        end if;

        select * into gone from public.streams s where s.id = delete_stream.stream_id;
        if not found then
            raise exception 'not_found';
        end if;
        -- Rows a key check touches come before the seat lock, as change_stream.
        perform 1 from public.fee_schedules f where f.enrollment_year = gone.enrollment_year for key share;
        perform 1 from public.staff_members s where s.id = public.current_staff_id() for key share;

        perform public.seat_lock();

        -- Read again after the wait.
        select * into gone from public.streams s where s.id = delete_stream.stream_id;
        if not found then
            raise exception 'not_found';
        end if;
        select count(*) into placed from public.seat_placements p where p.stream_id = gone.id;
        if placed > 0 then
            raise exception 'not_empty' using detail = jsonb_build_object('placed', placed)::text;
        end if;

        select * into actor from public.audit_actor();
        if actor.kind is null then
            raise exception 'no_audit_actor' using detail = 'streams';
        end if;

        -- Letting go of a request or a lost seat audits a row naming its
        -- child. A payment holds its child and then waits for the seat lock,
        -- and a family's recompute holds one sibling and waits for another,
        -- so this never waits for a child: a busy one refuses the delete, to
        -- try again.
        for child in
            select r.lead_id from public.stream_requests r
            where r.resolved_by_stream_id = gone.id and r.lead_id is not null
            union
            select ls.lead_id from public.lost_seats ls where ls.stream_id = gone.id
        loop
            perform 1 from public.leads l where l.id = child for key share skip locked;
            if not found then
                raise exception 'busy';
            end if;
        end loop;
        -- Nor for a lost seat a clearing holds: busy too.
        if (select count(*) from public.lost_seats ls where ls.stream_id = gone.id)
           <> (select count(*) from (
                   select ls.id from public.lost_seats ls where ls.stream_id = gone.id
                   for no key update skip locked
               ) held) then
            raise exception 'busy';
        end if;

        -- What points at it lets go first (each change audited).
        update public.stream_requests r set resolved_by_stream_id = null where r.resolved_by_stream_id = gone.id;
        update public.lost_seats ls set stream_id = null where ls.stream_id = gone.id;
        update public.streams s set brought_up_from = null, updated_at = now() where s.brought_up_from = gone.id;

        gone_json := public.stream_json(gone);
        insert into public.audit_log (table_name, row_id, lead_id, action, old_values, new_values, scope, actor_kind, actor_staff_id)
        values ('streams', gone.id, null, 'delete', to_jsonb(gone), null, 'payment', actor.kind, actor.staff_id);

        perform set_config('seats.deleting_stream', gone.id::text, true);
        delete from public.streams s where s.id = gone.id;
        perform set_config('seats.deleting_stream', '', true);

        -- Later streams move up, lowest first, so no two share a position.
        for later in
            select s.id from public.streams s
            where s.enrollment_year = gone.enrollment_year and s.class_name = gone.class_name and s.position > gone.position
            order by s.position
        loop
            update public.streams s set position = s.position - 1, updated_at = now() where s.id = later.id;
        end loop;

        -- Nobody sat in it, so nobody moves; a class left with no streams
        -- lets its waiting children go.
        perform public.reconcile_class_seats(gone.enrollment_year, gone.class_name, '{}'::jsonb, 'stream_deleted', '{}'::text[]);
        return gone_json;
    end;
    $fn$;

    -- -----------------------------------------------------------------------
    -- 9. The seat sync and its forecast count at most 50 places a stream.
    -- -----------------------------------------------------------------------

    -- reconcile_class_seats as 20270212100100 made it; a stream's free seats
    -- are stream_capacity(seats) - placed.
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
                   'is_current', l.current_student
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

        -- 2. Waiting here, but no longer holding a seat here.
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
            -- that opens as a current student loses theirs is theirs.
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

    -- free_seats_after_waiting as 20270214100100 made it; a stream's free
    -- seats are stream_capacity(seats) - placed, as the sync counts them.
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
            left join public.seat_placements p on p.lead_id = h.lead_id
            where p.stream_id is null and h.lead_id is distinct from leaving_out
              and (not asker_current or hl.current_student)
            order by hl.current_student desc, coalesce(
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

    perform set_config('audit.actor_kind', '', true);
end;
$migration$;
