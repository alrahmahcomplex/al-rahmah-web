-- Delete records 2/4 (#646, spec #644, ADR 0012): delete a student.
--
--   1. History pointers from other students stay as ids pointing at nothing:
--      the foreign keys of lost_seats.taken_by_lead_id and
--      taken_by_payment_id, discount_requests.sibling_of_lead_id and
--      re_applications.not_this_child_lead_id go (the registry lists them as
--      dangling).
--   2. A new cause, student_deleted, for the sibling recompute and the seats
--      a deleted student frees ("Because: a brother or sister's record was
--      deleted", #648).
--   3. The seat queue's flush and the daily retry skip a child no longer on
--      file.
--   4. delete_student(lead_id, reason, confirm, dry_run): the student and
--      everything about them, in one transaction, leaving one audit line.
--      A dry run answers what would go and rolls everything back.
--
-- Supabase runs these statements one by one, outside a transaction, so the
-- constraint changes are one block; the functions follow as create or
-- replace.

do $migration$
begin
    alter table public.lost_seats drop constraint lost_seats_taken_by_lead_id_fkey;
    alter table public.lost_seats drop constraint lost_seats_taken_by_payment_id_fkey;
    alter table public.discount_requests drop constraint discount_requests_sibling_of_lead_id_fkey;
    alter table public.re_applications drop constraint re_applications_not_this_child_lead_id_fkey;

    alter table public.lead_fee_profiles
        drop constraint lead_fee_profiles_recompute_cause_check,
        add constraint lead_fee_profiles_recompute_cause_check check (recompute_cause in (
            'payment', 'payment_adjustment', 'discount', 'fee_schedule', 'lead_details', 'family',
            'academic_year_start', 'reopening', 'sibling', 'prior_sibling', 'refund', 'student_deleted'
        ));
    alter table public.lead_sibling_results
        drop constraint lead_sibling_results_cause_check,
        add constraint lead_sibling_results_cause_check check (cause in (
            'payment', 'payment_adjustment', 'discount', 'fee_schedule', 'lead_details', 'family',
            'academic_year_start', 'reopening', 'sibling', 'prior_sibling', 'migration', 'lead_created',
            'enrolled', 'grants_resumed', 'left_legacy', 'refund', 'student_deleted'
        ));
    alter table public.sibling_group_members
        drop constraint sibling_group_members_cause_check,
        add constraint sibling_group_members_cause_check check (cause in (
            'migration', 'lead_created', 'family', 'sibling_link', 'merge', 'father_name', 'sibling_request',
            'registration', 'visit_completion', 'student_deleted'
        ));

    comment on column public.seat_sync_queue.lead_id is
        'The child to place. No foreign key: a deleted student''s row may still be queued by a transaction that ran beside the delete; the flush and the daily retry skip a child no longer on file (#646).';
end;
$migration$;

-- ---------------------------------------------------------------------------
-- recompute_lead_fee, as 20270219100100_school_fee_refunds.sql made it,
-- taking the cause student_deleted. Signature and grants unchanged.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.recompute_lead_fee(lead_id uuid, cause text, as_of date DEFAULT NULL::date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        'sibling', 'prior_sibling', 'refund', 'student_deleted'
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
$function$;

-- ---------------------------------------------------------------------------
-- flush_seat_queue and run_seat_retries, as 20270107100100_streams_block.sql
-- made them, reconciling only children still on file. Signatures and grants
-- unchanged.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.flush_seat_queue()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        queued record;
        own uuid[] := '{}';
        causes jsonb := '{}'::jsonb;
        actor_kind text;
        actor_staff uuid;
        retries uuid[];
        retry_keys text[];
        retry_classes text[];
        pair record;
        touched integer;
    begin
        if not exists (select 1 from public.seat_sync_queue q where not q.retry) then
            return 0;
        end if;

        -- The audit rows written after the seat lock name a staff actor;
        -- their key check must not wait then.
        perform 1 from public.staff_members s
        where s.id = (select a.staff_id from public.audit_actor() a)
           or s.id in (select q.actor_staff_id from public.seat_sync_queue q where not q.retry)
        order by s.id
        for key share;

        perform public.seat_lock();

        for queued in
            delete from public.seat_sync_queue q where not q.retry
            returning q.lead_id, q.cause, q.actor_kind, q.actor_staff_id, q.id
        loop
            own := own || queued.lead_id;
            causes := causes || jsonb_build_object(queued.lead_id::text, queued.cause);
            actor_kind := coalesce(actor_kind, queued.actor_kind);
            actor_staff := coalesce(actor_staff, queued.actor_staff_id);
        end loop;
        if cardinality(own) = 0 then
            return 0;
        end if;
        -- A deleted student's row comes out of the queue with nothing to do
        -- (#646): only children still on file are reconciled.
        own := array(select o from unnest(own) o where exists (select 1 from public.leads l where l.id = o));

        with gone as (
            delete from public.seat_sync_queue q where q.retry
            returning q.lead_id, q.retry_year, q.retry_class, q.for_request
        )
        -- A request's retry has its class reconciled like any other, and is
        -- left out of the keys that keep a child's turn.
        select coalesce(array_agg(g.lead_id), '{}'),
               coalesce(array_agg(g.lead_id::text || '|' || g.retry_year || '|' || g.retry_class)
                        filter (where not g.for_request), '{}'),
               coalesce(array_agg(g.lead_id::text || '|' || g.retry_year || '|' || g.retry_class), '{}')
        into retries, retry_keys, retry_classes
        from gone g
        where exists (select 1 from public.leads l where l.id = g.lead_id);

        -- Some blocks clear their actor before the commit: the queue kept it.
        if (select a.kind from public.audit_actor() a) is null and actor_kind is not null then
            perform set_config('audit.actor_kind', actor_kind, true);
            perform set_config('audit.actor_staff_id', coalesce(actor_staff::text, ''), true);
        end if;

        touched := 0;
        for pair in
            select c.enrollment_year, c.class_name from public.seat_classes_of(own || retries) c
            union
            select split_part(k, '|', 2)::integer, split_part(k, '|', 3)::public.lead_class from unnest(retry_classes) k
            order by 1, 2
        loop
            perform public.reconcile_class_seats(pair.enrollment_year, pair.class_name, causes, 'seat_freed', retry_keys);
            touched := touched + 1;
        end loop;

        return cardinality(own);
    end;
    $function$;

CREATE OR REPLACE FUNCTION public.run_seat_retries()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        retries uuid[];
        retry_keys text[];
        retry_classes text[];
        pair record;
    begin
        if not exists (select 1 from public.seat_sync_queue q where q.retry) then
            return 0;
        end if;
        perform public.set_audit_actor('system');
        perform public.seat_lock();
        with gone as (
            delete from public.seat_sync_queue q where q.retry
            returning q.lead_id, q.retry_year, q.retry_class, q.for_request
        )
        -- A request's retry has its class reconciled like any other, and is
        -- left out of the keys that keep a child's turn.
        select coalesce(array_agg(g.lead_id), '{}'),
               coalesce(array_agg(g.lead_id::text || '|' || g.retry_year || '|' || g.retry_class)
                        filter (where not g.for_request), '{}'),
               coalesce(array_agg(g.lead_id::text || '|' || g.retry_year || '|' || g.retry_class), '{}')
        into retries, retry_keys, retry_classes
        from gone g
        where exists (select 1 from public.leads l where l.id = g.lead_id);
        for pair in
            select c.enrollment_year, c.class_name from public.seat_classes_of(retries) c
            union
            select split_part(k, '|', 2)::integer, split_part(k, '|', 3)::public.lead_class from unnest(retry_classes) k
            order by 1, 2
        loop
            perform public.reconcile_class_seats(pair.enrollment_year, pair.class_name, '{}'::jsonb, 'seat_freed', retry_keys);
        end loop;
        return cardinality(retries);
    end;
    $function$;

-- ---------------------------------------------------------------------------
-- Deleting a student.
-- ---------------------------------------------------------------------------

-- Who a student's delete writes or recomputes, besides the student: the
-- members of their sibling group, the children on their parent's contact,
-- the children whose "Sibling of" or pending Sibling request names them, and
-- the children on contacts waiting to be matched to their parent's contact;
-- and the contacts it may change: the parent's and those waiting on it.
-- delete_student locks the Families of all of them before any row. Internal.
create or replace function public.student_delete_reach(lead_id uuid, out leads uuid[], out contacts uuid[])
language sql
stable
set search_path = ''
as $$
    with target as (
        select l.id, l.guardian_contact_id from public.leads l where l.id = student_delete_reach.lead_id
    ),
    own_group as (
        select m.group_id from public.sibling_group_members m join target t on t.id = m.lead_id where m.group_id is not null
    ),
    waiting as (
        select g.id from public.guardian_contacts g join target t on g.pending_family_match_id = t.guardian_contact_id
    )
    select
        array(
            select distinct x.id
            from (
                select t.id from target t
                union select m.lead_id from public.sibling_group_members m where m.group_id in (select o.group_id from own_group o)
                union select l.id from public.leads l join target t on l.guardian_contact_id = t.guardian_contact_id
                union select m.lead_id from public.sibling_group_members m join target t on m.sibling_of_lead_id = t.id
                union select r.lead_id from public.discount_requests r join target t on r.sibling_of_lead_id = t.id where r.state = 'pending'
                union select l.id from public.leads l where l.guardian_contact_id in (select w.id from waiting w)
            ) x
            where x.id is not null
            order by x.id
        ),
        array(
            select distinct c.id
            from (select t.guardian_contact_id as id from target t union select w.id from waiting w) c
            where c.id is not null
            order by c.id
        );
$$;

revoke execute on function public.student_delete_reach(uuid) from public, anon, authenticated, service_role;

-- Deletes a student for good (#644, ADR 0012): the lead and everything about
-- them, money included. Needs records.delete and leads.view, and a student
-- the caller can see (require_lead_access): not_permitted, not_found,
-- no_access, and already_deleted for one of a school the caller sees. Then the reason (reason_required,
-- reason_too_long) and the student's name typed as it shows
-- (confirm_mismatch), unless this is a dry run. All before any lock, and
-- reach and the name again on the locked row.
--
-- Locks, in ADR 7/8's order: every Family the delete touches (the student's,
-- their sibling group's, and those of the children whose pointers it
-- clears), read again until the set holds still; the student's row and the
-- contacts it may change; key share on the year's fee schedule and the
-- staff row; the seat lock last. A lock it waits 3 seconds for, a deadlock
-- or a Family another transaction holds answers busy, and nothing changes.
--
-- What other students keep: a Sibling request still pending that names the
-- student is withdrawn (left_group); "Sibling of" and the group's full payer
-- are cleared and the group's fees recomputed; an invitation the student's
-- message also sent to brothers and sisters is copied onto the first of
-- them; a lost seat, a decided request or a moved form naming the student
-- keeps the id. The parent's contact goes when no other child is on it; a
-- contact waiting on it becomes a Family of its own. A form submission goes
-- once none of its children is on file; one on the parent that still names
-- a child on file stays without the parent. The seat goes to the next child waiting. The
-- Admission Number is never given out again.
--
-- Answers what goes and what stays: {kind, name, confirm_text, identity,
-- blocked, deleted[], used_by[], kept[]}, money only with payments.view and a
-- brother or sister in a school the caller can't see as name and class
-- only. A dry run answers the same, takes no seat lock and changes nothing;
-- a delete adds audit_id, its one audit line.
create or replace function public.delete_student(lead_id uuid, reason text, confirm text, dry_run boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
    trial boolean := coalesce(delete_student.dry_run, false);
    sees_money boolean;
    target public.leads;
    staff_id uuid;
    previous text;
    reach record;
    fam record;
    read_reach record;
    read_fam record;
    own_group uuid;
    contact public.guardian_contacts;
    contact_goes boolean := false;
    sharing jsonb := '[]'::jsonb;
    siblings jsonb := '[]'::jsonb;
    sibling jsonb;
    fee_after integer;
    groups_to_recompute uuid[];
    one_group uuid;
    seat_years jsonb;
    seat_class record;
    paid record;
    refunds record;
    interview_paid bigint;
    holder_kind text;
    holder_name text;
    seat_year integer;
    seat_class_name public.lead_class;
    seat_label text;
    seat_waiting boolean;
    has_seat boolean := false;
    counts jsonb;
    entered_by text;
    emptied uuid;
    first_waiting uuid;
    earlier_override text;
    deleted jsonb;
    kept jsonb;
    preview jsonb;
    logged bigint;
begin
    if not public.may_delete_records('leads.view') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): only a student the caller can see. One
    -- already deleted is answered as such only to a caller who sees the
    -- school its audit line names, and as not_found to anyone else.
    if delete_student.lead_id is null or exists (select 1 from public.leads l where l.id = delete_student.lead_id) then
        perform public.require_lead_access(delete_student.lead_id);
    elsif exists (
        select 1 from public.audit_log a
        where a.action = 'record_deleted' and a.row_id = delete_student.lead_id
          and a.new_values ->> 'kind' = 'student'
          and public.has_permission('school.' || (a.new_values ->> 'school'))
    ) then
        raise exception 'already_deleted';
    else
        raise exception 'not_found';
    end if;
    sees_money := public.has_permission('payments.view');
    staff_id := public.current_staff_id();
    select * into target from public.leads l where l.id = delete_student.lead_id;

    begin
        -- The reason and the typed name, and the allowance on.
        previous := public.begin_record_delete(
            'student', target.id, delete_student.reason, delete_student.confirm, target.student_name, trial
        );

        -- Every Family first, sorted, read again until it holds still; a
        -- child who moved meanwhile gives every lock back and starts again.
        loop
            select * into reach from public.student_delete_reach(target.id);
            select * into fam from public.lead_family_reach(reach.leads);
            begin
                perform public.lock_families(fam.contacts || reach.contacts);
                perform public.lock_sibling_groups(fam.groups);
                select * into read_reach from public.student_delete_reach(target.id);
                select * into read_fam from public.lead_family_reach(read_reach.leads);
                if read_reach.leads <@ reach.leads and read_reach.contacts <@ reach.contacts
                   and read_fam.contacts <@ fam.contacts and read_fam.groups <@ fam.groups then
                    exit;
                end if;
                raise exception using errcode = 'P0113', message = 'family_moved';
            exception when sqlstate 'P0113' then
                null;
            end;
        end loop;

        -- Then the rows: the student's, then the contacts it may change.
        select * into target from public.leads l where l.id = delete_student.lead_id for update;
        if not found then
            if public.record_was_deleted(delete_student.lead_id) then
                raise exception 'already_deleted';
            end if;
            raise exception 'not_found';
        end if;
        -- The student may have moved class or been renamed while the locks
        -- were taken: reach and the typed name hold for the locked row too.
        perform public.require_lead_access(target.id);
        if not trial
           and upper(regexp_replace(btrim(coalesce(delete_student.confirm, '')), '\s+', ' ', 'g'))
               <> upper(regexp_replace(btrim(target.student_name), '\s+', ' ', 'g')) then
            raise exception 'confirm_mismatch';
        end if;
        perform 1 from public.guardian_contacts g where g.id = any (reach.contacts) order by g.id for update;
        -- Rows a key check touches come before the seat lock, as delete_stream.
        perform 1 from public.fee_schedules f where f.enrollment_year = target.enrollment_year for key share;
        perform 1 from public.staff_members s where s.id = staff_id for key share;

        -- -------------------------------------------------------------------
        -- What goes and what stays, read before anything changes.
        -- -------------------------------------------------------------------
        own_group := public.lead_sibling_group(target.id);
        select * into contact from public.guardian_contacts g where g.id = target.guardian_contact_id;
        if contact.id is not null then
            select coalesce(jsonb_agg(l.student_name order by l.student_name, l.id), '[]'::jsonb) into sharing
            from public.leads l
            where l.guardian_contact_id = contact.id and l.id <> target.id;
            contact_goes := jsonb_array_length(sharing) = 0;
        end if;

        -- Brothers and sisters: the group's other members and the other
        -- children on the parent's contact, with their School fee now.
        select coalesce(jsonb_agg(jsonb_build_object(
                   'lead_id', l.id,
                   'name', l.student_name,
                   'class', l.class_name,
                   'visible', l.class_name is null
                       or public.has_permission('school.' || public.school_of_class(l.class_name))
                       or l.class_name = any (public.staff_classes()),
                   'fee_before', (select f.school_fee from public.lead_fee_amounts(l.id) f)
               ) order by l.student_name, l.id), '[]'::jsonb)
        into siblings
        from public.leads l
        where l.id <> target.id
          and (l.id in (select m.lead_id from public.sibling_group_members m where m.group_id = own_group)
               or l.guardian_contact_id = contact.id);

        select count(*)::int as payments, coalesce(sum(e.amount), 0)::bigint as total,
               min(e.paid_on) as first_on, max(e.paid_on) as last_on
        into paid
        from public.effective_school_fee_payments(target.id) e;
        select count(*)::int as refunds, coalesce(sum(r.amount), 0)::bigint as total
        into refunds
        from public.school_fee_refunds r where r.lead_id = target.id;
        select sum(i.locked_amount) into interview_paid
        from public.interviews i where i.lead = target.id and i.fee_status = 'Paid';

        if target.referral_code is not null then
            select c.kind, c.holder_name into holder_kind, holder_name
            from public.code_discount(target.referral_code) c
            limit 1;
        end if;

        select coalesce(s.enrollment_year, p.waiting_year), coalesce(s.class_name, p.waiting_class), s.label,
               p.stream_id is null and p.waiting_class is not null
        into seat_year, seat_class_name, seat_label, seat_waiting
        from public.seat_placements p
        left join public.streams s on s.id = p.stream_id
        where p.lead_id = target.id and (p.stream_id is not null or p.waiting_class is not null);
        has_seat := found;

        select coalesce(jsonb_agg(jsonb_build_object('year', c.enrollment_year, 'class', c.class_name)), '[]'::jsonb)
        into seat_years
        from public.seat_classes_of(array[target.id]) c;

        select s.full_name into entered_by
        from public.audit_log a
        join public.staff_members s on s.id = a.actor_staff_id
        where a.table_name = 'leads' and a.row_id = target.id and a.action = 'insert'
        order by a.id
        limit 1;

        counts := jsonb_build_object(
            'interviews', (select count(*) from public.interviews i where i.lead = target.id),
            'follow_ups', (select count(*) from public.follow_ups f where f.lead_id = target.id),
            'discount_requests', (select count(*) from public.discount_requests r where r.lead_id = target.id),
            're_applications', (select count(*) from public.re_applications r where r.lead_id = target.id),
            'invitations', (select count(*) from public.whatsapp_group_invitations i where i.lead_id = target.id),
            'history', (select count(*) from public.audit_log a where a.lead_id = target.id)
        );

        -- -------------------------------------------------------------------
        -- Other students' rows that name the student.
        -- -------------------------------------------------------------------

        -- A Sibling request still waiting on the student is withdrawn, as
        -- when the sibling leaves the group.
        update public.discount_requests r
        set state = 'withdrawn',
            decided_at = now(),
            withdrawn_by = staff_id,
            withdrawn_reason = 'left_group'
        where r.kind = 'sibling' and r.state = 'pending' and r.sibling_of_lead_id = target.id;

        -- The live pointers: "Sibling of" and the full payer (the recompute
        -- below chooses again). The groups stay.
        select coalesce(array_agg(distinct m.group_id), '{}') into groups_to_recompute
        from public.sibling_group_members m
        where (m.sibling_of_lead_id = target.id or m.lead_id = target.id) and m.group_id is not null;
        update public.sibling_group_members m
        set sibling_of_lead_id = null, cause = 'student_deleted', updated_at = now()
        where m.sibling_of_lead_id = target.id;
        update public.sibling_groups g
        set full_payer_lead_id = null, full_payer_chosen_at = null, updated_at = now()
        where g.full_payer_lead_id = target.id;

        -- An invitation the student's message sent to brothers and sisters
        -- too stays theirs: a copy on the first still on file.
        insert into public.whatsapp_group_invitations
            (lead_id, enrollment_year, url, template_version, channel, sibling_lead_ids, sent_by, sent_at)
        select k.ids[1], i.enrollment_year, i.url, i.template_version, i.channel, k.ids[2:], i.sent_by, i.sent_at
        from public.whatsapp_group_invitations i
        cross join lateral (
            select array(
                select x.id
                from unnest(i.sibling_lead_ids) with ordinality as x (id, ord)
                where x.id <> target.id and exists (select 1 from public.leads l where l.id = x.id)
                order by x.ord
            ) as ids
        ) k
        where i.lead_id = target.id and cardinality(k.ids) > 0;

        -- -------------------------------------------------------------------
        -- The student's own rows, children before parents.
        -- -------------------------------------------------------------------
        delete from public.discount_reminders x
        where x.request_id in (select r.id from public.discount_requests r where r.lead_id = target.id);
        delete from public.sibling_proof_asks x
        where x.request_id in (select r.id from public.discount_requests r where r.lead_id = target.id);
        delete from public.discount_requests r where r.lead_id = target.id;
        delete from public.follow_up_records x
        where x.lead_id = target.id
           or x.follow_up_id in (select f.id from public.follow_ups f where f.lead_id = target.id)
           or x.next_follow_up_id in (select f.id from public.follow_ups f where f.lead_id = target.id);
        delete from public.follow_ups f where f.lead_id = target.id;
        delete from public.fee_announcements x
        where x.lead_id = target.id
           or x.payment_id in (select p.id from public.school_fee_payments p where p.lead_id = target.id);
        delete from public.payment_adjustments x
        where x.lead_id = target.id
           or x.payment_id in (select p.id from public.school_fee_payments p where p.lead_id = target.id);
        delete from public.lead_fee_profiles x where x.lead_id = target.id;
        delete from public.seat_calls x
        where x.lead_id = target.id
           or x.lost_seat_id in (select s.id from public.lost_seats s where s.lead_id = target.id);
        delete from public.school_fee_refunds x
        where x.lead_id = target.id
           or x.lost_seat_id in (select s.id from public.lost_seats s where s.lead_id = target.id);
        delete from public.lost_seats x where x.lead_id = target.id;
        delete from public.school_fee_payments x where x.lead_id = target.id;
        delete from public.interviews x where x.lead = target.id;
        delete from public.reopening_requests x where x.lead_id = target.id;
        delete from public.re_applications x where x.lead_id = target.id;
        delete from public.whatsapp_group_invitations x where x.lead_id = target.id;
        delete from public.lead_sibling_results x where x.lead_id = target.id;
        delete from public.sibling_fee_edits x where x.lead_id = target.id;
        delete from public.seat_placements x where x.lead_id = target.id;
        delete from public.stream_requests x where x.lead_id = target.id;
        delete from public.applicant_assignees x where x.lead_id = target.id;
        delete from public.seat_sync_queue x where x.lead_id = target.id;
        delete from public.kept_code_discounts x where x.lead_id = target.id;
        delete from public.sibling_group_members x where x.lead_id = target.id;
        -- Their history: every line about them. The record_deleted line
        -- finish_record_delete writes is the one the audit keeps.
        delete from public.audit_log a
        where a.lead_id = target.id and a.action not in ('record_deleted', 'hosted_reset');
        delete from public.leads l where l.id = target.id;

        -- The parent's contact, when no other child is on it.
        if contact_goes then
            -- Whoever waited to be matched to it becomes a Family of their
            -- own, as when an import is withdrawn.
            emptied := contact.id;
            select g.id into first_waiting
            from public.guardian_contacts g
            where g.pending_family_match_id = emptied
              and exists (select 1 from public.leads l where l.guardian_contact_id = g.id)
            order by g.created_at, g.id
            limit 1;
            if first_waiting is not null then
                update public.guardian_contacts g set pending_family_match_id = null where g.id = first_waiting;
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

            update public.sibling_groups g
            set legacy_contact_id = null, updated_at = now()
            where g.legacy_contact_id = emptied;
            for one_group in
                select g.id from public.sibling_groups g where emptied = any (g.contact_ids) order by g.id
            loop
                perform public.refresh_sibling_group_contacts(one_group);
            end loop;

            -- A form this parent sent goes only when none of its children
            -- is on file; one naming a child still on file stays, without
            -- the parent.
            delete from public.admission_submissions s
            where s.contact_id = emptied
              and not exists (
                  select 1 from jsonb_each(coalesce(s.outcomes, '{}'::jsonb)) o
                  join public.leads l on l.id::text = o.value ->> 'lead_id'
              );
            update public.admission_submissions s
            set contact_id = null, updated_at = now()
            where s.contact_id = emptied;
            delete from public.audit_log a
            where a.table_name = 'guardian_contacts' and a.row_id = emptied
              and a.action not in ('record_deleted', 'hosted_reset');
            delete from public.guardian_contacts g where g.id = emptied;
        end if;

        -- A form submission goes once none of its children is on file. One
        -- that stays keeps the student's place in it, so a resend doesn't
        -- register them again, but not their name or number: only their id,
        -- result and `deleted`, which tells a resend to leave them out.
        -- The other children's outcomes stay whole, so a resend still
        -- answers their numbers.
        delete from public.admission_submissions s
        where exists (select 1 from jsonb_each(s.outcomes) o where o.value ->> 'lead_id' = target.id::text)
          and not exists (
              select 1 from jsonb_each(s.outcomes) o
              join public.leads l on l.id::text = o.value ->> 'lead_id'
          );
        update public.admission_submissions s
        set outcomes = (
                select jsonb_object_agg(o.key, case
                    when o.value ->> 'lead_id' = target.id::text then jsonb_build_object(
                        'lead_id', o.value -> 'lead_id', 'result', o.value -> 'result', 'deleted', true
                    )
                    else o.value
                end)
                from jsonb_each(s.outcomes) o
            ),
            updated_at = now()
        where exists (select 1 from jsonb_each(s.outcomes) o where o.value ->> 'lead_id' = target.id::text);

        -- The brothers and sisters: their groups, requests and fees.
        foreach one_group in array groups_to_recompute loop
            perform public.refresh_sibling_group_contacts(one_group);
        end loop;
        perform public.withdraw_stale_sibling_requests(array(select (e ->> 'lead_id')::uuid from jsonb_array_elements(siblings) e));
        foreach one_group in array groups_to_recompute loop
            perform public.recompute_sibling_group(one_group, 'student_deleted');
        end loop;
        if not contact_goes and contact.id is not null then
            perform public.recompute_family(contact.id, 'student_deleted');
        end if;

        perform public.retire_code('admission_number', target.admission_number);

        -- -------------------------------------------------------------------
        -- The answer.
        -- -------------------------------------------------------------------
        deleted := jsonb_build_array(
            jsonb_build_object('item', 'student') || counts || jsonb_build_object(
                'interview_fee_paid', interview_paid is not null,
                'interview_fee', case when sees_money then interview_paid end
            ),
            jsonb_build_object(
                'item', 'payments',
                'count', paid.payments,
                'total', case when sees_money then paid.total end,
                'refunds', refunds.refunds,
                'refunded', case when sees_money then refunds.total end
            )
        );
        if has_seat then
            deleted := deleted || jsonb_build_object(
                'item', 'seat',
                'year', seat_year,
                'class', seat_class_name,
                'stream_label', seat_label,
                'waiting', seat_waiting
            );
        end if;
        if target.referral_code is not null then
            deleted := deleted || jsonb_build_object(
                'item', 'code',
                'code', target.referral_code,
                'holder_kind', holder_kind,
                'holder_name', holder_name
            );
        end if;
        if contact_goes then
            deleted := deleted || jsonb_build_object('item', 'custodian', 'name', contact.full_name);
        end if;

        kept := '[]'::jsonb;
        if contact.id is not null and not contact_goes then
            kept := kept || jsonb_build_object('item', 'custodian', 'name', contact.full_name, 'children', sharing);
        end if;
        for sibling in select e from jsonb_array_elements(siblings) e loop
            fee_after := (select f.school_fee from public.lead_fee_amounts((sibling ->> 'lead_id')::uuid) f);
            kept := kept || case
                when (sibling ->> 'visible')::boolean then jsonb_build_object(
                    'item', 'sibling',
                    'lead_id', sibling -> 'lead_id',
                    'name', sibling -> 'name',
                    'class', sibling -> 'class',
                    'school', public.school_of_class((sibling ->> 'class')::public.lead_class),
                    'hidden', false,
                    'fee_changes', (sibling ->> 'fee_before')::integer is distinct from fee_after,
                    'fee_before', case when sees_money then sibling -> 'fee_before' end,
                    'fee_after', case when sees_money then to_jsonb(fee_after) end
                )
                -- Another school's child: name and class only (ADR 0011).
                else jsonb_build_object(
                    'item', 'sibling',
                    'name', sibling -> 'name',
                    'class', sibling -> 'class',
                    'school', public.school_of_class((sibling ->> 'class')::public.lead_class),
                    'hidden', true
                )
            end;
        end loop;

        preview := jsonb_build_object(
            'kind', 'student',
            'name', target.student_name,
            'confirm_text', target.student_name,
            'identity', jsonb_build_object(
                'lead_id', target.id,
                'number', target.admission_number,
                'class', target.class_name,
                'year', target.enrollment_year,
                'school', public.school_of_class(target.class_name),
                'status', target.status,
                'current_student', target.current_student,
                'closure', target.closure,
                'entered_on', (target.created_at at time zone 'Africa/Dar_es_Salaam')::date,
                'entered_by', entered_by
            ),
            'blocked', false,
            'deleted', deleted,
            'used_by', '[]'::jsonb,
            'kept', kept
        );

        if trial then
            -- Everything above is put back.
            raise exception using errcode = 'P0114', message = 'dry_run';
        end if;

        -- The seat lock last: the brothers' and sisters' seats are checked
        -- (flush_seat_queue takes it), a retry queued for the student
        -- meanwhile goes, then the classes the student held or waited in give
        -- their seats to the next child.
        if public.seat_mode() = 'named' then
            perform public.flush_seat_queue();
            perform public.seat_lock();
            delete from public.seat_sync_queue x where x.lead_id = target.id;
            for seat_class in
                select y.year, y.class from jsonb_to_recordset(seat_years) as y (year integer, class public.lead_class)
                order by 1, 2
            loop
                perform public.reconcile_class_seats(seat_class.year, seat_class.class, '{}'::jsonb, 'student_deleted', '{}'::text[]);
            end loop;
        end if;

        logged := public.finish_record_delete('student', target.id, jsonb_build_object(
            'name', target.student_name,
            'number', target.admission_number,
            'class', target.class_name,
            'year', target.enrollment_year,
            'school', public.school_of_class(target.class_name),
            'status', case when target.current_student then 'Current student' else target.status::text end,
            'referral_code', target.referral_code,
            'school_fees', jsonb_build_object(
                'count', paid.payments,
                'total', paid.total,
                'refunded', refunds.total,
                'first_paid_on', paid.first_on,
                'last_paid_on', paid.last_on
            ),
            'interview_fee_paid', interview_paid,
            'custodian_deleted', contact_goes,
            'reason', btrim(delete_student.reason)
        ), previous);
        preview := preview || jsonb_build_object('audit_id', logged);
    exception
        when sqlstate 'P0114' then
            null;
        when lock_not_available or deadlock_detected or query_canceled or serialization_failure then
            raise exception 'busy';
    end;

    return preview;
end;
$$;

revoke execute on function public.delete_student(uuid, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.delete_student(uuid, text, text, boolean) to authenticated;
