-- Exporting and printing the Promo codes table (#817), beside Interviews
-- (20270316500100_table_exports.sql).
--
--   * export_log takes the Promo codes table's exports.
--   * record_table_export knows each table's own columns, and whether its list
--     is one enrollment year's. Promo codes have no year, so their record
--     holds none.
--
-- To add a table: its kind in the check below, and its columns in `known`.
-- Both replace what is there, so keep every kind already in them.
--
-- The hosted runner applies each statement on its own, so each one here can
-- run again after a run that stopped part way.

select public.set_audit_actor('system');

alter table public.export_log drop constraint if exists export_log_kind_check;
alter table public.export_log add constraint export_log_kind_check check (kind in ('students', 'interviews', 'promo_codes'));

-- Records one export or print of a standard table. Needs leads.view, as
-- seeing each of these tables does. `filters` says which rows: the choice made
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
    end;
    yearly constant boolean := record_table_export.kind = 'interviews';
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
