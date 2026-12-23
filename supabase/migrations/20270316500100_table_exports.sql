-- Exporting and printing a standard table (#811): the Interviews table's
-- Export and Print write the same record as the Applicants export.
--
--   * export_log takes the Interviews table's exports beside the students',
--     and says what each one made: a CSV, an Excel workbook, a PDF or a
--     printed page (output). Every export before this was a CSV.
--   * record_table_export(kind, columns, row_count, output, filters) writes
--     one record. The table's rows are read by the caller under their own
--     row-level security; this only records that they were taken out.
--
-- No column of these tables is a parent's contact. One that is needs its own
-- entry here, behind leads.export as in export_leads.
--
-- The hosted runner applies each statement on its own, so each one here can
-- run again after a run that stopped part way.

select public.set_audit_actor('system');

alter table public.export_log drop constraint if exists export_log_kind_check;
alter table public.export_log add constraint export_log_kind_check check (kind in ('students', 'interviews'));

alter table public.export_log add column if not exists output text not null default 'csv'
    constraint export_log_output_check check (output in ('csv', 'xlsx', 'pdf', 'print'));

-- Records one export or print of a standard table. Needs leads.view, as
-- seeing the table does. `filters` says which rows: the enrollment year and
-- the choice made (current_view, unfiltered or full), never a student.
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
    known constant text[] := array[
        'sn', 'registered', 'student', 'admission', 'status', 'gender', 'class', 'boarding',
        'interviewed', 'result', 'score', 'fee', 'sent'
    ];
    staff_id uuid;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

    if record_table_export.kind is distinct from 'interviews' then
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
       or exists (select 1 from jsonb_object_keys(record_table_export.filters) k where k not in ('enrollment_year', 'scope'))
       or jsonb_typeof(record_table_export.filters -> 'enrollment_year') is distinct from 'number'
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
