-- Resetting an interview result (#811): the Interviews table's "No result
-- yet" takes a saved Result back, with its date and score.
--
--   * clear_interview_result(target_id) empties the three on one interview.
--     Internal: save_lead_cells is its one caller.
--   * save_lead_cells, as 20270314500100 made it, calls it when all three
--     cells end up empty. Emptying one or two of them is still refused as
--     incomplete, as interviews_result_complete refuses it too.
--
-- No table changes. Every statement here is a create or replace, a revoke or
-- a grant, so a run stopped part way through is finished by running the file
-- again.

-- Empties an interview's date, result and score. The audit log keeps the old
-- values, and an agreement mark stays, as when a result is corrected.
--
-- A student at Interviewed whose interviews then hold no result goes back to
-- Visited, where a registration leaves them, so the next recording moves them
-- on as a first one does. An Enrolled student stays Enrolled: the status
-- comes from payments. An earlier interview's result keeps Interviewed.
--
-- The caller holds the student's and the interview's locks and has checked
-- interviews.record, the school and that the student is open.
create or replace function public.clear_interview_result(target_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    the_lead uuid;
begin
    update public.interviews i
    set interview_date = null, result = null, score = null
    where i.id = clear_interview_result.target_id
    returning i.lead into the_lead;

    update public.leads l
    set status = 'Visited'
    where l.id = the_lead
      and l.status = 'Interviewed'
      and not exists (select 1 from public.interviews i where i.lead = l.id and i.result is not null);
end;
$$;

revoke execute on function public.clear_interview_result(uuid) from public, anon, authenticated, service_role;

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
                if final_date is null and final_result is null and final_score is null then
                    perform public.clear_interview_result(interview.id);
                else
                    perform public.record_interview_result(interview.id, final_date, final_result, final_score);
                end if;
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
