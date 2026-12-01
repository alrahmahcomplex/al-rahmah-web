-- Applicants: who an applicant is assigned to, and the list as filtered now
-- (owner decisions of 2026-12-01, prototype D7FoCbSoow7QWMMDAf1MVf v5).
--
--   1. leads.assign, "Assign applicants". No role gets it here; it is granted
--      on the Roles screen. It needs leads.view, as the other pairs do.
--   2. applicant_assignees: at most one staff member per applicant. There is
--      no default: an applicant has none until someone assigns one. A class
--      change never moves it. Read by whoever may view the applicant; written
--      only by assign_applicant.
--   3. assignable_staff(): the people the signed-in person may assign, the
--      staff on the roles their own role manages (as Staff and roles sets it,
--      manages_role), active, joined (staff_member_invited: an invite not yet
--      accepted can't act), holding leads.view. Never the Super Admin, whose
--      account stays hidden from other staff, themselves included.
--   4. assign_applicant(lead_id, staff_id): assigns, changes or (with a null
--      staff_id) removes the assignee of an open applicant, and records an
--      applicant_assigned action with both names, as the history shows them.
--   5. assignee_names(enrollment_year): each assigned applicant of a year with
--      the assignee's name, for the Applicants list. staff_members is for
--      administrators only, so the names come through this function.
--   6. export_leads takes lead_ids: "The list as filtered now" exports exactly
--      the applicants the list shows, in its order. The export log keeps their
--      number, not the ids.

select public.set_audit_actor('system');

-- ---------------------------------------------------------------------------
-- 1. The permission and the action.
-- ---------------------------------------------------------------------------

insert into public.permissions (position, name, label)
select coalesce(max(position), 0) + 1, 'leads.assign', 'Assign applicants'
from public.permissions;

insert into public.audit_action_kinds (kind, permission, scope) values
    ('applicant_assigned', 'leads.assign', 'lead');

-- imply_role_permissions, as 20270212100100 made it: leads.assign needs leads.view.
create or replace function public.imply_role_permissions()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    pair record;
begin
    for pair in
        select * from (values
            ('reports.view', 'leads.view'),
            ('discount_codes.manage', 'leads.view'),
            ('leads.export', 'leads.view'),
            ('leads.import', 'leads.create'),
            ('visits.record', 'payments.view'),
            ('current_students.manage', 'leads.view'),
            ('leads.assign', 'leads.view')
        ) as needs (dependent, needed)
    loop
        if pair.dependent = any (new.permissions) and not (pair.needed = any (new.permissions)) then
            if tg_op = 'UPDATE' and pair.needed = any (old.permissions) then
                -- What it needs is being taken away: the dependent goes with it.
                new.permissions := array_remove(new.permissions, pair.dependent);
            else
                new.permissions := array_append(new.permissions, pair.needed);
            end if;
        end if;
    end loop;
    return new;
end;
$$;

-- The pair holds whatever writes the role. No role holds the new name yet.
alter table public.roles
    add constraint roles_leads_assign_needs_leads_view
        check (not ('leads.assign' = any (permissions)) or 'leads.view' = any (permissions));

-- ---------------------------------------------------------------------------
-- 2. The assignee.
-- ---------------------------------------------------------------------------

create table public.applicant_assignees (
    lead_id uuid primary key references public.leads (id),
    staff_id uuid not null references public.staff_members (id),
    assigned_at timestamptz not null default now(),
    assigned_by uuid not null references public.staff_members (id)
);

create index applicant_assignees_staff_id_idx on public.applicant_assignees (staff_id);
create index applicant_assignees_assigned_by_idx on public.applicant_assignees (assigned_by);

alter table public.applicant_assignees enable row level security;

-- As the applicant itself: the lead's own row security decides, so a rule that
-- hides an applicant hides its assignee too.
create policy "Staff who view an applicant read its assignee"
    on public.applicant_assignees for select
    to authenticated
    using (
        (select public.has_permission('leads.view'))
        and exists (select 1 from public.leads l where l.id = applicant_assignees.lead_id)
    );

revoke insert, update, delete, truncate on public.applicant_assignees from anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Who may be assigned.
-- ---------------------------------------------------------------------------

create function public.assignable_staff()
returns table (id uuid, full_name text)
language sql
stable
security definer
set search_path = ''
as $$
    select s.id, s.full_name
    from public.staff_members s
    join public.roles r on r.id = s.role_id
    where auth.role() = 'authenticated'
      and public.has_permission('leads.assign')
      and s.active
      and not public.staff_member_invited(s.id)
      and not r.retired
      and r.id <> public.super_admin_role_id()
      and 'leads.view' = any (r.permissions)
      and not public.hidden_staff_member(s.id)
      and public.manages_role(s.role_id)
    order by s.full_name, s.id;
$$;

revoke execute on function public.assignable_staff() from public, anon;
grant execute on function public.assignable_staff() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Assigning.
--
-- Refuses with a stable code: `not_permitted`, `not_found` (no such
-- applicant, or a current student), `lead_closed` (Declined, Inactive or
-- Archived), or `not_assignable` (someone assignable_staff doesn't list).
-- Assigning the person already assigned changes nothing and answers
-- `changed: false`.
-- ---------------------------------------------------------------------------

create function public.assign_applicant(lead_id uuid, staff_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    actor uuid := public.current_staff_id();
    target public.leads;
    previous uuid;
    previous_name text;
    next_name text;
begin
    if auth.role() is distinct from 'authenticated' or actor is null
       or not public.has_permission('leads.view') or not public.has_permission('leads.assign') then
        raise exception 'not_permitted';
    end if;

    select * into target from public.leads l where l.id = assign_applicant.lead_id for update;
    if not found or target.current_student then
        raise exception 'not_found';
    end if;
    perform public.assert_lead_open(target.id);

    if assign_applicant.staff_id is not null
       and not exists (select 1 from public.assignable_staff() a where a.id = assign_applicant.staff_id) then
        raise exception 'not_assignable';
    end if;

    select a.staff_id into previous from public.applicant_assignees a where a.lead_id = target.id;
    if previous is not distinct from assign_applicant.staff_id then
        return jsonb_build_object('lead_id', target.id, 'staff_id', previous, 'changed', false);
    end if;

    if assign_applicant.staff_id is null then
        delete from public.applicant_assignees a where a.lead_id = target.id;
    else
        insert into public.applicant_assignees (lead_id, staff_id, assigned_by)
        values (target.id, assign_applicant.staff_id, actor)
        on conflict on constraint applicant_assignees_pkey do update
            set staff_id = excluded.staff_id, assigned_at = now(), assigned_by = excluded.assigned_by;
    end if;

    select s.full_name into previous_name from public.staff_members s where s.id = previous;
    select s.full_name into next_name from public.staff_members s where s.id = assign_applicant.staff_id;
    perform public.record_action('applicant_assigned', target.id, jsonb_build_object('assignee', next_name, 'previous', previous_name));

    return jsonb_build_object('lead_id', target.id, 'staff_id', assign_applicant.staff_id, 'changed', true);
end;
$$;

revoke execute on function public.assign_applicant(uuid, uuid) from public, anon;
grant execute on function public.assign_applicant(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The assignees' names. The assignee rows are read with the caller's own
--    row security (security invoker); only the names come from staff_members.
-- ---------------------------------------------------------------------------

create function public.assignee_name(staff_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
    -- Only the name of someone assigned to an applicant, and only for staff
    -- who may view applicants: never a way to read any staff member's name.
    select s.full_name
    from public.staff_members s
    where s.id = assignee_name.staff_id
      and public.has_permission('leads.view')
      and not public.hidden_staff_member(s.id)
      and exists (select 1 from public.applicant_assignees a where a.staff_id = s.id);
$$;

revoke execute on function public.assignee_name(uuid) from public, anon;
grant execute on function public.assignee_name(uuid) to authenticated;

create function public.assignee_names(enrollment_year integer)
returns table (lead_id uuid, staff_id uuid, full_name text)
language sql
stable
security invoker
set search_path = ''
as $$
    select a.lead_id, a.staff_id, public.assignee_name(a.staff_id)
    from public.applicant_assignees a
    join public.leads l on l.id = a.lead_id
    where l.enrollment_year = assignee_names.enrollment_year;
$$;

revoke execute on function public.assignee_names(integer) from public, anon;
grant execute on function public.assignee_names(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. export_leads, as 20270212100100 made it, taking lead_ids.
-- ---------------------------------------------------------------------------

create or replace function public.export_leads(filters jsonb, columns text[])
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
                    'discount_holder', (select d.holder_name from public.code_discount(p.referral_code) d),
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
                            else public.interview_fee(false) - coalesce((select d.amount_off from public.lead_code_discount(p.referral_code, p.created_at, p.import_batch_id is not null) d), 0)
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
    $function$;
