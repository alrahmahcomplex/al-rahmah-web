-- Home's Activity log by day, students only (owner request 2026-11-28,
-- prototype HVYEGfBB17CBXUgsa3Byps v2, approved 2026-12-02), with the three
-- follow-through steps the log was waiting for: Remind the manager (#431),
-- Ask the parents for proof (#432) and Announce in group (#433).
--
-- 1. Three records, each written by one function and read by the log:
--    - discount_reminders: an Officer reminded the Admissions Manager about a
--      pending Staff child or Qualified orphan request. One per request per
--      Tanzania day (the unique key), by anyone with leads.edit.
--    - sibling_proof_asks: the parents were asked for proof that the
--      children are siblings, by WhatsApp or SMS, as a result release is
--      recorded: when the message leaves the app, not when it arrives.
--    - fee_announcements: a student's first school-fee payment of the year
--      was announced in the parents' group, by leads.edit with
--      payments.view (the group invitation's rule). One per child.
--    None changes a fee, a seat or a request, so none is audited: each row
--    already names who did it and when.
-- 2. home_activity(day, row_offset, row_limit) replaces
--    home_activity(row_offset, row_limit). It returns what happened with the
--    students on that Tanzania day, never a day after today. Each row keeps
--    its day: a task done later says who did it instead of leaving. On today
--    it also returns, after the day's rows, the tasks still open from
--    earlier days (`waiting`): pending discount requests, call backs due
--    before today, results ready to send, re-applications to review, and
--    first payments not yet announced since this migration ran.
--    Kinds gone: agent_claim and sign_in_removed (about Marketing Agents);
--    the app no longer adds its "Class is full" rows either.
--    Kinds new: checked_in, follow_up_logged, seat_call, result_sent,
--    discount_decided, refund and instalment_due.
--
-- Rollback: drop the three tables and their functions, drop
-- home_activity(date, integer, integer) and re-run home_activity from
-- 20270127120200_activity_sign_in_removed.sql.

-- ---------------------------------------------------------------------------
-- Day reads: the columns the log filters by day that had no index.
-- ---------------------------------------------------------------------------

create index follow_up_records_entered_at_idx on public.follow_up_records (entered_at) where kind = 'contact';
create index discount_requests_requested_at_idx on public.discount_requests (requested_at);
create index discount_requests_decided_at_idx on public.discount_requests (decided_at) where decided_at is not null;
create index re_applications_received_at_idx on public.re_applications (received_at);
create index seat_calls_recorded_at_idx on public.seat_calls (recorded_at);
create index school_fee_refunds_recorded_at_idx on public.school_fee_refunds (recorded_at);
create index follow_ups_due_on_idx on public.follow_ups (due_on);

-- ---------------------------------------------------------------------------
-- The three records.
-- ---------------------------------------------------------------------------

create table public.discount_reminders (
    id uuid primary key default gen_random_uuid(),
    request_id uuid not null references public.discount_requests (id),
    reminded_by uuid not null references public.staff_members (id),
    reminded_at timestamptz not null default now(),
    -- The Tanzania day of reminded_at: one reminder per request per day.
    reminded_on date not null,
    constraint discount_reminders_once_a_day unique (request_id, reminded_on)
);
comment on table public.discount_reminders is
    'An Officer reminded the Admissions Manager about a pending discount request (#431). Written by remind_discount_manager.';
create index discount_reminders_reminded_by_idx on public.discount_reminders (reminded_by);

create table public.sibling_proof_asks (
    id uuid primary key default gen_random_uuid(),
    request_id uuid not null references public.discount_requests (id),
    channel text not null check (channel in ('whatsapp', 'sms')),
    -- The approved text the message was built from.
    template_id text not null check (template_id in ('whatsapp_sibling_proof_v1', 'sms_sibling_proof_v1')),
    asked_by uuid not null references public.staff_members (id),
    asked_at timestamptz not null default now()
);
comment on table public.sibling_proof_asks is
    'The parents were asked for proof of a Sibling request (#432). Written by record_sibling_proof_ask.';
create index sibling_proof_asks_request_idx on public.sibling_proof_asks (request_id, asked_at desc);
create index sibling_proof_asks_asked_by_idx on public.sibling_proof_asks (asked_by);

create table public.fee_announcements (
    id uuid primary key default gen_random_uuid(),
    -- One announcement per child.
    lead_id uuid not null unique references public.leads (id),
    payment_id uuid not null references public.school_fee_payments (id),
    -- WhatsApp opened with the message, or the message copied.
    channel text not null check (channel in ('whatsapp', 'copy')),
    template_id text not null check (template_id = 'fee_announcement_v1'),
    announced_by uuid not null references public.staff_members (id),
    announced_at timestamptz not null default now()
);
comment on table public.fee_announcements is
    'A first school-fee payment announced in the parents'' group (#433). Written by record_fee_announcement.';
create index fee_announcements_payment_idx on public.fee_announcements (payment_id);
create index fee_announcements_announced_by_idx on public.fee_announcements (announced_by);

-- When announcing began: payments recorded before it never wait to be
-- announced, so the first day does not list every payment ever made.
create table public.fee_announcements_start (
    only_row boolean primary key default true check (only_row),
    since timestamptz not null default now()
);
insert into public.fee_announcements_start default values;

alter table public.discount_reminders enable row level security;
alter table public.sibling_proof_asks enable row level security;
alter table public.fee_announcements enable row level security;
alter table public.fee_announcements_start enable row level security;

create policy "Staff who may view leads read discount reminders"
    on public.discount_reminders for select to authenticated
    using ((select public.has_permission('leads.view')));
create policy "Staff who may view leads read sibling proof asks"
    on public.sibling_proof_asks for select to authenticated
    using ((select public.has_permission('leads.view')));
create policy "Staff who may view leads and payments read fee announcements"
    on public.fee_announcements for select to authenticated
    using ((select public.has_permission('leads.view')) and (select public.has_permission('payments.view')));
create policy "Active staff read when announcing began"
    on public.fee_announcements_start for select to authenticated
    using ((select public.is_active_staff()));

revoke insert, update, delete, truncate on public.discount_reminders from anon, authenticated, service_role;
revoke insert, update, delete, truncate on public.sibling_proof_asks from anon, authenticated, service_role;
revoke insert, update, delete, truncate on public.fee_announcements from anon, authenticated, service_role;
revoke insert, update, delete, truncate on public.fee_announcements_start from anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- first_school_fee_payment: the payment that made a child's first school-fee
-- payment of the year, as payments count now (voided ones left out, the
-- newest adjustment applied): the earliest recorded of the five school-fee
-- types. A lead is one child in one admission year, so its first is the
-- year's. Internal.
-- ---------------------------------------------------------------------------

create function public.first_school_fee_payment(lead_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
    select e.payment_id
    from public.effective_school_fee_payments(first_school_fee_payment.lead_id) e
    where e.payment_type in ('full_payment', 'initial_deposit', 'first_instalment', 'second_instalment', 'third_instalment')
    order by e.recorded_at, e.payment_id
    limit 1;
$$;
revoke execute on function public.first_school_fee_payment(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- remind_discount_manager(request_id): #431. leads.view and leads.edit (who
-- raises discount requests). The request must be pending and be a Staff
-- child or Qualified orphan request (`not_found`, `decided`, `wrong_kind`);
-- `already_reminded` when someone reminded about it today. Returns when and
-- by whom.
-- ---------------------------------------------------------------------------

create function public.remind_discount_manager(request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    request public.discount_requests;
    staff uuid;
    saved public.discount_reminders;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('leads.view')
       or not public.has_permission('leads.edit') then
        raise exception 'forbidden';
    end if;
    staff := public.current_staff_id();
    if staff is null then
        raise exception 'forbidden';
    end if;

    select * into request from public.discount_requests r where r.id = remind_discount_manager.request_id for key share;
    if not found then
        raise exception 'not_found';
    end if;
    if request.state <> 'pending' then
        raise exception 'decided';
    end if;
    if request.kind not in ('staff_child', 'qualified_orphan') then
        raise exception 'wrong_kind';
    end if;

    insert into public.discount_reminders (request_id, reminded_by, reminded_on)
    values (request.id, staff, public.tanzania_today())
    on conflict on constraint discount_reminders_once_a_day do nothing
    returning * into saved;
    if saved.id is null then
        raise exception 'already_reminded';
    end if;

    return jsonb_build_object(
        'reminded_at', saved.reminded_at,
        'reminded_by', (select s.full_name from public.staff_members s where s.id = staff)
    );
end;
$$;
revoke execute on function public.remind_discount_manager(uuid) from public, anon;
grant execute on function public.remind_discount_manager(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- sibling_proof_draft(request_id): what the proof message needs, for staff
-- who may ask (leads.view, and leads.edit or discounts.approve). The request
-- must be a pending Sibling request (`not_found`, `decided`, `wrong_kind`).
-- The number is picked as result_release_channel picks it: the contact's
-- WhatsApp if it is a Tanzanian mobile, else the direct phone, with
-- `channel` whatsapp when either is one and sms otherwise. `sms_phone` is
-- the direct phone, where an SMS goes, as Result release sends it. Records
-- nothing.
-- ---------------------------------------------------------------------------

create function public.sibling_proof_draft(request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    request public.discount_requests;
    lead_row public.leads;
    route record;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('leads.view')
       or not (public.has_permission('leads.edit') or public.has_permission('discounts.approve')) then
        raise exception 'forbidden';
    end if;

    select * into request from public.discount_requests r where r.id = sibling_proof_draft.request_id;
    if not found then
        raise exception 'not_found';
    end if;
    if request.state <> 'pending' then
        raise exception 'decided';
    end if;
    if request.kind <> 'sibling' then
        raise exception 'wrong_kind';
    end if;

    select * into lead_row from public.leads l where l.id = request.lead_id;
    select * into route from public.result_release_channel(lead_row.id);

    return jsonb_build_object(
        'lead_id', lead_row.id,
        'student_name', lead_row.student_name,
        'class_name', lead_row.class_name,
        'admission_number', lead_row.admission_number,
        'sibling_name', (select s.student_name from public.leads s where s.id = request.sibling_of_lead_id),
        'parent_name', (select g.full_name from public.guardian_contacts g where g.id = lead_row.guardian_contact_id),
        'relationship', lead_row.custodian_relationship,
        'channel', route.channel,
        'phone', route.phone,
        'sms_phone', (select c.phone from public.guardian_contacts c where c.id = lead_row.guardian_contact_id)
    );
end;
$$;
revoke execute on function public.sibling_proof_draft(uuid) from public, anon;
grant execute on function public.sibling_proof_draft(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- record_sibling_proof_ask(request_id, channel, template_id): #432, under
-- the same rule as sibling_proof_draft. `invalid` names a channel or
-- template that is not one of the two. Returns when and by whom.
-- ---------------------------------------------------------------------------

create function public.record_sibling_proof_ask(request_id uuid, channel text, template_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    request public.discount_requests;
    staff uuid;
    saved public.sibling_proof_asks;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('leads.view')
       or not (public.has_permission('leads.edit') or public.has_permission('discounts.approve')) then
        raise exception 'forbidden';
    end if;
    staff := public.current_staff_id();
    if staff is null then
        raise exception 'forbidden';
    end if;
    if record_sibling_proof_ask.channel is null or record_sibling_proof_ask.channel not in ('whatsapp', 'sms') then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'channel')::text;
    end if;
    if record_sibling_proof_ask.template_id is distinct from record_sibling_proof_ask.channel || '_sibling_proof_v1' then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'template_id')::text;
    end if;

    select * into request from public.discount_requests r where r.id = record_sibling_proof_ask.request_id for key share;
    if not found then
        raise exception 'not_found';
    end if;
    if request.state <> 'pending' then
        raise exception 'decided';
    end if;
    if request.kind <> 'sibling' then
        raise exception 'wrong_kind';
    end if;

    insert into public.sibling_proof_asks (request_id, channel, template_id, asked_by)
    values (request.id, record_sibling_proof_ask.channel, record_sibling_proof_ask.template_id, staff)
    returning * into saved;

    return jsonb_build_object(
        'asked_at', saved.asked_at,
        'asked_by', (select s.full_name from public.staff_members s where s.id = staff)
    );
end;
$$;
revoke execute on function public.record_sibling_proof_ask(uuid, text, text) from public, anon;
grant execute on function public.record_sibling_proof_ask(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- record_fee_announcement(payment_id, channel, template_id): #433. leads.view,
-- leads.edit and payments.view, the group invitation's rule. The payment
-- must be its child's first school-fee payment of the year as payments
-- count now (`not_found`, `not_first`), the child's application open
-- (`lead_closed`), recorded since announcing began (`before_announcing`:
-- families paid before then were welcomed by hand), the child new to the
-- school (`current_student`: a
-- returning student is not welcomed, as the group invitation leaves them
-- out), and the child not yet announced (`already_announced`).
-- Returns when and by whom.
-- ---------------------------------------------------------------------------

create function public.record_fee_announcement(payment_id uuid, channel text, template_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    payment public.school_fee_payments;
    staff uuid;
    saved public.fee_announcements;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('leads.view')
       or not public.has_permission('leads.edit')
       or not public.has_permission('payments.view') then
        raise exception 'forbidden';
    end if;
    staff := public.current_staff_id();
    if staff is null then
        raise exception 'forbidden';
    end if;
    if record_fee_announcement.channel is null or record_fee_announcement.channel not in ('whatsapp', 'copy') then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'channel')::text;
    end if;
    if record_fee_announcement.template_id is distinct from 'fee_announcement_v1' then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'template_id')::text;
    end if;

    select * into payment from public.school_fee_payments p where p.id = record_fee_announcement.payment_id;
    if not found then
        raise exception 'not_found';
    end if;
    -- The lead's row is locked here, so two announcements of one child, or
    -- an announcement beside an adjustment of its payments, take turns.
    perform 1 from public.leads l where l.id = payment.lead_id for key share;
    perform public.assert_lead_open(payment.lead_id);
    if payment.recorded_at < (select s.since from public.fee_announcements_start s) then
        raise exception 'before_announcing';
    end if;
    if exists (select 1 from public.leads l where l.id = payment.lead_id and l.current_student) then
        raise exception 'current_student';
    end if;
    if public.first_school_fee_payment(payment.lead_id) is distinct from payment.id then
        raise exception 'not_first';
    end if;

    insert into public.fee_announcements (lead_id, payment_id, channel, template_id, announced_by)
    values (payment.lead_id, payment.id, record_fee_announcement.channel, record_fee_announcement.template_id, staff)
    on conflict (lead_id) do nothing
    returning * into saved;
    if saved.id is null then
        raise exception 'already_announced';
    end if;

    return jsonb_build_object(
        'announced_at', saved.announced_at,
        'announced_by', (select s.full_name from public.staff_members s where s.id = staff)
    );
end;
$$;
revoke execute on function public.record_fee_announcement(uuid, text, text) from public, anon;
grant execute on function public.record_fee_announcement(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- instalment_due_counts(schedule_year, instalment): on an instalment's due
-- date, how many students of that year still owe it. A student is a child of
-- the year whose application is open and who has paid something (net of
-- refunds), or a current student; one owes the instalment when their net
-- Total paid is below the School fee's shares due by then (the first; the
-- first and second; the whole fee). Internal.
--
-- Leads that are neither current students nor paid are left out before any
-- fee is read: lead_seat_priority and lead_fee_amounts run per lead, and
-- an unpaid applicant's total is 0 (a Pre-Form One fee is not counted), as
-- 20270225100100_fast_seat_reads does for the seat reads.
-- ---------------------------------------------------------------------------

create function public.instalment_due_counts(schedule_year integer, instalment text, out students integer, out owing integer)
language sql
stable
set search_path = ''
as $$
    with candidates as materialized (
        select l.id, coalesce(l.current_student, false) as current_student,
               exists (
                   select 1 from public.school_fee_payments p
                   where p.lead_id = l.id and p.payment_type <> 'pre_form_one_fee'
               ) as paid
        from public.leads l
        where l.enrollment_year = instalment_due_counts.schedule_year
          and l.status <> 'Declined'
          and l.closure is null
          and not coalesce(l.current_student_withdrawn, false)
    ),
    year_students as (
        select c.id, p.total_paid, f.first_amount, f.second_amount, f.school_fee
        from (select * from candidates c where c.current_student or c.paid offset 0) c
        left join lateral (
            -- Read only for a paid lead (offset 0 keeps the gate before the call).
            select sp.total_paid from public.lead_seat_priority(c.id) sp where c.paid offset 0
        ) p on true
        cross join lateral public.lead_fee_amounts(c.id) f
        where (coalesce(p.total_paid, 0) > 0 or c.current_student)
          and f.has_schedule
    )
    select
        count(*)::integer,
        count(*) filter (where coalesce(y.total_paid, 0) < case instalment_due_counts.instalment
            when 'first' then y.first_amount
            when 'second' then y.first_amount + y.second_amount
            else y.school_fee
        end)::integer
    from year_students y;
$$;
revoke execute on function public.instalment_due_counts(integer, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- home_activity(day, row_offset, row_limit). Security definer: every kind
-- needs leads.view, and payments, refunds and instalments also
-- payments.view. One exception to the tables' row-level security: checked_in
-- and result_sent read audit_log, which only audit.view may read, and show
-- leads.view staff only the fields their rows show (who checked in or sent,
-- and the result, score and channel the record already shows). The owner
-- approved these rows (prototype HVYEGfBB17CBXUgsa3Byps). It returns no
-- phone numbers. Rows come as
-- { kind, id, at, all_day, dated, waiting, ...the kind's fields }, the
-- day's rows first (all-day rows, then dated ones, then by time), then on
-- today the waiting rows, oldest first. A first payment waits to be announced
-- only for staff who may announce it. `invalid` for a day after today.
-- ---------------------------------------------------------------------------

drop function public.home_activity(integer, integer);

create function public.home_activity(day date, row_offset integer, row_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    today date := public.tanzania_today();
    is_today boolean;
    day_start timestamptz;
    day_end timestamptz;
    week_start timestamptz;
    announce_from timestamptz;
    sees_payments boolean;
    -- Who may announce a first payment (#433): only they see one still waiting.
    announces boolean;
    ready jsonb := '[]'::jsonb;
    result jsonb;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    sees_payments := public.has_permission('payments.view');
    announces := sees_payments and public.has_permission('leads.edit');
    if home_activity.day is null or home_activity.day > today then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'day')::text;
    end if;
    if row_offset is null or row_offset < 0 then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'row_offset')::text;
    end if;
    if row_limit is null or row_limit < 1 or row_limit > 100 then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'row_limit')::text;
    end if;
    is_today := home_activity.day = today;
    day_start := (home_activity.day::timestamp at time zone 'Africa/Dar_es_Salaam');
    day_end := ((home_activity.day + 1)::timestamp at time zone 'Africa/Dar_es_Salaam');
    week_start := ((today - 7)::timestamp at time zone 'Africa/Dar_es_Salaam');
    select s.since into announce_from from public.fee_announcements_start s;

    -- Results to send: of an open lead's interviews with a result and the fee
    -- Paid, the ones interview_release_status calls ready (the lead's current
    -- interview, never sent or changed since). On their interview day, and
    -- on today when the interview was earlier.
    select coalesce(jsonb_agg(jsonb_build_object(
               'interview_id', st.interview_id,
               'changed_since_sent', st.changed_since_sent
           )), '[]'::jsonb)
    into ready
    from public.interview_release_status(array(
        select c.id
        from public.interviews c
        join public.leads cl on cl.id = c.lead
        where c.result is not null
          and c.fee_status = 'Paid'
          and cl.status <> 'Declined'
          and cl.closure is null
          and (c.interview_date = home_activity.day or (is_today and c.interview_date < today))
    )) st
    where st.ready_to_send;

    with
    -- Today only: an Admission form sent in the 7 days before today whose
    -- children are still Applied and open.
    form_week as (
        select s.submission_key, s.created_at as sent_at, l.*
        from public.admission_submissions s
        cross join lateral jsonb_each(s.outcomes) o
        join public.leads l on l.id = (o.value ->> 'lead_id')::uuid
        where is_today
          and s.created_at >= week_start
          and o.value ->> 'result' = 'created'
    ),
    expected as (
        select
            true as all_day, false as dated, false as waiting,
            min(c.sent_at) as at,
            'expected'::text as kind,
            c.submission_key::text as id,
            jsonb_build_object(
                'sent_on', (min(c.sent_at) at time zone 'Africa/Dar_es_Salaam')::date,
                'children', jsonb_agg(jsonb_build_object(
                    'lead_id', c.id,
                    'admission_number', c.admission_number,
                    'student_name', c.student_name,
                    'class_name', c.class_name
                ) order by c.created_at, c.id)
            ) as body
        from form_week c
        where c.sent_at < day_start
          and c.created_at < day_start
          and c.status = 'Applied'
          and c.closure is null
        group by c.submission_key
    ),
    -- The Admission form's children made that day, with the first call
    -- recorded for each since.
    new_application as (
        select
            false, false, false, l.created_at, 'new_application'::text, l.id::text,
            jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'referral_code', l.referral_code,
                'status', l.status,
                'closure', l.closure,
                'called_by', called.full_name,
                'called_at', called.contacted_at
            )
        from public.admission_submissions s
        cross join lateral jsonb_each(s.outcomes) o
        join public.leads l on l.id = (o.value ->> 'lead_id')::uuid
        left join lateral (
            select r.contacted_at, m.full_name
            from public.follow_up_records r
            left join public.staff_members m on m.id = r.contacted_by
            where r.lead_id = l.id and r.kind = 'contact'
            order by r.entered_at, r.id
            limit 1
        ) called on true
        where s.created_at >= day_start - interval '1 day'
          and s.created_at < day_end
          and o.value ->> 'result' = 'created'
          and l.created_at >= day_start
          and l.created_at < day_end
    ),
    -- A child the desk checked in that day: the record became Visited, or
    -- staff registered the child at the desk as Visited.
    checked_in as (
        select
            false, false, false, a.created_at, 'checked_in'::text, a.id::text,
            jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'registered', a.action = 'insert',
                'checked_in_by', m.full_name
            )
        from public.audit_log a
        join public.leads l on l.id = a.row_id
        left join public.staff_members m on m.id = a.actor_staff_id
        where a.created_at >= day_start
          and a.created_at < day_end
          and a.table_name = 'leads'
          and a.action in ('insert', 'update')
          and a.actor_kind = 'staff'
          and a.new_values ->> 'status' = 'Visited'
          -- A visit moves an applicant from Applied. A reopened Declined
          -- record, or an Enrolled one whose payment was voided, did not visit.
          and (a.action = 'insert' or a.old_values ->> 'status' = 'Applied')
          -- A workbook import is not a visit.
          and not (a.action = 'insert' and l.import_batch_id is not null)
    ),
    -- Calls and visits staff recorded that day.
    follow_up_logged as (
        select
            false, false, false, r.entered_at, 'follow_up_logged'::text, r.id::text,
            jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'method', r.method,
                'comment', r.comment,
                'contacted_by', m.full_name,
                'relationship', l.custodian_relationship,
                'relationship_description', l.custodian_relationship_description
            )
        from public.follow_up_records r
        join public.leads l on l.id = r.lead_id
        left join public.staff_members m on m.id = r.contacted_by
        where r.kind = 'contact'
          and r.entered_at >= day_start
          and r.entered_at < day_end
    ),
    -- Calls about an orange or a lost seat recorded that day (#590).
    seat_call as (
        select
            false, false, false, c.recorded_at, 'seat_call'::text, c.id::text,
            jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'call', c.kind,
                'outcome', c.outcome,
                'promised_on', c.promised_on,
                'note', c.note,
                'called_by', m.full_name
            )
        from public.seat_calls c
        join public.leads l on l.id = c.lead_id
        left join public.staff_members m on m.id = c.called_by
        where c.recorded_at >= day_start
          and c.recorded_at < day_end
    ),
    -- Open call backs due that day; on today also those due before.
    call_back as (
        select
            false, true, q.due_on < home_activity.day,
            (q.due_on::timestamp at time zone 'Africa/Dar_es_Salaam'), 'call_back'::text, q.follow_up_id::text,
            jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'due_on', q.due_on,
                'note', q.note,
                'custodian_name', g.full_name,
                'relationship', l.custodian_relationship,
                'relationship_description', l.custodian_relationship_description
            )
        from public.open_follow_ups() q
        join public.leads l on l.id = q.lead_id
        join public.guardian_contacts g on g.id = l.guardian_contact_id
        where q.due_on = home_activity.day or (is_today and q.due_on < today)
    ),
    -- Call backs due that day that staff made, saying who called and when.
    call_back_done as (
        select
            false, true, false,
            (f.due_on::timestamp at time zone 'Africa/Dar_es_Salaam'), 'call_back'::text, f.id::text,
            jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'due_on', f.due_on,
                'note', f.note,
                'custodian_name', g.full_name,
                'relationship', l.custodian_relationship,
                'relationship_description', l.custodian_relationship_description,
                'called_by', m.full_name,
                'called_at', r.contacted_at
            )
        from public.follow_ups f
        join public.follow_up_records r on r.follow_up_id = f.id and r.kind = 'contact'
        join public.leads l on l.id = f.lead_id
        join public.guardian_contacts g on g.id = l.guardian_contact_id
        left join public.staff_members m on m.id = r.contacted_by
        where f.due_on = home_activity.day
    ),
    result_ready as (
        select
            false, true, i.interview_date < home_activity.day,
            (i.interview_date::timestamp at time zone 'Africa/Dar_es_Salaam'), 'result_ready'::text, i.id::text,
            jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'interview_date', i.interview_date,
                'result', i.result,
                'score', i.score,
                'changed_since_sent', st.changed_since_sent
            )
        from jsonb_to_recordset(ready) as st (interview_id uuid, changed_since_sent boolean)
        join public.interviews i on i.id = st.interview_id
        join public.leads l on l.id = i.lead
    ),
    -- Results released that day, as the release recorded them.
    result_sent as (
        select
            false, false, false, a.created_at, 'result_sent'::text, a.id::text,
            jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'result', a.new_values ->> 'result',
                'score', (a.new_values ->> 'score')::numeric,
                'channel', a.new_values ->> 'channel',
                'sent_by', m.full_name,
                'relationship', l.custodian_relationship,
                'relationship_description', l.custodian_relationship_description
            )
        from public.audit_log a
        join public.leads l on l.id = a.lead_id
        left join public.staff_members m on m.id = a.actor_staff_id
        where a.action = 'result_released'
          and a.created_at >= day_start
          and a.created_at < day_end
    ),
    -- Discount requests made that day, as they stand now; on today also the
    -- ones still pending from before.
    discount_request as (
        select
            false, false, r.requested_at < day_start, r.requested_at, 'discount_request'::text, r.id::text,
            jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'discount', r.kind,
                'note', r.note,
                'requested_by', requester.full_name,
                'state', r.state,
                'decided_by', decider.full_name,
                'decided_at', r.decided_at,
                'sibling_name', sibling.student_name,
                'reminded_by', reminder.full_name,
                'reminded_at', reminder.reminded_at,
                'asked_by', ask.full_name,
                'asked_at', ask.asked_at
            )
        from public.discount_requests r
        join public.leads l on l.id = r.lead_id
        left join public.staff_members requester on requester.id = r.requested_by
        left join public.staff_members decider on decider.id = r.decided_by
        left join public.leads sibling on sibling.id = r.sibling_of_lead_id
        left join lateral (
            select d.reminded_at, m.full_name
            from public.discount_reminders d
            join public.staff_members m on m.id = d.reminded_by
            where d.request_id = r.id
            order by d.reminded_at desc
            limit 1
        ) reminder on true
        left join lateral (
            select k.asked_at, m.full_name
            from public.sibling_proof_asks k
            join public.staff_members m on m.id = k.asked_by
            where k.request_id = r.id
            order by k.asked_at desc
            limit 1
        ) ask on true
        where (r.requested_at >= day_start and r.requested_at < day_end)
           or (is_today and r.state = 'pending' and r.requested_at < day_start)
    ),
    -- Discount requests granted or refused that day.
    discount_decided as (
        select
            false, false, false, r.decided_at, 'discount_decided'::text, r.id::text,
            jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'discount', r.kind,
                'state', r.state,
                'decided_by', decider.full_name,
                'refusal_reason', r.refusal_reason
            )
        from public.discount_requests r
        join public.leads l on l.id = r.lead_id
        left join public.staff_members decider on decider.id = r.decided_by
        where r.decided_at >= day_start
          and r.decided_at < day_end
          and r.state in ('granted', 'refused')
    ),
    re_application as (
        select
            false, false, r.received_at < day_start, r.received_at, 're_application'::text, r.id::text,
            jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'asked_class', r.class_name,
                'differing_fields', to_jsonb(r.differing_fields),
                'reviewed_by', reviewer.full_name,
                'reviewed_at', r.reviewed_at
            )
        from public.re_applications r
        join public.leads l on l.id = r.lead_id
        left join public.staff_members reviewer on reviewer.id = r.reviewed_by
        where (r.received_at >= day_start and r.received_at < day_end)
           or (is_today and r.reviewed_at is null and r.received_at < day_start)
    ),
    -- School-fee payments recorded that day, as they count now; on today
    -- also the first payments not yet announced since announcing began.
    payment as (
        select p.*, l.student_name, l.admission_number, l.class_name, l.gender, l.status as lead_status, l.closure as lead_closure,
               coalesce(l.current_student, false) as current_student,
               coalesce(a.payment_type, p.payment_type) as counted_type,
               case when a.id is null then p.amount else a.amount end as counted_amount,
               p.id = public.first_school_fee_payment(p.lead_id) as first
        from public.school_fee_payments p
        join public.leads l on l.id = p.lead_id
        left join lateral (
            select x.id, x.voided, x.payment_type, x.amount
            from public.payment_adjustments x
            where x.payment_id = p.id
            order by x.sequence desc
            limit 1
        ) a on true
        where sees_payments
          and not coalesce(a.voided, false)
          and coalesce(a.payment_type, p.payment_type) in
              ('full_payment', 'initial_deposit', 'first_instalment', 'second_instalment', 'third_instalment')
          and ((p.recorded_at >= day_start and p.recorded_at < day_end)
               or (is_today and announces and p.recorded_at < day_start and p.recorded_at >= announce_from
                   and not coalesce(l.current_student, false)
                   and not exists (select 1 from public.fee_announcements f where f.lead_id = p.lead_id)
                   -- Only the child's earliest school-fee payment, as payments
                   -- count now (newest adjustment, voided ones left out), can be
                   -- its first, so a later instalment is not asked about.
                   and not exists (
                       select 1 from public.school_fee_payments e
                       left join lateral (
                           select v.voided, v.payment_type
                           from public.payment_adjustments v
                           where v.payment_id = e.id
                           order by v.sequence desc
                           limit 1
                       ) ea on true
                       where e.lead_id = p.lead_id
                         and (e.recorded_at, e.id) < (p.recorded_at, p.id)
                         and not coalesce(ea.voided, false)
                         and coalesce(ea.payment_type, e.payment_type) in
                             ('full_payment', 'initial_deposit', 'first_instalment', 'second_instalment', 'third_instalment')
                   )))
    ),
    fee_paid as (
        select
            false, false, p.recorded_at < day_start, p.recorded_at, 'fee_paid'::text, p.id::text,
            jsonb_build_object(
                'lead_id', p.lead_id,
                'admission_number', p.admission_number,
                'student_name', p.student_name,
                'class_name', p.class_name,
                'payment_type', p.counted_type,
                'amount', p.counted_amount,
                'recorded_by', recorder.full_name,
                'first', p.first,
                'open', p.lead_status <> 'Declined' and p.lead_closure is null,
                'current_student', p.current_student,
                'before_announcing', p.recorded_at < announce_from,
                'gender', p.gender,
                'seat', case when p.first then seat.stream end,
                'announced_by', announcer.full_name,
                'announced_at', f.announced_at
            )
        from payment p
        left join public.staff_members recorder on recorder.id = p.recorded_by
        left join public.fee_announcements f on f.lead_id = p.lead_id and p.first
        left join public.staff_members announcer on announcer.id = f.announced_by
        left join lateral (
            select s.class_name::text || coalesce(' ' || s.label, '') as stream
            from public.seat_placements sp
            join public.streams s on s.id = sp.stream_id
            where sp.lead_id = p.lead_id
        ) seat on true
        where p.recorded_at >= day_start
           or (p.first and not p.current_student and p.lead_status <> 'Declined' and p.lead_closure is null)
    ),
    refund as (
        select
            false, false, false, r.recorded_at, 'refund'::text, r.id::text,
            jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'amount', r.amount,
                'note', r.note,
                'recorded_by', m.full_name
            )
        from public.school_fee_refunds r
        join public.leads l on l.id = r.lead_id
        left join public.staff_members m on m.id = r.recorded_by
        where sees_payments
          and r.recorded_at >= day_start
          and r.recorded_at < day_end
    ),
    -- One row for each instalment of a Fee schedule due that day, for a
    -- year with students to ask.
    instalment_due as (
        select
            true, true, false, day_start, 'instalment_due'::text, s.enrollment_year::text || ':' || due.instalment,
            jsonb_build_object(
                'enrollment_year', s.enrollment_year,
                'instalment', due.instalment,
                'students', counts.students,
                'owing', counts.owing
            )
        from public.fee_schedules s
        cross join lateral (values ('first', s.first_due), ('second', s.second_due), ('third', s.third_due)) due (instalment, due_on)
        cross join lateral public.instalment_due_counts(s.enrollment_year, due.instalment) counts
        where sees_payments
          and due.due_on = home_activity.day
          and counts.students > 0
    ),
    activity (all_day, dated, waiting, at, kind, id, body) as (
        select * from expected
        union all select * from new_application
        union all select * from checked_in
        union all select * from follow_up_logged
        union all select * from seat_call
        union all select * from call_back
        union all select * from call_back_done
        union all select * from result_ready
        union all select * from result_sent
        union all select * from discount_request
        union all select * from discount_decided
        union all select * from re_application
        union all select * from fee_paid
        union all select * from refund
        union all select * from instalment_due
    ),
    ordered as (
        select a.*, count(*) over () as total,
               row_number() over (order by a.waiting, a.all_day desc, a.dated desc, a.at, a.kind, a.id) as position
        from activity a
    )
    select jsonb_build_object(
        'total', coalesce(max(o.total), 0),
        'rows', coalesce(
            jsonb_agg(
                jsonb_build_object('kind', o.kind, 'id', o.id, 'all_day', o.all_day, 'dated', o.dated, 'waiting', o.waiting, 'at', o.at) || o.body
                order by o.position
            ) filter (where o.position > row_offset and o.position <= row_offset::bigint + row_limit),
            '[]'::jsonb
        )
    )
    into result
    from ordered o;

    return result;
end;
$function$;

revoke execute on function public.home_activity(date, integer, integer) from public, anon;
grant execute on function public.home_activity(date, integer, integer) to authenticated;
