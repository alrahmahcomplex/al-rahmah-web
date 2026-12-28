-- Audit for managers (owner request 2026-12-22, prototype
-- XkxZ3XzbnXgR7FZoPeYtW5 v2, approved 2026-12-28).
--
-- Anyone whose role manages another role opens the Audit page. They read
-- their own actions, and those of the staff in the roles their role manages
-- or managed, for the time it managed them. audit.view stays the Super
-- Admin's alone (refuse_audit_view_grant), and so do the audit_log table and
-- a student's History page: managers read only through audit_entries and the
-- two readers beside it.
--
-- The rules, each checked here and not in the app:
--   1. The reader's current role decides. A new holder of a role reads what
--      the role's staff did before them; someone who left it reads none of it.
--   2. Direct management only: the staff of a managed role's own managed
--      roles are not the reader's.
--   3. A row counts while the actor's role was managed: from the day the pair
--      was switched on, or the person joined the role, to the day either ended.
--   4. The system's, the Admission form's and the workbook import's rows are
--      the Super Admin's.
--   5. A row about a student needs leads.view and the student's school
--      (staff_classes(), ADR 0011), and payments.view in the payment scope.
--   6. A row about a staff member or a role shows only when the reader is, or
--      then managed, that person or role.
--   7. A table or action audit_rule_of does not name shows nothing, a
--      student's included, so one a later migration audits stays hidden until
--      it is given a rule.
--
-- Rollback: drop audit_entries, audit_staff, audit_related and the internal
-- helpers below, and create audit_entries again from
-- 20270308100300_record_delete_registry.sql with its grants.

-- ---------------------------------------------------------------------------
-- 1. The helpers. Granted to no API role.
-- ---------------------------------------------------------------------------

-- The roles the caller's role manages or managed, with when. Rebuilt from the
-- audit rows of role_managed_roles, which hold every switch on and off.
create function public.audit_managed_roles()
returns table (role_id uuid, from_at timestamptz, to_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
    with pairs as (
        select m.id, m.managed_role_id, m.active, m.created_at
        from public.staff_members s
        join public.roles r on r.id = s.role_id
        join public.role_managed_roles m on m.role_id = r.id
        where s.id = public.current_staff_id() and s.active and not r.retired
    ),
    changes as (
        select p.id, a.id as change_id, a.action, a.created_at as at,
               (a.new_values ->> 'active')::boolean as active,
               (a.old_values ->> 'active')::boolean as was
        from pairs p
        join public.audit_log a on a.table_name = 'role_managed_roles' and a.row_id = p.id and a.new_values ? 'active'
    ),
    states as (
        select c.id, c.change_id, c.at, c.active from changes c
        union all
        -- A pair whose first row the log does not hold: until its first
        -- change it was what that change replaced.
        select p.id, 0, p.created_at,
               coalesce((select c.was from changes c where c.id = p.id order by c.change_id limit 1), p.active)
        from pairs p
        where not exists (select 1 from changes c where c.id = p.id and c.action = 'insert')
    ),
    periods as (
        select st.id, st.active, st.at, lead(st.at, 1, 'infinity') over (partition by st.id order by st.change_id) as until
        from states st
    )
    select p.managed_role_id, e.at, e.until
    from periods e
    join pairs p on p.id = e.id
    where e.active;
$$;

revoke execute on function public.audit_managed_roles() from public, anon, authenticated, service_role;

-- The staff who were in one of those roles while it was managed, with when.
-- Rebuilt the same way from the audit rows of staff_members.
create function public.audit_managed_people()
returns table (staff_id uuid, from_at timestamptz, to_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
    with managed as materialized (select * from public.audit_managed_roles()),
    changes as (
        select a.row_id as id, a.id as change_id, a.action, a.created_at as at,
               (a.new_values ->> 'role_id')::uuid as role_id,
               (a.old_values ->> 'role_id')::uuid as was
        from public.audit_log a
        where a.table_name = 'staff_members' and a.new_values ? 'role_id'
          and exists (select 1 from managed)
    ),
    states as (
        select c.id, c.change_id, c.at, c.role_id from changes c
        union all
        select s.id, 0, s.created_at,
               coalesce((select c.was from changes c where c.id = s.id order by c.change_id limit 1), s.role_id)
        from public.staff_members s
        where exists (select 1 from managed)
          and not exists (select 1 from changes c where c.id = s.id and c.action = 'insert')
    ),
    periods as (
        select st.id, st.role_id, st.at, lead(st.at, 1, 'infinity') over (partition by st.id order by st.change_id) as until
        from states st
    )
    select e.id, greatest(e.at, m.from_at), least(e.until, m.to_at)
    from periods e
    join managed m on m.role_id = e.role_id
    where greatest(e.at, m.from_at) < least(e.until, m.to_at);
$$;

revoke execute on function public.audit_managed_people() from public, anon, authenticated, service_role;

-- What a manager needs to see a row with no student of its own, by its table,
-- or by its action when it changed no table. `lead`: every row names its
-- student, so one that doesn't is hidden. Null for a table or action not
-- listed, which hides its rows, a student's too;
-- tests/integration/audit-for-managers.test.ts fails until a newly audited
-- one is listed. A deleted record's line has its own rule, audit_deleted_shown.
create function public.audit_rule_of(subject text)
returns text
language sql
immutable
set search_path = ''
as $$
    select case
        when subject in (
            'leads', 'interviews', 'follow_ups', 'follow_up_records', 're_applications', 'reopening_requests',
            'discount_requests', 'lead_fee_profiles', 'lead_sibling_results', 'seat_calls', 'sibling_group_members',
            'whatsapp_group_invitations', 'lost_seats', 'payment_adjustments', 'school_fee_payments',
            'school_fee_refunds', 'seat_placements', 'sibling_fee_edits',
            -- Actions on a student.
            'admission_sms_sent', 'applicant_assigned', 'result_released', 'result_sms_failed', 'seat_priority_changed'
        ) then 'lead'
        when subject = 'guardian_contacts' then 'contact'
        when subject = 'sibling_groups' then 'group'
        -- Read by everyone with leads.view on their own pages.
        when subject in (
            'import_batches', 'export_log', 'marketing_agents', 'agent_email_claims', 'agent_events',
            'agent_invite_batches', 'agent_sign_in_removals', 'agent_status_changes', 'promo_codes',
            'discount_amount_changes', 'interview_discount_setting', 'whatsapp_group_links'
        ) then 'applicants'
        -- A stream request for a whole class names no student.
        when subject in (
            'fee_schedules', 'fee_band_amounts', 'class_seats', 'seat_settings', 'streams', 'stream_requests'
        ) then 'payments'
        when subject in ('staff_members', 'access_requests', 'invite_sent', 'password_reset_sent') then 'person'
        when subject in ('roles', 'role_managed_roles') then 'role'
        -- Settings of the whole system, on no page a manager opens.
        when subject in ('agent_access_settings', 'sibling_rule_settings', 'sms_settings') then 'hidden'
    end;
$$;

revoke execute on function public.audit_rule_of(text) from public, anon, authenticated, service_role;

-- Whether a manager may see the line a deleted record left (ADR 0012).
create function public.audit_deleted_shown(details jsonb, classes public.lead_class[], sees_leads boolean, sees_payments boolean)
returns boolean
language sql
immutable
set search_path = ''
as $$
    select coalesce(case details ->> 'kind'
        when 'student' then sees_leads and details ->> 'class' = any (classes::text[])
        when 'fee_schedule' then sees_payments
        when 'marketing_agent' then sees_leads
        when 'promo_code' then sees_leads
        when 'group_link' then sees_leads
    end, false);
$$;

revoke execute on function public.audit_deleted_shown(jsonb, public.lead_class[], boolean, boolean) from public, anon, authenticated, service_role;

-- An entry's values as a manager may read them. A row about one thing can
-- list or count other students: who an agent's or a discount's change or
-- deletion touched, the brothers' and sisters' fees a Sibling fee edit moved,
-- what an export searched for and how many it took, how many an import added.
-- Someone who sees one school reads the row without them, as those tables'
-- own policies keep them back (ADR 0011). An agents import counts agents, so
-- its numbers stay.
create function public.audit_values_shown(details jsonb, sees_both boolean, sees_payments boolean)
returns jsonb
language sql
immutable
set search_path = ''
as $$
    select (details
        - case when sees_both then '{}'::text[]
               else array['lead_ids', 'student_count', 'students', 'fee_change_count', 'changes', 'sibling_lead_ids', 'rows_deleted'] end
        - case when sees_both or details ->> 'kind' = 'agents' then '{}'::text[]
               else array['row_count', 'created_count', 'updated_count', 'skipped_count'] end
        - case when sees_payments then '{}'::text[] else array['school_fees'] end)
        #- case when sees_both then '{}'::text[] else '{filters,query}'::text[] end
        #- case when sees_both then '{}'::text[] else '{filters,lead_count}'::text[] end;
$$;

revoke execute on function public.audit_values_shown(jsonb, boolean, boolean) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. audit_entries, as 20270308100300_record_delete_registry.sql made it,
--    open to managers under the rules above. Three arguments are new:
--    before_at with before_id reads the rows older than an entry already
--    read, and entry_id reads one entry. page_limit goes to 1000.
-- ---------------------------------------------------------------------------

drop function public.audit_entries(date, date, text, text, text, integer, integer);

-- The Audit page: the audit rows the caller may read, newest first, with the
-- actor's name and the student's Admission Number. Filters, each optional:
-- days in East Africa Time from and to (inclusive), the actor (a staff id, or
-- `system`, `public_form`, `workbook_import`), the area (`lead`, `payment`,
-- `staff_admin`) and the record (an Admission Number, a record id matched
-- against the row and the lead, or the code of a deleted agent or Promo
-- code). A record that is a lead also matches every parent or guardian
-- contact it is or was linked to, as lead_history does. A deleted record
-- matches its record_deleted line. `total` repeats the number of matching
-- rows on every row. Refusal codes: `forbidden` for someone who manages no
-- one, and `invalid` for a bad page or filter.

create function public.audit_entries(
    from_day date default null,
    to_day date default null,
    actor text default null,
    area text default null,
    record text default null,
    page_limit integer default 50,
    page_offset integer default 0,
    before_at timestamptz default null,
    before_id bigint default null,
    entry_id bigint default null
)
returns table (
    id bigint,
    created_at timestamptz,
    scope text,
    table_name text,
    row_id uuid,
    lead_id uuid,
    admission_number text,
    action text,
    old_values jsonb,
    new_values jsonb,
    actor_kind text,
    actor_staff_id uuid,
    actor_name text,
    total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
    actor_kind_filter text;
    actor_staff_filter uuid;
    record_text text := nullif(btrim(coalesce(audit_entries.record, '')), '');
    record_id uuid;
    record_lead uuid;
    deleted_id uuid;
    typed_code text;
    related_contacts uuid[] := '{}';
    me uuid := public.current_staff_id();
    -- The Super Admin reads every row; anyone else only what the rules below allow.
    reads_all boolean := public.has_permission('audit.view');
    sees_leads boolean := public.has_permission('leads.view');
    sees_payments boolean := public.has_permission('payments.view');
    classes public.lead_class[] := public.staff_classes();
    sees_both boolean := public.staff_sees_all();
begin
    if not reads_all and not public.manages_any_staff() then
        raise exception 'forbidden';
    end if;

    if page_limit is null or page_limit not between 1 and 1000 or page_offset is null or page_offset < 0
       or (before_at is null) <> (before_id is null)
       or (audit_entries.area is not null and audit_entries.area not in ('lead', 'payment', 'staff_admin')) then
        raise exception 'invalid';
    end if;

    if audit_entries.actor in ('system', 'public_form', 'workbook_import') then
        actor_kind_filter := audit_entries.actor;
    elsif audit_entries.actor is not null then
        begin
            actor_staff_filter := audit_entries.actor::uuid;
        exception when invalid_text_representation then
            raise exception 'invalid';
        end;
        actor_kind_filter := 'staff';
    end if;

    if record_text is not null then
        if upper(record_text) ~ '^ADMSN-[0-9]{5}$' then
            -- A student the caller can't see finds nothing, their parent or
            -- guardian's rows included: those would tie the number to a
            -- family the caller knows from the other school.
            select l.id into record_lead
            from public.leads l
            where l.admission_number = upper(record_text) and (reads_all or (sees_leads and l.class_name = any (classes)));
            -- A deleted student's number matches its record_deleted line.
            if record_lead is null then
                select a.row_id into deleted_id
                from public.audit_log a
                where a.action = 'record_deleted'
                  and a.new_values ->> 'number' = upper(record_text)
                  and a.new_values ->> 'kind' = 'student'
                order by a.id desc
                limit 1;
            end if;
            -- A Promo code may take any shape, an Admission Number's too: a
            -- number no student held may be a deleted Promo code.
            if record_lead is null and deleted_id is null then
                select a.row_id into deleted_id
                from public.audit_log a
                where a.action = 'record_deleted'
                  and a.new_values ->> 'kind' in ('marketing_agent', 'promo_code')
                  and public.discount_code_key(a.new_values ->> 'number')
                      = public.discount_code_key(public.normalize_referral_code(record_text))
                order by a.id desc
                limit 1;
            end if;
            -- An Admission Number nobody holds matches nothing.
            record_id := coalesce(record_lead, deleted_id, '00000000-0000-0000-0000-000000000000'::uuid);
        else
            begin
                record_id := record_text::uuid;
            exception when invalid_text_representation then
                -- The code of a deleted agent or Promo code, by its key, so
                -- SAL-014 and SAL014 both find it.
                typed_code := public.normalize_referral_code(record_text);
                select a.row_id into deleted_id
                from public.audit_log a
                where a.action = 'record_deleted'
                  and a.new_values ->> 'kind' in ('marketing_agent', 'promo_code')
                  and public.discount_code_key(a.new_values ->> 'number') = public.discount_code_key(typed_code)
                order by a.id desc
                limit 1;
                -- A manager gets the same empty answer for a code nobody
                -- held as for a deletion they may not see.
                if deleted_id is null and reads_all then
                    raise exception 'invalid';
                end if;
                record_id := coalesce(deleted_id, '00000000-0000-0000-0000-000000000000'::uuid);
                deleted_id := record_id;
            end;
            if record_id is distinct from deleted_id then
                select l.id into record_lead
                from public.leads l
                where l.id = record_id and (reads_all or (sees_leads and l.class_name = any (classes)));
            end if;
        end if;
    end if;

    if record_lead is not null then
        select coalesce(array_agg(distinct c.contact_id), '{}') into related_contacts
        from (
            select l.guardian_contact_id as contact_id from public.leads l where l.id = record_lead
            union
            select (a.new_values ->> 'guardian_contact_id')::uuid
            from public.audit_log a
            where a.table_name = 'leads' and a.row_id = record_lead and a.new_values ? 'guardian_contact_id'
            union
            select (a.old_values ->> 'guardian_contact_id')::uuid
            from public.audit_log a
            where a.table_name = 'leads' and a.row_id = record_lead and a.old_values ? 'guardian_contact_id'
        ) c
        where c.contact_id is not null;
    end if;

    return query
    with managed_people as materialized (select * from public.audit_managed_people()),
         managed_roles as materialized (select * from public.audit_managed_roles())
    select a.id, a.created_at, a.scope, a.table_name, a.row_id, a.lead_id,
           coalesce(
               l.admission_number,
               case when a.action = 'record_deleted' and a.new_values ->> 'kind' = 'student' then a.new_values ->> 'number' end
           ),
           a.action,
           case when reads_all then a.old_values else public.audit_values_shown(a.old_values, sees_both, sees_payments) end,
           case when reads_all then a.new_values else public.audit_values_shown(a.new_values, sees_both, sees_payments) end,
           a.actor_kind, a.actor_staff_id, s.full_name,
           count(*) over ()
    from public.audit_log a
    left join public.leads l on l.id = a.lead_id
    left join public.staff_members s on s.id = a.actor_staff_id
    where (from_day is null or a.created_at >= (from_day::timestamp at time zone 'Africa/Dar_es_Salaam'))
      and (to_day is null or a.created_at < ((to_day + 1)::timestamp at time zone 'Africa/Dar_es_Salaam'))
      and (actor_kind_filter is null or a.actor_kind = actor_kind_filter)
      and (actor_staff_filter is null or a.actor_staff_id = actor_staff_filter)
      and (audit_entries.area is null or a.scope = audit_entries.area)
      and (record_id is null or a.row_id = record_id or a.lead_id = record_id
           or (a.table_name = 'guardian_contacts' and a.row_id = any (related_contacts)))
      and (entry_id is null or a.id = entry_id)
      and (before_at is null or (a.created_at, a.id) < (before_at, before_id))
      and (reads_all or (
          -- Who did it: the reader, or someone in a role the reader's role
          -- managed at that moment. Never the system, a form or an import.
          a.actor_kind = 'staff'
          and (a.actor_staff_id = me or exists (
              select 1 from managed_people p
              where p.staff_id = a.actor_staff_id and a.created_at >= p.from_at and a.created_at < p.to_at
          ))
          -- What it is about: something the reader's role may see.
          and case
              when a.action = 'record_deleted' then
                  public.audit_deleted_shown(a.new_values, classes, sees_leads, sees_payments)
              -- No rule names it: hidden, whoever it is about.
              when coalesce(public.audit_rule_of(coalesce(a.table_name, a.action)), 'hidden') = 'hidden' then false
              when a.lead_id is not null then
                  sees_leads and (a.scope <> 'payment' or sees_payments) and l.class_name = any (classes)
              else case public.audit_rule_of(coalesce(a.table_name, a.action))
                  when 'contact' then sees_leads and exists (
                      select 1 from public.leads c
                      where c.guardian_contact_id = a.row_id and c.class_name = any (classes))
                  when 'group' then sees_leads and exists (
                      select 1 from public.sibling_group_members m
                      join public.leads c on c.id = m.lead_id
                      where m.group_id = a.row_id and c.class_name = any (classes))
                  when 'applicants' then sees_leads
                  when 'payments' then sees_payments
                  -- A staff member the reader is, or managed then. The end of
                  -- a period counts, so the move that ended it shows.
                  when 'person' then exists (
                      select 1
                      from (select case
                          when a.table_name = 'staff_members' then a.row_id
                          when a.table_name = 'access_requests' then
                              (select r.staff_id from public.access_requests r where r.id = a.row_id)
                          else (a.new_values ->> 'staff_member_id')::uuid
                      end as staff_id) about
                      where about.staff_id = me or exists (
                          select 1 from managed_people p
                          where p.staff_id = about.staff_id and a.created_at >= p.from_at and a.created_at <= p.to_at))
                  when 'role' then exists (
                      select 1
                      from (
                          select a.row_id as role_id where a.table_name = 'roles'
                          union all
                          select each.role_id
                          from public.role_managed_roles m
                          cross join lateral (values (m.role_id), (m.managed_role_id)) each (role_id)
                          where a.table_name = 'role_managed_roles' and m.id = a.row_id
                      ) about
                      where about.role_id = (select s2.role_id from public.staff_members s2 where s2.id = me)
                         or exists (
                          select 1 from managed_roles r
                          where r.role_id = about.role_id and a.created_at >= r.from_at and a.created_at <= r.to_at))
                  else false
              end
          end
      ))
    order by a.created_at desc, a.id desc
    limit page_limit offset page_offset;
end;
$$;

revoke execute on function public.audit_entries(date, date, text, text, text, integer, integer, timestamptz, bigint, bigint) from public, anon;
grant execute on function public.audit_entries(date, date, text, text, text, integer, integer, timestamptz, bigint, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The names beside the entries.
-- ---------------------------------------------------------------------------

-- The staff an entry can name: everyone for the Super Admin; for a manager,
-- themselves and whoever their role manages or managed. role_id is empty for
-- someone they no longer manage.
create function public.audit_staff()
returns table (id uuid, full_name text, role_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
    if public.has_permission('audit.view') then
        return query select s.id, s.full_name, s.role_id from public.staff_members s order by s.full_name, s.id;
        return;
    end if;
    if not public.manages_any_staff() then
        raise exception 'forbidden';
    end if;
    return query
    select s.id, s.full_name,
           case when s.id = public.current_staff_id() or public.manages_role(s.role_id) then s.role_id end
    from public.staff_members s
    where s.id = public.current_staff_id() or s.id in (select p.staff_id from public.audit_managed_people() p)
    order by s.full_name, s.id;
end;
$$;

revoke execute on function public.audit_staff() from public, anon;
grant execute on function public.audit_staff() to authenticated;

-- What entries need from other audit rows to be put in words: each contact's
-- unconfirmed Family match over time (`matches`), when an agent invite batch
-- started (`batches`), and the names of records deleted since (`deleted`).
-- Only for contacts and students the caller may see.
create function public.audit_related(contact_ids uuid[], batch_ids uuid[], record_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    reads_all boolean := public.has_permission('audit.view');
    sees_leads boolean := public.has_permission('leads.view');
    sees_payments boolean := public.has_permission('payments.view');
    classes public.lead_class[] := public.staff_classes();
begin
    if not reads_all and not public.manages_any_staff() then
        raise exception 'forbidden';
    end if;
    return jsonb_build_object(
        'matches', (
            select coalesce(jsonb_agg(jsonb_build_object(
                       'id', a.id, 'contact', a.row_id, 'match', a.new_values -> 'pending_family_match_id'
                   ) order by a.id), '[]'::jsonb)
            from public.audit_log a
            where a.table_name = 'guardian_contacts'
              and a.row_id = any (audit_related.contact_ids)
              and a.new_values ? 'pending_family_match_id'
              and (reads_all or (sees_leads and exists (
                  select 1 from public.leads l
                  where l.guardian_contact_id = a.row_id and l.class_name = any (classes))))
        ),
        'batches', (
            select coalesce(jsonb_agg(jsonb_build_object('id', a.row_id, 'started_at', a.new_values -> 'started_at')), '[]'::jsonb)
            from public.audit_log a
            where a.table_name = 'agent_invite_batches'
              and a.action = 'insert'
              and a.row_id = any (audit_related.batch_ids)
              and (reads_all or sees_leads)
        ),
        'deleted', (
            select coalesce(jsonb_agg(jsonb_build_object(
                       'id', a.row_id, 'kind', a.new_values -> 'kind', 'name', a.new_values -> 'name', 'number', a.new_values -> 'number'
                   )), '[]'::jsonb)
            from public.audit_log a
            where a.action = 'record_deleted'
              and a.row_id = any (audit_related.record_ids)
              and (reads_all or public.audit_deleted_shown(a.new_values, classes, sees_leads, sees_payments))
        )
    );
end;
$$;

revoke execute on function public.audit_related(uuid[], uuid[], uuid[]) from public, anon;
grant execute on function public.audit_related(uuid[], uuid[], uuid[]) to authenticated;
