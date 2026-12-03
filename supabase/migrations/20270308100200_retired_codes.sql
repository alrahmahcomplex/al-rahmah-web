-- Delete records 1/4 (#645, spec #644, ADR 0012): numbers and codes are
-- never used again.
--
--   1. retired_codes holds every Admission Number of a deleted student and
--      the key (discount_code_key) of every deleted agent's or Promo code's
--      code. Only the delete functions (#646, #647) write it.
--   2. A trigger on leads refuses a retired Admission Number as if another
--      student held it: unique_violation on leads_admission_number_key. Each
--      generator (create_lead, register_students, confirm_student_import,
--      confirm_current_student_import) already draws again on that.
--   3. A new agent's or Promo code's code is refused (code_taken) when its
--      key is retired, and create_agent_record passes a retired code by when
--      it makes one up.
--   4. kept_code_discounts keeps, for each student who carries a deleted
--      agent's or Promo code's code without a Paid interview, the discount
--      the code gave when it was deleted (#644 decision 10). The delete
--      functions write it. lead_code_discount, which now takes the lead,
--      answers it first; otherwise a retired code is unknown, to everyone
--      who types it.
--
-- Supabase runs these statements one by one, outside a transaction, so the
-- tables and triggers are one block; the functions follow as create or
-- replace, and the old lead_code_discount goes only after every caller uses
-- the new one.

do $migration$
begin
    create table public.retired_codes (
        kind text not null check (kind in ('admission_number', 'discount_code')),
        -- An Admission Number as stored, or a code's discount_code_key.
        value text not null check (value <> ''),
        retired_at timestamptz not null default now(),
        primary key (kind, value)
    );
    comment on table public.retired_codes is
        'Admission Numbers and code keys of deleted records, never given out again (#644 decision 8). Written only by the delete functions.';
    alter table public.retired_codes enable row level security;
    revoke all on public.retired_codes from anon, authenticated, service_role;

    create table public.kept_code_discounts (
        lead_id uuid primary key references public.leads (id),
        kind text not null check (kind in ('agent', 'promo')),
        -- The code as the student carries it (leads.referral_code).
        code text not null,
        amount_off integer not null check (amount_off >= 0),
        holder_name text not null
    );
    comment on table public.kept_code_discounts is
        'The interview discount a student kept when the agent or Promo code behind their code was deleted (#644 decision 10). Written only by the delete functions.';
    alter table public.kept_code_discounts enable row level security;
    revoke all on public.kept_code_discounts from anon, authenticated, service_role;

    -- Whether code's key is retired. Internal.
    create function public.discount_code_retired(code text)
    returns boolean
    language sql
    stable
    security definer
    set search_path = ''
    as $fn$
        select exists (
            select 1 from public.retired_codes r
            where r.kind = 'discount_code'
              and r.value = public.discount_code_key(public.normalize_referral_code(discount_code_retired.code))
        );
    $fn$;
    revoke execute on function public.discount_code_retired(text) from public, anon, authenticated, service_role;

    -- Retires an Admission Number or a code, as the delete functions do:
    -- a code by its key, so ABC-123 and ABC123 both stay out. Internal.
    create function public.retire_code(kind text, value text)
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        stored text := case retire_code.kind
            when 'discount_code' then public.discount_code_key(public.normalize_referral_code(retire_code.value))
            else retire_code.value
        end;
    begin
        if stored is null or stored = '' then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'value')::text;
        end if;
        insert into public.retired_codes (kind, value) values (retire_code.kind, stored)
        on conflict do nothing;
    end;
    $fn$;
    revoke execute on function public.retire_code(text, text) from public, anon, authenticated, service_role;

    -- A retired Admission Number is refused as if a student held it, so every
    -- generator's retry loop draws again, and a typed or imported one fails
    -- the way a taken one does. Insert only: guard_lead_change already
    -- refuses any change to a lead's Admission Number.
    create function public.refuse_retired_admission_number()
    returns trigger
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    begin
        if exists (
            select 1 from public.retired_codes r
            where r.kind = 'admission_number' and r.value = new.admission_number
        ) then
            raise exception 'duplicate key value violates unique constraint "leads_admission_number_key"'
                using errcode = 'unique_violation',
                      constraint = 'leads_admission_number_key',
                      table = 'leads',
                      detail = format('Key (admission_number)=(%s) belongs to a deleted student.', new.admission_number);
        end if;
        return new;
    end;
    $fn$;
    revoke execute on function public.refuse_retired_admission_number() from public, anon, authenticated, service_role;

    create trigger refuse_retired_admission_number
        before insert on public.leads
        for each row
        execute function public.refuse_retired_admission_number();
end;
$migration$;

-- ---------------------------------------------------------------------------
-- The code-taken triggers, as 20261229100100_promo_any_format_agent_code_shape.sql
-- made them, refusing a retired key too.
-- ---------------------------------------------------------------------------

create or replace function public.refuse_promo_code_taken()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform public.lock_discount_code(new.code);
    -- Any agent record that ever held the code or one with its key, retired
    -- ones included: a retired code comes back only through Recreate, for
    -- the same person. A deleted agent's or Promo code's never comes back.
    if exists (select 1 from public.marketing_agents a where public.discount_code_key(a.code) = public.discount_code_key(new.code))
       or public.discount_code_retired(new.code) then
        raise exception 'code_taken' using detail = new.code;
    end if;
    return new;
end;
$$;

create or replace function public.refuse_agent_code_taken()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform public.lock_discount_code(new.code);
    if public.promo_code_holds_key(new.code) or public.discount_code_retired(new.code) then
        raise exception 'code_taken' using detail = new.code;
    end if;
    return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- code_discount, as 20261204130200_discount_amounts_and_promo_codes.sql made
-- it: a retired code matches nobody. Signature and grants unchanged.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.code_discount(typed_code text)
 RETURNS TABLE(kind text, code text, agent_id uuid, promo_code_id uuid, holder_name text, state text, amount_off integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    with typed as (
        select public.normalize_referral_code(code_discount.typed_code) as code
        -- A deleted agent's or Promo code's code is nobody's (#644).
        where not public.discount_code_retired(code_discount.typed_code)
    ),
    promo as (
        select p.id, p.code, p.name, p.amount, public.effective_state(p) as effective
        from typed t
        join public.promo_codes p on p.code = t.code
    ),
    current_agent as (
        select a.id, a.code, a.full_name, a.status, a.switched_off_at, public.agent_discount_amount(a) as amount
        from typed t
        cross join lateral public.agent_for_code(t.code) a
    ),
    retired_agent as (
        select r.id, r.code, r.full_name
        from typed t
        cross join lateral public.retired_agent_for_code(t.code) r
        where not exists (select 1 from current_agent)
    )
    select 'promo', p.code, null::uuid, p.id, p.name, p.effective,
           case when p.effective = 'active' then p.amount else 0 end
    from promo p
    union all
    select 'agent', a.code, a.id, null::uuid, a.full_name,
           case when a.switched_off_at is not null then 'switched_off' when a.status = 'Approved' then 'approved' else 'pending' end,
           case when a.switched_off_at is null and a.status = 'Approved' then a.amount else 0 end
    from current_agent a
    union all
    select 'agent', r.code, r.id, null::uuid, r.full_name, 'retired', 0
    from retired_agent r;
$function$
;

-- ---------------------------------------------------------------------------
-- create_agent_record, as 20270121400100_agent_code_numbers_after_highest.sql
-- made it: a made-up code passes a retired one by, as it passes one a lead
-- carries. A typed one is refused code_taken by refuse_agent_code_taken.
-- Signature and grants unchanged.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_agent_record(full_name text, phone text, whatsapp text, email text, code text, status marketing_agent_status, approved_by uuid, new_agent_id uuid DEFAULT NULL::uuid, new_user_id uuid DEFAULT NULL::uuid, reuse_retired_code boolean DEFAULT false, batch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(agent_id uuid, created boolean, existing_agent uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    draft record;
    existing uuid;
    new_id uuid := coalesce(create_agent_record.new_agent_id, gen_random_uuid());
    prefix text;
    candidate text;
    number integer;
    highest integer;
    floor_number integer;
    holders bigint;
    every_number_held boolean := false;
    tried integer[] := '{}';
    tried_again integer[] := '{}';
    violated text;
begin
    select * into draft
    from public.agent_draft(
        create_agent_record.full_name, create_agent_record.phone, create_agent_record.whatsapp,
        create_agent_record.email, create_agent_record.code, create_agent_record.batch_id is not null
    );
    if create_agent_record.status is null
       or (create_agent_record.status = 'Approved') <> (create_agent_record.approved_by is not null) then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'status')::text;
    end if;

    -- An imported agent may have no mobile: then no phone to lock or match.
    if draft.agent_phone is not null then
        perform pg_advisory_xact_lock(hashtextextended('agent-phone:' || draft.agent_phone, 0));

        select a.id into existing
        from public.marketing_agents a
        where a.phone = draft.agent_phone and a.retired_at is null;
        if found then
            return query select null::uuid, false, existing;
            return;
        end if;
    end if;

    -- After the phone lock, the order Recreate also takes them in.
    if draft.agent_email is not null then
        perform public.lock_login_email(draft.agent_email);
    end if;
    if public.agent_email_taken(draft.agent_email) then
        raise exception 'email_taken';
    end if;

    if draft.agent_code is not null then
        if exists (select 1 from public.agent_for_code(draft.agent_code)) then
            raise exception 'code_taken' using detail = draft.agent_code;
        end if;
        if public.agent_code_issued(draft.agent_code) and not create_agent_record.reuse_retired_code then
            raise exception 'retired_code' using detail = draft.agent_code;
        end if;
    else
        prefix := public.marketing_agent_code_prefix(draft.agent_name);
    end if;

    -- A typed code is tried once, and either saves or raises. A generated
    -- code tries each number at most once in each of the two passes below,
    -- so the loop ends. The unique index catches a code committed alongside.
    loop
        if draft.agent_code is not null then
            candidate := draft.agent_code;
        elsif not every_number_held then
            -- No record holds the number: above the highest and the last
            -- number the old function took first, then any between, then the
            -- lowest.
            highest := public.highest_agent_code_number();
            select greatest(highest, case when s.is_called then s.last_value else s.last_value - 1 end) into floor_number
            from public.agent_code_numbers s;
            select g into number
            from generate_series(1, 999) g
            where g <> all (tried)
              and g not in (
                  select right(a.code, 3)::integer from public.marketing_agents a
                  where public.is_agent_code_shape(a.code)
              )
            order by g <= floor_number, g <= highest, g
            limit 1;
            if number is null then
                every_number_held := true;
                continue;
            end if;
            tried := tried || number;
            candidate := prefix || '-' || lpad(number::text, 3, '0');
            continue when public.agent_code_issued(candidate)
                or exists (select 1 from public.leads l where l.referral_code in (candidate, public.discount_code_key(candidate)))
                or public.promo_code_holds_key(candidate)
                or public.discount_code_retired(candidate);
            -- Another creation is saving this number: pass it over, never wait.
            continue when not pg_try_advisory_xact_lock(hashtextextended('agent-code-number:' || number, 0));
            -- One that saved it and finished before the lock came free.
            continue when exists (
                select 1 from public.marketing_agents a
                where case when public.is_agent_code_shape(a.code) then right(a.code, 3)::integer end = number
            );
        else
            -- Every number held: the lowest whose code with these letters is
            -- free, and how many records hold it, read together.
            select g, (
                       select count(*) from public.marketing_agents a
                       where case when public.is_agent_code_shape(a.code) then right(a.code, 3)::integer end = g
                   )
            into number, holders
            from generate_series(1, 999) g
            where g <> all (tried_again)
              and not public.agent_code_issued(prefix || '-' || lpad(g::text, 3, '0'))
              and not exists (
                  select 1 from public.leads l
                  where l.referral_code in (prefix || '-' || lpad(g::text, 3, '0'), prefix || lpad(g::text, 3, '0'))
              )
              and not public.promo_code_holds_key(prefix || '-' || lpad(g::text, 3, '0'))
              and not public.discount_code_retired(prefix || '-' || lpad(g::text, 3, '0'))
            order by g
            limit 1;
            if number is null then
                raise exception 'no_free_code' using detail = prefix;
            end if;
            tried_again := tried_again || number;
            candidate := prefix || '-' || lpad(number::text, 3, '0');
            continue when not pg_try_advisory_xact_lock(hashtextextended('agent-code-number:' || number, 0));
            -- Another creation saved it and finished before the lock came free.
            continue when (
                select count(*) from public.marketing_agents a
                where case when public.is_agent_code_shape(a.code) then right(a.code, 3)::integer end = number
            ) <> holders;
        end if;
        begin
            insert into public.marketing_agents (id, full_name, phone, whatsapp, email, code, status, approved_at, approved_by, user_id, import_batch_id)
            values (
                new_id, draft.agent_name, draft.agent_phone, draft.agent_whatsapp, draft.agent_email, candidate,
                create_agent_record.status,
                case when create_agent_record.status = 'Approved' then now() end,
                create_agent_record.approved_by,
                create_agent_record.new_user_id,
                create_agent_record.batch_id
            );
            return query select new_id, true, null::uuid;
            return;
        exception when unique_violation then
            get stacked diagnostics violated = constraint_name;
            if violated = 'marketing_agents_email_key' then
                raise exception 'email_taken';
            end if;
            if violated <> 'marketing_agents_code_key' then
                raise;
            end if;
            -- A supplied code taken by a creation that committed after the check.
            if draft.agent_code is not null then
                raise exception 'code_taken' using detail = draft.agent_code;
            end if;
        when raise_exception then
            -- refuse_agent_code_taken: a Promo code with this key committed
            -- after the check. A generated code moves on to the next number.
            if sqlerrm <> 'code_taken' or draft.agent_code is not null then
                raise;
            end if;
        end;
    end loop;
end;
$function$
;

-- ---------------------------------------------------------------------------
-- lead_code_discount now takes the lead: the discount it kept when its code's
-- agent or Promo code was deleted comes first (state `deleted`). Otherwise as
-- before, through code_discount, so a retired code is unknown. The old
-- three-argument form goes once its four callers below use this one.
-- ---------------------------------------------------------------------------

create or replace function public.lead_code_discount(lead_id uuid, lead_code text, sent_at timestamptz, imported boolean)
returns table (
    kind text,
    code text,
    agent_id uuid,
    promo_code_id uuid,
    holder_name text,
    state text,
    amount_off integer,
    sent_before_code boolean
)
language sql
stable
security definer
set search_path = ''
as $$
    with kept as (
        select k.kind, k.code, k.holder_name, k.amount_off
        from public.kept_code_discounts k
        where k.lead_id = lead_code_discount.lead_id
          and public.discount_code_key(k.code) = public.discount_code_key(public.normalize_referral_code(lead_code_discount.lead_code))
    )
    select k.kind, k.code, null::uuid, null::uuid, k.holder_name, 'deleted', k.amount_off, false
    from kept k
    union all
    select d.kind, d.code, d.agent_id, d.promo_code_id, d.holder_name, d.state,
           case when early.before then 0 else d.amount_off end,
           early.before
    from public.code_discount(lead_code_discount.lead_code) d
    left join public.promo_codes p on p.id = d.promo_code_id
    cross join lateral (
        select p.id is not null
           and not public.promo_counts_for_lead(p.created_at, lead_code_discount.sent_at, lead_code_discount.imported) as before
    ) early
    where not exists (select 1 from kept);
$$;

revoke execute on function public.lead_code_discount(uuid, text, timestamptz, boolean) from public, anon, authenticated, service_role;

-- The four callers, each as its latest migration made it, passing the lead.
-- Signatures and grants unchanged.

CREATE OR REPLACE FUNCTION public.expected_interview_amount(lead_id uuid, OUT amount integer, OUT discount_applied boolean)
 RETURNS record
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    lead_code text;
    sent timestamptz;
    imported boolean;
    off integer;
begin
    if not public.has_permission('leads.view') and auth.role() is distinct from 'service_role' then
        raise exception 'forbidden';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(expected_interview_amount.lead_id);

    select l.referral_code, l.created_at, l.import_batch_id is not null into lead_code, sent, imported
    from public.leads l where l.id = expected_interview_amount.lead_id;
    if not found then
        raise exception 'not_found';
    end if;

    select coalesce(max(d.amount_off), 0) into off from public.lead_code_discount(expected_interview_amount.lead_id, lead_code, sent, imported) d;
    discount_applied := off > 0;
    amount := public.interview_fee(false) - off;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.find_lead_discount_code(lead_id uuid, typed_code text)
 RETURNS TABLE(kind text, code text, holder_name text, state text, amount_off integer, agent_id uuid, promo_code_id uuid, sent_before_code boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    -- School split (ADR 0011): a lead in a class the caller may not see.
    select public.require_lead_access(find_lead_discount_code.lead_id)
    where public.has_permission('leads.view')
      and exists (select 1 from public.leads l where l.id = find_lead_discount_code.lead_id);
    select d.kind, d.code, d.holder_name, d.state, d.amount_off, d.agent_id, d.promo_code_id, d.sent_before_code
    from public.leads l
    cross join lateral public.lead_code_discount(l.id, find_lead_discount_code.typed_code, l.created_at, l.import_batch_id is not null) d
    where l.id = find_lead_discount_code.lead_id
      and (public.has_permission('leads.view') or auth.role() is not distinct from 'service_role');
$function$
;

CREATE OR REPLACE FUNCTION public.lead_interview_discount(lead_id uuid)
 RETURNS TABLE(kind text, code text, agent_id uuid, promo_code_id uuid, holder_name text, state text, amount_off integer, sent_before_code boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    lead_code text;
    sent timestamptz;
    imported boolean;
begin
    if not public.has_permission('leads.view') and auth.role() is distinct from 'service_role' then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(lead_interview_discount.lead_id);

    select l.referral_code, l.created_at, l.import_batch_id is not null into lead_code, sent, imported
    from public.leads l where l.id = lead_interview_discount.lead_id;
    if not found then
        raise exception 'not_found';
    end if;

    return query
    select coalesce(d.kind, 'none'),
           lead_code,
           d.agent_id,
           d.promo_code_id,
           d.holder_name,
           case when lead_code is null then null else coalesce(d.state, 'unrecognised') end,
           coalesce(d.amount_off, 0),
           coalesce(d.sent_before_code, false)
    from (select 1) one
    left join lateral public.lead_code_discount(lead_interview_discount.lead_id, lead_code, sent, imported) d on true;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.export_leads(filters jsonb, columns text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        staff_id uuid;
        filter_set jsonb := coalesce(export_leads.filters, '{}'::jsonb);
        unknown text;
        tiers text[];
        query_text text;
        admission text;
        status_filter public.lead_status;
        closure_filter text;
        class_filter public.lead_class;
        year_filter integer;
        link_year integer;
        batch_filter uuid;
        listed uuid[];
        found_ids uuid[];
        found_count integer;
        answer jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;
        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        -- The columns: known, each once, every tier held.
        if export_leads.columns is null or cardinality(export_leads.columns) = 0 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'columns')::text;
        end if;
        select c into unknown from unnest(export_leads.columns) c where public.export_column_tier(c) is null limit 1;
        if found or exists (select 1 from unnest(export_leads.columns) c where c is null) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'columns', 'column', unknown)::text;
        end if;
        if (select count(distinct c) from unnest(export_leads.columns) c) <> cardinality(export_leads.columns) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'columns')::text;
        end if;
        tiers := array(select distinct public.export_column_tier(c) from unnest(export_leads.columns) c);
        if ('contact' = any (tiers) and not public.has_permission('leads.export'))
           or ('full' = any (tiers) and not public.is_super_admin()) then
            raise exception 'not_permitted';
        end if;

        -- The filters.
        if jsonb_typeof(filter_set) is distinct from 'object' then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'filters')::text;
        end if;
        begin
            query_text := nullif(btrim(coalesce(filter_set ->> 'query', '')), '');
            status_filter := (filter_set ->> 'status')::public.lead_status;
            closure_filter := coalesce(filter_set ->> 'closure', 'open');
            class_filter := (filter_set ->> 'class_name')::public.lead_class;
            year_filter := (filter_set ->> 'enrollment_year')::integer;
            link_year := (filter_set ->> 'earlier_link_year')::integer;
            batch_filter := (filter_set ->> 'import_batch_id')::uuid;
            -- The list as filtered now: exactly these applicants, in this order,
            -- and no other filter with them.
            if filter_set ? 'lead_ids' then
                if jsonb_typeof(filter_set -> 'lead_ids') is distinct from 'array'
                   or exists (select 1 from jsonb_object_keys(filter_set) k where k <> 'lead_ids') then
                    raise exception 'invalid';
                end if;
                listed := array(select e::uuid from jsonb_array_elements_text(filter_set -> 'lead_ids') e);
                if array_position(listed, null) is not null then
                    raise exception 'invalid';
                end if;
                closure_filter := 'all';
            end if;
        exception when others then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'filters')::text;
        end;
        if closure_filter not in ('open', 'all', 'Inactive', 'Archived') then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'filters')::text;
        end if;
        admission := case when query_text ~* '^(ADMSN-)?[0-9]{5}$'
            then 'ADMSN-' || substring(query_text from '([0-9]{5})$') end;

        -- The leads, in the screen's order.
        select coalesce(array_agg(l.id order by
                   case when listed is not null then array_position(listed, l.id) end,
                   case when query_text is not null and admission is null then l.closure is not null end,
                   case when query_text is not null and admission is null then l.student_name_key end,
                   case when query_text is null then l.created_at end desc,
                   l.id desc), '{}')
        into found_ids
        from public.leads l
        where not l.current_student
          and l.class_name = any ((select public.staff_classes())::public.lead_class[])
          and (admission is null or l.admission_number = admission)
          and (query_text is null or admission is not null
               or strpos(l.student_name_key, public.normalize_student_name(query_text)) > 0)
          and (query_text is not null or status_filter is null or l.status = status_filter)
          and (query_text is not null
               or closure_filter = 'all'
               or (closure_filter = 'open' and l.closure is null)
               or l.closure::text = closure_filter)
          and (query_text is not null or link_year is null
               or l.id in (select e.id from public.leads_with_earlier_group_link(link_year) e))
          and (class_filter is null or l.class_name = class_filter)
          and (year_filter is null or l.enrollment_year = year_filter)
          and (batch_filter is null or l.import_batch_id = batch_filter)
          and (listed is null or l.id = any (listed));

        found_count := cardinality(found_ids);
        if found_count > 5000 then
            raise exception 'too_many' using detail = jsonb_build_object('row_count', found_count)::text;
        end if;

        with picked as (
            select l.*, ordinal
            from unnest(found_ids) with ordinality as f (id, ordinal)
            join public.leads l on l.id = f.id
        ),
        values_by_lead as (
            select p.ordinal,
                jsonb_build_object(
                    'admission_number', p.admission_number,
                    'student_name', p.student_name,
                    'class_name', p.class_name::text,
                    'enrollment_year', p.enrollment_year,
                    'day_or_boarding', p.day_or_boarding::text,
                    'gender', p.gender::text,
                    'status', p.status::text,
                    'status_since', coalesce((
                        select max(a.created_at) from public.audit_log a
                        where a.table_name = 'leads' and a.row_id = p.id and a.new_values ? 'status'
                    ), p.created_at),
                    'visit_date', p.visit_date,
                    'discount_code', p.referral_code,
                    'discount_holder', (select d.holder_name from public.lead_code_discount(p.id, p.referral_code, p.created_at, p.import_batch_id is not null) d),
                    'pre_form_one', coalesce((select f.pre_form_one from public.lead_fee_profiles f where f.lead_id = p.id), false),
                    'imported', p.import_batch_id is not null
                )
                || case when 'contact' = any (tiers) then (
                    select jsonb_build_object(
                        'guardian_name', g.full_name,
                        -- Each child's own relationship (#312).
                        'relationship', case
                            when p.custodian_relationship = 'Other' then p.custodian_relationship_description
                            else p.custodian_relationship::text
                        end,
                        'guardian_phone', g.phone,
                        'guardian_whatsapp', g.whatsapp
                    )
                    from public.guardian_contacts g where g.id = p.guardian_contact_id
                ) else '{}'::jsonb end
                || case when 'full' = any (tiers) then (
                    select jsonb_build_object(
                        'interview_fee_status', i.fee_status::text,
                        'interview_fee_amount', case
                            when i.id is null then null
                            when i.fee_status = 'Paid' then i.locked_amount
                            else public.interview_fee(false) - coalesce((select d.amount_off from public.lead_code_discount(p.id, p.referral_code, p.created_at, p.import_batch_id is not null) d), 0)
                        end,
                        'interview_result', i.result::text,
                        'interview_score', i.score,
                        'school_fee', fee.school_fee,
                        'school_fee_paid', (select c.total_paid from public.lead_fee_crossings(p.id) c),
                        'school_fee_discount', case when fee.discount is not null then fee.discount || ' ' || fee.discount_percent || '%' end,
                        'follow_up_notes', (
                            select string_agg(n.comment, ' | ' order by n.entered_at desc)
                            from (
                                select r.comment, r.entered_at from public.follow_up_records r
                                where r.lead_id = p.id and r.comment is not null
                                order by r.entered_at desc limit 5
                            ) n
                        ),
                        'declined_reason', p.declined_reason::text,
                        'declined_explanation', p.declined_explanation,
                        'closure', p.closure::text,
                        'history_count', (select count(*) from public.audit_log a where a.lead_id = p.id)
                    )
                    from (select 1) one
                    left join lateral (
                        select * from public.interviews iv where iv.lead = p.id
                        order by iv.registered_at desc, iv.serial_number desc limit 1
                    ) i on true
                    cross join lateral public.lead_fee_amounts(p.id) fee
                ) else '{}'::jsonb end as all_values
            from picked p
        )
        select coalesce(jsonb_agg((
                   select jsonb_object_agg(c, v.all_values -> c) from unnest(export_leads.columns) c
               ) order by v.ordinal), '[]'::jsonb)
        into answer
        from values_by_lead v;

        insert into public.export_log (exported_by, kind, columns, row_count, filters)
        values (staff_id, 'students', export_leads.columns, found_count,
                case when listed is null then filter_set else jsonb_build_object('lead_count', cardinality(listed)) end);

        return jsonb_build_object('rows', answer, 'row_count', found_count);
    end;
    $function$
;

drop function public.lead_code_discount(text, timestamptz, boolean);
