-- Saving table cells (#796, spec #794 part 2 of 5): the database side of the
-- standard table's edit mode on Interviews.
--
--   * save_lead_cells(lead_id, interview_id, changes) saves one student's
--     changed cells. It takes the save's locks, checks every cell's `from`
--     against the value under the lock (the stale check), then saves each
--     group through today's function, each group in a block of its own so
--     one refusal leaves the others saved.
--   * preview_lead_fee(lead_id, class_name, day_or_boarding) is the School
--     fee an unsaved Class or Day or boarding would give, written and rolled
--     back so it matches what the save does.
--   * lead_cell_change(lead_id, interview_id, field) is the newest change of
--     one cell: who, when and the value, for a refused cell.
--
-- No table changes. The hosted runner applies each statement on its own:
-- every statement here is a create or replace, a revoke or a grant, so a
-- run stopped part way through is finished by running the file again.

-- The value of one table cell, as JSON, or JSON null when empty. Fields:
-- class_name, day_or_boarding and gender on the student; interviewed_on,
-- result, score and interview_fee on the interview. Internal.
create or replace function public.lead_cell_value(lead public.leads, interview public.interviews, field text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
    select coalesce(case lead_cell_value.field
        when 'class_name' then to_jsonb(lead.class_name::text)
        when 'day_or_boarding' then to_jsonb(lead.day_or_boarding::text)
        when 'gender' then to_jsonb(lead.gender::text)
        when 'interviewed_on' then to_jsonb(interview.interview_date::text)
        when 'result' then to_jsonb(interview.result::text)
        when 'score' then to_jsonb(interview.score)
        when 'interview_fee' then to_jsonb(interview.fee_status::text)
    end, 'null'::jsonb);
$$;

revoke execute on function public.lead_cell_value(public.leads, public.interviews, text) from public, anon, authenticated, service_role;

-- Whether two values of a cell are the same: scores as numbers, so 75 and
-- 75.0 match; everything else as JSON. Internal.
create or replace function public.lead_cell_same(field text, a jsonb, b jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
    select case
        when jsonb_typeof(a) = 'null' or jsonb_typeof(b) = 'null' then jsonb_typeof(a) = jsonb_typeof(b)
        when lead_cell_same.field = 'score' then (a #>> '{}')::numeric = (b #>> '{}')::numeric
        else a = b
    end;
$$;

revoke execute on function public.lead_cell_same(text, jsonb, jsonb) from public, anon, authenticated, service_role;

-- Saves one student's changed cells from the standard table.
--
-- `changes` is an array of {field, from, to}: `from` the value the screen
-- showed (null when empty), `to` the new one. Scores are numbers; dates are
-- YYYY-MM-DD; the other values are text as the database spells them. Each
-- field at most once. `interview_id` names the interview row the cells sit
-- on, the student's own, and may be null when no interview cell changed.
--
-- The answer is {cells, assignee_cleared}: one entry per change, in the order
-- sent, {field, outcome: saved} or {field, outcome: refused, code, reason,
-- now}. Codes: stale (someone changed it since `from`; `now` is its value
-- with leads.view), closed, not_permitted, duplicate, invalid (`reason` is
-- the save's own refusal, such as score_out_of_range), partner_refused
-- (another cell of its group was refused) and failed. assignee_cleared is
-- the name of an assignee a Class change removed, as update_lead_details
-- gives it.
--
-- Groups, each saved whole or not at all: Day or boarding; Gender;
-- Interviewed, Result and Score; Interview fee; Class, last, so a move into
-- another school doesn't stop the caller saving the rest. Each through
-- today's function, with its permission: update_lead_details (leads.edit),
-- record_interview_result (interviews.record, and visits.record for an
-- Applied student) and set_interview_fee_status
-- (interview_payments.record). Their side effects run as they do there.
-- The student's name is not a cell here: it saves through the name sheet.
--
-- Locks: the Family, then the student, then the interview, the order every
-- fee change takes. Every stale check runs under them, before any group
-- writes, and they are held until the commit.
create or replace function public.save_lead_cells(lead_id uuid, interview_id uuid, changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    fields constant text[] := array['class_name', 'day_or_boarding', 'gender', 'interviewed_on', 'result', 'score', 'interview_fee'];
    lead public.leads;
    interview public.interviews;
    cell jsonb;
    field text;
    sent jsonb := '{}'::jsonb;
    current_value jsonb;
    verdict jsonb := '{}'::jsonb;
    group_fields text[];
    group_sent text[];
    permission text;
    stale_found boolean;
    closed boolean := false;
    sees_values boolean := public.has_permission('leads.view');
    saved jsonb;
    assignee_cleared text;
    message text;
    code text;
    target text;
    final_date date;
    final_result text;
    final_score numeric;
    cells jsonb := '[]'::jsonb;
begin
    if auth.role() is distinct from 'authenticated'
       or not (public.has_permission('leads.edit')
               or public.has_permission('interviews.record')
               or public.has_permission('interview_payments.record')) then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a student in a class the caller may not see.
    perform public.require_lead_access(save_lead_cells.lead_id);

    -- The changes' shape. A malformed call is the caller's mistake, refused
    -- whole.
    if jsonb_typeof(save_lead_cells.changes) is distinct from 'array' or jsonb_array_length(save_lead_cells.changes) = 0 then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'changes')::text;
    end if;
    for cell in select c from jsonb_array_elements(save_lead_cells.changes) c loop
        field := cell ->> 'field';
        if jsonb_typeof(cell) is distinct from 'object' or field is null or not (field = any (fields))
           or sent ? field or not (cell ? 'from') or not (cell ? 'to') then
            raise exception 'invalid' using detail = jsonb_build_object('field', coalesce(field, 'changes'))::text;
        end if;
        if jsonb_typeof(cell -> 'from') not in ('null', case when field = 'score' then 'number' else 'string' end)
           or jsonb_typeof(cell -> 'to') not in ('null', case when field = 'score' then 'number' else 'string' end) then
            raise exception 'invalid' using detail = jsonb_build_object('field', field)::text;
        end if;
        sent := sent || jsonb_build_object(field, cell);
    end loop;
    if (sent ?| array['interviewed_on', 'result', 'score', 'interview_fee']) and save_lead_cells.interview_id is null then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'interview_id')::text;
    end if;

    perform public.lock_lead_family(save_lead_cells.lead_id);
    select * into lead from public.leads l where l.id = save_lead_cells.lead_id for update;
    if not found then
        raise exception 'not_found';
    end if;
    -- Again under the lock: the student may have moved school since.
    perform public.require_lead_access(lead.id);
    if save_lead_cells.interview_id is not null then
        -- Only the student's own interview is locked.
        select * into interview from public.interviews i
        where i.id = save_lead_cells.interview_id and i.lead = lead.id
        for update;
        if not found then
            raise exception 'not_found';
        end if;
    end if;

    begin
        perform public.assert_lead_open(lead.id);
    exception when others then
        if sqlerrm <> 'lead_closed' then
            raise;
        end if;
        closed := true;
    end;

    -- The checks, before anything is written: each group's permission,
    -- then closed, as today's saves order them, then each cell against its
    -- value now. A cell already
    -- holding its new value is no conflict.
    foreach field in array fields loop
        if not sent ? field then
            continue;
        end if;
        permission := case
            when field in ('class_name', 'day_or_boarding', 'gender') then 'leads.edit'
            when field = 'interview_fee' then 'interview_payments.record'
            else 'interviews.record'
        end;
        current_value := public.lead_cell_value(lead, interview, field);
        if not public.has_permission(permission) then
            verdict := verdict || jsonb_build_object(field, jsonb_build_object('code', 'not_permitted'));
        elsif closed then
            verdict := verdict || jsonb_build_object(field, jsonb_build_object('code', 'closed'));
        elsif not public.lead_cell_same(field, sent -> field -> 'from', current_value)
              and not public.lead_cell_same(field, sent -> field -> 'to', current_value) then
            verdict := verdict || jsonb_build_object(field, jsonb_build_object('code', 'stale')
                || case when sees_values then jsonb_build_object('now', current_value) else '{}'::jsonb end);
        end if;
    end loop;

    -- Day or boarding, Gender, the interview, the fee, then Class.
    foreach group_fields slice 1 in array array[
        array['day_or_boarding', null, null],
        array['gender', null, null],
        array['interviewed_on', 'result', 'score'],
        array['interview_fee', null, null],
        array['class_name', null, null]
    ] loop
        group_sent := array(select f from unnest(group_fields) f where f is not null and sent ? f);
        if cardinality(group_sent) = 0 then
            continue;
        end if;

        -- A refused cell refuses its partners.
        stale_found := exists (select 1 from unnest(group_sent) f where verdict ? f);
        if stale_found then
            foreach field in array group_sent loop
                if not verdict ? field then
                    verdict := verdict || jsonb_build_object(field, jsonb_build_object('code', 'partner_refused'));
                end if;
            end loop;
            continue;
        end if;

        -- Nothing to write when every cell already holds its new value.
        if not exists (
            select 1 from unnest(group_sent) f
            where not public.lead_cell_same(f, sent -> f -> 'to', public.lead_cell_value(lead, interview, f))
        ) then
            continue;
        end if;

        target := null;
        begin
            if group_fields[1] in ('day_or_boarding', 'gender', 'class_name') then
                saved := public.update_lead_details(
                    lead.id,
                    jsonb_build_object(group_sent[1], sent -> group_sent[1] -> 'to')
                );
                if saved ->> 'result' = 'duplicate' then
                    raise exception 'duplicate';
                end if;
                if group_sent[1] = 'class_name' then
                    assignee_cleared := saved ->> 'assignee_cleared';
                end if;
            elsif group_fields[1] = 'interview_fee' then
                perform public.set_interview_fee_status(interview.id, sent -> 'interview_fee' ->> 'to');
            else
                -- The three cells save together; one left out keeps its value.
                final_date := case when sent ? 'interviewed_on' then (sent -> 'interviewed_on' ->> 'to')::date else interview.interview_date end;
                final_result := case when sent ? 'result' then sent -> 'result' ->> 'to' else interview.result::text end;
                final_score := case when sent ? 'score' then (sent -> 'score' ->> 'to')::numeric else interview.score end;
                perform public.record_interview_result(interview.id, final_date, final_result, final_score);
            end if;
        exception when others then
            get stacked diagnostics message = message_text;
            code := case
                when message = 'lead_closed' then 'closed'
                -- forbidden: the interview fee's amount is read with
                -- leads.view, which a role allowed to mark the fee might lack.
                when message in ('not_permitted', 'forbidden', 'no_access') or sqlstate = '42501' then 'not_permitted'
                when message = 'duplicate' then 'duplicate'
                when message in ('invalid', 'incomplete', 'score_out_of_range', 'score_too_precise',
                                 'date_in_future', 'date_before_registration', 'invalid_status', 'no_change')
                     or sqlstate in ('22007', '22008', '22P02') then 'invalid'
                else 'failed'
            end;
            -- The cell the refusal is about, when the save says; otherwise
            -- every cell of the group shares it.
            if group_fields[1] = 'interviewed_on' and code = 'invalid' then
                target := case
                    when message in ('score_out_of_range', 'score_too_precise') then 'score'
                    when message in ('date_in_future', 'date_before_registration') or sqlstate in ('22007', '22008') then 'interviewed_on'
                    when message = 'incomplete' then case
                        when final_date is null then 'interviewed_on'
                        when final_result is null or final_result not in ('Passed', 'Conditional', 'Failed') then 'result'
                        when final_score is null then 'score'
                    end
                end;
                if not target = any (group_sent) then
                    target := null;
                end if;
            end if;
            foreach field in array group_sent loop
                verdict := verdict || jsonb_build_object(field, case
                    when target is null or target = field then jsonb_build_object(
                        'code', code,
                        'reason', case when code = 'invalid' then case
                            when sqlstate in ('22007', '22008', '22P02') then 'invalid'
                            else message
                        end end
                    )
                    else jsonb_build_object('code', 'partner_refused')
                end);
            end loop;
            if code = 'failed' then
                raise warning 'save_lead_cells: % failed (%: %)', group_fields[1], sqlstate, message;
            end if;
        end;
    end loop;

    for cell in select c from jsonb_array_elements(save_lead_cells.changes) c loop
        field := cell ->> 'field';
        cells := cells || jsonb_build_array(case
            when verdict ? field then jsonb_strip_nulls(jsonb_build_object(
                'field', field,
                'outcome', 'refused',
                'code', verdict -> field ->> 'code',
                'reason', verdict -> field ->> 'reason'
            )) || case when verdict -> field ? 'now'
                       then jsonb_build_object('now', verdict -> field -> 'now') else '{}'::jsonb end
            else jsonb_build_object('field', field, 'outcome', 'saved')
        end);
    end loop;

    return jsonb_build_object('cells', cells, 'assignee_cleared', assignee_cleared);
end;
$$;

revoke execute on function public.save_lead_cells(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_lead_cells(uuid, uuid, jsonb) to authenticated;

-- The School fee an unsaved Class or Day or boarding would give the
-- student, for the Save check. A null class or Day or boarding keeps the
-- student's own. The change is made and rolled back, so the fee comes from
-- the same recompute the save runs, a Sibling or other discount included.
--
-- Needs leads.view. The amounts, school_fee and school_fee_after, need
-- payments.view as well, lead_school_fee's rule; without it they are null and
-- only `changes` says whether the fee moves. has_schedule is false while the
-- year has no Fee schedule, and then there is no fee to show.
create or replace function public.preview_lead_fee(lead_id uuid, class_name text, day_or_boarding text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    lead public.leads;
    new_class public.lead_class;
    new_boarding public.day_or_boarding;
    sees_fees boolean;
    before_fee record;
    after_fee record;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a student in a class the caller may not see.
    perform public.require_lead_access(preview_lead_fee.lead_id);
    sees_fees := public.has_permission('payments.view');

    -- Made and rolled back. Only this block raises U0796, so any other error
    -- leaves the function. The Family lock and the student's row first, the
    -- order the save takes, so the fee before and after are read from one
    -- state. Variables keep their values after the rollback; the rows don't.
    begin
        perform public.lock_lead_family(preview_lead_fee.lead_id);
        select * into lead from public.leads l where l.id = preview_lead_fee.lead_id for update;
        if not found then
            raise exception 'not_found';
        end if;
        -- Again under the lock: the student may have moved school since.
        perform public.require_lead_access(lead.id);
        perform public.assert_lead_open(lead.id);

        begin
            new_class := coalesce(preview_lead_fee.class_name::public.lead_class, lead.class_name);
        exception when invalid_text_representation then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'class_name')::text;
        end;
        begin
            new_boarding := coalesce(preview_lead_fee.day_or_boarding::public.day_or_boarding, lead.day_or_boarding);
        exception when invalid_text_representation then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'day_or_boarding')::text;
        end;
        -- update_lead_details' rule: a current student keeps their class.
        if lead.current_student and new_class <> lead.class_name then
            raise exception 'not_permitted';
        end if;

        select f.has_schedule, f.school_fee into before_fee from public.lead_fee_amounts(lead.id) f;
        update public.leads l
        set class_name = new_class, day_or_boarding = new_boarding
        where l.id = lead.id;
        select f.has_schedule, f.school_fee into after_fee from public.lead_fee_amounts(lead.id) f;
        raise exception 'preview_only' using errcode = 'U0796';
    exception when sqlstate 'U0796' then
        null;
    end;

    return jsonb_build_object(
        'has_schedule', coalesce(after_fee.has_schedule, false),
        'changes', before_fee.school_fee is distinct from after_fee.school_fee,
        'school_fee', case when sees_fees then before_fee.school_fee end,
        'school_fee_after', case when sees_fees then after_fee.school_fee end
    );
end;
$$;

revoke execute on function public.preview_lead_fee(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.preview_lead_fee(uuid, text, text) to authenticated;

-- The newest change of one table cell, from the audit log: when, who
-- (actor_kind, and staff_name for a staff member) and the value it was given.
-- Null when the log holds no change of it. For a refused cell, so the screen
-- can say who changed it.
--
-- Needs leads.view, not audit.view: any staff member who can see the student
-- may see who changed this one cell (owner, 2026-12-22). Fields as
-- save_lead_cells takes them; `interview_id` names the interview for its
-- cells and must be the student's.
create or replace function public.lead_cell_change(lead_id uuid, interview_id uuid, field text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    on_interview boolean := lead_cell_change.field in ('interviewed_on', 'result', 'score', 'interview_fee');
    column_name text := case lead_cell_change.field
        when 'class_name' then 'class_name'
        when 'day_or_boarding' then 'day_or_boarding'
        when 'gender' then 'gender'
        when 'interviewed_on' then 'interview_date'
        when 'result' then 'result'
        when 'score' then 'score'
        when 'interview_fee' then 'fee_status'
    end;
    row_key uuid;
    entry record;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a student in a class the caller may not see.
    perform public.require_lead_access(lead_cell_change.lead_id);
    if column_name is null then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'field')::text;
    end if;

    if on_interview then
        select i.id into row_key
        from public.interviews i
        where i.id = lead_cell_change.interview_id and i.lead = lead_cell_change.lead_id;
        if row_key is null then
            raise exception 'not_found';
        end if;
    else
        row_key := lead_cell_change.lead_id;
    end if;

    select a.created_at, a.actor_kind, s.full_name, a.new_values -> column_name as value
    into entry
    from public.audit_log a
    left join public.staff_members s on s.id = a.actor_staff_id
    where a.table_name = case when on_interview then 'interviews' else 'leads' end
      and a.row_id = row_key
      and a.new_values ? column_name
      -- An insert logs every column; an empty one there was never set.
      and not (a.action = 'insert' and jsonb_typeof(a.new_values -> column_name) = 'null')
    order by a.created_at desc, a.id desc
    limit 1;
    if not found then
        return null;
    end if;

    return jsonb_build_object(
        'changed_at', entry.created_at,
        'actor_kind', entry.actor_kind,
        'staff_name', entry.full_name,
        'value', entry.value
    );
end;
$$;

revoke execute on function public.lead_cell_change(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.lead_cell_change(uuid, uuid, text) to authenticated;
