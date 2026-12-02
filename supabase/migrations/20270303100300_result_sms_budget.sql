-- Sending many results by SMS from the Interviews list (owner request
-- 2026-11-28, prototype KA76QVeYBjdbNQn6RD63t9, screen 5, approved
-- 2026-12-02): before sending, the confirmation says how many of today's SMS
-- are left, and how many of the ticked results fit in them.
--
-- result_sms_budget(), for staff with results.send: the day's budget and what
-- is left of it today, counted as reserve_sms and reserve_result_sms count it
-- (SMS parts reserved, sent or not answered, by the day in Tanzania). It
-- reads only the two numbers, never the log.
--
-- Rollback: drop result_sms_budget.

create function public.result_sms_budget()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    settings public.sms_settings;
    spent integer;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('results.send') then
        raise exception 'forbidden';
    end if;
    select * into settings from public.sms_settings;
    if settings.daily_budget is null then
        raise exception 'unavailable';
    end if;
    select coalesce(sum(s.parts), 0) into spent
    from public.sms_sends s
    where s.tz_day = (clock_timestamp() at time zone 'Africa/Dar_es_Salaam')::date
      and s.result in ('reserved', 'sent', 'provider_error');
    return jsonb_build_object(
        'daily_budget', settings.daily_budget,
        'left_today', greatest(settings.daily_budget - spent, 0)
    );
end;
$$;

revoke execute on function public.result_sms_budget() from public, anon;
grant execute on function public.result_sms_budget() to authenticated;
