-- Editing the Enrollments table (#827): a Class or Day or boarding change
-- that would end a student's enrolment is refused there.
--
--   * enrolment_would_end(lead_id, new_class, new_boarding): internal.
--     Whether an Enrolled student with that Class and Day or boarding would
--     no longer be Enrolled. It makes the change and rolls it back, so the
--     answer is recompute_lead_fee's own.
--   * enrolment_ending_cells(target, new_class, new_boarding): internal.
--     Which of the two changes to refuse.
--   * enrollment_change_ends(lead_id, class_name, day_or_boarding): the same
--     answer for the page, so a cell turns red before Save.
--   * save_enrollment_cells(lead_id, changes): the page's save. It refuses
--     those cells and gives the rest to save_lead_cells, in one transaction.
--
-- save_lead_cells is unchanged, so Interviews, Applicants and the record
-- save as before. No answer or error here holds an amount: the refusal says
-- only that the enrolment would end, to staff without payments.view too.
--
-- No table changes. Every statement is a create or replace, a revoke, a
-- grant or a comment, so a run stopped part way through is finished by
-- running the file again.
--
-- Rollback: drop the four functions.

-- The caller holds the Family lock and the student's row lock, and has
-- checked the school. As in preview_lead_fee, only this block raises U0796,
-- so any other error leaves the function; the variable keeps its value after
-- the rollback, the rows don't.
create or replace function public.enrolment_would_end(lead_id uuid, new_class public.lead_class, new_boarding public.day_or_boarding)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    ended boolean;
begin
    begin
        update public.leads l
        set class_name = new_class, day_or_boarding = new_boarding
        where l.id = enrolment_would_end.lead_id;
        select l.status <> 'Enrolled' into ended from public.leads l where l.id = enrolment_would_end.lead_id;
        raise exception 'preview_only' using errcode = 'U0796';
    exception when sqlstate 'U0796' then
        null;
    end;
    return ended;
end;
$$;

revoke execute on function public.enrolment_would_end(uuid, public.lead_class, public.day_or_boarding) from public, anon, authenticated, service_role;

-- The cells to refuse, of class_name and day_or_boarding, or none. The two
-- are judged together: when they end the enrolment, the refusal goes on the
-- one that ends it by itself, and on both when only the two together do.
-- None for a student who is not Enrolled now.
create or replace function public.enrolment_ending_cells(target public.leads, new_class public.lead_class, new_boarding public.day_or_boarding)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
    class_changes boolean := new_class <> target.class_name;
    boarding_changes boolean := new_boarding <> target.day_or_boarding;
    class_ends boolean;
    boarding_ends boolean;
begin
    if target.status <> 'Enrolled' or not (class_changes or boarding_changes)
       or not public.enrolment_would_end(target.id, new_class, new_boarding) then
        return '{}';
    end if;
    if not boarding_changes then
        return array['class_name'];
    end if;
    if not class_changes then
        return array['day_or_boarding'];
    end if;
    class_ends := public.enrolment_would_end(target.id, new_class, target.day_or_boarding);
    boarding_ends := public.enrolment_would_end(target.id, target.class_name, new_boarding);
    return array_remove(array[
        case when class_ends or not boarding_ends then 'class_name' end,
        case when boarding_ends or not class_ends then 'day_or_boarding' end
    ], null);
end;
$$;

revoke execute on function public.enrolment_ending_cells(public.leads, public.lead_class, public.day_or_boarding) from public, anon, authenticated, service_role;

-- Which of an unsaved Class and Day or boarding the save would refuse for
-- ending the enrolment, writing nothing. A null keeps the student's own.
-- Needs leads.edit, as the save does. A closed application and a current
-- student's Class answer none here: the save refuses them for that.
create or replace function public.enrollment_change_ends(lead_id uuid, class_name text, day_or_boarding text)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
    lead public.leads;
    new_class public.lead_class;
    new_boarding public.day_or_boarding;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a student in a class the caller may not see.
    perform public.require_lead_access(enrollment_change_ends.lead_id);

    begin
        new_class := enrollment_change_ends.class_name::public.lead_class;
        new_boarding := enrollment_change_ends.day_or_boarding::public.day_or_boarding;
    exception when invalid_text_representation then
        raise exception 'invalid';
    end;

    perform public.lock_lead_family(enrollment_change_ends.lead_id);
    select * into lead from public.leads l where l.id = enrollment_change_ends.lead_id for update;
    if not found then
        raise exception 'not_found';
    end if;
    -- Again under the lock: the student may have moved school since.
    perform public.require_lead_access(lead.id);

    if lead.closure is not null then
        return '{}';
    end if;
    return public.enrolment_ending_cells(
        lead,
        case when lead.current_student then lead.class_name else coalesce(new_class, lead.class_name) end,
        coalesce(new_boarding, lead.day_or_boarding)
    );
end;
$$;

revoke execute on function public.enrollment_change_ends(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.enrollment_change_ends(uuid, text, text) to authenticated;
comment on function public.enrollment_change_ends(uuid, text, text) is
    'Which of an unsaved Class and Day or boarding would end the student''s enrolment (#827). Needs leads.edit; never an amount.';

-- Saves one student's changed Class, Day or boarding and Gender from the
-- Enrollments table. `changes` and the answer are save_lead_cells', with one
-- more code: ends_enrolment, on a Class or Day or boarding change that would
-- end the enrolment of a student who is Enrolled now. Nothing of a refused
-- cell is written; the others are saved.
--
-- Judged under the locks save_lead_cells takes (the Family, then the
-- student), which are held until the commit, so a payment corrected since the
-- page read it counts, and one corrected meanwhile waits. Only the cells that
-- can save are judged: one changed by someone else, closed, invalid, or a
-- current student's Class is left to save_lead_cells, which says why.
create or replace function public.save_enrollment_cells(lead_id uuid, changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    pair constant text[] := array['class_name', 'day_or_boarding'];
    lead public.leads;
    cell jsonb;
    new_class public.lead_class;
    new_boarding public.day_or_boarding;
    blocked text[] := '{}';
    at_once boolean := false;
    rest jsonb;
    saved jsonb := '{"cells": [], "assignee_cleared": null}'::jsonb;
    moved jsonb;
    cells jsonb;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a student in a class the caller may not see.
    perform public.require_lead_access(save_enrollment_cells.lead_id);

    -- Only this table's cells, each once. save_lead_cells checks the rest of their shape.
    if jsonb_typeof(save_enrollment_cells.changes) is distinct from 'array' then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'changes')::text;
    end if;
    if jsonb_array_length(save_enrollment_cells.changes) = 0
       or exists (
           select 1 from jsonb_array_elements(save_enrollment_cells.changes) c
           where not coalesce(c ->> 'field' in ('class_name', 'day_or_boarding', 'gender'), false)
       )
       or (select count(*) <> count(distinct c ->> 'field') from jsonb_array_elements(save_enrollment_cells.changes) c) then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'changes')::text;
    end if;

    perform public.lock_lead_family(save_enrollment_cells.lead_id);
    select * into lead from public.leads l where l.id = save_enrollment_cells.lead_id for update;
    if not found then
        raise exception 'not_found';
    end if;
    -- Again under the lock: the student may have moved school since.
    perform public.require_lead_access(lead.id);

    if lead.status = 'Enrolled' and lead.closure is null then
        new_class := lead.class_name;
        new_boarding := lead.day_or_boarding;
        for cell in
            select c from jsonb_array_elements(save_enrollment_cells.changes) c
            where public.lead_cell_same(c ->> 'field', c -> 'from', public.lead_cell_value(lead, null, c ->> 'field'))
        loop
            if cell ->> 'field' = 'class_name' and not lead.current_student
               and cell ->> 'to' = any (enum_range(null::public.lead_class)::text[]) then
                new_class := (cell ->> 'to')::public.lead_class;
            elsif cell ->> 'field' = 'day_or_boarding'
                  and cell ->> 'to' = any (enum_range(null::public.day_or_boarding)::text[]) then
                new_boarding := (cell ->> 'to')::public.day_or_boarding;
            end if;
        end loop;
        blocked := public.enrolment_ending_cells(lead, new_class, new_boarding);
        -- Both save, but Day or boarding, which save_lead_cells writes first,
        -- would end the enrolment until the Class follows. Saved as one
        -- change, the enrolment never ends and starts again in the history.
        at_once := cardinality(blocked) = 0
            and new_class <> lead.class_name and new_boarding <> lead.day_or_boarding
            and public.enrolment_would_end(lead.id, lead.class_name, new_boarding);
    end if;

    select jsonb_agg(c order by n) into rest
    from jsonb_array_elements(save_enrollment_cells.changes) with ordinality as sent (c, n)
    where not (c ->> 'field' = any (blocked)) and not (at_once and c ->> 'field' = any (pair));
    if rest is not null then
        saved := public.save_lead_cells(lead.id, null, rest);
    end if;
    if at_once then
        moved := public.update_lead_details(lead.id, jsonb_build_object('class_name', new_class, 'day_or_boarding', new_boarding));
        saved := saved || jsonb_build_object('assignee_cleared', moved -> 'assignee_cleared');
    end if;

    select jsonb_agg(
        case
            when c ->> 'field' = any (blocked) then jsonb_build_object('field', c ->> 'field', 'outcome', 'refused', 'code', 'ends_enrolment')
            when at_once and c ->> 'field' = any (pair) then jsonb_build_object('field', c ->> 'field', 'outcome', 'saved')
            else (select s from jsonb_array_elements(saved -> 'cells') s where s ->> 'field' = c ->> 'field')
        end
        order by n
    ) into cells
    from jsonb_array_elements(save_enrollment_cells.changes) with ordinality as sent (c, n);

    return jsonb_build_object('cells', cells, 'assignee_cleared', saved -> 'assignee_cleared');
end;
$$;

revoke execute on function public.save_enrollment_cells(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_enrollment_cells(uuid, jsonb) to authenticated;
comment on function public.save_enrollment_cells(uuid, jsonb) is
    'Saves the Enrollments table''s changed cells of one student (#827): save_lead_cells, refusing a Class or Day or boarding change that would end the enrolment.';
