-- The Save check's assignee line (#799, spec #794): preview_lead_fee also
-- says whom an unsaved Class change would remove as the student's assignee.
-- The preview already makes the change and rolls it back, so the
-- clear_unseen_assignee trigger runs as it does on a save. The answer gains
-- `assignee_cleared`: the assignee's name when the change removes them, or
-- null. It is read under the same locks and the same gates as the fee.
--
-- One create or replace: safe statement by statement on the hosted runner.
-- The signature and grants are unchanged.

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
    assignee_before text;
    assignee_cleared text;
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

        -- As update_lead_details reads it: the assignee before the change,
        -- and whether the class change's trigger removed them.
        select s.full_name into assignee_before
        from public.applicant_assignees a
        join public.staff_members s on s.id = a.staff_id
        where a.lead_id = lead.id;

        select f.has_schedule, f.school_fee into before_fee from public.lead_fee_amounts(lead.id) f;
        update public.leads l
        set class_name = new_class, day_or_boarding = new_boarding
        where l.id = lead.id;
        select f.has_schedule, f.school_fee into after_fee from public.lead_fee_amounts(lead.id) f;
        if assignee_before is not null
           and not exists (select 1 from public.applicant_assignees a where a.lead_id = lead.id) then
            assignee_cleared := assignee_before;
        end if;
        raise exception 'preview_only' using errcode = 'U0796';
    exception when sqlstate 'U0796' then
        null;
    end;

    return jsonb_build_object(
        'has_schedule', coalesce(after_fee.has_schedule, false),
        'changes', before_fee.school_fee is distinct from after_fee.school_fee,
        'school_fee', case when sees_fees then before_fee.school_fee end,
        'school_fee_after', case when sees_fees then after_fee.school_fee end,
        'assignee_cleared', assignee_cleared
    );
end;
$$;

revoke execute on function public.preview_lead_fee(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.preview_lead_fee(uuid, text, text) to authenticated;
