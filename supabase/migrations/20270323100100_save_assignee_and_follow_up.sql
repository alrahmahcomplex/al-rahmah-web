-- Assignee and Follow-up in the Applicants table (#821): save_lead_cells takes
-- two more cells, `assignee` and `follow_up_on`.
--
--   * lead_cell_value reads the two: the assignee's staff id, and the open
--     follow-up's date.
--   * save_lead_cells, as 20270317500100 made it, saves them in groups of
--     their own after Class, through assign_applicant and through
--     schedule_follow_up or change_follow_up_date, so every rule, refusal and
--     Activity log entry is the applicant sheet's.
--   * lead_cell_change says who last changed them.
--
-- The other cells behave as they did. No table changes. Every statement here
-- is a create or replace, a revoke or a grant, so a run stopped part way
-- through is finished by running the file again.

-- The value of one table cell, as JSON, or JSON null when empty. Fields:
-- class_name, day_or_boarding and gender on the student; interviewed_on,
-- result, score and interview_fee on the interview; assignee (a staff id) and
-- follow_up_on (the open follow-up's date), read as they are now, since a
-- Class change can remove the assignee. Internal.
create or replace function public.lead_cell_value(lead public.leads, interview public.interviews, field text)
returns jsonb
language sql
stable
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
        when 'assignee' then (select to_jsonb(a.staff_id::text) from public.applicant_assignees a where a.lead_id = lead.id)
        when 'follow_up_on' then (select to_jsonb(f.due_on::text) from public.open_follow_up(lead.id) f)
    end, 'null'::jsonb);
$$;

revoke execute on function public.lead_cell_value(public.leads, public.interviews, text) from public, anon, authenticated, service_role;

-- Saves one student's changed cells from the standard table.
--
-- `changes` is an array of {field, from, to}: `from` the value the screen
-- showed (null when empty), `to` the new one. Scores are numbers; dates are
-- YYYY-MM-DD; an assignee is a staff id; the other values are text as the
-- database spells them. follow_up_on also takes `reason`, why an open
-- follow-up moves to another date. Each field at most once. `interview_id`
-- names the interview row the cells sit on, the student's own, and may be
-- null when no interview cell changed.
--
-- The answer is {cells, assignee_cleared}: one entry per change, in the order
-- sent, {field, outcome: saved} or {field, outcome: refused, code, reason,
-- now}. Codes: stale (someone changed it since `from`; `now` is its value
-- with leads.view, an assignee by name), closed, not_permitted, duplicate,
-- invalid (`reason` is the save's own refusal, such as score_out_of_range or
-- not_assignable; a follow-up's is the part refused, due_on or reason),
-- partner_refused (another cell of its group was refused) and failed.
-- assignee_cleared is the name of an assignee a Class change removed, as
-- update_lead_details gives it.
--
-- Groups, each saved whole or not at all: Day or boarding; Gender;
-- Interviewed, Result and Score; Interview fee; Class, after them, so a move
-- into another school doesn't stop the caller saving the rest; then Assignee,
-- judged against the class as it is by then, and Follow-up. Each through
-- today's function, with its permission: update_lead_details (leads.edit),
-- record_interview_result (interviews.record, and visits.record for an
-- Applied student), set_interview_fee_status (interview_payments.record),
-- assign_applicant (leads.assign), and schedule_follow_up or, when one is
-- open, change_follow_up_date with the reason (follow_ups.record). Their
-- side effects run as they do there.
-- Interviewed, Result and Score all emptied take a saved result back
-- (clear_interview_result), with interviews.record.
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
    fields constant text[] := array['class_name', 'day_or_boarding', 'gender', 'interviewed_on', 'result', 'score', 'interview_fee', 'assignee', 'follow_up_on'];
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
    refused_detail text;
    open_plan uuid;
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
               or public.has_permission('interview_payments.record')
               or public.has_permission('leads.assign')
               or public.has_permission('follow_ups.record')) then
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
        if field = 'follow_up_on' and jsonb_typeof(coalesce(cell -> 'reason', 'null'::jsonb)) not in ('null', 'string') then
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
            when field = 'assignee' then 'leads.assign'
            when field = 'follow_up_on' then 'follow_ups.record'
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
                || case when sees_values then jsonb_build_object('now', case
                    when field = 'assignee' then coalesce(to_jsonb(public.assignee_name((current_value #>> '{}')::uuid)), 'null'::jsonb)
                    else current_value
                end) else '{}'::jsonb end);
        end if;
    end loop;

    -- Day or boarding, Gender, the interview, the fee, Class, then Assignee
    -- and Follow-up.
    foreach group_fields slice 1 in array array[
        array['day_or_boarding', null, null],
        array['gender', null, null],
        array['interviewed_on', 'result', 'score'],
        array['interview_fee', null, null],
        array['class_name', null, null],
        array['assignee', null, null],
        array['follow_up_on', null, null]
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
            elsif group_fields[1] = 'assignee' then
                perform public.assign_applicant(lead.id, (sent -> 'assignee' ->> 'to')::uuid);
            elsif group_fields[1] = 'follow_up_on' then
                -- A follow-up is never edited: a new one replaces the open
                -- one, with a reason. A first one takes no reason.
                open_plan := (public.open_follow_up(lead.id)).id;
                if open_plan is null then
                    perform public.schedule_follow_up(lead.id, (sent -> 'follow_up_on' ->> 'to')::date);
                else
                    perform public.change_follow_up_date(open_plan, (sent -> 'follow_up_on' ->> 'to')::date, sent -> 'follow_up_on' ->> 'reason');
                end if;
            else
                -- The three cells save together; one left out keeps its value.
                final_date := case when sent ? 'interviewed_on' then (sent -> 'interviewed_on' ->> 'to')::date else interview.interview_date end;
                final_result := case when sent ? 'result' then sent -> 'result' ->> 'to' else interview.result::text end;
                final_score := case when sent ? 'score' then (sent -> 'score' ->> 'to')::numeric else interview.score end;
                if final_date is null and final_result is null and final_score is null then
                    perform public.clear_interview_result(interview.id);
                else
                    perform public.record_interview_result(interview.id, final_date, final_result, final_score);
                end if;
            end if;
        exception when others then
            get stacked diagnostics message = message_text, refused_detail = pg_exception_detail;
            code := case
                when message = 'lead_closed' then 'closed'
                -- forbidden: the interview fee's amount is read with
                -- leads.view, which a role allowed to mark the fee might lack.
                when message in ('not_permitted', 'forbidden', 'no_access') or sqlstate = '42501' then 'not_permitted'
                -- assign_applicant finds no applicant in a current student.
                when message = 'not_found' and group_fields[1] = 'assignee' then 'not_permitted'
                when message = 'duplicate' then 'duplicate'
                when message in ('invalid', 'incomplete', 'score_out_of_range', 'score_too_precise',
                                 'date_in_future', 'date_before_registration', 'invalid_status', 'no_change',
                                 'not_assignable')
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
                            -- The follow-up functions name what they refuse in the detail: due_on or reason.
                            when group_fields[1] = 'follow_up_on' then
                                case when message = 'invalid' then refused_detail::jsonb ->> 'field' else 'due_on' end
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

-- The newest change of one table cell, from the audit log: when, who
-- (actor_kind, and staff_name for a staff member) and the value it was given.
-- Null when the log holds no change of it. For a refused cell, so the screen
-- can say who changed it.
--
-- Needs leads.view, not audit.view: any staff member who can see the student
-- may see who changed this one cell (owner, 2026-12-22). Fields as
-- save_lead_cells takes them; `interview_id` names the interview for its
-- cells and must be the student's. An assignee's value is their name. A
-- follow-up also changes when its date is replaced, and when a contact is
-- recorded: the value is then the next follow-up's date, or null when the
-- contact left none.
create or replace function public.lead_cell_change(lead_id uuid, interview_id uuid, field text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    -- Kept in rows of their own, not in a column of the student or interview.
    has_own_rows boolean := lead_cell_change.field in ('assignee', 'follow_up_on');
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
    if column_name is null and not coalesce(has_own_rows, false) then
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

    if has_own_rows then
        select a.created_at, a.actor_kind, s.full_name,
               case
                   when lead_cell_change.field = 'assignee' then a.new_values -> 'assignee'
                   when a.table_name = 'follow_up_records' then (
                       select to_jsonb(f.due_on)
                       from public.follow_ups f
                       where f.id = (a.new_values ->> 'next_follow_up_id')::uuid
                   )
                   else a.new_values -> 'due_on'
               end as value
        into entry
        from public.audit_log a
        left join public.staff_members s on s.id = a.actor_staff_id
        where a.lead_id = lead_cell_change.lead_id
          and case when lead_cell_change.field = 'assignee' then a.action = 'applicant_assigned'
                   else a.table_name in ('follow_ups', 'follow_up_records') end
        order by a.created_at desc, a.id desc
        limit 1;
    else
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
    end if;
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
