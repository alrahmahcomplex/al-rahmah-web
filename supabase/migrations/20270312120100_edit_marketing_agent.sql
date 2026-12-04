-- Edit agent (#668, spec #666 decisions 1–8): staff with agents.approve
-- correct an agent's full name, mobile, WhatsApp, email and code in place,
-- instead of Recreate making a second record.
--
-- - guard_marketing_agent_change still refuses any change to the code or the
--   mobile, except under edit_marketing_agent, which names the agent in the
--   transaction-local setting `app.agent_edit`.
-- - The code changes only while no applicant carries it (leads.referral_code
--   is plain text, compared by discount_code_key), and while no earlier
--   record of the agent holds it: Delete agent finds an agent's records by
--   their code, so a Recreated agent's records must keep one code. The new
--   code has the
--   ABC-123 shape, and no record, Promo code or retired_codes row has ever
--   held its key. The old code's key goes into retired_codes, so it is never
--   given out again (decision 4).
-- - The mobile must be free among current agents. When the agent's login
--   carries a mobile, the login moves to the new one in the same transaction
--   (decision 5).
-- - A joined agent's email lives in Auth and only they change it
--   (decision 6). Before they join, a changed or cleared email drops the
--   unused invite login, as set_marketing_agent_email does.
-- - Each changed field is its own update, so the audit log holds one entry
--   per field with its old and new value (decision 7).
-- - No table or column is added, so record_delete_tables is unchanged.
--
-- Refusal codes: `not_permitted`, `not_found`, `agent_retired`, `no_change`,
-- `invalid` with the field as JSON in the detail, `phone_taken` (detail: the
-- agent holding the mobile, or none when another login holds it),
-- `code_carried` (detail: how many applicants carry the code),
-- `code_recreated` (an earlier, retired record holds the code), `code_taken`
-- (detail: the code and its holder's name), `retired_code`, `email_locked`,
-- and `email_taken` (detail as set_marketing_agent_email gives it).

-- ---------------------------------------------------------------------------
-- The guard, as 20261229100200 left it, plus the edit's way through.
-- ---------------------------------------------------------------------------

create or replace function public.guard_marketing_agent_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    writer text := case when current_user not in ('authenticated', 'anon')
        then coalesce(current_setting('app.agent_status_change', true), '') else '' end;
    -- decide_agent_email_claim fills an imported agent's empty mobile.
    filling text := case when current_user not in ('authenticated', 'anon')
        then coalesce(current_setting('app.agent_fill_mobile', true), '') else '' end;
    -- edit_marketing_agent changes the code and the mobile (#668).
    editing text := case when current_user not in ('authenticated', 'anon')
        then coalesce(current_setting('app.agent_edit', true), '') else '' end;
begin
    if tg_op = 'INSERT' then
        if new.retired_at is not null or new.switched_off_at is not null then
            raise exception 'agent_status_cached';
        end if;
        return new;
    end if;

    if (new.retired_at is distinct from old.retired_at or new.switched_off_at is distinct from old.switched_off_at)
       and (writer is distinct from old.id::text or old.retired_at is not null) then
        raise exception 'agent_status_cached';
    end if;
    if old.retired_at is not null then
        raise exception 'agent_locked';
    end if;
    if (new.code is distinct from old.code and editing is distinct from old.id::text)
       or (new.phone is distinct from old.phone
           and editing is distinct from old.id::text
           and not (old.phone is null and new.phone is not null and filling = old.id::text))
       or new.registered_at is distinct from old.registered_at
       or new.import_batch_id is distinct from old.import_batch_id then
        raise exception 'agent_locked';
    end if;
    if old.status = 'Approved'
       and (new.status is distinct from old.status
            or new.approved_at is distinct from old.approved_at
            or new.approved_by is distinct from old.approved_by) then
        raise exception 'agent_locked';
    end if;
    return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- agent_code_carriers: how many applicants carry a code, by its key: the
-- leads holding it, and the re-applications not yet reviewed that were sent
-- with it, which staff may still put on their child. The code box locks
-- while any does (decision 2). Internal. Created and revoked in one block:
-- Supabase runs a migration's statements one by one, and a new function is
-- open to every role until the revoke.
-- ---------------------------------------------------------------------------

do $migration$
begin
    create function public.agent_code_carriers(code text)
    returns integer
    language sql
    stable
    security definer
    set search_path = ''
    as $$
        with key as (
            select public.discount_code_key(public.normalize_referral_code(agent_code_carriers.code)) as value
        )
        select (
            -- leads.referral_code is stored normalised, so a key has two
            -- spellings, ABC-123 and ABC123; both use the referral_code index.
            select count(*)::integer
            from public.leads l
            where l.referral_code = any (array[public.normalize_referral_code(agent_code_carriers.code), (select value from key)])
        ) + (
            select count(*)::integer
            from public.re_applications r
            join public.leads l on l.id = r.lead_id
            where r.reviewed_at is null
              and r.not_this_child_at is null
              and public.discount_code_key(public.normalize_referral_code(r.discount_code)) = (select value from key)
              and public.discount_code_key(l.referral_code) is distinct from (select value from key)
        );
    $$;

    revoke execute on function public.agent_code_carriers(text) from public, anon, authenticated, service_role;
end;
$migration$;

-- ---------------------------------------------------------------------------
-- edit_marketing_agent
-- ---------------------------------------------------------------------------

create function public.edit_marketing_agent(
    agent_id uuid,
    full_name text,
    phone text,
    whatsapp text,
    email text,
    code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    agent public.marketing_agents;
    draft record;
    login auth.users;
    joined boolean := false;
    new_code text;
    new_email text;
    changed text[] := '{}';
    holder public.marketing_agents;
    promo_name text;
    carriers integer;
    login_moved boolean := false;
    dropped_login uuid;
    old_code text;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('agents.approve') then
        raise exception 'not_permitted';
    end if;

    select * into agent from public.marketing_agents a where a.id = edit_marketing_agent.agent_id for update;
    if not found then
        raise exception 'not_found';
    end if;
    if agent.retired_at is not null then
        raise exception 'agent_retired';
    end if;
    old_code := agent.code;

    -- The login next, as set_marketing_agent_email takes it, so the agent
    -- can't finish joining between the joined check and the writes below.
    if agent.user_id is not null then
        select * into login from auth.users u where u.id = agent.user_id for update;
        joined := public.agent_joined(agent.user_id);
    end if;

    -- An imported agent with no mobile may stay without one; anyone else
    -- keeps a mobile.
    select * into draft
    from public.agent_draft(
        edit_marketing_agent.full_name, edit_marketing_agent.phone, edit_marketing_agent.whatsapp,
        edit_marketing_agent.email, edit_marketing_agent.code, agent.phone is null
    );
    -- Optional means it may stay empty, not that a typed number that isn't
    -- one is dropped.
    if draft.agent_phone is null and nullif(btrim(coalesce(edit_marketing_agent.phone, '')), '') is not null then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'phone')::text;
    end if;
    -- An empty code box keeps the code.
    new_code := coalesce(draft.agent_code, agent.code);

    -- A joined agent's email is theirs (decision 6). The sheet may show the
    -- email Auth holds, which can differ from the record's, so either one
    -- counts as unchanged.
    if joined then
        if draft.agent_email is distinct from agent.email
           and draft.agent_email is distinct from lower(nullif(login.email, '')) then
            raise exception 'email_locked';
        end if;
        new_email := agent.email;
    else
        new_email := draft.agent_email;
    end if;

    if draft.agent_name is distinct from agent.full_name then changed := array_append(changed, 'full_name'); end if;
    if draft.agent_phone is distinct from agent.phone then changed := array_append(changed, 'phone'); end if;
    if draft.agent_whatsapp is distinct from agent.whatsapp then changed := array_append(changed, 'whatsapp'); end if;
    if new_email is distinct from agent.email then changed := array_append(changed, 'email'); end if;
    if new_code is distinct from agent.code then changed := array_append(changed, 'code'); end if;
    if cardinality(changed) = 0 then
        raise exception 'no_change';
    end if;

    -- The mobile: free among current agents, under the lock every creation
    -- takes on it, and free among logins when this agent's login moves.
    if 'phone' = any (changed) and draft.agent_phone is not null then
        perform pg_advisory_xact_lock(hashtextextended('agent-phone:' || draft.agent_phone, 0));
        select * into holder
        from public.marketing_agents a
        where a.phone = draft.agent_phone and a.retired_at is null and a.id <> agent.id;
        if found then
            raise exception 'phone_taken' using detail = public.agent_ref(holder)::text;
        end if;
        if nullif(login.phone, '') is not null
           and exists (
               select 1 from auth.users u
               where u.phone = ltrim(draft.agent_phone, '+') and u.id <> login.id
           ) then
            raise exception 'phone_taken';
        end if;
    end if;

    -- The email, as set_marketing_agent_email checks it.
    if 'email' = any (changed) and new_email is not null then
        perform public.lock_login_email(new_email);
        if exists (select 1 from public.staff_members s where s.email = new_email)
           or exists (select 1 from public.agent_email_holders(new_email) h where h.agent_id <> agent.id)
           or exists (select 1 from auth.users u where lower(u.email) = new_email and u.id is distinct from agent.user_id) then
            raise exception 'email_taken' using detail = public.email_in_use_detail(new_email, agent.id);
        end if;
    end if;

    -- The code (decisions 2–4).
    if 'code' = any (changed) then
        carriers := public.agent_code_carriers(agent.code);
        if carriers > 0 then
            raise exception 'code_carried' using detail = jsonb_build_object('students', carriers)::text;
        end if;
        -- A Recreated agent: its retired records keep the code, and
        -- agent_delete_chain finds them by it, so the chain must stay whole.
        if cardinality(public.agent_delete_chain(agent.code)) > 1 then
            raise exception 'code_recreated';
        end if;
        perform public.lock_discount_code(new_code);
        select * into holder
        from public.agent_for_code(new_code) h
        where h.id <> agent.id;
        if found then
            raise exception 'code_taken' using detail = jsonb_build_object('code', new_code, 'name', holder.full_name)::text;
        end if;
        select p.name into promo_name
        from public.promo_codes p
        where public.discount_code_key(p.code) = public.discount_code_key(new_code);
        if found then
            raise exception 'code_taken' using detail = jsonb_build_object('code', new_code, 'name', promo_name)::text;
        end if;
        -- Any record ever holding the key, a retired one or this agent's
        -- own earlier records included, or a deleted code's key.
        if exists (
               select 1 from public.marketing_agents a
               where public.discount_code_key(a.code) = public.discount_code_key(new_code)
           )
           or public.discount_code_retired(new_code) then
            raise exception 'retired_code';
        end if;
    end if;

    perform set_config('app.agent_edit', agent.id::text, true);

    -- One update per field, so the audit log holds one entry for each.
    if 'full_name' = any (changed) then
        update public.marketing_agents a set full_name = draft.agent_name where a.id = agent.id;
    end if;
    if 'phone' = any (changed) then
        update public.marketing_agents a set phone = draft.agent_phone where a.id = agent.id;
    end if;
    if 'whatsapp' = any (changed) then
        update public.marketing_agents a set whatsapp = draft.agent_whatsapp where a.id = agent.id;
    end if;
    if 'email' = any (changed) then
        -- Not joined: the invite login, if any, was for the old email.
        dropped_login := agent.user_id;
        update public.marketing_agents a set email = new_email, user_id = null where a.id = agent.id;
        if dropped_login is not null then
            delete from auth.users u where u.id = dropped_login and coalesce(u.encrypted_password, '') = '';
        end if;
    end if;
    if 'code' = any (changed) then
        update public.marketing_agents a set code = new_code where a.id = agent.id;
        perform public.retire_code('discount_code', agent.code);
    end if;

    perform set_config('app.agent_edit', '', true);

    -- The login's mobile follows the record's (decision 5), in this
    -- transaction, so the two never disagree. Written straight to Auth's
    -- tables, as ban_detached_login (20270122120100) does. It relies on these
    -- GoTrue columns: auth.users.phone (digits without the +, unique),
    -- phone_confirmed_at (kept, so the agent isn't asked to confirm again)
    -- and phone_change (left alone; refuse_phone_change_requests guards it);
    -- auth.identities rows of provider 'phone', whose identity_data carries
    -- the phone. provider_id is the user id for a phone identity, but an
    -- older one may hold the number, so it follows when it does. Check these
    -- after a GoTrue upgrade.
    if 'phone' = any (changed) and nullif(login.phone, '') is not null and draft.agent_phone is not null then
        update auth.users u
        set phone = ltrim(draft.agent_phone, '+'),
            phone_confirmed_at = coalesce(u.phone_confirmed_at, now()),
            updated_at = now()
        where u.id = login.id;
        update auth.identities i
        set identity_data = i.identity_data || jsonb_build_object('phone', ltrim(draft.agent_phone, '+')),
            provider_id = case when i.provider_id = login.phone then ltrim(draft.agent_phone, '+') else i.provider_id end,
            updated_at = now()
        where i.user_id = login.id and i.provider = 'phone';
        login_moved := true;
    end if;

    select * into agent from public.marketing_agents a where a.id = agent.id;
    return jsonb_build_object(
        'agent', jsonb_build_object(
            'id', agent.id, 'full_name', agent.full_name, 'phone', agent.phone,
            'whatsapp', agent.whatsapp, 'email', agent.email, 'code', agent.code
        ),
        'changed', to_jsonb(changed),
        'previous_code', case when 'code' = any (changed) then old_code end,
        'login_moved', login_moved
    );
end;
$$;

revoke execute on function public.edit_marketing_agent(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.edit_marketing_agent(uuid, text, text, text, text, text) to authenticated;
