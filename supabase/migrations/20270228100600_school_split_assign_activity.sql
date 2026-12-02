-- School split, part 3c (#617, spec #614, ADR 0011): Assign, the Activity
-- log and a Sibling fee edit's list of fees.
--
--   * assignable_staff lists only staff whose role sees a class the caller
--     sees, each with those classes (classes), so a screen can offer for each
--     applicant only the people who see its class. assign_applicant refuses
--     anyone else (not_assignable).
--   * A class change that takes a student out of its assignee's classes
--     removes the assignee, logged as an assignee change ("removed the
--     assignee, NAME") by whoever moved the student (clear_unseen_assignee).
--     A role change leaves assignments as they are (ADR 0011, 4).
--   * home_activity, the Home Activity log, lists only students the caller
--     may see. An expected Admission form lists only those children and is
--     left out when none is left. The instalments due count only them.
--   * sibling_fee_edits is no longer read through the API: its changes list
--     every brother's or sister's fees, the other school's too. The note it
--     was read for comes with the last edit in explain_sibling_group, and
--     lead_history lists only the changes of students the caller may see.

-- public.assignable_staff()
-- Its answer gains a column, so it is dropped and made again.
drop function public.assignable_staff();

create function public.assignable_staff()
returns table (id uuid, full_name text, classes public.lead_class[])
language sql
stable
security definer
set search_path = ''
as $$
    select s.id, s.full_name, seen.classes
    from public.staff_members s
    join public.roles r on r.id = s.role_id
    -- School split (ADR 0011): the classes, of those the caller sees, whose
    -- school the person's role sees. Someone who sees none of them is left out.
    cross join lateral (
        select coalesce(array_agg(c order by c), '{}') as classes
        from unnest(public.staff_classes()) c
        where ('school.' || public.school_of_class(c)) = any (r.permissions)
    ) seen
    where auth.role() = 'authenticated'
      and public.has_permission('leads.assign')
      and s.active
      and not public.staff_member_invited(s.id)
      and not r.retired
      and r.id <> public.super_admin_role_id()
      and 'leads.view' = any (r.permissions)
      and not public.hidden_staff_member(s.id)
      and public.manages_role(s.role_id)
      and cardinality(seen.classes) > 0
    order by s.full_name, s.id;
$$;

revoke execute on function public.assignable_staff() from public, anon;
grant execute on function public.assignable_staff() to authenticated;

-- public.assign_applicant(lead_id uuid, staff_id uuid)
create or replace function public.assign_applicant(lead_id uuid, staff_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    actor uuid := public.current_staff_id();
    target public.leads;
    previous uuid;
    previous_name text;
    next_name text;
begin
    if auth.role() is distinct from 'authenticated' or actor is null
       or not public.has_permission('leads.view') or not public.has_permission('leads.assign') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(assign_applicant.lead_id);

    select * into target from public.leads l where l.id = assign_applicant.lead_id for update;
    if not found or target.current_student then
        raise exception 'not_found';
    end if;
    perform public.assert_lead_open(target.id);

    if assign_applicant.staff_id is not null
       -- School split (ADR 0011): someone whose role sees the applicant's class.
       and not exists (
           select 1 from public.assignable_staff() a
           where a.id = assign_applicant.staff_id and target.class_name = any (a.classes)
       ) then
        raise exception 'not_assignable';
    end if;

    select a.staff_id into previous from public.applicant_assignees a where a.lead_id = target.id;
    if previous is not distinct from assign_applicant.staff_id then
        return jsonb_build_object('lead_id', target.id, 'staff_id', previous, 'changed', false);
    end if;

    if assign_applicant.staff_id is null then
        delete from public.applicant_assignees a where a.lead_id = target.id;
    else
        insert into public.applicant_assignees (lead_id, staff_id, assigned_by)
        values (target.id, assign_applicant.staff_id, actor)
        on conflict on constraint applicant_assignees_pkey do update
            set staff_id = excluded.staff_id, assigned_at = now(), assigned_by = excluded.assigned_by;
    end if;

    select s.full_name into previous_name from public.staff_members s where s.id = previous;
    select s.full_name into next_name from public.staff_members s where s.id = assign_applicant.staff_id;
    perform public.record_action('applicant_assigned', target.id, jsonb_build_object('assignee', next_name, 'previous', previous_name));

    return jsonb_build_object('lead_id', target.id, 'staff_id', assign_applicant.staff_id, 'changed', true);
end;
$function$
;

-- public.clear_unseen_assignee()
-- After a class change: when the assignee's role doesn't see the new class,
-- the applicant loses its assignee, logged as assign_applicant logs a removal.
-- The person who moved the student needn't hold leads.assign, nor see the
-- student afterwards, so the entry is written here and not by record_action.
create function public.clear_unseen_assignee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    assignee uuid;
    assignee_name text;
    actor record;
begin
    select a.staff_id into assignee from public.applicant_assignees a where a.lead_id = new.id;
    if assignee is null or exists (
        select 1
        from public.staff_members s
        join public.roles r on r.id = s.role_id
        where s.id = assignee
          and not r.retired
          and ('school.' || public.school_of_class(new.class_name)) = any (r.permissions)
    ) then
        return null;
    end if;

    select * into actor from public.audit_actor();
    if actor.kind is null then
        raise exception 'no_audit_actor' using detail = 'clear_unseen_assignee';
    end if;
    delete from public.applicant_assignees a where a.lead_id = new.id;
    select s.full_name into assignee_name from public.staff_members s where s.id = assignee;
    insert into public.audit_log (lead_id, action, new_values, scope, actor_kind, actor_staff_id)
    select new.id, k.kind, jsonb_build_object('assignee', null, 'previous', assignee_name), k.scope, actor.kind, actor.staff_id
    from public.audit_action_kinds k
    where k.kind = 'applicant_assigned';
    return null;
end;
$$;

revoke execute on function public.clear_unseen_assignee() from public, anon, authenticated, service_role;

create trigger clear_unseen_assignee
    after update of class_name on public.leads
    for each row
    when (old.class_name is distinct from new.class_name)
    execute function public.clear_unseen_assignee();

-- public.home_activity(day date, row_offset integer, row_limit integer)
create or replace function public.home_activity(day date, row_offset integer, row_limit integer)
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
    -- School split (ADR 0011): every entry is about a student the caller may see.
    seen public.lead_class[] := public.staff_classes();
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
          and cl.class_name = any (seen)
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
          and l.class_name = any (seen)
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
          and l.class_name = any (seen)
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
          and l.class_name = any (seen)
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
          and l.class_name = any (seen)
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
          and l.class_name = any (seen)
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
        where (q.due_on = home_activity.day or (is_today and q.due_on < today))
          and l.class_name = any (seen)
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
          and l.class_name = any (seen)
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
          and l.class_name = any (seen)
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
        where ((r.requested_at >= day_start and r.requested_at < day_end)
           or (is_today and r.state = 'pending' and r.requested_at < day_start))
          and l.class_name = any (seen)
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
          and l.class_name = any (seen)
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
        where ((r.received_at >= day_start and r.received_at < day_end)
           or (is_today and r.reviewed_at is null and r.received_at < day_start))
          and l.class_name = any (seen)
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
          and l.class_name = any (seen)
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
          and l.class_name = any (seen)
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

-- public.instalment_due_counts(schedule_year integer, instalment text)
create or replace function public.instalment_due_counts(schedule_year integer, instalment text, out students integer, out owing integer)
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
          -- School split (ADR 0011): the students the caller may see.
          and (auth.role() is distinct from 'authenticated' or l.class_name = any ((select public.staff_classes())::public.lead_class[]))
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

-- public.explain_sibling_group(lead_id uuid)
create or replace function public.explain_sibling_group(lead_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        fees_visible boolean;
        own_group uuid;
        grp public.sibling_groups;
        paused boolean := public.sibling_grants_paused();
        group_anchors uuid[] := '{}';
        mem record;
        target public.leads;
        stored public.lead_sibling_results;
        answer record;
        tick boolean;
        pending public.discount_requests;
        decided public.discount_requests;
        larger text;
        needed boolean;
        my_anchors uuid[];
        enrolled_siblings uuid[];
        payer_waiting boolean;
        code text;
        notes text[];
        because uuid[];
        highest boolean;
        last_edit jsonb;
        members jsonb := '[]'::jsonb;
        seen public.lead_class[] := ((select public.staff_classes())::public.lead_class[]);
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(explain_sibling_group.lead_id);
        if not exists (select 1 from public.leads l where l.id = explain_sibling_group.lead_id) then
            raise exception 'not_found';
        end if;
        fees_visible := public.has_permission('payments.view');

        own_group := public.lead_sibling_group(explain_sibling_group.lead_id);
        if own_group is not null then
            select * into grp from public.sibling_groups g where g.id = own_group;
            group_anchors := public.sibling_group_anchors(own_group);
        end if;

        for mem in
            select x.lead_id, x.legacy, x.basis, x.full_payer, x.reason
            from public.sibling_group_results(own_group) x
            where own_group is not null
            union all
            select l.id, false, null, false,
                   case when r.source = 'manual' then 'manual'
                        when r.source = 'legacy' then 'kept_when_leaving_legacy'
                        else a.reason end
            from public.leads l
            left join public.lead_sibling_results r on r.lead_id = l.id
            cross join lateral public.sibling_rule_result(l.id) a
            where own_group is null and l.id = explain_sibling_group.lead_id
            order by 1
        loop
            select * into target from public.leads l where l.id = mem.lead_id;
            -- School split (ADR 0011): a member in a class the caller may
            -- not see is its name and class only.
            if not target.class_name = any (seen) then
                members := members || jsonb_build_array(jsonb_build_object(
                    'lead_id', target.id,
                    'student_name', target.student_name,
                    'class_name', target.class_name,
                    'hidden', true
                ));
                continue;
            end if;
            select * into stored from public.lead_sibling_results r where r.lead_id = mem.lead_id;
            select * into answer from public.sibling_rule_result(mem.lead_id);
            select coalesce(p.prior_sibling, false) into tick
            from (select 1) one left join public.lead_fee_profiles p on p.lead_id = mem.lead_id;

            pending := null;
            select * into pending from public.discount_requests d
            where d.lead_id = mem.lead_id and d.kind = 'sibling' and d.state = 'pending'
            order by d.requested_at desc, d.id limit 1;
            decided := null;
            select * into decided from public.discount_requests d
            where d.lead_id = mem.lead_id and d.kind = 'sibling' and d.state <> 'pending'
            order by d.decided_at desc, d.id limit 1;
            select d.discount into larger from public.lead_discount(mem.lead_id) d;
            larger := case when larger in ('staff_child', 'qualified_orphan') then larger end;
            needed := exists (
                select 1 from public.discount_requests d
                where d.lead_id = mem.lead_id and d.kind = 'sibling' and d.state = 'granted' and d.fee_edit = 'needed'
            );

            my_anchors := array_remove(group_anchors, mem.lead_id);
            enrolled_siblings := array(
                select o.lead_id
                from public.sibling_group_members o
                join public.leads s on s.id = o.lead_id
                left join public.lead_sibling_results rs on rs.lead_id = s.id
                where own_group is not null and o.group_id = own_group and o.lead_id <> mem.lead_id
                  and s.status = 'Enrolled' and (o.legacy or public.sibling_basis_counts(o.basis))
                order by rs.locked_at nulls last, s.id
            );
            -- The full payer as sibling_rule_result counts it for its
            -- siblings: not legacy, counting, open, not yet Enrolled, and
            -- never Enrolled (one out of Enrolled since a payment correction
            -- keeps its fixed result and pays nobody's place).
            payer_waiting := grp.full_payer_lead_id is not null
                and grp.full_payer_lead_id <> mem.lead_id
                and exists (
                    select 1
                    from public.sibling_group_members o
                    join public.leads s on s.id = o.lead_id
                    where o.lead_id = grp.full_payer_lead_id and o.group_id = own_group
                      and not o.legacy
                      and public.sibling_basis_counts(o.basis)
                      and s.status not in ('Enrolled', 'Declined') and s.closure is null
                      and not exists (
                          select 1 from public.lead_sibling_results rp
                          where rp.lead_id = s.id and rp.locked_result is not null
                      )
                );

            code := case
                when stored.source = 'manual' then 'manual_' || stored.result::text
                when stored.source = 'legacy' then 'kept_when_leaving_legacy'
                -- The tick explains a 10%, also once enrolment has fixed it.
                when stored.source = 'prior_sibling' or (tick and stored.result = 'ten') then 'prior_sibling'
                when stored.locked_result is not null and target.status = 'Enrolled' then
                    case
                        when stored.locked_result = 'full' then 'enrolled_full'
                        when cardinality(my_anchors) > 0 then 'enrolled_ten_anchor'
                        when payer_waiting then 'enrolled_ten_full_payer_waiting'
                        else 'enrolled_ten_no_full'
                    end
                when stored.locked_result is not null then 'locked_not_enrolled'
                else case mem.reason
                    when 'no_group' then 'on_own'
                    when 'enrolled' then 'enrolled_unlocked'
                    when 'locked' then 'locked_not_enrolled'
                    when 'legacy_enrolled_sibling' then 'legacy_sibling_enrolled'
                    when 'legacy_no_enrolled_sibling' then 'legacy_no_sibling_enrolled'
                    when 'basis_request_needed' then case when pending.id is not null then 'request_pending' else 'request_needed' end
                    when 'basis_refused' then 'request_refused'
                    else mem.reason
                end
            end;

            because := case code
                when 'enrolled_ten_anchor' then my_anchors
                when 'anchor' then my_anchors
                when 'legacy_sibling_enrolled' then enrolled_siblings
                when 'full_payer_sibling' then array[grp.full_payer_lead_id]
                when 'enrolled_ten_full_payer_waiting' then array[grp.full_payer_lead_id]
                when 'request_pending' then array_remove(array[pending.sibling_of_lead_id], null)
                when 'request_refused' then
                    case when decided.state = 'refused' then array_remove(array[decided.sibling_of_lead_id], null) else '{}' end
                else '{}'
            end;

            notes := '{}';
            if mem.basis = 'granted' then notes := notes || 'granted'::text; end if;
            if pending.id is not null then notes := notes || 'request_pending'::text; end if;
            if needed then notes := notes || 'fee_edit_needed'::text; end if;
            if larger is not null then notes := notes || 'larger_discount'::text; end if;
            if tick then notes := notes || 'prior_sibling_tick'::text; end if;
            if paused and answer.result = 'ten' and answer.source = 'auto'
               and coalesce(stored.result, 'none') <> 'ten' and coalesce(stored.source::text, 'auto') = 'auto' then
                notes := notes || 'grants_paused'::text;
            end if;
            if public.sibling_result_out_of_step(mem.lead_id) then
                notes := notes || 'result_out_of_step'::text;
            end if;

            -- Whether the full payer still has the highest School fee before
            -- discount among the members ranked for the place. Fees need
            -- payments.view.
            highest := null;
            if code = 'full_payer' and fees_visible then
                select coalesce(
                           (select f.band_fee from public.lead_fee_amounts(mem.lead_id) f)
                           >= coalesce(max(fee.band_fee), 0),
                           false)
                into highest
                from public.sibling_group_members o
                join public.leads s on s.id = o.lead_id
                left join public.lead_sibling_results rs on rs.lead_id = s.id
                cross join lateral public.lead_fee_amounts(s.id) fee
                where o.group_id = own_group and o.lead_id <> mem.lead_id
                  and (o.legacy or public.sibling_basis_counts(o.basis))
                  and s.status not in ('Enrolled', 'Declined') and s.closure is null
                  and coalesce(rs.source::text, 'auto') <> 'manual'
                  and rs.locked_result is null
                  and not exists (
                      select 1 from public.discount_requests d
                      where d.lead_id = s.id and d.state = 'granted' and d.kind in ('staff_child', 'qualified_orphan')
                  );
            end if;

            last_edit := null;
            if fees_visible then
                select jsonb_build_object(
                           'edit_id', e.id, 'value', e.value, 'reason', e.reason, 'created_at', e.created_at,
                           'staff_id', e.staff_id, 'staff_name', s.full_name,
                           -- School split (ADR 0011): the table is no longer read directly.
                           'note', e.note
                       )
                into last_edit
                from public.sibling_fee_edits e
                join public.staff_members s on s.id = e.staff_id
                where e.lead_id = mem.lead_id
                order by e.created_at desc, e.id
                limit 1;
            end if;

            members := members || jsonb_build_array(jsonb_build_object(
                'lead_id', target.id,
                'student_name', target.student_name,
                'class_name', target.class_name,
                'status', target.status,
                'lead_open', target.status <> 'Declined' and target.closure is null,
                'legacy', mem.legacy,
                'basis', mem.basis,
                'sibling_of_lead_id', (select m.sibling_of_lead_id from public.sibling_group_members m where m.lead_id = target.id),
                'full_payer', mem.full_payer,
                'result', coalesce(stored.result, 'none'),
                'source', coalesce(stored.source, 'auto'),
                'locked_result', stored.locked_result,
                'reason', code,
                'notes', to_jsonb(notes),
                'because_of', to_jsonb(because),
                'pending_request', case when pending.id is null then null else jsonb_build_object(
                    'request_id', pending.id,
                    'sibling_of_lead_id', pending.sibling_of_lead_id,
                    'across_groups', pending.merge_from_group_id is not null,
                    'requested_at', pending.requested_at
                ) end,
                'decided_request', case when decided.id is null then null else jsonb_build_object(
                    'request_id', decided.id,
                    'state', decided.state,
                    'sibling_of_lead_id', decided.sibling_of_lead_id,
                    'decided_at', decided.decided_at,
                    'fee_edit', decided.fee_edit
                ) end,
                'larger_discount', larger,
                'highest_fee', highest,
                'fee_edit', last_edit
            ));
        end loop;

        return jsonb_build_object(
            'lead_id', explain_sibling_group.lead_id,
            'group_id', own_group,
            'all_legacy', case when own_group is null then null else not exists (
                select 1 from public.sibling_group_members m where m.group_id = own_group and not m.legacy
            ) end,
            'full_payer_lead_id', grp.full_payer_lead_id,
            -- The full payer's tie, read here so a payer in another school
            -- keeps the note (sibling_full_payer_tie would refuse it).
            'full_payer_tie', case when grp.full_payer_lead_id is null then null
                                   else public.sibling_full_payer_tie_of(grp.full_payer_lead_id) end,
            'anchors', to_jsonb(group_anchors),
            'grants_paused', paused,
            'members', members
        );
    end;
    $function$
;

-- public.sibling_fee_edits()
-- The table: its changes list the other school's fees too, and row security
-- can't hide part of a row. Staff read the last edit, note included, through
-- explain_sibling_group, and the history through lead_history.
drop policy "Staff who may view payments read Sibling fee edits" on public.sibling_fee_edits;
revoke select on public.sibling_fee_edits from anon, authenticated;

-- public.lead_history(lead_id uuid)
create or replace function public.lead_history(lead_id uuid)
 RETURNS TABLE(id bigint, created_at timestamp with time zone, table_name text, row_id uuid, action text, old_values jsonb, new_values jsonb, actor_kind text, actor_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
    if not public.has_permission('audit.view') then
        raise exception 'forbidden';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(lead_history.lead_id);

    if not exists (select 1 from public.leads l where l.id = lead_history.lead_id) then
        raise exception 'not_found';
    end if;

    return query
    with own as (
        select a.*
        from public.audit_log a
        where a.lead_id = lead_history.lead_id
          and a.scope in ('lead', 'payment')
    ),
    contacts as (
        select (o.new_values ->> 'guardian_contact_id')::uuid as contact_id
        from own o
        where o.table_name = 'leads' and o.new_values ? 'guardian_contact_id'
        union
        select (o.old_values ->> 'guardian_contact_id')::uuid
        from own o
        where o.table_name = 'leads' and o.old_values ? 'guardian_contact_id'
    ),
    entries as (
        select * from own
        union all
        select a.*
        from public.audit_log a
        where a.table_name = 'guardian_contacts'
          and a.scope = 'lead'
          and a.row_id in (select c.contact_id from contacts c where c.contact_id is not null)
    )
    -- School split (ADR 0011): a Sibling fee edit lists only the fee changes
    -- of students the caller may see.
    select e.id, e.created_at, e.table_name, e.row_id, e.action,
           case when e.table_name = 'sibling_fee_edits' and e.old_values ? 'changes'
                then e.old_values || jsonb_build_object('changes', public.seen_fee_changes(e.old_values -> 'changes'))
                else e.old_values end,
           case when e.table_name = 'sibling_fee_edits' and e.new_values ? 'changes'
                then e.new_values || jsonb_build_object('changes', public.seen_fee_changes(e.new_values -> 'changes'))
                else e.new_values end,
           e.actor_kind, s.full_name
    from entries e
    left join public.staff_members s on s.id = e.actor_staff_id
    order by e.created_at desc, e.id desc;
end;
$function$
;
