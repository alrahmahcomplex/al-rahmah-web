-- Saving the Promo codes table's cells (#823): the database side of the
-- standard table's edit mode there, as save_agent_cells (20270327100100) is
-- for Marketing Agents.
--
-- save_promo_cells(promo_id, changes, reason) saves one code's changed cells.
-- It locks the code, checks every cell's `from` against the value under the
-- lock (the stale check), then saves what is left through today's
-- update_promo_code. Every rule, fee count, history row and audit entry is
-- update_promo_code's.
--
-- No table changes. The hosted runner applies each statement on its own:
-- every statement here is a create or replace, a revoke or a grant, so a run
-- stopped part way through is finished by running the file again.

-- One cell's value as the table stores it: a name with single spaces
-- (promo_code_name), a note trimmed and an empty one none (promo_code_note);
-- the rest as they are. JSON null is none. Internal.
create or replace function public.promo_cell_value(field text, value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
    select coalesce(case promo_cell_value.field
        when 'name' then to_jsonb(regexp_replace(btrim(promo_cell_value.value #>> '{}'), '\s+', ' ', 'g'))
        when 'note' then to_jsonb(nullif(btrim(promo_cell_value.value #>> '{}'), ''))
        else promo_cell_value.value
    end, 'null'::jsonb);
$$;

revoke execute on function public.promo_cell_value(text, jsonb) from public, anon, authenticated, service_role;

-- Saves one Promo code's changed cells from the standard table.
--
-- `changes` is an array of {field, from, to}: `from` the value the screen
-- showed (null when empty), `to` the new one. Fields: name, note, amount (a
-- number, whole TZS) and ends_on ("YYYY-MM-DD"), each at most once. `reason`
-- is the one typed for the save; only a new amount or last day needs it.
--
-- The answer is {cells}: one entry per change, in the order sent, {field,
-- outcome: saved} or {field, outcome: refused, code, ...}. Codes: ended,
-- stale (someone changed it since `from`: `now` is its value and `changed`
-- who changed it and when, null when not on record), refused (`reason` and
-- `detail` are update_promo_code's own refusal) and failed.
--
-- A refused cell leaves the others to save. They go to update_promo_code in
-- one call, which counts the fees an amount and a last day move together, as
-- the sheet's save does; a field not sent goes back as the locked row has it.
create or replace function public.save_promo_cells(promo_id uuid, changes jsonb, reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    fields constant text[] := array['name', 'note', 'amount', 'ends_on'];
    promo public.promo_codes;
    held jsonb;
    cell jsonb;
    field text;
    wanted text;
    -- Each field sent: its value before, and its new one.
    was jsonb := '{}'::jsonb;
    becomes jsonb := '{}'::jsonb;
    changed jsonb;
    verdict jsonb := '{}'::jsonb;
    amount integer;
    writes text[];
    targets text[];
    message text;
    refusal_detail text;
    state text;
    answer jsonb;
    cells jsonb := '[]'::jsonb;
begin
    -- discount_codes.manage and leads.view, as update_promo_code asks.
    perform public.require_discount_codes_manager();

    -- The changes' shape. A malformed call is the caller's mistake, refused
    -- whole.
    if jsonb_typeof(save_promo_cells.changes) is distinct from 'array' or jsonb_array_length(save_promo_cells.changes) = 0 then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'changes')::text;
    end if;
    for cell in select c from jsonb_array_elements(save_promo_cells.changes) c loop
        field := cell ->> 'field';
        if jsonb_typeof(cell) is distinct from 'object' or field is null or not (field = any (fields))
           or becomes ? field or not (cell ? 'from') or not (cell ? 'to') then
            raise exception 'invalid' using detail = jsonb_build_object('field', coalesce(field, 'changes'))::text;
        end if;
        wanted := case when field = 'amount' then 'number' else 'string' end;
        if jsonb_typeof(cell -> 'from') not in ('null', wanted) or jsonb_typeof(cell -> 'to') not in ('null', wanted) then
            raise exception 'invalid' using detail = jsonb_build_object('field', field)::text;
        end if;
        was := was || jsonb_build_object(field, public.promo_cell_value(field, cell -> 'from'));
        becomes := becomes || jsonb_build_object(field, public.promo_cell_value(field, cell -> 'to'));
    end loop;

    select * into promo from public.promo_codes p where p.id = save_promo_cells.promo_id for update;
    if not found then
        raise exception 'not_found';
    end if;
    held := jsonb_build_object(
        'name', public.promo_cell_value('name', to_jsonb(promo.name)),
        'note', public.promo_cell_value('note', to_jsonb(promo.note)),
        'amount', promo.amount,
        'ends_on', promo.ends_on
    );

    -- The checks, before anything is written: Ended, then each cell against
    -- its value now. A cell already holding its new value is no conflict.
    foreach field in array fields loop
        if not becomes ? field then
            continue;
        end if;
        if promo.state = 'ended' then
            verdict := verdict || jsonb_build_object(field, jsonb_build_object('code', 'ended'));
        elsif was -> field <> held -> field and becomes -> field <> held -> field then
            select jsonb_build_object('changed_at', a.created_at, 'staff_name', s.full_name) into changed
            from public.audit_log a
            left join public.staff_members s on s.id = a.actor_staff_id
            where a.table_name = 'promo_codes'
              and a.row_id = promo.id
              and a.action = 'update'
              and a.new_values ? field
            order by a.created_at desc, a.id desc
            limit 1;
            verdict := verdict || jsonb_build_object(field, jsonb_build_object('code', 'stale', 'now', held -> field, 'changed', changed));
        elsif field = 'ends_on' and jsonb_typeof(becomes -> field) = 'string'
              and not ((becomes ->> field) ~ '^\d{4}-\d{2}-\d{2}$' and pg_input_is_valid(becomes ->> field, 'date')) then
            verdict := verdict || jsonb_build_object(field, jsonb_build_object(
                'code', 'refused', 'reason', 'invalid', 'detail', jsonb_build_object('field', field)));
        end if;
    end loop;

    -- Emptied, or not a whole number: no amount, which update_promo_code
    -- refuses. Cast on its own, after the test: in one expression the planner
    -- may cast first.
    if pg_input_is_valid(becomes ->> 'amount', 'integer') then
        amount := (becomes ->> 'amount')::integer;
    end if;

    -- The rest in one write. A cell update_promo_code refuses is taken out
    -- and the others go again, so each pass has a cell fewer.
    loop
        writes := array(
            select f from unnest(fields) f
            where becomes ? f and not verdict ? f and becomes -> f <> held -> f
        );
        exit when cardinality(writes) = 0;
        begin
            perform public.update_promo_code(
                promo.id,
                case when 'name' = any (writes) then becomes ->> 'name' else promo.name end,
                case when 'amount' = any (writes) then amount else promo.amount end,
                case when 'ends_on' = any (writes) then (becomes ->> 'ends_on')::date else promo.ends_on end,
                case when 'note' = any (writes) then becomes ->> 'note' else promo.note end,
                save_promo_cells.reason
            );
            exit;
        exception when others then
            get stacked diagnostics message = message_text, refusal_detail = pg_exception_detail, state = returned_sqlstate;
            -- update_promo_code raises every refusal of its own as P0001;
            -- anything else is a fault.
            answer := case
                when state = 'P0001' then jsonb_build_object(
                    'code', 'refused',
                    'reason', message,
                    'detail', case when refusal_detail is json object then refusal_detail::jsonb end
                )
                else jsonb_build_object('code', 'failed')
            end;
            if answer ->> 'code' = 'failed' then
                raise warning 'save_promo_cells: failed (%: %)', state, message;
            end if;
            -- The cells the refusal is about: the reason is the amount's and
            -- the last day's. Every cell left when it names none.
            targets := array(
                select f from unnest(writes) f
                where message = 'invalid'
                  and (f = answer -> 'detail' ->> 'field'
                       or (answer -> 'detail' ->> 'field' = 'reason' and f in ('amount', 'ends_on')))
            );
            if cardinality(targets) = 0 then
                targets := writes;
            end if;
            foreach field in array targets loop
                verdict := verdict || jsonb_build_object(field, answer);
            end loop;
        end;
    end loop;

    for cell in select c from jsonb_array_elements(save_promo_cells.changes) c loop
        field := cell ->> 'field';
        cells := cells || jsonb_build_array(jsonb_build_object('field', field) || case
            when verdict ? field then jsonb_build_object('outcome', 'refused') || (verdict -> field)
            else jsonb_build_object('outcome', 'saved')
        end);
    end loop;

    return jsonb_build_object('cells', cells);
end;
$$;

revoke execute on function public.save_promo_cells(uuid, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.save_promo_cells(uuid, jsonb, text) to authenticated;
