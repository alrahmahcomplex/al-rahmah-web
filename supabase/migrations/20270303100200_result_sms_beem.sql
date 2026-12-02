-- Interview results by SMS through Beem (owner request 2026-11-28, prototype
-- KA76QVeYBjdbNQn6RD63t9, decision 3 A, approved 2026-12-02): "Send result by
-- SMS" sends the result's SMS from the app through Beem, where staff used to
-- copy the text and send it from the office phone. A result is released only
-- once Beem has taken the SMS; one that didn't go records no release.
--
--   1. sms_sends gains the kind 'result', the interview, the staff member who
--      sent it and what it carried (the student, the result and score, the
--      template). A result SMS may take up to 4 parts, like the form SMS.
--   2. reserve_result_sms(interview_id, parts, expected_result,
--      expected_score, seen_releases, expected_phone), for staff with
--      results.send: checks the gate release_result checks (current
--      interview, lead open, a result, the fee Paid), that the result and
--      score are the ones the page built the message from, that nobody sent
--      it meanwhile, and that the direct phone is a Tanzanian mobile and,
--      given expected_phone, the one the page showed, then takes the SMS's place in
--      the day's budget under the same lock as reserve_sms. With
--      seen_releases null (sending many from the Interviews list) it takes
--      only a result that is ready to send: never sent, or changed since.
--      One result SMS per interview may be under way at a time.
--   3. record_sms, once Beem has answered: a result SMS that went is recorded
--      as the result's release (result_released, by the staff member who
--      sent it, sent through Beem); one that didn't go records
--      'result_sms_failed' in the student's history and no release.
--
-- Rollback: drop reserve_result_sms; put record_sms back as in
-- 20270301100100; delete the 'result' rows; drop the columns and put the
-- kind and parts checks back as in 20270301100100. The history rows stay
-- (audit_log refuses deletes): the Beem releases as releases, and the
-- 'result_sms_failed' notes as a true record of SMS that didn't go.

-- ---------------------------------------------------------------------------
-- 1. The kind, the interview, the sender and what it carried.
-- ---------------------------------------------------------------------------

alter table public.sms_sends drop constraint sms_sends_kind_check;
alter table public.sms_sends add constraint sms_sends_kind_check
    check (kind in ('self_confirm', 'reset', 'courtesy', 'approved', 'admission_form', 'result'));

alter table public.sms_sends drop constraint sms_sends_parts_form_only;
alter table public.sms_sends add constraint sms_sends_parts_form_only check (parts = 1 or kind in ('admission_form', 'result'));

alter table public.sms_sends
    -- The interview whose result it sends. No foreign key: the log outlives
    -- anything it mentions.
    add column interview_id uuid,
    add column staff_id uuid references public.staff_members (id),
    -- What the SMS carried, as the release records it: lead_id,
    -- serial_number, result, score and template_id.
    add column carried jsonb,
    add constraint sms_sends_result_has_interview check (
        (kind = 'result') = (interview_id is not null and staff_id is not null and carried is not null)
    );

-- One result SMS per interview under way at a time.
create unique index sms_sends_one_result_under_way on public.sms_sends (interview_id)
    where kind = 'result' and result = 'reserved';

-- Covers the staff foreign key, as the advisors ask of every one.
create index sms_sends_staff_id on public.sms_sends (staff_id);

-- ---------------------------------------------------------------------------
-- 2. reserve_result_sms.
-- ---------------------------------------------------------------------------

create function public.reserve_result_sms(
    interview_id uuid,
    parts integer,
    expected_result public.interview_result,
    expected_score numeric,
    seen_releases integer default null,
    -- The mobile (+255…) the sending page showed; null from the Interviews
    -- list, which shows no phone.
    expected_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    target public.interviews;
    current_id uuid;
    lead_row public.leads;
    contact public.guardian_contacts;
    mobile text;
    status record;
    releases integer;
    settings public.sms_settings;
    at_time timestamptz;
    day date;
    spent integer;
    made uuid;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('results.send') then
        raise exception 'forbidden';
    end if;
    if reserve_result_sms.parts is null or reserve_result_sms.parts not between 1 and 4 then
        raise exception 'invalid';
    end if;

    select * into target from public.interviews i where i.id = reserve_result_sms.interview_id;
    if not found then
        raise exception 'not-found';
    end if;

    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(target.lead);
    -- As release_result: held to the end, so the lead and its contact read
    -- here are the ones the SMS goes to.
    select * into lead_row from public.leads l where l.id = target.lead for share;
    perform public.assert_lead_open(target.lead);

    select i.id into current_id
    from public.interviews i
    where i.lead = target.lead
    order by i.registered_at desc, i.serial_number desc
    limit 1;
    if current_id is distinct from target.id then
        raise exception 'not_current';
    end if;

    select * into target from public.interviews i where i.id = target.id for share;
    if target.result is null then
        raise exception 'no_result';
    end if;
    if target.fee_status <> 'Paid' then
        raise exception 'not_paid';
    end if;
    -- The page built the message from these; a correction since means the
    -- page is out of date.
    if target.result is distinct from reserve_result_sms.expected_result
       or target.score is distinct from reserve_result_sms.expected_score then
        raise exception 'changed';
    end if;

    select * into contact from public.guardian_contacts c where c.id = lead_row.guardian_contact_id for share;
    mobile := public.normalize_phone(contact.phone);
    if mobile is null or mobile !~ '^\+255[67][0-9]{8}$' then
        raise exception 'no_sms_number';
    end if;
    -- The phone was changed since the page showed it: staff check the new
    -- one before anything goes.
    if reserve_result_sms.expected_phone is not null and mobile is distinct from reserve_result_sms.expected_phone then
        raise exception 'phone_changed';
    end if;

    -- The same lock and day as reserve_sms.
    perform pg_advisory_xact_lock(hashtextextended('sms-reservations', 0));
    at_time := clock_timestamp();
    day := (at_time at time zone 'Africa/Dar_es_Salaam')::date;
    select * into settings from public.sms_settings;
    if settings.daily_budget is null then
        raise exception 'unavailable';
    end if;

    -- A send whose answer from Beem was never recorded (the server stopped
    -- mid-send) stops holding the interview after 5 minutes. It stays
    -- counted in the day, as it may have gone.
    update public.sms_sends s
    set result = 'provider_error', error_code = 'no_answer_recorded', finished_at = at_time
    where s.kind = 'result' and s.interview_id = target.id and s.result = 'reserved'
      and s.created_at < at_time - interval '5 minutes';

    if exists (
        select 1 from public.sms_sends s
        where s.kind = 'result' and s.interview_id = target.id and s.result = 'reserved'
    ) then
        raise exception 'sending_now';
    end if;

    -- Read after the check above, under the lock: a send that finished
    -- meanwhile has its release recorded by now (record_sms writes it with
    -- the send's answer, at once), so two sends started from the same page
    -- count can't both go.
    if reserve_result_sms.seen_releases is null then
        select s.ready_to_send into status from public.interview_release_status(array[target.id]) s;
        if not coalesce(status.ready_to_send, false) then
            raise exception 'already_sent';
        end if;
    else
        select count(*) into releases
        from public.audit_log a
        where a.lead_id = target.lead
          and a.action = 'result_released'
          and a.scope = 'lead'
          and a.new_values ->> 'interview_id' = target.id::text;
        if releases > reserve_result_sms.seen_releases then
            raise exception 'sent_meanwhile';
        end if;
    end if;

    select coalesce(sum(s.parts), 0) into spent
    from public.sms_sends s
    where s.tz_day = day and s.result in ('reserved', 'sent', 'provider_error');
    if spent + reserve_result_sms.parts > settings.daily_budget then
        insert into public.sms_sends (kind, to_phone, tz_day, result, created_at, parts, interview_id, staff_id, carried)
        values ('result', mobile, day, 'budget_reached', at_time, reserve_result_sms.parts, target.id, public.current_staff_id(),
                jsonb_build_object('lead_id', target.lead, 'serial_number', target.serial_number, 'result', target.result, 'score', target.score));
        return jsonb_build_object('outcome', 'budget_reached', 'daily_budget', settings.daily_budget);
    end if;

    insert into public.sms_sends (kind, to_phone, tz_day, result, created_at, parts, interview_id, staff_id, carried)
    values (
        'result', mobile, day, 'reserved', at_time, reserve_result_sms.parts, target.id, public.current_staff_id(),
        jsonb_build_object(
            'lead_id', target.lead,
            'serial_number', target.serial_number,
            'result', target.result,
            'score', target.score,
            -- Each result's current template, as release_result records it.
            'template_id', 'sms_' || lower(target.result::text) || case when target.result = 'Failed' then '_v2' else '_v1' end
        )
    )
    returning id into made;

    return jsonb_build_object(
        'outcome', 'reserved',
        'send_id', made,
        'phone', mobile,
        'daily_budget', settings.daily_budget,
        'left_today', settings.daily_budget - spent - reserve_result_sms.parts
    );
end;
$$;

revoke execute on function public.reserve_result_sms(uuid, integer, public.interview_result, numeric, integer, text) from public, anon;
grant execute on function public.reserve_result_sms(uuid, integer, public.interview_result, numeric, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. record_sms, as 20270301100100 made it, plus the result SMS: a release
--    once it has gone, or a note in the history that it didn't.
-- ---------------------------------------------------------------------------

create or replace function public.record_sms(send_id uuid, result text, provider_request_id text default null, error_code text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    send public.sms_sends;
begin
    if auth.role() is distinct from 'service_role' then
        raise exception 'not_permitted';
    end if;
    if record_sms.result is null or record_sms.result not in ('sent', 'provider_error') then
        raise exception 'invalid';
    end if;

    update public.sms_sends s
    set result = record_sms.result,
        provider_request_id = case when record_sms.result = 'sent' then left(record_sms.provider_request_id, 100) end,
        error_code = case when record_sms.result = 'provider_error' then left(coalesce(record_sms.error_code, 'unknown'), 100) end,
        finished_at = now()
    where s.id = record_sms.send_id and s.result = 'reserved'
    returning s.* into send;
    if not found then
        raise exception 'not_found';
    end if;

    if send.kind = 'admission_form' and send.result = 'sent' then
        insert into public.audit_log (lead_id, action, new_values, scope, actor_kind)
        select l.id, 'admission_sms_sent',
               jsonb_build_object('admission_number', l.admission_number, 'sent_to', send.to_phone),
               'lead', 'public_form'
        from public.admission_submissions sub
        cross join lateral jsonb_each(sub.outcomes) o
        join public.leads l on l.id = (o.value ->> 'lead_id')::uuid
        where sub.submission_key = send.submission_key
        order by (o.key)::integer;
    end if;

    -- The release, as release_result records it, by the staff member who
    -- sent it; or, when it didn't go, a note that records no release.
    if send.kind = 'result' and send.result = 'sent' then
        insert into public.audit_log (lead_id, action, new_values, scope, actor_kind, actor_staff_id)
        values (
            (send.carried ->> 'lead_id')::uuid,
            'result_released',
            jsonb_build_object(
                'interview_id', send.interview_id,
                'serial_number', (send.carried ->> 'serial_number')::integer,
                'channel', 'sms',
                'number_used', 'direct',
                'result', send.carried ->> 'result',
                'score', (send.carried ->> 'score')::numeric,
                'template_id', send.carried ->> 'template_id',
                'sent_through', 'beem'
            ),
            'lead', 'staff', send.staff_id
        );
    elsif send.kind = 'result' then
        insert into public.audit_log (lead_id, action, new_values, scope, actor_kind, actor_staff_id)
        values (
            (send.carried ->> 'lead_id')::uuid,
            'result_sms_failed',
            jsonb_build_object(
                'interview_id', send.interview_id,
                'serial_number', (send.carried ->> 'serial_number')::integer,
                'error_code', send.error_code
            ),
            'lead', 'staff', send.staff_id
        );
    end if;
end;
$$;

revoke execute on function public.record_sms(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.record_sms(uuid, text, text, text) to service_role;
