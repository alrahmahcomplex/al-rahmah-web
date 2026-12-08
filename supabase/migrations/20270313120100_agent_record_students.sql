-- The agent's record page (#670, spec #666 decisions 16–22): one agent's
-- students for one admission year, for staff.
--
-- - agent_record_leads(agent) is the one rule from an agent record to its
--   students, for staff: the leads carrying its code, current students left
--   out. A record that isn't retired matches through agent_for_code, as
--   lead_count always has. A retired record keeps its code on the row, and
--   a code is never given to anyone else (retired_codes; Recreate reuses it
--   only for the same person), so a retired record matches the leads whose
--   code has the same discount_code_key, while no current record holds the
--   code and it is the record that retired last of those holding it
--   (retired_agent_for_code, the rule agent_recreatable uses). Once Recreate
--   gives the code to a new record, the students follow it there and the
--   retired record lists none, as #184 and #187 settled; if that new record
--   retires in turn, it alone keeps them. leads.referral_code is stored
--   normalised, so a key has two spellings, ABC-123 and ABC123; both
--   branches read both through the referral_code index, as
--   agent_code_carriers does. Internal: no API role may call it.
-- - lead_count reads through it, so the list's Applicants column and the
--   record page agree, retired records included. Its school filter and
--   leads.view check are unchanged.
-- - agent_record_students(agent_id, year) needs leads.view (`not_permitted`;
--   an agent session or a visitor is refused the same way), answers
--   `not_found` for an unknown agent and `invalid` for a year outside
--   2000–2100. `year` is the year asked for, or the current admission year
--   (the June rule of lib/school-calendar.ts, currentAdmissionYear).
-- - School split (ADR 0011): only students in staff_classes() are listed or
--   counted in `years`. Those in a school the caller can't see are given as
--   two numbers and nothing else: `hidden` for the year shown and
--   `hidden_total` for every year (decision 22).
-- - The amount a paid interview's code took off is the full interview fee
--   (interview_fee(false)) less the locked amount, when the lock says a
--   discount applied.
-- - No table or column is added, so record_delete_tables is unchanged.

create function public.agent_record_leads(agent public.marketing_agents)
returns setof public.leads
language sql
stable
security definer
set search_path = ''
as $$
    select l.*
    from public.agent_for_code(agent.code) a
    join public.leads l on l.referral_code = any (array[a.code, public.discount_code_key(a.code)])
    where agent.retired_at is null
      and a.id = agent.id
      and not l.current_student
    union all
    select l.*
    from public.leads l
    where agent.retired_at is not null
      and not exists (select 1 from public.agent_for_code(agent.code))
      and exists (select 1 from public.retired_agent_for_code(agent.code) r where r.id = agent.id)
      and l.referral_code = any (array[agent.code, public.discount_code_key(agent.code)])
      and not l.current_student;
$$;

revoke execute on function public.agent_record_leads(public.marketing_agents) from public, anon, authenticated, service_role;

-- lead_count as 20270304100300_school_split_lists.sql left it, reading the
-- agent's students through agent_record_leads.
create or replace function public.lead_count(agent public.marketing_agents)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
    select count(*)
    from public.agent_record_leads(agent) l
    where l.class_name = any ((select public.staff_classes())::public.lead_class[])
      and public.has_permission('leads.view');
$$;

create function public.agent_record_students(agent_id uuid, year integer default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    agent public.marketing_agents;
    today date := public.tanzania_today();
    shown_year integer;
    seen public.lead_class[] := (select public.staff_classes());
    result jsonb;
begin
    if not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    if agent_record_students.year is not null and agent_record_students.year not between 2000 and 2100 then
        raise exception 'invalid';
    end if;

    select a.* into agent from public.marketing_agents a where a.id = agent_record_students.agent_id;
    if agent.id is null then
        raise exception 'not_found';
    end if;

    shown_year := coalesce(
        agent_record_students.year,
        date_part('year', today)::integer + case when date_part('month', today) >= 6 then 1 else 0 end
    );

    with mine as (
        select l.*, coalesce(l.class_name = any (seen), false) as visible
        from public.agent_record_leads(agent) l
    ),
    listed as (
        select m.*
        from mine m
        where m.visible and m.enrollment_year = shown_year
    )
    select jsonb_build_object(
        'year', shown_year,
        'years', coalesce(
            (
                select jsonb_agg(jsonb_build_object('year', y.enrollment_year, 'count', y.n) order by y.enrollment_year desc)
                from (select m.enrollment_year, count(*) as n from mine m where m.visible group by m.enrollment_year) y
            ),
            '[]'::jsonb
        ),
        'students', coalesce(
            (
                select jsonb_agg(
                    jsonb_build_object(
                        'id', s.id,
                        'admission_number', s.admission_number,
                        'student_name', s.student_name,
                        'class_name', s.class_name,
                        'status', s.status,
                        'closed', s.closure is not null,
                        'created_at', s.created_at,
                        'custodian_name', c.full_name,
                        'custodian_phone', c.phone,
                        'custodian_relationship', s.custodian_relationship,
                        'custodian_relationship_description', s.custodian_relationship_description,
                        'fee_paid', coalesce(latest.fee_status::text = 'Paid', false),
                        'amount_off', case
                            when latest.fee_status::text = 'Paid' and latest.locked_discount_applied
                                then greatest(0, public.interview_fee(false) - latest.locked_amount)
                            else 0
                        end
                    )
                    order by s.created_at desc, s.id
                )
                from listed s
                left join public.guardian_contacts c on c.id = s.guardian_contact_id
                left join lateral (
                    select i.fee_status, i.locked_amount, i.locked_discount_applied
                    from public.interviews i
                    where i.lead = s.id
                    order by i.registered_at desc, i.id desc
                    limit 1
                ) latest on true
            ),
            '[]'::jsonb
        ),
        'hidden', (select count(*) from mine m where not m.visible and m.enrollment_year = shown_year),
        'hidden_total', (select count(*) from mine m where not m.visible)
    ) into result;

    return result;
end;
$$;

revoke execute on function public.agent_record_students(uuid, integer) from public, anon;
grant execute on function public.agent_record_students(uuid, integer) to authenticated;
