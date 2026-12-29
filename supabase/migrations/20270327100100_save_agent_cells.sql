-- Saving the Marketing Agents table's cells (#822): the database side of the
-- standard table's edit mode there, as save_lead_cells (20270314500100) is for
-- students.
--
--   * save_agent_cells(agent_id, changes, reason) saves one agent's changed
--     cells. It locks the agent, checks every cell's `from` against the value
--     under the lock (the stale check), then saves each group through today's
--     function, edit_marketing_agent or set_agent_interview_discount, each
--     group in a block of its own so one refusal leaves the others saved.
--     Every rule, history row and audit entry is theirs.
--   * agents_signing_in_with_mobile(agent_ids) says whose sign-in a new
--     mobile would move, for the Save check's warning.
--
-- No table changes. The hosted runner applies each statement on its own:
-- every statement here is a create or replace, a revoke or a grant, so a run
-- stopped part way through is finished by running the file again.

-- The value of one table cell, as JSON, or JSON null when empty. Fields:
-- full_name, phone, code, and discount, the amount the code gives (the
-- agent's own, or the standard). Internal.
create or replace function public.agent_cell_value(agent public.marketing_agents, field text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(case agent_cell_value.field
        when 'full_name' then to_jsonb(agent.full_name)
        when 'phone' then to_jsonb(agent.phone)
        when 'code' then to_jsonb(agent.code)
        when 'discount' then to_jsonb(public.agent_discount_amount(agent))
    end, 'null'::jsonb);
$$;

revoke execute on function public.agent_cell_value(public.marketing_agents, text) from public, anon, authenticated, service_role;

-- Whether two values of a cell are the same: a name whatever its case and
-- spaces, since the screen shows names in capitals; a mobile and a code
-- however they are spaced; an amount as a number. Internal.
create or replace function public.agent_cell_same(field text, a jsonb, b jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
    select case
        when jsonb_typeof(a) = 'null' or jsonb_typeof(b) = 'null' then jsonb_typeof(a) = jsonb_typeof(b)
        when agent_cell_same.field = 'full_name' then
            upper(regexp_replace(btrim(a #>> '{}'), '\s+', ' ', 'g')) = upper(regexp_replace(btrim(b #>> '{}'), '\s+', ' ', 'g'))
        when agent_cell_same.field = 'phone' then
            coalesce(public.normalize_phone(a #>> '{}'), a #>> '{}') = coalesce(public.normalize_phone(b #>> '{}'), b #>> '{}')
        when agent_cell_same.field = 'code' then
            coalesce(public.normalize_referral_code(a #>> '{}'), a #>> '{}') = coalesce(public.normalize_referral_code(b #>> '{}'), b #>> '{}')
        else a = b
    end;
$$;

revoke execute on function public.agent_cell_same(text, jsonb, jsonb) from public, anon, authenticated, service_role;

-- The newest change of one cell: {changed_at, staff_name}, the name null when
-- no staff member made it; null when none is on record. The discount reads
-- the history of amounts, where the standard's change counts for an agent on
-- the standard; the others read the audit log. Internal.
create or replace function public.agent_cell_change(agent public.marketing_agents, field text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    entry record;
begin
    if agent_cell_change.field = 'discount' then
        select d.changed_at, s.full_name into entry
        from public.discount_amount_changes d
        left join public.staff_members s on s.id = d.changed_by
        where d.agent_id = agent.id or (d.kind = 'standard' and agent.interview_discount is null)
        order by d.changed_at desc, d.sequence desc
        limit 1;
    else
        select a.created_at as changed_at, s.full_name into entry
        from public.audit_log a
        left join public.staff_members s on s.id = a.actor_staff_id
        where a.table_name = 'marketing_agents'
          and a.row_id = agent.id
          and a.new_values ? agent_cell_change.field
          -- An insert logs every column; an empty one there was never set.
          and not (a.action = 'insert' and jsonb_typeof(a.new_values -> agent_cell_change.field) = 'null')
        order by a.created_at desc, a.id desc
        limit 1;
    end if;
    if not found then
        return null;
    end if;
    return jsonb_build_object('changed_at', entry.changed_at, 'staff_name', entry.full_name);
end;
$$;

revoke execute on function public.agent_cell_change(public.marketing_agents, text) from public, anon, authenticated, service_role;

-- Saves one agent's changed cells from the standard table.
--
-- `changes` is an array of {field, from, to}: `from` the value the screen
-- showed (null when empty), `to` the new one. The discount is a number, whole
-- TZS; the others are text. Each field at most once. `reason` is the one
-- typed for the save; only a discount needs it.
--
-- The answer is {cells}: one entry per change, in the order sent, {field,
-- outcome: saved} or {field, outcome: refused, code, ...}. Codes: stale
-- (someone changed it since `from`; with leads.view, `now` is its value and
-- `changed` who changed it and when), retired, not_permitted, refused
-- (`reason` and `detail` are today's function's own refusal, such as
-- phone_taken and the agent holding it), partner_refused (another cell of its
-- group was refused) and failed.
--
-- Groups, each saved whole or not at all: Mobile; Agent and Code, since the
-- code follows the name; Discount. Mobile and Agent and Code go through
-- edit_marketing_agent (agents.approve), which also moves the sign-in of an
-- agent who signs in with their mobile, in this transaction; Discount through
-- set_agent_interview_discount (discount_codes.manage). A name is saved in
-- capitals.
--
-- Locks: the agent, then what each function takes, Mobile first, so a mobile
-- and a code are locked in the order edit_marketing_agent locks them, and the
-- standard amount after the agent, as a payment takes them.
create or replace function public.save_agent_cells(agent_id uuid, changes jsonb, reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    fields constant text[] := array['full_name', 'phone', 'code', 'discount'];
    agent public.marketing_agents;
    cell jsonb;
    field text;
    wanted text;
    sent jsonb := '{}'::jsonb;
    current_value jsonb;
    verdict jsonb := '{}'::jsonb;
    group_fields text[];
    group_sent text[];
    amount integer;
    message text;
    refusal_detail text;
    state text;
    answer jsonb;
    target text;
    cells jsonb := '[]'::jsonb;
begin
    if auth.role() is distinct from 'authenticated'
       or not (public.has_permission('agents.approve') or public.has_permission('discount_codes.manage')) then
        raise exception 'not_permitted';
    end if;

    -- The changes' shape. A malformed call is the caller's mistake, refused
    -- whole.
    if jsonb_typeof(save_agent_cells.changes) is distinct from 'array' or jsonb_array_length(save_agent_cells.changes) = 0 then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'changes')::text;
    end if;
    for cell in select c from jsonb_array_elements(save_agent_cells.changes) c loop
        field := cell ->> 'field';
        if jsonb_typeof(cell) is distinct from 'object' or field is null or not (field = any (fields))
           or sent ? field or not (cell ? 'from') or not (cell ? 'to') then
            raise exception 'invalid' using detail = jsonb_build_object('field', coalesce(field, 'changes'))::text;
        end if;
        wanted := case when field = 'discount' then 'number' else 'string' end;
        if jsonb_typeof(cell -> 'from') not in ('null', wanted) or jsonb_typeof(cell -> 'to') not in ('null', wanted) then
            raise exception 'invalid' using detail = jsonb_build_object('field', field)::text;
        end if;
        sent := sent || jsonb_build_object(field, cell);
    end loop;

    select * into agent from public.marketing_agents a where a.id = save_agent_cells.agent_id for update;
    if not found then
        raise exception 'not_found';
    end if;
    if sent ? 'discount' then
        -- The standard amount an agent may be on, still until the commit.
        perform 1 from public.interview_discount_setting s where s.singleton for share;
    end if;

    -- The checks, before anything is written: each cell's permission, then
    -- retired, then the cell against its value now. A cell already holding
    -- its new value is no conflict.
    foreach field in array fields loop
        if not sent ? field then
            continue;
        end if;
        current_value := public.agent_cell_value(agent, field);
        if not public.has_permission(case when field = 'discount' then 'discount_codes.manage' else 'agents.approve' end) then
            verdict := verdict || jsonb_build_object(field, jsonb_build_object('code', 'not_permitted'));
        elsif agent.retired_at is not null then
            verdict := verdict || jsonb_build_object(field, jsonb_build_object('code', 'retired'));
        elsif not public.agent_cell_same(field, sent -> field -> 'from', current_value)
              and not public.agent_cell_same(field, sent -> field -> 'to', current_value) then
            verdict := verdict || jsonb_build_object(field, jsonb_build_object('code', 'stale')
                || case when public.has_permission('leads.view')
                        then jsonb_build_object('now', current_value, 'changed', public.agent_cell_change(agent, field))
                        else '{}'::jsonb end);
        end if;
    end loop;

    foreach group_fields slice 1 in array array[
        array['phone', null],
        array['full_name', 'code'],
        array['discount', null]
    ] loop
        group_sent := array(select f from unnest(group_fields) f where f is not null and sent ? f);
        if cardinality(group_sent) = 0 then
            continue;
        end if;

        -- A refused cell refuses its partners.
        if exists (select 1 from unnest(group_sent) f where verdict ? f) then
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
            where not public.agent_cell_same(f, sent -> f -> 'to', public.agent_cell_value(agent, f))
        ) then
            continue;
        end if;

        begin
            if group_fields[1] = 'discount' then
                -- Emptied, or not a whole number: no amount.
                begin
                    amount := (sent -> 'discount' ->> 'to')::integer;
                exception when invalid_text_representation or numeric_value_out_of_range then
                    amount := null;
                end;
                if amount is null then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'amount')::text;
                end if;
                perform public.set_agent_interview_discount(agent.id, amount, save_agent_cells.reason);
            else
                -- An emptied code would keep the old one unsaid.
                if sent ? 'code' and nullif(btrim(coalesce(sent -> 'code' ->> 'to', '')), '') is null and group_fields[1] = 'full_name' then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'code')::text;
                end if;
                -- A field not in this group goes back as the record has it;
                -- no code keeps the record's, an older one not shaped
                -- ABC-123 included.
                perform public.edit_marketing_agent(
                    agent.id,
                    case when 'full_name' = any (group_sent) then upper(sent -> 'full_name' ->> 'to') else agent.full_name end,
                    case when 'phone' = any (group_sent) then sent -> 'phone' ->> 'to' else agent.phone end,
                    agent.whatsapp,
                    agent.email,
                    case when 'code' = any (group_sent) then sent -> 'code' ->> 'to' end
                );
            end if;
            -- What this group wrote is what the next one sends back.
            select * into agent from public.marketing_agents a where a.id = agent.id;
        exception when others then
            get stacked diagnostics message = message_text, refusal_detail = pg_exception_detail, state = returned_sqlstate;
            -- Today's functions raise every refusal of theirs as P0001;
            -- anything else is a fault.
            answer := case
                when message in ('not_permitted', 'forbidden') or state = '42501' then jsonb_build_object('code', 'not_permitted')
                when state = 'P0001' then jsonb_build_object(
                    'code', 'refused',
                    'reason', message,
                    'detail', case when refusal_detail is json object then refusal_detail::jsonb end
                )
                else jsonb_build_object('code', 'failed')
            end;
            if answer ->> 'code' = 'failed' then
                raise warning 'save_agent_cells: % failed (%: %)', group_fields[1], state, message;
            end if;
            -- The cell the refusal is about; otherwise the group shares it.
            target := case
                when message like 'code\_%' or message = 'retired_code' then 'code'
                when message = 'invalid' then answer -> 'detail' ->> 'field'
            end;
            if not target = any (group_sent) then
                target := null;
            end if;
            foreach field in array group_sent loop
                verdict := verdict || jsonb_build_object(field, case
                    when target is null or target = field then answer
                    else jsonb_build_object('code', 'partner_refused')
                end);
            end loop;
        end;
    end loop;

    for cell in select c from jsonb_array_elements(save_agent_cells.changes) c loop
        field := cell ->> 'field';
        cells := cells || jsonb_build_array(jsonb_build_object('field', field) || case
            when verdict ? field then jsonb_build_object('outcome', 'refused') || (verdict -> field)
            else jsonb_build_object('outcome', 'saved')
        end);
    end loop;

    return jsonb_build_object('cells', cells);
end;
$$;

revoke execute on function public.save_agent_cells(uuid, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.save_agent_cells(uuid, jsonb, text) to authenticated;

-- Which of these agents have a login that carries a mobile: the ones whose
-- sign-in edit_marketing_agent moves with a new Mobile. Needs agents.approve.
create or replace function public.agents_signing_in_with_mobile(agent_ids uuid[])
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('agents.approve') then
        raise exception 'not_permitted';
    end if;
    return (
        select coalesce(array_agg(a.id order by a.id), '{}')
        from public.marketing_agents a
        join auth.users u on u.id = a.user_id
        where a.id = any (agents_signing_in_with_mobile.agent_ids)
          and a.retired_at is null
          and nullif(u.phone, '') is not null
    );
end;
$$;

revoke execute on function public.agents_signing_in_with_mobile(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.agents_signing_in_with_mobile(uuid[]) to authenticated;
