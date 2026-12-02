-- The Admission form SMS (owner request 2026-11-28, prototype
-- KA76QVeYBjdbNQn6RD63t9, approved 2026-12-02): when a parent sends the
-- public Admission form, one SMS goes to the phone on the form with every
-- student's Admission Number, so the number stays on their phone for the
-- interview day.
--
--   1. sms_settings gains the two guards the owner approved: form SMS stop
--      once 400 SMS are used that day (form_daily_cap), so agents' sign-in
--      codes always have room, and one mobile gets at most 3 form SMS a day
--      (form_per_mobile_day), so nobody can use the public form to flood a
--      stranger's phone.
--   2. sms_sends gains the kind 'admission_form', how many SMS parts each
--      send costs (a form with several students goes as 2 joined SMS, which
--      Beem charges as 2), and the form's submission key.
--   3. reserve_sms counts the day's budget in SMS parts, takes the form
--      SMS's two guards, and sends one SMS per form: a second reservation for
--      the same submission (a double tap, a retry) answers 'duplicate'.
--      Confirmation numbers' own limits (self_confirm, reset) count only
--      those two kinds, as before.
--   4. record_sms writes 'admission_sms_sent' into the history of every
--      student the form named once the SMS has gone, by the Admission form.
--
-- Rollback: put reserve_sms back as in 20270207100100 (dropping this one
-- first, as its arguments differ) and record_sms as in 20270120120100; delete
-- the 'admission_form' rows; drop the columns, the index and the two
-- settings; put the kind check back without 'admission_form'. The
-- 'admission_sms_sent' history rows stay: audit_log refuses deletes, and
-- they are a true record of SMS that went.

-- ---------------------------------------------------------------------------
-- 1. The two guards.
-- ---------------------------------------------------------------------------

alter table public.sms_settings
    -- Form SMS stop once this many SMS (every kind, in parts) are used that day.
    add column form_daily_cap integer not null default 400 check (form_daily_cap > 0),
    -- Form SMS to one mobile in a day.
    add column form_per_mobile_day integer not null default 3 check (form_per_mobile_day > 0);

-- ---------------------------------------------------------------------------
-- 2. The kind, the parts and the form.
-- ---------------------------------------------------------------------------

alter table public.sms_sends drop constraint sms_sends_kind_check;
alter table public.sms_sends add constraint sms_sends_kind_check
    check (kind in ('self_confirm', 'reset', 'courtesy', 'approved', 'admission_form'));

alter table public.sms_sends
    -- How many SMS the message costs: 1 for 160 GSM-7 characters, then 153
    -- each when joined. Only a form SMS may take more than one.
    add column parts smallint not null default 1 check (parts between 1 and 4),
    -- The Admission form the SMS is about. No foreign key: the log outlives
    -- anything it mentions.
    add column submission_key uuid,
    add constraint sms_sends_form_has_key check ((kind = 'admission_form') = (submission_key is not null)),
    add constraint sms_sends_parts_form_only check (parts = 1 or kind = 'admission_form');

-- One form SMS per form that reached Beem or holds a place.
create unique index sms_sends_one_per_form on public.sms_sends (submission_key)
    where kind = 'admission_form' and result in ('reserved', 'sent', 'provider_error');

-- ---------------------------------------------------------------------------
-- 3. reserve_sms, re-created with the parts and the form. Dropped first: its
--    arguments change.
-- ---------------------------------------------------------------------------

drop function public.reserve_sms(text, text, uuid);

create function public.reserve_sms(
    kind text,
    to_phone text,
    agent_id uuid default null,
    parts integer default 1,
    submission_key uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    settings public.sms_settings;
    -- Read after the lock below, so the clock and the day are those of the
    -- moment this reservation holds it.
    at_time timestamptz;
    day date;
    mobile text := public.normalize_phone(reserve_sms.to_phone);
    spent integer;
    made uuid;
    is_form boolean := reserve_sms.kind = 'admission_form';
begin
    if auth.role() is distinct from 'service_role' then
        raise exception 'not_permitted';
    end if;
    if reserve_sms.kind is null or reserve_sms.kind not in ('self_confirm', 'reset', 'courtesy', 'approved', 'admission_form')
       or mobile is null or mobile !~ '^\+255[67][0-9]{8}$'
       or reserve_sms.parts is null or reserve_sms.parts not between 1 and 4
       or (reserve_sms.parts > 1 and not is_form)
       or (reserve_sms.submission_key is null) = is_form then
        raise exception 'invalid';
    end if;
    -- A form SMS only for a form that made or matched a student.
    if is_form and not exists (
        select 1 from public.admission_submissions s
        where s.submission_key = reserve_sms.submission_key and s.outcomes <> '{}'::jsonb
    ) then
        raise exception 'invalid';
    end if;

    -- One reservation at a time, whatever the day: two at once can't both
    -- take the budget's last place or a mobile's last one, even either side
    -- of midnight, where the hour's window spans two days.
    perform pg_advisory_xact_lock(hashtextextended('sms-reservations', 0));
    at_time := clock_timestamp();
    day := (at_time at time zone 'Africa/Dar_es_Salaam')::date;
    select * into settings from public.sms_settings;
    -- With no settings row, no budget can be read: nothing is sent.
    if settings.daily_budget is null then
        raise exception 'unavailable';
    end if;

    -- One SMS per form, whatever happened to the first.
    if is_form and exists (
        select 1 from public.sms_sends s
        where s.kind = 'admission_form' and s.submission_key = reserve_sms.submission_key
          and s.result in ('reserved', 'sent', 'provider_error')
    ) then
        return jsonb_build_object('outcome', 'duplicate');
    end if;

    select coalesce(sum(s.parts), 0) into spent
    from public.sms_sends s
    where s.tz_day = day and s.result in ('reserved', 'sent', 'provider_error');
    if spent + reserve_sms.parts > settings.daily_budget
       or (is_form and spent + reserve_sms.parts > settings.form_daily_cap) then
        insert into public.sms_sends (kind, to_phone, agent_id, tz_day, result, created_at, parts, submission_key)
        values (reserve_sms.kind, mobile, reserve_sms.agent_id, day, 'budget_reached', at_time, reserve_sms.parts, reserve_sms.submission_key);
        return jsonb_build_object('outcome', 'budget_reached');
    end if;

    -- Confirmation numbers to one mobile are limited per hour and per day;
    -- form SMS per day by their own setting. The school's own SMS (courtesy,
    -- approved) are left out of both.
    if (reserve_sms.kind in ('self_confirm', 'reset') and (
            (select count(*) from public.sms_sends s
             where s.to_phone = mobile and s.kind in ('self_confirm', 'reset') and s.result in ('reserved', 'sent', 'provider_error')
               and s.created_at > at_time - interval '1 hour') >= settings.per_mobile_hour
            or (select count(*) from public.sms_sends s
                where s.to_phone = mobile and s.kind in ('self_confirm', 'reset') and s.result in ('reserved', 'sent', 'provider_error')
                  and s.tz_day = day) >= settings.per_mobile_day))
       or (is_form and
            (select count(*) from public.sms_sends s
             where s.to_phone = mobile and s.kind = 'admission_form' and s.result in ('reserved', 'sent', 'provider_error')
               and s.tz_day = day) >= settings.form_per_mobile_day) then
        insert into public.sms_sends (kind, to_phone, agent_id, tz_day, result, created_at, parts, submission_key)
        values (reserve_sms.kind, mobile, reserve_sms.agent_id, day, 'mobile_limited', at_time, reserve_sms.parts, reserve_sms.submission_key);
        return jsonb_build_object('outcome', 'mobile_limited');
    end if;

    insert into public.sms_sends (kind, to_phone, agent_id, tz_day, result, created_at, parts, submission_key)
    values (reserve_sms.kind, mobile, reserve_sms.agent_id, day, 'reserved', at_time, reserve_sms.parts, reserve_sms.submission_key)
    returning id into made;
    return jsonb_build_object('outcome', 'reserved', 'send_id', made);
end;
$$;

revoke execute on function public.reserve_sms(text, text, uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.reserve_sms(text, text, uuid, integer, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 4. record_sms, as 20270120120100 made it, plus the form SMS's history
--    entries: once it has gone, each student the form made or matched gets
--    'admission_sms_sent' with their Admission Number and the mobile, by the
--    Admission form.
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
end;
$$;

revoke execute on function public.record_sms(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.record_sms(uuid, text, text, text) to service_role;
