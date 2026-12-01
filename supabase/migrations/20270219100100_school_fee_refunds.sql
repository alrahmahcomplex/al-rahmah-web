-- Who keeps a seat, part 3 (#590, slice C1c): refunds. No screen here; the
-- Record a refund sheet is C4. The design note on #590 and the lead's
-- decisions there (1, 2, 5, 10, 11, 13) are the spec.
--
-- 1. school_fee_refunds: money the school gave back to the family of a child
--    on Lost seats. Append-only: never updated (`payment_locked`), never
--    deleted, audited in the lead's history under the payment scope. Read by
--    staff with payments.view. A refund never takes Total paid below zero:
--    guard_school_fee_refund refuses one larger than what is left
--    (`over_total_paid`), and refuse_adjustment_below_refunds refuses a
--    payment adjustment that would take the effective school-fee payments
--    below the refunds (`below_refunds`). Both take the child's row first,
--    so a refund and an adjustment take turns whoever writes them.
-- 2. lead_fee_crossings: Total paid is net, the effective school-fee
--    payments (the Pre-Form One fee left out) minus the refunds. A crossing
--    (Full, First instalment, Deposit, with its date and payment) is where
--    the running net last reached the line and stayed there; a line the net
--    no longer reaches has no crossing. With no refund this is the same as
--    before. A Fee waived lead keeps Full: its fee is 0, and a refund never
--    takes the net below 0. A negative `with_amount` previews a refund.
-- 3. 'refund' joins recompute_lead_fee's causes (and the two tables that
--    keep a cause), so Seat priority, Enrolled and the lead history follow a
--    refund.
-- 4. record_school_fee_refund(lead, amount, refunded_on, note, request_id)
--    (payments.record): Family lock, the child's row, the request id, the
--    child open, an open lost seat, an amount up to Total paid. It records
--    the refund, recomputes the fee, clears the lost seat as `refunded`, and
--    then closes the application: Declined, No seat available, set here as
--    the system's rule, not through decline_lead (which needs
--    academic_years.manage for that reason). A current student goes through
--    guard_current_student on the path `refund`.
--    preview_school_fee_refund(lead, amount, refunded_on) is its review
--    step, with the same checks, and names no child.
-- 5. lead_school_fee_refunds(lead) (payments.view): the child's refunds and
--    who recorded each.
-- 6. remove_current_student and withdraw_current_student_import count a
--    child as paid only while the net Total paid is above zero or an
--    effective Pre-Form One payment counts (lead_holds_money). Fee waived
--    alone no longer holds a child back (lead, 2026-12-01).
-- 7. seat_call_queue: each lost row says whether the family has money to
--    give back (`paid`, net Total paid above zero), never how much.
--
-- Readers of effective_school_fee_payments, checked for net totals:
-- lead_fee_crossings (net, here); lead_seat_priority, lead_school_fee,
-- class_seat_holders, seat_holders and every seat read take Total paid
-- from it; check_school_fee_payment and refuse_second_fee_waiver look only
-- for a Fee waived payment; lead_pre_form_one reads the Pre-Form One fee,
-- which refunds never touch; stream_seats reads only the first payment's
-- time; remove_current_student and withdraw_current_student_import (here).
--
-- Refusal codes: not_permitted, forbidden (reads), request_missing,
-- request_reused, not_found, lead_closed, no_lost_seat, amount_not_positive,
-- amount_not_whole, amount_too_large, over_total_paid, date_missing,
-- date_in_future, note_too_long, payment_locked, below_refunds.
--
-- Rollback: a new migration dropping the refund functions, triggers and
-- table, and putting back lead_fee_crossings as 20261103900900 made it,
-- recompute_lead_fee as 20270104100100 made it (and the two cause checks
-- as 20261106901100 and 20261213100100 made them), guard_current_student
-- and remove_current_student as 20270212100100 made them,
-- withdraw_current_student_import as 20270214100100 made it and
-- seat_call_queue as 20270217100100 made it.

-- ---------------------------------------------------------------------------
-- 1. Refunds.
-- ---------------------------------------------------------------------------

create table public.school_fee_refunds (
    id uuid primary key default gen_random_uuid(),
    lead_id uuid not null references public.leads (id),
    -- The lost seat the refund closed.
    lost_seat_id uuid not null references public.lost_seats (id),
    amount integer not null check (amount > 0),
    -- The day the family got the money.
    refunded_on date not null,
    note text check (note is null or (note = btrim(note) and char_length(note) between 1 and 1000)),
    recorded_by uuid not null references public.staff_members (id),
    recorded_at timestamptz not null default now(),
    -- A retried save hands back this refund.
    request_id uuid not null unique
);
comment on table public.school_fee_refunds is
    'School-fee money given back to the family of a child on Lost seats (#590). Append-only; written by record_school_fee_refund. Total paid is the effective school-fee payments minus these.';
create index school_fee_refunds_lead_idx on public.school_fee_refunds (lead_id);
create index school_fee_refunds_lost_seat_id_idx on public.school_fee_refunds (lost_seat_id);
create index school_fee_refunds_recorded_by_idx on public.school_fee_refunds (recorded_by);

alter table public.school_fee_refunds enable row level security;
create policy "Staff who may view payments read refunds"
    on public.school_fee_refunds for select to authenticated
    using ((select public.has_permission('payments.view')));
revoke insert, update, delete, truncate on public.school_fee_refunds from anon, authenticated, service_role;

insert into public.audit_scopes (table_name, scope, lead_id_column) values
    ('public.school_fee_refunds', 'payment', 'lead_id');

-- A refund never changes once recorded, as a payment never does.
create function public.refuse_refund_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    raise exception 'payment_locked' using detail = tg_table_name;
end;
$$;
revoke execute on function public.refuse_refund_update() from public, anon, authenticated, service_role;

create trigger refuse_update before update on public.school_fee_refunds
    for each row execute function public.refuse_refund_update();
create trigger audit_row_change after insert or update on public.school_fee_refunds
    for each row execute function public.audit_row_change();
create trigger refuse_delete before delete on public.school_fee_refunds
    for each row execute function public.refuse_delete();
create trigger refuse_truncate before truncate on public.school_fee_refunds
    for each statement execute function public.refuse_delete();

-- The rules no writer skips: the date is never after today in Tanzania, and
-- the refunds never come to more than the effective school-fee payments.
-- The child's row first, so a refund and a payment adjustment on one child
-- take turns and each reads what the other committed.
create function public.guard_school_fee_refund()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    paid bigint;
    refunded bigint;
begin
    perform 1 from public.leads l where l.id = new.lead_id for update;
    if new.refunded_on > public.tanzania_today() then
        raise exception 'date_in_future';
    end if;
    select coalesce(sum(e.amount), 0) into paid
    from public.effective_school_fee_payments(new.lead_id) e
    where e.payment_type <> 'pre_form_one_fee';
    select coalesce(sum(r.amount), 0) into refunded
    from public.school_fee_refunds r
    where r.lead_id = new.lead_id;
    if refunded + new.amount > paid then
        raise exception 'over_total_paid' using detail = jsonb_build_object('total_paid', paid - refunded)::text;
    end if;
    return new;
end;
$$;
revoke execute on function public.guard_school_fee_refund() from public, anon, authenticated, service_role;

create trigger guard_school_fee_refund before insert on public.school_fee_refunds
    for each row execute function public.guard_school_fee_refund();

-- A payment adjustment never takes the effective school-fee payments below
-- the refunds: Total paid would go below zero. After the insert, so the
-- effective payments include it; guard_payment_adjustment has set its lead.
create function public.refuse_adjustment_below_refunds()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    paid bigint;
    refunded bigint;
begin
    perform 1 from public.leads l where l.id = new.lead_id for update;
    select coalesce(sum(r.amount), 0) into refunded
    from public.school_fee_refunds r
    where r.lead_id = new.lead_id;
    if refunded = 0 then
        return null;
    end if;
    select coalesce(sum(e.amount), 0) into paid
    from public.effective_school_fee_payments(new.lead_id) e
    where e.payment_type <> 'pre_form_one_fee';
    if paid < refunded then
        raise exception 'below_refunds' using detail = jsonb_build_object('refunded', refunded)::text;
    end if;
    return null;
end;
$$;
revoke execute on function public.refuse_adjustment_below_refunds() from public, anon, authenticated, service_role;

create trigger refuse_adjustment_below_refunds after insert on public.payment_adjustments
    for each row execute function public.refuse_adjustment_below_refunds();

-- ---------------------------------------------------------------------------
-- 2. Total paid is net of refunds.
-- ---------------------------------------------------------------------------

-- lead_fee_crossings, as 20261103900900 made it, with the refunds in the
-- running total. Rows run in date order (a payment's date, a refund's
-- date), then by when they were recorded. A line's crossing is the first
-- row from which the running net never again drops below the line: where
-- it last crossed and stayed. `payments` counts payments only. A negative
-- `with_amount` is a refund not yet recorded, for the refund's review.
create or replace function public.lead_fee_crossings(
    lead_id uuid,
    with_amount integer default null,
    with_paid_on date default null,
    out has_schedule boolean,
    out school_fee integer,
    out total_paid bigint,
    out payments integer,
    out full_on date,
    out full_payment_id uuid,
    out first_on date,
    out first_payment_id uuid,
    out deposit_on date
)
language plpgsql
stable
set search_path = ''
as $$
declare
    fee record;
    schedule public.fee_schedules;
begin
    select * into fee from public.lead_fee_amounts(lead_fee_crossings.lead_id);
    has_schedule := fee.has_schedule;
    school_fee := fee.school_fee;

    select * into schedule from public.fee_schedules s where s.enrollment_year = fee.enrollment_year;

    with counted as (
        select e.payment_id, e.amount::bigint as amount, e.paid_on as on_date, e.recorded_at,
               e.payment_id::text as tiebreak, false as refund
        from public.effective_school_fee_payments(lead_fee_crossings.lead_id) e
        where e.payment_type <> 'pre_form_one_fee'
        union all
        select null::uuid, -r.amount::bigint, r.refunded_on, r.recorded_at, r.id::text, true
        from public.school_fee_refunds r
        where r.lead_id = lead_fee_crossings.lead_id
        union all
        select null::uuid, with_amount, with_paid_on, now(), 'unrecorded', coalesce(with_amount < 0, false)
        where with_paid_on is not null
    ),
    running as (
        select c.*,
               sum(coalesce(c.amount, 0)) over (order by c.on_date, c.recorded_at, c.tiebreak rows unbounded preceding) as total
        from counted c
    ),
    staying as (
        -- The lowest the net goes from this row on.
        select r.*,
               min(r.total) over (order by r.on_date, r.recorded_at, r.tiebreak
                                  rows between current row and unbounded following) as lowest
        from running r
    ),
    crossings as (
        select x.*,
               x.lowest >= school_fee as full_line,
               x.lowest * 100 >= school_fee::bigint * schedule.first_share as first_line,
               x.lowest >= schedule.minimum_deposit as deposit_line
        from staying x
    )
    select (count(*) filter (where not x.refund))::integer,
           coalesce(sum(coalesce(x.amount, 0)), 0)::bigint,
           (array_agg(x.on_date order by x.on_date, x.recorded_at, x.tiebreak) filter (where x.full_line))[1],
           (array_agg(x.payment_id order by x.on_date, x.recorded_at, x.tiebreak) filter (where x.full_line))[1],
           (array_agg(x.on_date order by x.on_date, x.recorded_at, x.tiebreak) filter (where x.first_line))[1],
           (array_agg(x.payment_id order by x.on_date, x.recorded_at, x.tiebreak) filter (where x.first_line))[1],
           (array_agg(x.on_date order by x.on_date, x.recorded_at, x.tiebreak) filter (where x.deposit_line))[1]
    into payments, total_paid, full_on, full_payment_id, first_on, first_payment_id, deposit_on
    from crossings x;

    if not has_schedule then
        full_on := null;
        full_payment_id := null;
        first_on := null;
        first_payment_id := null;
        deposit_on := null;
    end if;
end;
$$;
revoke execute on function public.lead_fee_crossings(uuid, integer, date) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The cause `refund`.
-- ---------------------------------------------------------------------------

alter table public.lead_fee_profiles drop constraint lead_fee_profiles_recompute_cause_check;
alter table public.lead_fee_profiles
    add constraint lead_fee_profiles_recompute_cause_check check (recompute_cause in (
        'payment',
        'payment_adjustment',
        'discount',
        'fee_schedule',
        'lead_details',
        'family',
        'academic_year_start',
        'reopening',
        'sibling',
        'prior_sibling',
        'refund'
    ));

alter table public.lead_sibling_results
    drop constraint lead_sibling_results_cause_check,
    add constraint lead_sibling_results_cause_check check (cause in (
        'payment', 'payment_adjustment', 'discount', 'fee_schedule', 'lead_details', 'family',
        'academic_year_start', 'reopening', 'sibling', 'prior_sibling',
        'migration', 'lead_created', 'enrolled', 'grants_resumed', 'left_legacy', 'refund'
    ));

-- recompute_lead_fee, as 20270104100100 made it, taking the cause `refund`.
create or replace function public.recompute_lead_fee(lead_id uuid, cause text, as_of date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
    target public.leads;
    profile public.lead_fee_profiles;
    lines record;
    start_on date;
    -- The Academic-year sweep sets its date for the transaction, so a sibling
    -- its cascade recomputes is judged on the same day.
    on_date date := coalesce(as_of, nullif(current_setting('app.recompute_as_of', true), '')::date, public.tanzania_today());
    from_start date;
    qualifies boolean := false;
    trigger_kind text;
    trigger_payment uuid;
    trigger_on date;
    before_enrolled public.lead_status;
    next_status public.lead_status;
    earlier_override text;
    locked_contact uuid;
    keeps_sibling boolean := false;
    clears_import boolean := false;
begin
    if cause is null or cause not in (
        'payment', 'payment_adjustment', 'discount', 'fee_schedule',
        'lead_details', 'family', 'academic_year_start', 'reopening',
        'sibling', 'prior_sibling', 'refund'
    ) then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'cause')::text;
    end if;

    -- The Family lock first, then the row: two recomputes in one Family take
    -- turns, and the second sees what the first enrolled.
    locked_contact := public.lock_lead_family(recompute_lead_fee.lead_id);

    -- Locked, so two recomputes of one lead take turns and the second sees
    -- what the first wrote.
    select * into target from public.leads l where l.id = recompute_lead_fee.lead_id for update;
    if not found then
        raise exception 'not_found';
    end if;
    -- Moved to another contact before the row lock was taken.
    if target.guardian_contact_id is distinct from locked_contact then
        perform public.lock_families(array[target.guardian_contact_id]);
    end if;

    -- Streams (#449): the lead's seat is checked at the end of the
    -- transaction, a Declined one too. Nothing while the mode is legacy.
    perform public.queue_seat_sync(target.id, recompute_lead_fee.cause);

    -- The stored Sibling result first: the fee below reads it. A Declined
    -- lead's fee reads it too.
    perform public.refresh_sibling_result(target.id, recompute_lead_fee.cause);

    -- A Declined lead keeps its payments and its status.
    if target.status = 'Declined' then
        return;
    end if;

    select * into profile from public.lead_fee_profiles p where p.lead_id = target.id;
    select * into lines from public.lead_fee_crossings(target.id);

    if lines.has_schedule and lines.payments > 0 then
        select s.academic_year_start into start_on
        from public.fee_schedules s
        where s.enrollment_year = target.enrollment_year;

        if lines.first_on is not null and start_on is not null and greatest(lines.first_on, start_on) <= on_date then
            from_start := greatest(lines.first_on, start_on);
        end if;

        if lines.full_on is not null and (from_start is null or lines.full_on <= from_start) then
            qualifies := true;
            trigger_kind := 'payment';
            trigger_payment := lines.full_payment_id;
            trigger_on := lines.full_on;
        elsif from_start is not null then
            qualifies := true;
            if start_on > lines.first_on then
                trigger_kind := 'academic_year_start';
                trigger_on := start_on;
            else
                trigger_kind := 'payment';
                trigger_payment := lines.first_payment_id;
                trigger_on := lines.first_on;
            end if;
        end if;
    end if;

    if qualifies then
        next_status := 'Enrolled';
        before_enrolled := case when target.status = 'Enrolled' then profile.status_before_enrolled else target.status end;
        clears_import := target.enrolled_by_import;
    elsif target.enrolled_by_import and target.status = 'Enrolled' then
        -- The import's Enrolled stands until a payment qualifies.
        next_status := target.status;
    elsif target.status = 'Enrolled' and profile.enrolled_trigger is not null then
        -- Interviewed when the earlier status was never kept: the status a
        -- lead holds once it may pay.
        next_status := coalesce(profile.status_before_enrolled, 'Interviewed');
    else
        next_status := target.status;
    end if;

    -- Becoming Enrolled fixes the Sibling result the lead holds now, the 10%
    -- or the full fee, whatever its siblings do later (R27, R35). A lead
    -- locked on an earlier enrolment keeps that lock.
    if next_status = 'Enrolled' and target.status <> 'Enrolled' then
        perform public.lock_sibling_result(target.id, recompute_lead_fee.cause, false);
        keeps_sibling := not coalesce(profile.sibling_kept, false) and exists (
            select 1 from public.lead_sibling_results r where r.lead_id = target.id and r.locked_result = 'ten'
        );
    end if;

    -- Also written, for its cause alone, when the status is about to move
    -- and the profile's cause is another one: a lead declined while Enrolled
    -- keeps its profile, and when a reopening enrols it again the history
    -- must say the reopening did it, not the payment that first did.
    if (profile.id is null and (before_enrolled is not null or trigger_kind is not null))
       or (profile.id is not null and (
           profile.status_before_enrolled,
           profile.enrolled_trigger,
           profile.enrolled_trigger_payment_id,
           profile.enrolled_on
       ) is distinct from (before_enrolled, trigger_kind, trigger_payment, trigger_on))
       or (profile.id is not null
           and next_status <> target.status
           and profile.recompute_cause is distinct from recompute_lead_fee.cause)
       or keeps_sibling then
        insert into public.lead_fee_profiles as p (
            lead_id, status_before_enrolled, enrolled_trigger, enrolled_trigger_payment_id, enrolled_on, recompute_cause,
            sibling_kept
        ) values (
            target.id, before_enrolled, trigger_kind, trigger_payment, trigger_on, recompute_lead_fee.cause, keeps_sibling
        )
        on conflict on constraint lead_fee_profiles_lead_id_key do update
        set status_before_enrolled = excluded.status_before_enrolled,
            enrolled_trigger = excluded.enrolled_trigger,
            enrolled_trigger_payment_id = excluded.enrolled_trigger_payment_id,
            enrolled_on = excluded.enrolled_on,
            recompute_cause = excluded.recompute_cause,
            sibling_kept = p.sibling_kept or excluded.sibling_kept;
    end if;

    if next_status <> target.status or clears_import then
        -- Slice 8's override lets this one update through on an Inactive or
        -- Archived lead; the caller's own override comes back after it.
        earlier_override := coalesce(current_setting('app.lead_lifecycle_override', true), '');
        perform public.set_lead_lifecycle_override('payment_recompute');
        update public.leads l
        set status = next_status,
            enrolled_by_import = l.enrolled_by_import and not clears_import
        where l.id = target.id;
        perform set_config('app.lead_lifecycle_override', earlier_override, true);
    end if;
end;
$fn$;

revoke execute on function public.recompute_lead_fee(uuid, text, date) from public, anon, authenticated, service_role;

-- guard_current_student, as 20270212100100 made it: a refund may decline a
-- current student (the path `refund`), as removal and withdrawal may.
create or replace function public.guard_current_student()
returns trigger
language plpgsql
set search_path = ''
as $fn$
declare
    privileged boolean := current_user not in ('authenticated', 'anon');
    path text := coalesce(current_setting('app.current_student_path', true), '');
begin
    if tg_op = 'INSERT' then
        if (new.current_student or new.current_student_withdrawn) and not (privileged and path = 'import') then
            raise exception 'current_student_locked';
        end if;
        return new;
    end if;

    if new.current_student is distinct from old.current_student
       or new.moved_up_from_class is distinct from old.moved_up_from_class
       or new.moved_up_from_label is distinct from old.moved_up_from_label
       or new.imported_name_key is distinct from old.imported_name_key then
        raise exception 'current_student_locked';
    end if;
    if not old.current_student then
        return new;
    end if;

    if new.current_student_withdrawn is distinct from old.current_student_withdrawn
       and not (privileged and path = 'withdraw' and new.current_student_withdrawn) then
        raise exception 'current_student_locked';
    end if;
    -- A withdrawn import's student stays Declined: a corrected file puts
    -- the student on file again, and a reopening would make two of them.
    if old.current_student_withdrawn and new.status <> 'Declined' then
        raise exception 'current_student_locked';
    end if;
    if new.enrollment_year is distinct from old.enrollment_year
       or (new.class_name is distinct from old.class_name and not (privileged and path = 'move'))
       or (new.status = 'Declined' and old.status <> 'Declined' and not (privileged and path in ('remove', 'withdraw', 'refund')))
       or (new.closure is not null and old.closure is null)
       or (new.referral_code is not null and new.referral_code is distinct from old.referral_code) then
        raise exception 'current_student_locked';
    end if;
    return new;
end;
$fn$;
revoke execute on function public.guard_current_student() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Recording a refund.
-- ---------------------------------------------------------------------------

-- The checks a refund of `amount` on `refunded_on` passes, for the review
-- and the recording alike, on the child's row as it stands: open, on Lost
-- seats, and an amount up to Total paid. The inputs are checked first.
-- Returns the open lost seat. No permission check, so no API role may call
-- it.
create function public.check_school_fee_refund(lead_id uuid, amount numeric, refunded_on date, note text)
returns public.lost_seats
language plpgsql
stable
set search_path = ''
as $$
declare
    lost public.lost_seats;
    paid bigint;
begin
    if amount is null or amount <= 0 then
        raise exception 'amount_not_positive';
    end if;
    if amount <> trunc(amount) then
        raise exception 'amount_not_whole';
    end if;
    if amount > 2147483647 then
        raise exception 'amount_too_large';
    end if;
    if refunded_on is null then
        raise exception 'date_missing';
    end if;
    if refunded_on > public.tanzania_today() then
        raise exception 'date_in_future';
    end if;
    if char_length(nullif(btrim(note), '')) > 1000 then
        raise exception 'note_too_long';
    end if;

    if not exists (select 1 from public.leads l where l.id = check_school_fee_refund.lead_id) then
        raise exception 'not_found';
    end if;
    perform public.assert_lead_open(check_school_fee_refund.lead_id);

    select * into lost from public.lost_seats s
    where s.lead_id = check_school_fee_refund.lead_id and s.cleared_at is null;
    if not found then
        raise exception 'no_lost_seat';
    end if;

    select c.total_paid into paid from public.lead_fee_crossings(check_school_fee_refund.lead_id) c;
    if amount > paid then
        raise exception 'over_total_paid' using detail = jsonb_build_object('total_paid', paid)::text;
    end if;
    return lost;
end;
$$;
revoke execute on function public.check_school_fee_refund(uuid, numeric, date, text) from public, anon, authenticated, service_role;

-- record_school_fee_refund(lead, amount, refunded_on, note, request_id): the
-- school gave `amount` back on `refunded_on`. Partial refunds are allowed:
-- the school may keep part. Any refund closes the application. A retry with
-- the same request_id hands back the refund already recorded; the same id
-- with anything else in it is `request_reused`. Needs payments.record.
create function public.record_school_fee_refund(
    lead_id uuid,
    amount numeric,
    refunded_on date,
    note text,
    request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    staff uuid := public.current_staff_id();
    clean_note text := nullif(btrim(record_school_fee_refund.note), '');
    child public.leads;
    earlier public.school_fee_refunds;
    lost public.lost_seats;
    made public.school_fee_refunds;
    before_seat record;
    after_seat record;
    actor record;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.record') or staff is null then
        raise exception 'not_permitted';
    end if;
    if record_school_fee_refund.request_id is null then
        raise exception 'request_missing';
    end if;
    if record_school_fee_refund.lead_id is null then
        raise exception 'not_found';
    end if;

    -- The Family lock, then the child's row, as a payment takes them: a
    -- refund, a payment and an adjustment on one child take turns.
    perform public.lock_lead_family(record_school_fee_refund.lead_id);
    select * into child from public.leads l where l.id = record_school_fee_refund.lead_id for update;
    if not found then
        raise exception 'not_found';
    end if;

    select * into earlier from public.school_fee_refunds r where r.request_id = record_school_fee_refund.request_id;
    if found then
        if earlier.lead_id <> record_school_fee_refund.lead_id
           or earlier.amount is distinct from record_school_fee_refund.amount
           or earlier.refunded_on is distinct from record_school_fee_refund.refunded_on
           or earlier.note is distinct from clean_note then
            raise exception 'request_reused';
        end if;
        select * into after_seat from public.lead_seat_priority(child.id);
        return jsonb_build_object(
            'refund_id', earlier.id,
            'total_paid', after_seat.total_paid,
            'priority', after_seat.priority,
            'status', child.status
        );
    end if;

    lost := public.check_school_fee_refund(child.id, record_school_fee_refund.amount,
                                           record_school_fee_refund.refunded_on, clean_note);

    select * into before_seat from public.lead_seat_priority(child.id);

    insert into public.school_fee_refunds (lead_id, lost_seat_id, amount, refunded_on, note, recorded_by, request_id)
    values (
        child.id, lost.id, record_school_fee_refund.amount::integer, record_school_fee_refund.refunded_on,
        clean_note, staff, record_school_fee_refund.request_id
    )
    returning * into made;

    -- Seat priority and Enrolled follow the net Total paid, while the
    -- application is still open.
    perform public.recompute_lead_fee(child.id, 'refund');

    -- The Seat priority is derived when read; this entry records its change
    -- in the lead history beside the refund, as an adjustment's does.
    select * into after_seat from public.lead_seat_priority(child.id);
    if after_seat.priority is distinct from before_seat.priority then
        select * into actor from public.audit_actor();
        insert into public.audit_log (row_id, lead_id, action, old_values, new_values, scope, actor_kind, actor_staff_id)
        values (
            made.id,
            child.id,
            'seat_priority_changed',
            jsonb_build_object('priority', before_seat.priority),
            jsonb_build_object('priority', after_seat.priority, 'cause', 'refund'),
            'payment',
            actor.kind,
            actor.staff_id
        );
    end if;

    -- Off Lost seats as refunded, before the decline would clear it as
    -- declined.
    perform public.clear_lost_seat(child.id, 'refunded');

    -- The application closes: Declined, No seat available, the system's rule.
    select * into child from public.leads l where l.id = child.id;
    perform set_config('app.current_student_path', 'refund', true);
    update public.leads l
    set status = 'Declined',
        declined_reason = 'No seat available',
        declined_explanation = null,
        declined_at = now(),
        declined_by = staff,
        status_before_decline = child.status
    where l.id = child.id;
    perform set_config('app.current_student_path', '', true);

    return jsonb_build_object(
        'refund_id', made.id,
        'total_paid', after_seat.total_paid,
        'priority', after_seat.priority,
        'status', 'Declined'
    );
end;
$$;
revoke execute on function public.record_school_fee_refund(uuid, numeric, date, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.record_school_fee_refund(uuid, numeric, date, text, uuid) to authenticated;

-- preview_school_fee_refund(lead, amount, refunded_on): the review step.
-- The same checks as the recording; refuses as it would. Returns the refund,
-- Total paid and the Seat priority now and after, the lost seat, and that
-- the application closes. Names no child. Needs payments.record.
create function public.preview_school_fee_refund(lead_id uuid, amount numeric, refunded_on date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    lost public.lost_seats;
    now_seat record;
    after_seat record;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.record') then
        raise exception 'not_permitted';
    end if;

    lost := public.check_school_fee_refund(preview_school_fee_refund.lead_id, preview_school_fee_refund.amount,
                                           preview_school_fee_refund.refunded_on, null);

    select * into now_seat from public.lead_seat_priority(preview_school_fee_refund.lead_id);
    select * into after_seat from public.lead_seat_priority(
        preview_school_fee_refund.lead_id, -(preview_school_fee_refund.amount::integer), preview_school_fee_refund.refunded_on
    );

    return jsonb_build_object(
        'amount', preview_school_fee_refund.amount::integer,
        'refunded_on', preview_school_fee_refund.refunded_on,
        'total_paid', now_seat.total_paid,
        'total_paid_after', after_seat.total_paid,
        'priority', now_seat.priority,
        'priority_after', after_seat.priority,
        'lost_seat', jsonb_build_object(
            'id', lost.id, 'enrollment_year', lost.enrollment_year, 'class_name', lost.class_name,
            'stream_label', lost.stream_label, 'stream_takes', lost.stream_takes, 'lost_at', lost.lost_at, 'rule', lost.rule
        ),
        'status_after', 'Declined',
        'declined_reason_after', 'No seat available'
    );
end;
$$;
revoke execute on function public.preview_school_fee_refund(uuid, numeric, date) from public, anon, authenticated, service_role;
grant execute on function public.preview_school_fee_refund(uuid, numeric, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Reading a child's refunds.
-- ---------------------------------------------------------------------------

-- lead_school_fee_refunds(lead): newest first, each with who recorded it.
-- Needs payments.view.
create function public.lead_school_fee_refunds(lead_id uuid)
returns table (
    id uuid,
    amount integer,
    refunded_on date,
    note text,
    lost_seat_id uuid,
    recorded_at timestamptz,
    recorded_by_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
        raise exception 'forbidden';
    end if;
    if not exists (select 1 from public.leads l where l.id = lead_school_fee_refunds.lead_id) then
        raise exception 'not_found';
    end if;

    return query
    select r.id, r.amount, r.refunded_on, r.note, r.lost_seat_id, r.recorded_at, s.full_name
    from public.school_fee_refunds r
    left join public.staff_members s on s.id = r.recorded_by
    where r.lead_id = lead_school_fee_refunds.lead_id
    order by r.refunded_on desc, r.recorded_at desc, r.id desc;
end;
$$;
revoke execute on function public.lead_school_fee_refunds(uuid) from public, anon, authenticated, service_role;
grant execute on function public.lead_school_fee_refunds(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Who still holds the family's money.
-- ---------------------------------------------------------------------------

-- A child the school holds money for: a net Total paid above zero, or an
-- effective Pre-Form One payment, which no refund gives back. Fee waived
-- alone is no money. No permission check, so no API role may call it.
create function public.lead_holds_money(lead_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
    select coalesce((select c.total_paid from public.lead_fee_crossings(lead_holds_money.lead_id) c) > 0, false)
        or exists (
            select 1 from public.effective_school_fee_payments(lead_holds_money.lead_id) e
            where e.payment_type = 'pre_form_one_fee'
        );
$$;
revoke execute on function public.lead_holds_money(uuid) from public, anon, authenticated, service_role;

-- remove_current_student, as 20270212100100 made it: refused only while the
-- school holds money for the student (lead_holds_money).
create or replace function public.remove_current_student(lead_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
    target public.leads;
    staff_id uuid;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('current_students.manage')
       or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;

    -- The Family lock before the row, as decline_lead takes them.
    perform public.lock_lead_family(remove_current_student.lead_id);
    select * into target from public.leads l where l.id = remove_current_student.lead_id for update;
    if not found or not target.current_student then
        raise exception 'not_found';
    end if;
    perform public.assert_lead_open(target.id);
    if public.lead_holds_money(target.id) then
        raise exception 'has_payments';
    end if;

    select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

    perform set_config('app.current_student_path', 'remove', true);
    update public.leads l
    set status = 'Declined',
        declined_reason = 'Other',
        declined_explanation = 'Left the school',
        declined_at = now(),
        declined_by = staff_id,
        status_before_decline = target.status
    where l.id = target.id;
    perform set_config('app.current_student_path', '', true);
end;
$fn$;
revoke execute on function public.remove_current_student(uuid) from public, anon, authenticated, service_role;
grant execute on function public.remove_current_student(uuid) to authenticated;

-- withdraw_current_student_import, as 20270214100100 made it: a student is
-- kept only while the school holds money for them (lead_holds_money).
create or replace function public.withdraw_current_student_import(batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
    staff_id uuid;
    students uuid[];
    batch_contacts uuid[] := '{}';
    waiting_contacts uuid[] := '{}';
    fresh_batch uuid[];
    fresh_waiting uuid[];
    emptied uuid;
    first_waiting uuid;
    withdrawn_ids uuid[] := '{}';
    target public.leads;
    withdrawn integer := 0;
    kept integer := 0;
    earlier_override text;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('current_students.manage')
       or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

    perform pg_advisory_xact_lock(hashtextextended('current-student-import', 0));
    if not exists (
        select 1 from public.import_batches b
        where b.id = withdraw_current_student_import.batch_id and b.kind = 'current_students'
    ) then
        raise exception 'not_found';
    end if;

    select coalesce(array_agg(l.id order by l.id), '{}') into students
    from public.leads l
    where l.import_batch_id = withdraw_current_student_import.batch_id
      and l.current_student and not l.current_student_withdrawn;
    if cardinality(students) = 0 then
        raise exception 'nothing_to_withdraw';
    end if;

    -- The parents the file gave them, and the contacts waiting on one of
    -- those to be confirmed as their Family. Every Family lock first,
    -- sorted; then the parents' numbers, so a parent's form that arrives
    -- meanwhile waits and then finds the contact empty. A form saved before
    -- the numbers were locked may wait on a parent too, its Family not
    -- locked: read again under the numbers, and if so give every lock back
    -- and take them again with it (Greptile on #585, as lock_registration
    -- does for a Family that moved).
    loop
        select coalesce(array_agg(distinct l.guardian_contact_id), '{}') into fresh_batch
        from public.leads l
        where l.id = any (students) and l.guardian_contact_id is not null;
        batch_contacts := array(select distinct c from unnest(batch_contacts || fresh_batch) c order by 1);
        select coalesce(array_agg(g.id), '{}') into fresh_waiting
        from public.guardian_contacts g
        where g.pending_family_match_id = any (batch_contacts);
        waiting_contacts := array(select distinct c from unnest(waiting_contacts || fresh_waiting) c order by 1);
        begin
            perform public.lock_registration(waiting_contacts, students);
            perform public.lock_lead_phones(array(
                select p from public.guardian_contacts g, unnest(array[g.phone, g.whatsapp]) p
                where g.id = any (batch_contacts) and p is not null
            ));
            select coalesce(array_agg(g.id), '{}') into fresh_waiting
            from public.guardian_contacts g
            where g.pending_family_match_id = any (batch_contacts);
            select coalesce(array_agg(distinct l.guardian_contact_id), '{}') into fresh_batch
            from public.leads l
            where l.id = any (students) and l.guardian_contact_id is not null;
            if fresh_waiting <@ waiting_contacts and fresh_batch <@ batch_contacts then
                exit;
            end if;
            raise exception using errcode = 'P0113', message = 'family_moved';
        exception when sqlstate 'P0113' then
            waiting_contacts := array(select distinct c from unnest(waiting_contacts || fresh_waiting) c order by 1);
            batch_contacts := array(select distinct c from unnest(batch_contacts || fresh_batch) c order by 1);
        end;
    end loop;

    -- Then their pending reopening requests, before the rows, as an
    -- approval takes them; then the rows in id order; then the contacts, as
    -- confirm_family_match takes them.
    perform 1 from public.reopening_requests r
    where r.lead_id = any (students) and r.state = 'pending'
    order by r.id
    for update;
    perform 1 from public.leads l where l.id = any (students) order by l.id for update;
    perform 1 from public.guardian_contacts g
    where g.id = any (batch_contacts || waiting_contacts)
    order by g.id
    for update;

    perform set_config('app.current_student_path', 'withdraw', true);
    for target in
        select l.* from public.leads l where l.id = any (students) order by l.id
    loop
        if public.lead_holds_money(target.id) then
            kept := kept + 1;
            continue;
        end if;
        if target.status = 'Declined' then
            -- Removed earlier: the row is closed, and only stops counting.
            earlier_override := coalesce(current_setting('app.lead_lifecycle_override', true), '');
            perform public.set_lead_lifecycle_override('close');
            update public.leads l
            set current_student_withdrawn = true,
                guardian_contact_id = null,
                custodian_relationship = null,
                custodian_relationship_description = null
            where l.id = target.id;
            perform set_config('app.lead_lifecycle_override', earlier_override, true);
        else
            update public.leads l
            set status = 'Declined',
                declined_reason = 'Other',
                declined_explanation = 'Import withdrawn',
                declined_at = now(),
                declined_by = staff_id,
                status_before_decline = target.status,
                current_student_withdrawn = true,
                guardian_contact_id = null,
                custodian_relationship = null,
                custodian_relationship_description = null
            where l.id = target.id;
        end if;
        withdrawn_ids := withdrawn_ids || target.id;
        withdrawn := withdrawn + 1;
    end loop;
    perform set_config('app.current_student_path', '', true);

    -- A reopening asked for them can no longer be approved: it is closed here, with the reason.
    update public.reopening_requests r
    set state = 'rejected', decided_by = staff_id, decided_at = now(), rejection_reason = 'Import withdrawn'
    where r.lead_id = any (withdrawn_ids) and r.state = 'pending';

    -- A parent's contact left with no child: whoever waited on it becomes
    -- a Family of their own.
    for emptied in
        select c from unnest(batch_contacts) c
        where not exists (select 1 from public.leads l where l.guardian_contact_id = c)
        order by c
    loop
        select g.id into first_waiting
        from public.guardian_contacts g
        where g.pending_family_match_id = emptied
          and exists (select 1 from public.leads l where l.guardian_contact_id = g.id)
        order by g.created_at, g.id
        limit 1;
        if first_waiting is not null then
            update public.guardian_contacts g set pending_family_match_id = null where g.id = first_waiting;
            -- A child of that family may be closed (declined, archived): the
            -- mark is cleared on it too, as on a removed student above.
            earlier_override := coalesce(current_setting('app.lead_lifecycle_override', true), '');
            perform public.set_lead_lifecycle_override('close');
            update public.leads l
            set returning_family_joined = false
            where l.guardian_contact_id = first_waiting and l.returning_family_joined;
            perform set_config('app.lead_lifecycle_override', earlier_override, true);
        end if;
        update public.guardian_contacts g
        set pending_family_match_id = first_waiting
        where g.pending_family_match_id = emptied;
    end loop;

    -- The desks they held are free before the answer, as confirm counts them.
    perform public.flush_seat_queue();

    return jsonb_build_object('withdrawn', withdrawn, 'kept', kept);
end;
$fn$;
revoke execute on function public.withdraw_current_student_import(uuid) from public, anon, authenticated, service_role;
grant execute on function public.withdraw_current_student_import(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Follow-ups: whether a lost seat has money to give back.
-- ---------------------------------------------------------------------------

-- seat_call_queue, as 20270217100100 made it: each lost row says whether
-- the family has money to give back (`paid`: net Total paid above zero),
-- never how much, so the list offers "Wants the money back" only then.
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
                   'paid', coalesce((select c.total_paid from public.lead_fee_crossings(x.lead_id) c) > 0, false),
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
