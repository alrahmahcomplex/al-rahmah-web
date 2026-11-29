-- The Admission form children still waiting for their visit, for Home's
-- check-in bar as you type (prototype TP1NeoihcdmrhDAmnuuPXY v1). Read-only:
-- nothing here writes a row.
--
-- A child is an Admission form child when an admission_submissions row
-- created its lead, as admission_form_family decides it: the earliest such
-- submission, if two ever named it. It is waiting while it is Applied with
-- no closure mark, the rule of waitingChildren in
-- lib/services/admission-form-family.ts and of complete_admission_visit.
-- `family_waiting` counts the waiting children of that same submission, the
-- family check-in opens with, this child included.
--
-- No role reads admission_submissions through the API, so this function is
-- security definer. It refuses anyone without leads.view, the permission
-- admission_form_family and the leads select policy ask for, so it shows no
-- lead the caller could not already read. The app filters, orders and pages
-- the rows through PostgREST (lib/services/check-in-search.ts).

create function public.check_in_waiting()
returns table (
    lead_id uuid,
    admission_number text,
    student_name text,
    student_name_key text,
    class_name text,
    -- When the form was sent, and the child's place on it.
    sent_at timestamptz,
    sent_on date,
    form_position integer,
    family_waiting integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;

    return query
        with created as (
            select distinct on (x.lead_id) x.lead_id, x.submission_key, x.created_at, x.form_position
            from (
                select (o.value ->> 'lead_id')::uuid as lead_id, s.submission_key, s.created_at, (o.key)::integer as form_position
                from public.admission_submissions s
                cross join lateral jsonb_each(s.outcomes) o
                where o.value ->> 'result' = 'created'
            ) x
            order by x.lead_id, x.created_at
        ),
        waiting as (
            select c.submission_key, c.created_at, c.form_position, l.id, l.admission_number, l.student_name, l.student_name_key, l.class_name
            from created c
            join public.leads l on l.id = c.lead_id
            where l.status = 'Applied' and l.closure is null
        )
        select
            w.id,
            w.admission_number,
            w.student_name,
            w.student_name_key,
            w.class_name::text,
            w.created_at,
            (w.created_at at time zone 'Africa/Dar_es_Salaam')::date,
            w.form_position,
            (count(*) over (partition by w.submission_key))::integer
        from waiting w;
end;
$$;

revoke execute on function public.check_in_waiting() from public, anon;
grant execute on function public.check_in_waiting() to authenticated;
