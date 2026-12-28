-- Exporting and printing the Enrollments table (#826), beside Interviews,
-- Promo codes and the Marketing Agents
-- (20270320400100_agents_table_export.sql).
--
--   * enrollment_custodians(year, with_phones): the custodians of the year's
--     list in one read, for Full table. The phones need leads.export.
--   * export_log takes the Enrollments table's exports.
--   * record_table_export knows its columns. The custodian's phone goes out
--     only with leads.export, and the money columns only with payments.view,
--     so an export holding one can't be recorded without it. Enrolled by goes
--     with the money: "Fee waived" gives the discount away.
--
-- To add a table: its kind in the check below, its columns in `known`, and any
-- contact or money columns in `contacts` and `money`. Both replace what is
-- there, so keep every kind already in them.
--
-- The hosted runner applies each statement on its own, so each one here can
-- run again after a run that stopped part way.
--
-- Rollback: drop enrollment_custodians and put record_table_export back as
-- the migration before this one made it. Keep the kind in the check while
-- export_log holds a row of it.

select public.set_audit_actor('system');

-- [{ lead_id, custodian_name }] for every student year_enrollments lists, of
-- the caller's schools (staff_classes(), ADR 0011), both null when none is on
-- file. Needs leads.view. With `with_phones` each also has custodian_phone,
-- which needs leads.export. Refusal code: `forbidden`.
create or replace function public.enrollment_custodians(schedule_year integer, with_phones boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view')
       or (with_phones is not false and not public.has_permission('leads.export')) then
        raise exception 'forbidden';
    end if;
    return (
        select coalesce(
            jsonb_agg(
                jsonb_build_object('lead_id', l.id, 'custodian_name', c.full_name)
                || case when with_phones then jsonb_build_object('custodian_phone', c.phone) else '{}'::jsonb end
            ),
            '[]'::jsonb
        )
        from public.enrollment_holders(enrollment_custodians.schedule_year, false) h
        join public.leads l on l.id = h.lead_id
        left join public.guardian_contacts c on c.id = l.guardian_contact_id
    );
end;
$$;

revoke execute on function public.enrollment_custodians(integer, boolean) from public, anon, authenticated, service_role;
grant execute on function public.enrollment_custodians(integer, boolean) to authenticated;
comment on function public.enrollment_custodians(integer, boolean) is
    'The custodians of the Enrollments page''s students of one Enrollment year (#826), of the caller''s schools. Needs leads.view; the phones need leads.export.';

alter table public.export_log drop constraint if exists export_log_kind_check;
alter table public.export_log add constraint export_log_kind_check check (kind in ('students', 'interviews', 'promo_codes', 'agents', 'enrollments'));

-- Records one export or print of a standard table. Needs leads.view, as
-- seeing each of these tables does, leads.export for a contact column and
-- payments.view for a money column. `filters` says which rows: the choice made
-- (current_view, unfiltered or full) and, on a table with one, the enrollment
-- year, never a student.
--
-- Refusal codes: `not_permitted`, `invalid` with the field as JSON in the
-- detail.
create or replace function public.record_table_export(kind text, columns text[], row_count integer, output text, filters jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    known constant text[] := case record_table_export.kind
        when 'interviews' then array[
            'sn', 'registered', 'student', 'admission', 'status', 'gender', 'class', 'boarding',
            'interviewed', 'result', 'score', 'fee', 'sent'
        ]
        when 'promo_codes' then array['code', 'name', 'note', 'discount', 'fee', 'last_day', 'status', 'students']
        when 'agents' then array['registered', 'agent', 'mobile', 'code', 'status', 'account', 'discount', 'applicants']
        when 'enrollments' then array[
            'status', 'since', 'student', 'admission', 'class', 'boarding', 'stream', 'gender', 'enrolled_by',
            'fee', 'discount', 'paid', 'balance', 'next', 'due', 'custodian', 'custodian_phone'
        ]
    end;
    -- The columns that go out only with leads.export.
    contacts constant text[] := case record_table_export.kind
        when 'agents' then array['mobile']
        when 'enrollments' then array['custodian_phone']
        else '{}'::text[]
    end;
    -- The columns that go out only with payments.view.
    money constant text[] := case record_table_export.kind
        when 'enrollments' then array['enrolled_by', 'fee', 'discount', 'paid', 'balance', 'next', 'due']
        else '{}'::text[]
    end;
    yearly constant boolean := record_table_export.kind in ('interviews', 'enrollments');
    staff_id uuid;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

    if known is null then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'kind')::text;
    end if;
    if coalesce(cardinality(record_table_export.columns), 0) = 0
       or exists (select 1 from unnest(record_table_export.columns) c where c is null or not (c = any (known)))
       or (select count(distinct c) from unnest(record_table_export.columns) c) <> cardinality(record_table_export.columns) then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'columns')::text;
    end if;
    if (record_table_export.columns && contacts and not public.has_permission('leads.export'))
       or (record_table_export.columns && money and not public.has_permission('payments.view')) then
        raise exception 'not_permitted';
    end if;
    if record_table_export.row_count is null or record_table_export.row_count not between 0 and 5000 then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'row_count')::text;
    end if;
    if record_table_export.output is null or record_table_export.output not in ('csv', 'xlsx', 'pdf', 'print') then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'output')::text;
    end if;
    if jsonb_typeof(record_table_export.filters) is distinct from 'object'
       or exists (select 1 from jsonb_object_keys(record_table_export.filters) k where k <> 'scope' and not (yearly and k = 'enrollment_year'))
       or (yearly and jsonb_typeof(record_table_export.filters -> 'enrollment_year') is distinct from 'number')
       or coalesce(record_table_export.filters ->> 'scope', '') not in ('current_view', 'unfiltered', 'full') then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'filters')::text;
    end if;

    insert into public.export_log (exported_by, kind, columns, row_count, output, filters)
    values (staff_id, record_table_export.kind, record_table_export.columns, record_table_export.row_count,
            record_table_export.output, record_table_export.filters);
end;
$$;

revoke execute on function public.record_table_export(text, text[], integer, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.record_table_export(text, text[], integer, text, jsonb) to authenticated;
