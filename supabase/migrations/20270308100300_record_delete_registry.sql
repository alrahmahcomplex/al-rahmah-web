-- Delete records 1/4 (#645, spec #644, ADR 0012): the registry, the
-- allowance and the helpers every delete function uses. Nothing deletes
-- yet: delete_student comes with #646, the other four kinds with #647.
--
--   1. record_delete_tables: for each kind of record, every table and column
--      that holds it, and what a delete does there. The allowance below and
--      tests/integration/record-delete-registry.test.ts read the same rows.
--   2. The allowance. refuse_delete() and refuse_audit_log_change() let a
--      row-level DELETE through only while the transaction-local setting
--      records.deleting names a kind (student:<uuid>) and the table is
--      registered as deleted for that kind. TRUNCATE and UPDATE are refused
--      whatever the setting, and the audit log never lets a record_deleted
--      or hosted_reset line go. With the setting empty, every delete is
--      refused as before.
--   3. begin_record_delete and finish_record_delete: the only functions that
--      set the allowance. finish writes the one record_deleted line the
--      audit keeps (#644 decision 6).
--   4. audit_entries finds a deleted record's line by its Admission Number
--      or code, and gives a deleted student's line its Admission Number.
--
-- Supabase runs these statements one by one, outside a transaction, so the
-- table and its rows are one block; the functions follow as create or
-- replace.

do $migration$
begin
    create table public.record_delete_tables (
        kind text not null check (kind in ('student', 'marketing_agent', 'promo_code', 'fee_schedule', 'group_link')),
        table_name regclass not null,
        column_name text not null,
        -- deleted:  rows whose column holds the record, or a row deleted with
        --           it, are deleted with it. Only these tables let a delete
        --           through while the kind's delete runs.
        -- cleared:  rows that stay lose the value (set to null, or taken out
        --           of a list).
        -- dangling: rows that stay keep the id or the text; it points at
        --           nothing any more.
        -- blocks:   a row holding the value keeps what it points at: the
        --           delete is refused (a Fee schedule in use), or the row
        --           stays (a parent another student shares).
        how text not null check (how in ('deleted', 'cleared', 'dangling', 'blocks')),
        primary key (kind, table_name, column_name)
    );
    comment on table public.record_delete_tables is
        'What deleting each kind of record does to each table and column that holds it (ADR 0012). refuse_delete() reads it; a migration that adds such a column adds its row.';
    alter table public.record_delete_tables enable row level security;
    revoke all on public.record_delete_tables from anon, authenticated, service_role;

    insert into public.record_delete_tables (kind, table_name, column_name, how) values
        -- A student (#646): the lead and everything about them.
        ('student', 'public.leads', 'id', 'deleted'),
        ('student', 'public.leads', 'guardian_contact_id', 'blocks'),
        ('student', 'public.guardian_contacts', 'id', 'deleted'),
        ('student', 'public.guardian_contacts', 'pending_family_match_id', 'cleared'),
        ('student', 'public.admission_submissions', 'contact_id', 'deleted'),
        ('student', 'public.sibling_groups', 'legacy_contact_id', 'cleared'),
        ('student', 'public.sibling_groups', 'contact_ids', 'cleared'),
        ('student', 'public.sibling_groups', 'full_payer_lead_id', 'cleared'),
        ('student', 'public.sibling_group_members', 'lead_id', 'deleted'),
        ('student', 'public.sibling_group_members', 'sibling_of_lead_id', 'cleared'),
        ('student', 'public.audit_log', 'lead_id', 'deleted'),
        ('student', 'public.audit_log', 'row_id', 'deleted'),
        ('student', 'public.interviews', 'lead', 'deleted'),
        ('student', 'public.lead_fee_profiles', 'lead_id', 'deleted'),
        ('student', 'public.lead_fee_profiles', 'enrolled_trigger_payment_id', 'deleted'),
        ('student', 'public.follow_ups', 'lead_id', 'deleted'),
        ('student', 'public.follow_ups', 'replaces_id', 'deleted'),
        ('student', 'public.follow_up_records', 'lead_id', 'deleted'),
        ('student', 'public.follow_up_records', 'follow_up_id', 'deleted'),
        ('student', 'public.follow_up_records', 'next_follow_up_id', 'deleted'),
        ('student', 'public.reopening_requests', 'lead_id', 'deleted'),
        ('student', 'public.school_fee_payments', 'lead_id', 'deleted'),
        ('student', 'public.payment_adjustments', 'lead_id', 'deleted'),
        ('student', 'public.payment_adjustments', 'payment_id', 'deleted'),
        ('student', 'public.fee_announcements', 'lead_id', 'deleted'),
        ('student', 'public.fee_announcements', 'payment_id', 'deleted'),
        ('student', 'public.re_applications', 'lead_id', 'deleted'),
        ('student', 'public.re_applications', 'not_this_child_lead_id', 'dangling'),
        ('student', 'public.discount_requests', 'lead_id', 'deleted'),
        ('student', 'public.discount_requests', 'sibling_of_lead_id', 'dangling'),
        ('student', 'public.discount_reminders', 'request_id', 'deleted'),
        ('student', 'public.sibling_proof_asks', 'request_id', 'deleted'),
        ('student', 'public.whatsapp_group_invitations', 'lead_id', 'deleted'),
        ('student', 'public.whatsapp_group_invitations', 'sibling_lead_ids', 'dangling'),
        ('student', 'public.lead_sibling_results', 'lead_id', 'deleted'),
        ('student', 'public.sibling_fee_edits', 'lead_id', 'deleted'),
        ('student', 'public.seat_placements', 'lead_id', 'deleted'),
        ('student', 'public.stream_requests', 'lead_id', 'deleted'),
        ('student', 'public.applicant_assignees', 'lead_id', 'deleted'),
        ('student', 'public.lost_seats', 'lead_id', 'deleted'),
        ('student', 'public.lost_seats', 'taken_by_lead_id', 'dangling'),
        ('student', 'public.lost_seats', 'taken_by_payment_id', 'dangling'),
        ('student', 'public.seat_calls', 'lead_id', 'deleted'),
        ('student', 'public.seat_calls', 'lost_seat_id', 'deleted'),
        ('student', 'public.school_fee_refunds', 'lead_id', 'deleted'),
        ('student', 'public.school_fee_refunds', 'lost_seat_id', 'deleted'),
        ('student', 'public.seat_sync_queue', 'lead_id', 'deleted'),
        ('student', 'public.sms_sends', 'interview_id', 'dangling'),
        ('student', 'public.agent_status_changes', 'lead_ids', 'dangling'),
        ('student', 'public.discount_amount_changes', 'lead_ids', 'dangling'),
        ('student', 'public.kept_code_discounts', 'lead_id', 'deleted'),

        -- A marketing agent (#647): every record holding the code, so a
        -- recreated agent's whole chain, and their history and sign-in.
        ('marketing_agent', 'public.marketing_agents', 'id', 'deleted'),
        ('marketing_agent', 'public.marketing_agents', 'code', 'deleted'),
        ('marketing_agent', 'public.marketing_agents', 'typed_code', 'dangling'),
        ('marketing_agent', 'public.agent_status_changes', 'agent_id', 'deleted'),
        ('marketing_agent', 'public.agent_status_changes', 'old_agent_id', 'deleted'),
        ('marketing_agent', 'public.agent_status_changes', 'new_agent_id', 'deleted'),
        ('marketing_agent', 'public.agent_status_changes', 'code', 'deleted'),
        ('marketing_agent', 'public.agent_detached_logins', 'status_change_id', 'deleted'),
        ('marketing_agent', 'public.agent_events', 'agent_id', 'deleted'),
        ('marketing_agent', 'public.agent_events', 'attempt_id', 'deleted'),
        ('marketing_agent', 'public.agent_confirm_attempts', 'agent_id', 'deleted'),
        ('marketing_agent', 'public.agent_confirm_attempts', 'invite_event', 'deleted'),
        ('marketing_agent', 'public.agent_confirm_numbers', 'attempt_id', 'deleted'),
        ('marketing_agent', 'public.agent_confirm_misses', 'agent_id', 'deleted'),
        ('marketing_agent', 'public.agent_email_claims', 'agent_id', 'deleted'),
        ('marketing_agent', 'public.agent_email_claims', 'claim_id', 'deleted'),
        ('marketing_agent', 'public.agent_sign_in_removals', 'agent_id', 'deleted'),
        ('marketing_agent', 'public.discount_amount_changes', 'agent_id', 'deleted'),
        ('marketing_agent', 'public.sms_sends', 'agent_id', 'cleared'),
        ('marketing_agent', 'public.audit_log', 'row_id', 'deleted'),
        ('marketing_agent', 'public.leads', 'referral_code', 'dangling'),
        ('marketing_agent', 'public.re_applications', 'discount_code', 'dangling'),
        ('marketing_agent', 'public.kept_code_discounts', 'code', 'dangling'),

        -- A Promo code (#647): the code and its amount history.
        ('promo_code', 'public.promo_codes', 'id', 'deleted'),
        ('promo_code', 'public.promo_codes', 'code', 'deleted'),
        ('promo_code', 'public.discount_amount_changes', 'promo_code_id', 'deleted'),
        ('promo_code', 'public.audit_log', 'row_id', 'deleted'),
        ('promo_code', 'public.leads', 'referral_code', 'dangling'),
        ('promo_code', 'public.re_applications', 'discount_code', 'dangling'),
        ('promo_code', 'public.marketing_agents', 'typed_code', 'dangling'),
        ('promo_code', 'public.kept_code_discounts', 'code', 'dangling'),

        -- A Fee schedule (#647): only while nothing uses its year. Its empty
        -- streams go through seats.deleting_stream (refuse_stream_delete).
        ('fee_schedule', 'public.fee_schedules', 'id', 'deleted'),
        ('fee_schedule', 'public.fee_schedules', 'enrollment_year', 'deleted'),
        ('fee_schedule', 'public.fee_band_amounts', 'enrollment_year', 'deleted'),
        ('fee_schedule', 'public.class_seats', 'enrollment_year', 'deleted'),
        ('fee_schedule', 'public.streams', 'enrollment_year', 'deleted'),
        ('fee_schedule', 'public.whatsapp_group_links', 'enrollment_year', 'deleted'),
        ('fee_schedule', 'public.audit_log', 'row_id', 'deleted'),
        ('fee_schedule', 'public.streams', 'brought_up_from', 'blocks'),
        ('fee_schedule', 'public.seat_placements', 'stream_id', 'blocks'),
        ('fee_schedule', 'public.seat_placements', 'waiting_year', 'blocks'),
        ('fee_schedule', 'public.lost_seats', 'stream_id', 'blocks'),
        ('fee_schedule', 'public.lost_seats', 'enrollment_year', 'blocks'),
        ('fee_schedule', 'public.stream_requests', 'enrollment_year', 'blocks'),
        ('fee_schedule', 'public.stream_requests', 'resolved_by_stream_id', 'blocks'),
        ('fee_schedule', 'public.leads', 'enrollment_year', 'blocks'),
        ('fee_schedule', 'public.re_applications', 'enrollment_year', 'blocks'),
        ('fee_schedule', 'public.seat_calls', 'enrollment_year', 'blocks'),
        ('fee_schedule', 'public.whatsapp_group_invitations', 'enrollment_year', 'blocks'),
        ('fee_schedule', 'public.interviews', 'serial_year', 'blocks'),
        ('fee_schedule', 'public.interview_serial_counters', 'enrollment_year', 'dangling'),
        ('fee_schedule', 'public.seat_sync_queue', 'retry_year', 'dangling'),

        -- A WhatsApp group link (#647): the row and its history; invitations
        -- already sent keep the address they sent.
        ('group_link', 'public.whatsapp_group_links', 'id', 'deleted'),
        ('group_link', 'public.audit_log', 'row_id', 'deleted');

    -- The one line a delete leaves (finish_record_delete), found by the id
    -- it deleted and by its Admission Number or code.
    create index audit_log_record_deleted_idx on public.audit_log (row_id) where action = 'record_deleted';
    create index audit_log_record_deleted_number_idx on public.audit_log ((new_values ->> 'number')) where action = 'record_deleted';
end;
$migration$;

-- ---------------------------------------------------------------------------
-- 2. The allowance.
-- ---------------------------------------------------------------------------

-- Audited rows are deactivated or retired, never erased, with one way out:
-- while a delete function runs (records.deleting names its kind, set only by
-- begin_record_delete), a row-level DELETE on a table registered as deleted
-- for that kind goes through (ADR 0012). TRUNCATE never does. Tables never
-- registered (staff, roles, permissions...) refuse whatever the setting.
-- Security definer, to read the registry, which no API role may.
create or replace function public.refuse_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    deleting text := nullif(current_setting('records.deleting', true), '');
begin
    if deleting is not null and tg_op = 'DELETE' and tg_level = 'ROW' then
        if exists (
            select 1 from public.record_delete_tables r
            where r.kind = split_part(deleting, ':', 1)
              and r.table_name = tg_relid
              and r.how = 'deleted'
        ) then
            return old;
        end if;
    end if;
    raise exception 'delete_refused' using detail = tg_table_name;
end;
$$;

revoke execute on function public.refuse_delete() from public, anon, authenticated, service_role;

-- The audit log is append-only for everyone, the secret key and the database
-- owner included. A wrong row is corrected only by a reviewed migration that
-- drops this trigger for the length of the fix. The one exception: while a
-- delete function runs, the deleted record's own lines go (ADR 0012), never
-- by UPDATE or TRUNCATE, and never a record_deleted or hosted_reset line.
create or replace function public.refuse_audit_log_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    deleting text := nullif(current_setting('records.deleting', true), '');
begin
    if deleting is not null and tg_op = 'DELETE' and tg_level = 'ROW' then
        if old.action not in ('record_deleted', 'hosted_reset') and exists (
            select 1 from public.record_delete_tables r
            where r.kind = split_part(deleting, ':', 1)
              and r.table_name = 'public.audit_log'::regclass
              and r.how = 'deleted'
        ) then
            return old;
        end if;
    end if;
    raise exception 'audit_log_is_append_only' using detail = lower(tg_op);
end;
$$;

revoke execute on function public.refuse_audit_log_change() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The helpers. Granted to no API role: only the delete functions, which
--    run as their owner, call them.
-- ---------------------------------------------------------------------------

-- The table a kind's record lives in.
create or replace function public.record_delete_root(kind text)
returns regclass
language sql
immutable
set search_path = ''
as $$
    select case record_delete_root.kind
        when 'student' then 'public.leads'::regclass
        when 'marketing_agent' then 'public.marketing_agents'::regclass
        when 'promo_code' then 'public.promo_codes'::regclass
        when 'fee_schedule' then 'public.fee_schedules'::regclass
        when 'group_link' then 'public.whatsapp_group_links'::regclass
    end;
$$;

revoke execute on function public.record_delete_root(text) from public, anon, authenticated, service_role;

-- Whether a record with this id was deleted: its record_deleted line exists.
-- A delete function checks it before not_found, so a second press answers
-- already_deleted.
create or replace function public.record_was_deleted(record_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.audit_log a
        where a.action = 'record_deleted' and a.row_id = record_was_deleted.record_id
    );
$$;

revoke execute on function public.record_was_deleted(uuid) from public, anon, authenticated, service_role;

-- Starts deleting one record of kind: refuses a record already deleted, and,
-- unless this is a dry run, a reason that is blank or over 300 characters
-- (reason_required, reason_too_long) and a confirmation that isn't
-- confirm_text, compared in capitals with spaces squeezed
-- (confirm_mismatch). Then turns the allowance on for the kind and answers
-- the setting it replaced, for finish_record_delete to put back. The caller
-- has already checked the permission and that the caller may reach the
-- record (#644: permission, reach, then reason and confirm, before any lock).
create or replace function public.begin_record_delete(
    kind text,
    record_id uuid,
    reason text,
    confirm text,
    confirm_text text,
    dry_run boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    previous text := coalesce(current_setting('records.deleting', true), '');
begin
    if public.record_delete_root(begin_record_delete.kind) is null then
        raise exception 'unknown_kind' using detail = begin_record_delete.kind;
    end if;
    if begin_record_delete.record_id is null then
        raise exception 'not_found';
    end if;
    if public.record_was_deleted(begin_record_delete.record_id) then
        raise exception 'already_deleted';
    end if;
    if not coalesce(begin_record_delete.dry_run, false) then
        if nullif(btrim(coalesce(begin_record_delete.reason, '')), '') is null then
            raise exception 'reason_required';
        end if;
        if char_length(btrim(begin_record_delete.reason)) > 300 then
            raise exception 'reason_too_long';
        end if;
        if nullif(btrim(coalesce(begin_record_delete.confirm_text, '')), '') is null
           or upper(regexp_replace(btrim(coalesce(begin_record_delete.confirm, '')), '\s+', ' ', 'g'))
              <> upper(regexp_replace(btrim(begin_record_delete.confirm_text), '\s+', ' ', 'g')) then
            raise exception 'confirm_mismatch';
        end if;
    end if;
    perform set_config('records.deleting', begin_record_delete.kind || ':' || begin_record_delete.record_id::text, true);
    return previous;
end;
$$;

revoke execute on function public.begin_record_delete(text, uuid, text, text, text, boolean) from public, anon, authenticated, service_role;

-- Ends the delete begin_record_delete started: checks every deferred foreign
-- key now, writes the one line the audit keeps and puts the setting back.
-- details holds only the line's own fields (#644 "Audit line"), never a
-- copied row: name and reason always; number (the Admission Number, or the
-- code), class, year, school, status, referral_code, school_fees,
-- interview_fee_paid and custodian_deleted where they apply; students, amount
-- and rows_deleted for a code. Answers the line's id.
create or replace function public.finish_record_delete(
    kind text,
    record_id uuid,
    details jsonb,
    previous text
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
    allowed constant text[] := array[
        'name', 'number', 'class', 'year', 'school', 'status', 'referral_code', 'school_fees',
        'interview_fee_paid', 'custodian_deleted', 'reason', 'students', 'amount', 'rows_deleted'
    ];
    extra text[];
    area text;
    actor record;
    logged bigint;
begin
    if current_setting('records.deleting', true) is distinct from finish_record_delete.kind || ':' || finish_record_delete.record_id::text then
        raise exception 'not_deleting' using detail = finish_record_delete.kind;
    end if;
    if jsonb_typeof(finish_record_delete.details) is distinct from 'object'
       or nullif(btrim(coalesce(finish_record_delete.details ->> 'name', '')), '') is null
       or nullif(btrim(coalesce(finish_record_delete.details ->> 'reason', '')), '') is null then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'details')::text;
    end if;
    extra := array(
        select k from jsonb_object_keys(finish_record_delete.details) as k
        where not (k = any (allowed))
        order by k
    );
    if cardinality(extra) > 0 then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'details', 'keys', to_jsonb(extra))::text;
    end if;

    -- A row the delete left pointing at a deleted one fails here, inside the
    -- delete, not at commit.
    set constraints all immediate;

    select s.scope into area from public.audit_scopes s where s.table_name = public.record_delete_root(finish_record_delete.kind);
    select * into actor from public.audit_actor();
    if actor.kind is null then
        raise exception 'no_audit_actor' using detail = 'record_deleted';
    end if;

    insert into public.audit_log (row_id, action, new_values, scope, actor_kind, actor_staff_id)
    values (
        finish_record_delete.record_id,
        'record_deleted',
        jsonb_build_object('kind', finish_record_delete.kind) || finish_record_delete.details,
        area,
        actor.kind,
        actor.staff_id
    )
    returning id into logged;

    perform set_config('records.deleting', coalesce(finish_record_delete.previous, ''), true);
    return logged;
end;
$$;

revoke execute on function public.finish_record_delete(text, uuid, jsonb, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. audit_entries, as 20261130990300_super_admin_role.sql made it. The
--    record filter also takes a deleted student's Admission Number and a
--    deleted agent's or Promo code's code, matching that record's
--    record_deleted line, and a deleted student's line gives its Admission
--    Number. Signature and grants unchanged.
-- ---------------------------------------------------------------------------

-- The system audit screen: every audit row, newest first, a page at a time,
-- with the actor's name and the lead's Admission Number. Filters, each
-- optional: days in East Africa Time from and to (inclusive), the actor (a
-- staff id, or `system`, `public_form`, `workbook_import`), the area
-- (`lead`, `payment`, `staff_admin`) and the record (an Admission Number, a
-- record id matched against the row and the lead, or the code of a deleted
-- agent or Promo code). A record that is a lead also matches every parent or
-- guardian contact it is or was linked to, as lead_history does, since those
-- rows carry the contact's id and no lead. A deleted record matches its
-- record_deleted line. `total` repeats the number of matching rows on every
-- row. Refusal codes: `forbidden`, and `invalid` for a bad page or filter.
create or replace function public.audit_entries(
    from_day date default null,
    to_day date default null,
    actor text default null,
    area text default null,
    record text default null,
    page_limit integer default 50,
    page_offset integer default 0
)
returns table (
    id bigint,
    created_at timestamptz,
    scope text,
    table_name text,
    row_id uuid,
    lead_id uuid,
    admission_number text,
    action text,
    old_values jsonb,
    new_values jsonb,
    actor_kind text,
    actor_staff_id uuid,
    actor_name text,
    total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
    actor_kind_filter text;
    actor_staff_filter uuid;
    record_text text := nullif(btrim(coalesce(audit_entries.record, '')), '');
    record_id uuid;
    record_lead uuid;
    deleted_id uuid;
    typed_code text;
    related_contacts uuid[] := '{}';
begin
    if not public.has_permission('audit.view') then
        raise exception 'forbidden';
    end if;

    if page_limit is null or page_limit not between 1 and 200 or page_offset is null or page_offset < 0
       or (audit_entries.area is not null and audit_entries.area not in ('lead', 'payment', 'staff_admin')) then
        raise exception 'invalid';
    end if;

    if audit_entries.actor in ('system', 'public_form', 'workbook_import') then
        actor_kind_filter := audit_entries.actor;
    elsif audit_entries.actor is not null then
        begin
            actor_staff_filter := audit_entries.actor::uuid;
        exception when invalid_text_representation then
            raise exception 'invalid';
        end;
        actor_kind_filter := 'staff';
    end if;

    if record_text is not null then
        if upper(record_text) ~ '^ADMSN-[0-9]{5}$' then
            select l.id into record_lead from public.leads l where l.admission_number = upper(record_text);
            -- A deleted student's number matches its record_deleted line.
            if record_lead is null then
                select a.row_id into deleted_id
                from public.audit_log a
                where a.action = 'record_deleted'
                  and a.new_values ->> 'number' = upper(record_text)
                  and a.new_values ->> 'kind' = 'student'
                order by a.id desc
                limit 1;
            end if;
            -- A Promo code may take any shape, an Admission Number's too: a
            -- number no student held may be a deleted Promo code.
            if record_lead is null and deleted_id is null then
                select a.row_id into deleted_id
                from public.audit_log a
                where a.action = 'record_deleted'
                  and a.new_values ->> 'kind' in ('marketing_agent', 'promo_code')
                  and public.discount_code_key(a.new_values ->> 'number')
                      = public.discount_code_key(public.normalize_referral_code(record_text))
                order by a.id desc
                limit 1;
            end if;
            -- An Admission Number nobody holds matches nothing.
            record_id := coalesce(record_lead, deleted_id, '00000000-0000-0000-0000-000000000000'::uuid);
        else
            begin
                record_id := record_text::uuid;
            exception when invalid_text_representation then
                -- The code of a deleted agent or Promo code, by its key, so
                -- SAL-014 and SAL014 both find it.
                typed_code := public.normalize_referral_code(record_text);
                select a.row_id into deleted_id
                from public.audit_log a
                where a.action = 'record_deleted'
                  and a.new_values ->> 'kind' in ('marketing_agent', 'promo_code')
                  and public.discount_code_key(a.new_values ->> 'number') = public.discount_code_key(typed_code)
                order by a.id desc
                limit 1;
                if deleted_id is null then
                    raise exception 'invalid';
                end if;
                record_id := deleted_id;
            end;
            if record_id is distinct from deleted_id then
                select l.id into record_lead from public.leads l where l.id = record_id;
            end if;
        end if;
    end if;

    if record_lead is not null then
        select coalesce(array_agg(distinct c.contact_id), '{}') into related_contacts
        from (
            select l.guardian_contact_id as contact_id from public.leads l where l.id = record_lead
            union
            select (a.new_values ->> 'guardian_contact_id')::uuid
            from public.audit_log a
            where a.table_name = 'leads' and a.row_id = record_lead and a.new_values ? 'guardian_contact_id'
            union
            select (a.old_values ->> 'guardian_contact_id')::uuid
            from public.audit_log a
            where a.table_name = 'leads' and a.row_id = record_lead and a.old_values ? 'guardian_contact_id'
        ) c
        where c.contact_id is not null;
    end if;

    return query
    select a.id, a.created_at, a.scope, a.table_name, a.row_id, a.lead_id,
           coalesce(
               l.admission_number,
               case when a.action = 'record_deleted' and a.new_values ->> 'kind' = 'student' then a.new_values ->> 'number' end
           ),
           a.action, a.old_values, a.new_values, a.actor_kind, a.actor_staff_id, s.full_name,
           count(*) over ()
    from public.audit_log a
    left join public.leads l on l.id = a.lead_id
    left join public.staff_members s on s.id = a.actor_staff_id
    where (from_day is null or a.created_at >= (from_day::timestamp at time zone 'Africa/Dar_es_Salaam'))
      and (to_day is null or a.created_at < ((to_day + 1)::timestamp at time zone 'Africa/Dar_es_Salaam'))
      and (actor_kind_filter is null or a.actor_kind = actor_kind_filter)
      and (actor_staff_filter is null or a.actor_staff_id = actor_staff_filter)
      and (audit_entries.area is null or a.scope = audit_entries.area)
      and (record_id is null or a.row_id = record_id or a.lead_id = record_id
           or (a.table_name = 'guardian_contacts' and a.row_id = any (related_contacts)))
    order by a.created_at desc, a.id desc
    limit page_limit offset page_offset;
end;
$$;
