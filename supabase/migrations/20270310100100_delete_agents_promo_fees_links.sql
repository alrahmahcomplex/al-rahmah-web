-- Delete records 3/4 (#647, spec #644, ADR 0012): delete a Marketing Agent,
-- a Promo code, a Fee schedule or a WhatsApp group link. Each goes through
-- one function, granted to signed-in staff only:
--
--   delete_marketing_agent(agent_id, reason, confirm, dry_run)
--   delete_promo_code(promo_code_id, reason, confirm, dry_run)
--   delete_fee_schedule(fee_schedule_id, reason, confirm, dry_run)
--   delete_group_link(group_link_id, reason, confirm, dry_run)
--
-- Each checks, in this order and before any lock: records.delete and the
-- kind's own permission (agents.approve, discount_codes.manage,
-- payments.record, group_links.manage), that the record exists (or
-- already_deleted), then, unless it is a dry run, the reason and the typed
-- confirmation (begin_record_delete). A dry run takes no lock and changes
-- nothing: it answers the preview. A delete takes its locks with a 3-second
-- lock_timeout (a wait that runs out, a cancel or a deadlock answers busy),
-- reads the preview again, deletes, and writes the one record_deleted line
-- (finish_record_delete). Both answer the preview:
--
--   {kind, name, confirm_text, identity, blocked, deleted[], used_by[], kept[]}
--
-- identity holds the record's facts, never sentences. deleted, used_by and
-- kept are lists of {item, count}, with only the items that apply.
--
-- Only functions: nothing here changes a table, so no do block.

-- ---------------------------------------------------------------------------
-- finish_record_delete, re-created with its signature unchanged: it also
-- takes link, the deleted WhatsApp group link's URL, which the Audit line
-- shows (#644 decision 7). The link's own history lines, which go with it,
-- held the same URL.
-- ---------------------------------------------------------------------------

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
        'interview_fee_paid', 'custodian_deleted', 'reason', 'students', 'amount', 'rows_deleted', 'link'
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
-- Shared reads. Internal: granted to no API role.
-- ---------------------------------------------------------------------------

-- The students whose code has this key, and of them those with no Paid
-- interview: the ones a deleted code's discount is kept for (#644
-- decision 10).
create or replace function public.code_delete_students(code text, out students integer, out unpaid integer)
returns record
language sql
stable
security definer
set search_path = ''
as $$
    select count(*)::integer,
           (count(*) filter (where not exists (
               select 1 from public.interviews i where i.lead = l.id and i.fee_status = 'Paid'
           )))::integer
    from public.leads l
    where l.referral_code is not null
      and public.discount_code_key(l.referral_code) = public.discount_code_key(public.normalize_referral_code(code_delete_students.code));
$$;

revoke execute on function public.code_delete_students(text) from public, anon, authenticated, service_role;

-- The discount each student carrying the code gets from it now, kept for
-- those with no Paid interview: a Paid interview already holds its amount
-- (interviews.locked_amount). Only a student whose code reaches the holder
-- being deleted (holder) gets a row; one whose code reached nobody stays
-- unknown. Answers how many rows it wrote.
create or replace function public.keep_code_discounts(code text, holder_kind text, holder uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    kept integer;
begin
    insert into public.kept_code_discounts as k (lead_id, kind, code, amount_off, holder_name)
    select l.id, d.kind, l.referral_code, d.amount_off, d.holder_name
    from public.leads l
    cross join lateral public.lead_code_discount(l.id, l.referral_code, l.created_at, l.import_batch_id is not null) d
    where l.referral_code is not null
      and public.discount_code_key(l.referral_code) = public.discount_code_key(public.normalize_referral_code(keep_code_discounts.code))
      and not exists (select 1 from public.interviews i where i.lead = l.id and i.fee_status = 'Paid')
      and d.kind = keep_code_discounts.holder_kind
      and coalesce(d.agent_id, d.promo_code_id) = any (keep_code_discounts.holder)
    on conflict (lead_id) do update
        set kind = excluded.kind, code = excluded.code, amount_off = excluded.amount_off, holder_name = excluded.holder_name;
    get diagnostics kept = row_count;
    return kept;
end;
$$;

revoke execute on function public.keep_code_discounts(text, text, uuid[]) from public, anon, authenticated, service_role;

-- Whether the caller may delete records of a kind: records.delete, and the
-- permission that reaches that kind (#644 decision 2). Staff sessions only.
create or replace function public.may_delete_records(reach text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select auth.role() is not distinct from 'authenticated'
       and public.has_permission('records.delete')
       and public.has_permission(may_delete_records.reach)
       and public.current_staff_id() is not null;
$$;

revoke execute on function public.may_delete_records(text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Marketing agents.
-- ---------------------------------------------------------------------------

-- Every record holding the agent's code: a Recreated agent's whole chain.
create or replace function public.agent_delete_chain(code text)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(array_agg(a.id order by a.id), '{}')
    from public.marketing_agents a
    where a.code = agent_delete_chain.code;
$$;

revoke execute on function public.agent_delete_chain(text) from public, anon, authenticated, service_role;

-- The status changes of a chain, and the sign-ins it holds: each record's
-- login and the logins Retire and Recreate detached from it. A login a
-- staff member or another agent holds is never one of them.
create or replace function public.agent_delete_logins(chain uuid[], changes uuid[])
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(array_agg(distinct u.id order by u.id), '{}')
    from (
        select a.user_id as id from public.marketing_agents a where a.id = any (agent_delete_logins.chain) and a.user_id is not null
        union
        select d.user_id from public.agent_detached_logins d where d.status_change_id = any (agent_delete_logins.changes)
    ) u
    where not exists (select 1 from public.staff_members s where s.user_id = u.id)
      and not exists (select 1 from public.marketing_agents a where a.user_id = u.id and not (a.id = any (agent_delete_logins.chain)))
      and not exists (
          select 1 from public.agent_detached_logins d
          where d.user_id = u.id and not (d.status_change_id = any (agent_delete_logins.changes))
      );
$$;

revoke execute on function public.agent_delete_logins(uuid[], uuid[]) from public, anon, authenticated, service_role;

create or replace function public.agent_delete_status_changes(chain uuid[])
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(array_agg(s.id order by s.id), '{}')
    from public.agent_status_changes s
    where s.agent_id = any (agent_delete_status_changes.chain)
       or s.old_agent_id = any (agent_delete_status_changes.chain)
       or s.new_agent_id = any (agent_delete_status_changes.chain);
$$;

revoke execute on function public.agent_delete_status_changes(uuid[]) from public, anon, authenticated, service_role;

-- What deleting the agent would do (the preview).
create or replace function public.marketing_agent_delete_preview(agent_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    target public.marketing_agents;
    latest public.marketing_agents;
    chain uuid[];
    changes uuid[];
    logins uuid[];
    counted record;
    history integer;
begin
    select * into target from public.marketing_agents a where a.id = marketing_agent_delete_preview.agent_id;
    if not found then
        return null;
    end if;
    chain := public.agent_delete_chain(target.code);
    changes := public.agent_delete_status_changes(chain);
    logins := public.agent_delete_logins(chain, changes);
    -- The record the code belongs to now, or the last one retired.
    select * into latest from public.marketing_agents a
    where a.id = any (chain)
    order by a.retired_at is null desc, a.retired_at desc nulls first, a.id
    limit 1;
    select * into counted from public.code_delete_students(target.code);
    history := cardinality(changes)
        + (select count(*)::integer from public.agent_events e
           where e.agent_id = any (chain)
              or e.attempt_id in (select s.id from public.agent_events s where s.agent_id = any (chain)))
        + (select count(*)::integer from public.agent_email_claims c
           where c.agent_id = any (chain)
              or c.claim_id in (select s.id from public.agent_email_claims s where s.agent_id = any (chain)))
        + (select count(*)::integer from public.agent_sign_in_removals r where r.agent_id = any (chain))
        + (select count(*)::integer from public.discount_amount_changes d where d.agent_id = any (chain))
        + (select count(*)::integer from public.agent_confirm_attempts c where c.agent_id = any (chain))
        + (select count(*)::integer from public.agent_confirm_misses m where m.agent_id = any (chain));

    return jsonb_build_object(
        'kind', 'marketing_agent',
        'name', target.full_name,
        'confirm_text', target.full_name,
        'identity', jsonb_build_object(
            'code', target.code,
            'status', target.status::text,
            'retired', target.retired_at is not null,
            'switched_off', target.switched_off_at is not null,
            'registered_at', target.registered_at,
            'amount', public.agent_discount_amount(latest),
            'records', cardinality(chain),
            'students', counted.students
        ),
        'blocked', false,
        'deleted', jsonb_build_array(
            jsonb_build_object('item', 'agent', 'count', cardinality(chain)),
            jsonb_build_object('item', 'history', 'count', history),
            jsonb_build_object('item', 'sign_in', 'count', cardinality(logins))
        ),
        'used_by', '[]'::jsonb,
        'kept', jsonb_build_array(
            jsonb_build_object('item', 'students', 'count', counted.students),
            jsonb_build_object('item', 'unpaid_discounts', 'count', counted.unpaid)
        )
    );
end;
$$;

revoke execute on function public.marketing_agent_delete_preview(uuid) from public, anon, authenticated, service_role;

-- Deletes a Marketing Agent for good (#644 decision 9): every record holding
-- the code (a Recreated agent's whole chain), their history, and their
-- sign-in, from auth.users once agent_detached_logins lets go of it. Students
-- keep the code as text; one with no Paid interview keeps the discount it
-- gives today (kept_code_discounts). The code is retired, so it is never
-- given out again and gives nobody a discount. The agent's SMS rows stay
-- for the SMS budget and lose the agent (on delete set null). Type the
-- agent's name to confirm. Refusal codes: not_permitted, not_found,
-- already_deleted, reason_required, reason_too_long, confirm_mismatch, busy.
create or replace function public.delete_marketing_agent(agent_id uuid, reason text, confirm text, dry_run boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
    target public.marketing_agents;
    latest public.marketing_agents;
    previous text;
    preview jsonb;
    chain uuid[];
    changes uuid[];
    logins uuid[];
    events uuid[];
    claims uuid[];
    attempts uuid[];
    removals uuid[];
    amounts uuid[];
    counted integer;
    total integer := 0;
begin
    if not public.may_delete_records('agents.approve') then
        raise exception 'not_permitted';
    end if;
    select * into target from public.marketing_agents a where a.id = delete_marketing_agent.agent_id;
    if not found then
        if public.record_was_deleted(delete_marketing_agent.agent_id) then
            raise exception 'already_deleted';
        end if;
        raise exception 'not_found';
    end if;
    if coalesce(delete_marketing_agent.dry_run, false) then
        return public.marketing_agent_delete_preview(target.id);
    end if;
    previous := public.begin_record_delete(
        'marketing_agent', target.id, delete_marketing_agent.reason, delete_marketing_agent.confirm, target.full_name, false
    );

    begin
        -- Every record of the chain, then the code's key, read again until
        -- no record joined the chain meanwhile: a Recreate inserts under the
        -- key's lock, so once it is held the chain can't grow.
        loop
            chain := public.agent_delete_chain(target.code);
            perform 1 from public.marketing_agents a where a.id = any (chain) order by a.id for update;
            perform public.lock_discount_code(target.code);
            exit when chain = public.agent_delete_chain(target.code);
        end loop;
        perform 1 from public.staff_members s where s.id = public.current_staff_id() for key share;

        select * into target from public.marketing_agents a where a.id = delete_marketing_agent.agent_id;
        if not found then
            -- A second press that waited on the first one's lock.
            if public.record_was_deleted(delete_marketing_agent.agent_id) then
                raise exception 'already_deleted';
            end if;
            raise exception 'not_found';
        end if;
        if upper(regexp_replace(btrim(target.full_name), '\s+', ' ', 'g'))
           <> upper(regexp_replace(btrim(coalesce(delete_marketing_agent.confirm, '')), '\s+', ' ', 'g')) then
            raise exception 'confirm_mismatch';
        end if;
        select * into latest from public.marketing_agents a
        where a.id = any (chain)
        order by a.retired_at is null desc, a.retired_at desc nulls first, a.id
        limit 1;
        preview := public.marketing_agent_delete_preview(target.id);

        changes := public.agent_delete_status_changes(chain);
        logins := public.agent_delete_logins(chain, changes);
        attempts := array(select c.id from public.agent_confirm_attempts c where c.agent_id = any (chain));
        events := array(
            select e.id from public.agent_events e
            where e.agent_id = any (chain)
               or e.attempt_id in (select s.id from public.agent_events s where s.agent_id = any (chain))
        );
        claims := array(
            select c.id from public.agent_email_claims c
            where c.agent_id = any (chain)
               or c.claim_id in (select s.id from public.agent_email_claims s where s.agent_id = any (chain))
        );
        removals := array(select r.id from public.agent_sign_in_removals r where r.agent_id = any (chain));
        amounts := array(select d.id from public.discount_amount_changes d where d.agent_id = any (chain));

        -- The discount students keep, read before the agent goes.
        perform public.keep_code_discounts(target.code, 'agent', chain);

        delete from public.agent_confirm_numbers n where n.attempt_id = any (attempts);
        get diagnostics counted = row_count; total := total + counted;
        delete from public.agent_confirm_attempts c where c.id = any (attempts);
        get diagnostics counted = row_count; total := total + counted;
        delete from public.agent_confirm_misses m where m.agent_id = any (chain);
        get diagnostics counted = row_count; total := total + counted;
        delete from public.agent_detached_logins d where d.status_change_id = any (changes);
        get diagnostics counted = row_count; total := total + counted;
        delete from public.agent_status_changes s where s.id = any (changes);
        get diagnostics counted = row_count; total := total + counted;
        delete from public.agent_events e where e.id = any (events);
        get diagnostics counted = row_count; total := total + counted;
        delete from public.agent_email_claims c where c.id = any (claims);
        get diagnostics counted = row_count; total := total + counted;
        delete from public.agent_sign_in_removals r where r.id = any (removals);
        get diagnostics counted = row_count; total := total + counted;
        delete from public.discount_amount_changes d where d.id = any (amounts);
        get diagnostics counted = row_count; total := total + counted;
        -- Their history lines, every one naming a row deleted here.
        delete from public.audit_log a
        where a.row_id = any (chain || changes || events || claims || removals || amounts)
          and a.action not in ('record_deleted', 'hosted_reset');
        get diagnostics counted = row_count; total := total + counted;
        delete from public.marketing_agents a where a.id = any (chain);
        get diagnostics counted = row_count; total := total + counted;
        -- The sign-in, with its sessions and identities.
        delete from auth.users u where u.id = any (logins);

        perform public.retire_code('discount_code', target.code);
        perform public.finish_record_delete('marketing_agent', target.id, jsonb_build_object(
            'name', target.full_name,
            'number', target.code,
            'status', target.status::text,
            'students', (preview -> 'identity' ->> 'students')::integer,
            'amount', public.agent_discount_amount(latest),
            'rows_deleted', total,
            'reason', btrim(delete_marketing_agent.reason)
        ), previous);
    exception when lock_not_available or query_canceled or deadlock_detected then
        raise exception 'busy';
    end;
    return preview;
end;
$$;

revoke execute on function public.delete_marketing_agent(uuid, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.delete_marketing_agent(uuid, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Promo codes.
-- ---------------------------------------------------------------------------

create or replace function public.promo_code_delete_preview(promo_code_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    target public.promo_codes;
    counted record;
    history integer;
begin
    select * into target from public.promo_codes p where p.id = promo_code_delete_preview.promo_code_id;
    if not found then
        return null;
    end if;
    select * into counted from public.code_delete_students(target.code);
    select count(*)::integer into history from public.discount_amount_changes d where d.promo_code_id = target.id;

    return jsonb_build_object(
        'kind', 'promo_code',
        'name', target.code,
        'confirm_text', target.code,
        'identity', jsonb_build_object(
            'code', target.code,
            'label', target.name,
            'status', public.effective_state(target),
            'amount', target.amount,
            'ends_on', target.ends_on,
            'created_at', target.created_at,
            'students', counted.students
        ),
        'blocked', false,
        'deleted', jsonb_build_array(
            jsonb_build_object('item', 'promo_code', 'count', 1),
            jsonb_build_object('item', 'history', 'count', history)
        ),
        'used_by', '[]'::jsonb,
        'kept', jsonb_build_array(
            jsonb_build_object('item', 'students', 'count', counted.students),
            jsonb_build_object('item', 'unpaid_discounts', 'count', counted.unpaid)
        )
    );
end;
$$;

revoke execute on function public.promo_code_delete_preview(uuid) from public, anon, authenticated, service_role;

-- Deletes a Promo code for good, with its amount history. Students keep the
-- code as text and, with no Paid interview, the discount it gives today; the
-- code is retired, as an agent's is. Type the code to confirm. Refusal
-- codes as delete_marketing_agent.
create or replace function public.delete_promo_code(promo_code_id uuid, reason text, confirm text, dry_run boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
    target public.promo_codes;
    previous text;
    preview jsonb;
    amounts uuid[];
    counted integer;
    total integer := 0;
begin
    if not public.may_delete_records('discount_codes.manage') then
        raise exception 'not_permitted';
    end if;
    select * into target from public.promo_codes p where p.id = delete_promo_code.promo_code_id;
    if not found then
        if public.record_was_deleted(delete_promo_code.promo_code_id) then
            raise exception 'already_deleted';
        end if;
        raise exception 'not_found';
    end if;
    if coalesce(delete_promo_code.dry_run, false) then
        return public.promo_code_delete_preview(target.id);
    end if;
    previous := public.begin_record_delete(
        'promo_code', target.id, delete_promo_code.reason, delete_promo_code.confirm, target.code, false
    );

    begin
        select * into target from public.promo_codes p where p.id = delete_promo_code.promo_code_id for update;
        if not found then
            -- A second press that waited on the first one's lock.
            if public.record_was_deleted(delete_promo_code.promo_code_id) then
                raise exception 'already_deleted';
            end if;
            raise exception 'not_found';
        end if;
        perform public.lock_discount_code(target.code);
        perform 1 from public.staff_members s where s.id = public.current_staff_id() for key share;
        preview := public.promo_code_delete_preview(target.id);

        amounts := array(select d.id from public.discount_amount_changes d where d.promo_code_id = target.id);
        perform public.keep_code_discounts(target.code, 'promo', array[target.id]);

        delete from public.discount_amount_changes d where d.id = any (amounts);
        get diagnostics counted = row_count; total := total + counted;
        delete from public.audit_log a
        where a.row_id = any (target.id || amounts)
          and a.action not in ('record_deleted', 'hosted_reset');
        get diagnostics counted = row_count; total := total + counted;
        delete from public.promo_codes p where p.id = target.id;
        get diagnostics counted = row_count; total := total + counted;

        perform public.retire_code('discount_code', target.code);
        perform public.finish_record_delete('promo_code', target.id, jsonb_build_object(
            'name', target.name,
            'number', target.code,
            'status', public.effective_state(target),
            'students', (preview -> 'identity' ->> 'students')::integer,
            'amount', target.amount,
            'rows_deleted', total,
            'reason', btrim(delete_promo_code.reason)
        ), previous);
    exception when lock_not_available or query_canceled or deadlock_detected then
        raise exception 'busy';
    end;
    return preview;
end;
$$;

revoke execute on function public.delete_promo_code(uuid, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.delete_promo_code(uuid, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Fee schedules.
-- ---------------------------------------------------------------------------

-- What uses a Fee schedule's year (#644 decision 11): each item with its
-- count, only those above zero. Any of them keeps the schedule.
create or replace function public.fee_schedule_users(schedule_year integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(jsonb_agg(jsonb_build_object('item', u.item, 'count', u.n) order by u.position), '[]'::jsonb)
    from (values
        (1, 'students', (select count(*) from public.leads l where l.enrollment_year = fee_schedule_users.schedule_year)),
        (2, 're_applications', (select count(*) from public.re_applications r where r.enrollment_year = fee_schedule_users.schedule_year)),
        (3, 'placed_or_waiting', (
            select count(*) from public.seat_placements p
            where p.waiting_year = fee_schedule_users.schedule_year
               or p.stream_id in (select s.id from public.streams s where s.enrollment_year = fee_schedule_users.schedule_year)
        )),
        (4, 'next_year_streams', (
            select count(*) from public.streams n
            where n.brought_up_from in (select s.id from public.streams s where s.enrollment_year = fee_schedule_users.schedule_year)
              and n.enrollment_year <> fee_schedule_users.schedule_year
        )),
        (5, 'stream_requests', (
            select count(*) from public.stream_requests r
            where r.enrollment_year = fee_schedule_users.schedule_year
               or r.resolved_by_stream_id in (select s.id from public.streams s where s.enrollment_year = fee_schedule_users.schedule_year)
        )),
        (6, 'lost_seats', (
            select count(*) from public.lost_seats ls
            where ls.enrollment_year = fee_schedule_users.schedule_year
               or ls.stream_id in (select s.id from public.streams s where s.enrollment_year = fee_schedule_users.schedule_year)
        )),
        (7, 'seat_calls', (select count(*) from public.seat_calls c where c.enrollment_year = fee_schedule_users.schedule_year)),
        (8, 'invitations', (select count(*) from public.whatsapp_group_invitations i where i.enrollment_year = fee_schedule_users.schedule_year)),
        (9, 'interviews', (select count(*) from public.interviews i where i.serial_year = fee_schedule_users.schedule_year))
    ) as u (position, item, n)
    where u.n > 0;
$$;

revoke execute on function public.fee_schedule_users(integer) from public, anon, authenticated, service_role;

create or replace function public.fee_schedule_delete_preview(fee_schedule_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    target public.fee_schedules;
    used jsonb;
    set_by text;
begin
    select * into target from public.fee_schedules f where f.id = fee_schedule_delete_preview.fee_schedule_id;
    if not found then
        return null;
    end if;
    used := public.fee_schedule_users(target.enrollment_year);
    select s.full_name into set_by
    from public.audit_log a
    join public.staff_members s on s.id = a.actor_staff_id
    where a.table_name = 'fee_schedules' and a.row_id = target.id and a.action = 'insert'
    order by a.id
    limit 1;

    return jsonb_build_object(
        'kind', 'fee_schedule',
        'name', target.enrollment_year::text,
        'confirm_text', target.enrollment_year::text,
        'identity', jsonb_build_object(
            'year', target.enrollment_year,
            'bands', (select count(*)::integer from public.fee_band_amounts b where b.enrollment_year = target.enrollment_year),
            'created_at', target.created_at,
            'set_by', set_by
        ),
        'blocked', jsonb_array_length(used) > 0,
        'deleted', jsonb_build_array(
            jsonb_build_object('item', 'fee_bands', 'count', (select count(*)::integer from public.fee_band_amounts b where b.enrollment_year = target.enrollment_year)),
            jsonb_build_object('item', 'class_seats', 'count', (select count(*)::integer from public.class_seats c where c.enrollment_year = target.enrollment_year)),
            jsonb_build_object('item', 'streams', 'count', (select count(*)::integer from public.streams s where s.enrollment_year = target.enrollment_year),
                               'seats', (select coalesce(sum(s.seats), 0)::integer from public.streams s where s.enrollment_year = target.enrollment_year)),
            jsonb_build_object('item', 'group_link', 'count', (select count(*)::integer from public.whatsapp_group_links g where g.enrollment_year = target.enrollment_year))
        ),
        'used_by', used,
        'kept', '[]'::jsonb
    );
end;
$$;

revoke execute on function public.fee_schedule_delete_preview(uuid) from public, anon, authenticated, service_role;

-- Deletes a Fee schedule for good, only while nothing uses its year: with
-- its fee bands, class seats, empty streams and the year's WhatsApp group
-- link. While anything uses the year it refuses in_use, with the preview's
-- used_by as detail; the dry run shows that as blocked. Type the year to
-- confirm. Refusal codes as delete_marketing_agent, and in_use.
create or replace function public.delete_fee_schedule(fee_schedule_id uuid, reason text, confirm text, dry_run boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
    target public.fee_schedules;
    previous text;
    preview jsonb;
    band_ids uuid[];
    seat_ids uuid[];
    stream_ids uuid[];
    link_ids uuid[];
    one_stream uuid;
    counted integer;
    total integer := 0;
begin
    if not public.may_delete_records('payments.record') then
        raise exception 'not_permitted';
    end if;
    select * into target from public.fee_schedules f where f.id = delete_fee_schedule.fee_schedule_id;
    if not found then
        if public.record_was_deleted(delete_fee_schedule.fee_schedule_id) then
            raise exception 'already_deleted';
        end if;
        raise exception 'not_found';
    end if;
    if coalesce(delete_fee_schedule.dry_run, false) then
        return public.fee_schedule_delete_preview(target.id);
    end if;
    previous := public.begin_record_delete(
        'fee_schedule', target.id, delete_fee_schedule.reason, delete_fee_schedule.confirm, target.enrollment_year::text, false
    );

    begin
        -- The schedule first: opening, editing or bringing up a stream holds
        -- it for key share before the seat lock, so none runs alongside.
        select * into target from public.fee_schedules f where f.id = delete_fee_schedule.fee_schedule_id for update;
        if not found then
            -- A second press that waited on the first one's lock.
            if public.record_was_deleted(delete_fee_schedule.fee_schedule_id) then
                raise exception 'already_deleted';
            end if;
            raise exception 'not_found';
        end if;
        perform 1 from public.staff_members s where s.id = public.current_staff_id() for key share;
        -- Last, the seat lock: no child is placed in the year's streams while
        -- it is held. Nothing after it waits for a row.
        perform public.seat_lock();

        preview := public.fee_schedule_delete_preview(target.id);
        if (preview ->> 'blocked')::boolean then
            raise exception 'in_use' using detail = (preview -> 'used_by')::text;
        end if;

        band_ids := array(select b.id from public.fee_band_amounts b where b.enrollment_year = target.enrollment_year);
        seat_ids := array(select c.id from public.class_seats c where c.enrollment_year = target.enrollment_year);
        stream_ids := array(select s.id from public.streams s where s.enrollment_year = target.enrollment_year);
        link_ids := array(select g.id from public.whatsapp_group_links g where g.enrollment_year = target.enrollment_year);
        if cardinality(band_ids) <> (select count(*) from (select b.id from public.fee_band_amounts b where b.id = any (band_ids) for update skip locked) held)
           or cardinality(seat_ids) <> (select count(*) from (select c.id from public.class_seats c where c.id = any (seat_ids) for update skip locked) held)
           or cardinality(stream_ids) <> (select count(*) from (select s.id from public.streams s where s.id = any (stream_ids) for update skip locked) held)
           or cardinality(link_ids) <> (select count(*) from (select g.id from public.whatsapp_group_links g where g.id = any (link_ids) for update skip locked) held) then
            raise exception 'busy';
        end if;

        -- The year's history lines: the rows deleted here, and streams of
        -- the year deleted before.
        delete from public.audit_log a
        where (a.row_id = any (target.id || band_ids || seat_ids || stream_ids || link_ids)
               or (a.table_name = 'streams'
                   and target.enrollment_year::text in (a.old_values ->> 'enrollment_year', a.new_values ->> 'enrollment_year')))
          and a.action not in ('record_deleted', 'hosted_reset');
        get diagnostics counted = row_count; total := total + counted;
        delete from public.fee_band_amounts b where b.id = any (band_ids);
        get diagnostics counted = row_count; total := total + counted;
        delete from public.class_seats c where c.id = any (seat_ids);
        get diagnostics counted = row_count; total := total + counted;
        delete from public.whatsapp_group_links g where g.id = any (link_ids);
        get diagnostics counted = row_count; total := total + counted;
        -- Empty streams go one at a time, as delete_stream lets them
        -- (refuse_stream_delete).
        foreach one_stream in array stream_ids loop
            perform set_config('seats.deleting_stream', one_stream::text, true);
            delete from public.streams s where s.id = one_stream;
            get diagnostics counted = row_count; total := total + counted;
        end loop;
        perform set_config('seats.deleting_stream', '', true);
        delete from public.fee_schedules f where f.id = target.id;
        get diagnostics counted = row_count; total := total + counted;

        perform public.finish_record_delete('fee_schedule', target.id, jsonb_build_object(
            'name', target.enrollment_year::text,
            'year', target.enrollment_year,
            'rows_deleted', total,
            'reason', btrim(delete_fee_schedule.reason)
        ), previous);
    exception when lock_not_available or query_canceled or deadlock_detected then
        raise exception 'busy';
    end;
    return preview;
end;
$$;

revoke execute on function public.delete_fee_schedule(uuid, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.delete_fee_schedule(uuid, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- WhatsApp group links.
-- ---------------------------------------------------------------------------

create or replace function public.group_link_delete_preview(group_link_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    target public.whatsapp_group_links;
begin
    select * into target from public.whatsapp_group_links g where g.id = group_link_delete_preview.group_link_id;
    if not found then
        return null;
    end if;
    return jsonb_build_object(
        'kind', 'group_link',
        'name', target.enrollment_year::text,
        'confirm_text', target.enrollment_year::text,
        'identity', jsonb_build_object(
            'year', target.enrollment_year,
            'url', target.url,
            'set_at', target.set_at,
            'set_by', (select s.full_name from public.staff_members s where s.id = target.set_by)
        ),
        'blocked', false,
        'deleted', jsonb_build_array(
            jsonb_build_object('item', 'group_link', 'count', 1),
            jsonb_build_object('item', 'history', 'count', (
                select count(*)::integer from public.audit_log a where a.row_id = target.id and a.action not in ('record_deleted', 'hosted_reset')
            ))
        ),
        'used_by', '[]'::jsonb,
        -- Invitations already sent keep the address they sent; the year's
        -- students can't be sent one until a new link is set.
        'kept', jsonb_build_array(
            jsonb_build_object('item', 'invitations', 'count', (
                select count(*)::integer from public.whatsapp_group_invitations i where i.enrollment_year = target.enrollment_year
            )),
            jsonb_build_object('item', 'students', 'count', (
                select count(*)::integer from public.leads l where l.enrollment_year = target.enrollment_year
            ))
        )
    );
end;
$$;

revoke execute on function public.group_link_delete_preview(uuid) from public, anon, authenticated, service_role;

-- Deletes a year's WhatsApp group link for good, with its history.
-- Invitations already sent stay; the year sends none (no_link) until a new
-- link is set. Type the year to confirm. Refusal codes as
-- delete_marketing_agent.
create or replace function public.delete_group_link(group_link_id uuid, reason text, confirm text, dry_run boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
    target public.whatsapp_group_links;
    previous text;
    preview jsonb;
    counted integer;
    total integer := 0;
begin
    if not public.may_delete_records('group_links.manage') then
        raise exception 'not_permitted';
    end if;
    select * into target from public.whatsapp_group_links g where g.id = delete_group_link.group_link_id;
    if not found then
        if public.record_was_deleted(delete_group_link.group_link_id) then
            raise exception 'already_deleted';
        end if;
        raise exception 'not_found';
    end if;
    if coalesce(delete_group_link.dry_run, false) then
        return public.group_link_delete_preview(target.id);
    end if;
    previous := public.begin_record_delete(
        'group_link', target.id, delete_group_link.reason, delete_group_link.confirm, target.enrollment_year::text, false
    );

    begin
        -- As set_group_link holds it.
        select * into target from public.whatsapp_group_links g where g.id = delete_group_link.group_link_id for update;
        if not found then
            -- A second press that waited on the first one's lock.
            if public.record_was_deleted(delete_group_link.group_link_id) then
                raise exception 'already_deleted';
            end if;
            raise exception 'not_found';
        end if;
        perform 1 from public.staff_members s where s.id = public.current_staff_id() for key share;
        preview := public.group_link_delete_preview(target.id);

        delete from public.audit_log a where a.row_id = target.id and a.action not in ('record_deleted', 'hosted_reset');
        get diagnostics counted = row_count; total := total + counted;
        delete from public.whatsapp_group_links g where g.id = target.id;
        get diagnostics counted = row_count; total := total + counted;

        perform public.finish_record_delete('group_link', target.id, jsonb_build_object(
            'name', target.enrollment_year::text,
            'year', target.enrollment_year,
            'link', target.url,
            'rows_deleted', total,
            'reason', btrim(delete_group_link.reason)
        ), previous);
    exception when lock_not_available or query_canceled or deadlock_detected then
        raise exception 'busy';
    end;
    return preview;
end;
$$;

revoke execute on function public.delete_group_link(uuid, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.delete_group_link(uuid, text, text, boolean) to authenticated;
