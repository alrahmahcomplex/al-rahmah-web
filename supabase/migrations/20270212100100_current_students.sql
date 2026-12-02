-- Current students: the record, the Occupied seat and who may change them
-- (#581, slice B1a; the design is the ticket's B0 note, its review and the
-- lead's decisions). Decision record: ADR 0009.
--
-- Nothing staff see changes until an import creates a current student
-- (slice B1b adds the import functions, B2 its screens), except two things:
-- Roles shows the new permission, and a role with payments.view but no
-- leads.view no longer reads students' names from the Seats reads.
--
-- 1. leads: `current_student` and where the student came from
--    (`moved_up_from_class`, `moved_up_from_label`, `imported_name_key`,
--    `current_student_withdrawn`), set on insert only. Such a lead may have
--    no custodian and no Visit date; its stored status is Interviewed.
--    guard_current_student keeps the columns fixed and lets only the
--    functions below remove, move or withdraw one.
-- 2. Permission `current_students.manage` ("Import current students"),
--    paired with leads.view.
-- 3. A lead with no custodian in the Family locks (lead_family_reach,
--    lock_lead_family, lock_lead_families, and the three that lock a list
--    of leads: enrol_from_academic_year_start, recompute_year_fees,
--    lock_registration) and the Sibling rule (sibling_rule_result,
--    recompute_sibling_group, link_sibling_locked). A custodian with no
--    relationship: contact_first_child_relationship, lead_family and
--    record_re_application read past it.
-- 4. decline_lead, mark_lead, schedule_follow_up, record_follow_up,
--    set_lead_referral_code, register_for_interview, send_group_invitation
--    and a class or year change in update_lead_details refuse a current
--    student. remove_current_student and move_current_student, under the new
--    permission, are the only ways to remove or move one. A reopening always
--    brings one back to enrol with no interview.
-- 5. The Occupied seat: a current student holds a seat with no payment and
--    ranks first (class_seat_holders, seat_holders); the sync and its three
--    simulators try the stream with the student's old label first
--    (reconcile_class_seats, stream_fit through the new
--    free_seats_after_waiting, lead_gender_outlook; firstFit in the app);
--    their payment needs no interview and is never refused for a
--    seat (check_school_fee_payment, payment_needs_stream,
--    record_school_fee_payment). Reads: `occupied` in year_seat_figures,
--    names gated on leads.view in year_streams and year_stream_children,
--    which also give each child's old label. stream_seats (slice A's
--    read, 20270211810100) lists current students first, as `occupied`
--    until they pay, with its columns unchanged.
-- 6. Applicant lists and counts leave current students out: Home
--    (home_applications_by_day, home_chart_counts), Reports (dashboard_count,
--    dashboard_leads_by_class, sibling_lead_counts), follow-ups
--    (open_follow_ups, follow_up_date_needed), check_in_waiting,
--    export_leads, and the agent reads.
--
-- Refusal codes: not_permitted, not_found, invalid, no_change, has_payments,
-- lead_closed, current_student_locked.
--
-- One block: any failure leaves the database as it was. The leads change is
-- one statement: new columns with constant defaults and dropped not-nulls
-- touch only the catalog, and the new checks read the table once. No
-- function changes its arguments or its columns, so none is dropped and no
-- grant is lost.
--
-- Rollback: a new migration putting every function named above back as the
-- migration named in its comment made it, dropping guard_current_student and
-- its trigger, lead_family_reach, free_seats_after_waiting,
-- remove_current_student and move_current_student, then (only while no
-- current student exists) the new leads columns, checks and index,
-- the not-nulls on guardian_contact_id and custodian_relationship, and the
-- permission row.

do $migration$
begin
    perform public.set_audit_actor('system');

    -- -----------------------------------------------------------------------
    -- 1. The record: a lead marked as a current student.
    -- -----------------------------------------------------------------------

    -- One statement, so the table is locked once. The new columns are filled
    -- on insert only. A current student may have no custodian, and a custodian
    -- with no relationship; every other lead keeps both.
    alter table public.leads
        add column current_student boolean not null default false,
        add column moved_up_from_class public.lead_class,
        add column moved_up_from_label text,
        add column imported_name_key text,
        add column current_student_withdrawn boolean not null default false,
        alter column guardian_contact_id drop not null,
        alter column custodian_relationship drop not null,
        drop constraint leads_check,
        add constraint leads_check
            check (coalesce(status_before_decline, status) = 'Applied' or visit_date is not null or current_student),
        add constraint leads_current_student_origin_check
            check (current_student = (moved_up_from_class is not null)
                   and current_student = (imported_name_key is not null)
                   and (current_student or (moved_up_from_label is null and not current_student_withdrawn))),
        add constraint leads_moved_up_from_label_check
            check (moved_up_from_label is null
                   or (moved_up_from_label = btrim(moved_up_from_label) and char_length(moved_up_from_label) between 1 and 20)),
        add constraint leads_custodian_check
            check (current_student or (guardian_contact_id is not null and custodian_relationship is not null)),
        add constraint leads_custodian_relationship_check
            check (custodian_relationship is null or guardian_contact_id is not null),
        add constraint leads_current_student_no_code_check
            check (not current_student or referral_code is null);

    comment on column public.leads.current_student is
        'A student already at the school, imported to hold a seat in the next year (#581). Set on insert only. Never an applicant: no Visit date, no interview, stored status Interviewed until payments enrol them.';
    comment on column public.leads.moved_up_from_class is
        'A current student''s class in the file, one below the class they were given. Set on insert only.';
    comment on column public.leads.moved_up_from_label is
        'A current student''s stream label in the file; the seat sync tries a stream with this label first. Set on insert only.';
    comment on column public.leads.imported_name_key is
        'A current student''s name as imported, normalized: with the year, the class and the label in the file it tells whether a file''s row is already on file. Set on insert only.';
    comment on column public.leads.current_student_withdrawn is
        'A current student whose whole import was withdrawn: such a row no longer counts as on file, so a corrected file imports. Set once, by the withdrawal.';

    -- One current student per year, class and stream label in the file, and
    -- name: what the import calls already on file. A withdrawn import's rows
    -- do not count.
    create unique index leads_current_student_identity_key
        on public.leads (enrollment_year, moved_up_from_class, lower(coalesce(moved_up_from_label, '')), imported_name_key)
        where current_student and not current_student_withdrawn;

    -- The new columns never change after the insert, and a current student is
    -- removed, moved or withdrawn only by the functions for it, whatever
    -- other function reaches the row. `app.current_student_path` names the
    -- function at work; an API role can neither set it nor write leads.
    create function public.guard_current_student()
    returns trigger
    language plpgsql
    set search_path = ''
    as $fn$
    declare
        privileged boolean := current_user not in ('authenticated', 'anon');
        path text := coalesce(current_setting('app.current_student_path', true), '');
    begin
        if tg_op = 'INSERT' then
            if (new.current_student or new.current_student_withdrawn) and not (privileged and path = 'import') then
                raise exception 'current_student_locked';
            end if;
            return new;
        end if;

        if new.current_student is distinct from old.current_student
           or new.moved_up_from_class is distinct from old.moved_up_from_class
           or new.moved_up_from_label is distinct from old.moved_up_from_label
           or new.imported_name_key is distinct from old.imported_name_key then
            raise exception 'current_student_locked';
        end if;
        if not old.current_student then
            return new;
        end if;

        if new.current_student_withdrawn is distinct from old.current_student_withdrawn
           and not (privileged and path = 'withdraw' and new.current_student_withdrawn) then
            raise exception 'current_student_locked';
        end if;
        -- A withdrawn import's student stays Declined: a corrected file puts
        -- the student on file again, and a reopening would make two of them.
        if old.current_student_withdrawn and new.status <> 'Declined' then
            raise exception 'current_student_locked';
        end if;
        if new.enrollment_year is distinct from old.enrollment_year
           or (new.class_name is distinct from old.class_name and not (privileged and path = 'move'))
           or (new.status = 'Declined' and old.status <> 'Declined' and not (privileged and path in ('remove', 'withdraw')))
           or (new.closure is not null and old.closure is null)
           or (new.referral_code is not null and new.referral_code is distinct from old.referral_code) then
            raise exception 'current_student_locked';
        end if;
        return new;
    end;
    $fn$;
    revoke execute on function public.guard_current_student() from public, anon, authenticated, service_role;

    create trigger guard_current_student
        before insert or update on public.leads
        for each row
        execute function public.guard_current_student();

    -- derive_lead_father_full_name, as 20261210100100 made it: a current
    -- student gets no derived father's name. The file holds the student's
    -- own three names, not the father's.
    create or replace function public.derive_lead_father_full_name()
    returns trigger
    language plpgsql
    set search_path = ''
    as $$
    begin
        if tg_op = 'INSERT' then
            -- A caller that already holds the father's name (the multi-student
            -- form) passes it with its source; the constraint refuses one without
            -- the other.
            if new.father_full_name is null and new.father_full_name_source is null and not new.current_student then
                new.father_full_name := public.derive_father_full_name(new.student_name);
                new.father_full_name_source := case when new.father_full_name is not null then 'derived' end;
            end if;
            return new;
        end if;

        -- An update that sets the father's name itself keeps what it set.
        if new.student_name is distinct from old.student_name
           and new.father_full_name is not distinct from old.father_full_name
           and new.father_full_name_source is not distinct from old.father_full_name_source
           and old.father_full_name_source in ('derived', 'backfilled') then
            new.father_full_name := public.derive_father_full_name(new.student_name);
            new.father_full_name_source := case
                when new.father_full_name is null then null
                -- A re-derived backfilled name is still not staff-confirmed.
                when old.father_full_name_source = 'backfilled' then 'backfilled'
                else 'derived'
            end::public.father_name_source;
        end if;
        return new;
    end;
    $$;

    -- -----------------------------------------------------------------------
    -- 2. The permission.
    -- -----------------------------------------------------------------------

    insert into public.permissions (position, name, label)
    select coalesce(max(position), 0) + 1, 'current_students.manage', 'Import current students'
    from public.permissions;

    -- imply_role_permissions, as 20270103100100 made it:
    -- current_students.manage needs leads.view.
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
                ('current_students.manage', 'leads.view')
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

    -- The pair holds whatever writes the role, as the other pairs do. No role
    -- holds the new name yet, so nothing needs repair.
    alter table public.roles
        add constraint roles_current_students_manage_needs_leads_view
            check (not ('current_students.manage' = any (permissions)) or 'leads.view' = any (permissions));

    -- -----------------------------------------------------------------------
    -- 3. A lead with no custodian: the Family locks and the Sibling rule.
    -- -----------------------------------------------------------------------

    -- What a set of leads must lock before any of their rows: their own
    -- contacts and, for a lead with no custodian (a current student), the
    -- contacts of its Sibling group and that group itself. Such a lead has
    -- no Family of its own, so its group is what orders it with its siblings.
    create function public.lead_family_reach(lead_ids uuid[], out contacts uuid[], out groups uuid[])
    language sql
    stable
    set search_path = ''
    as $fn$
        with loose as (
            select distinct m.group_id
            from public.leads l
            join public.sibling_group_members m on m.lead_id = l.id
            where l.id = any (lead_family_reach.lead_ids)
              and l.guardian_contact_id is null
              and m.group_id is not null
        )
        select array(
                   select x.c
                   from (
                       select l.guardian_contact_id as c from public.leads l where l.id = any (lead_family_reach.lead_ids)
                       union
                       select unnest(g.contact_ids) from public.sibling_groups g where g.id in (select o.group_id from loose o)
                   ) x
                   where x.c is not null
                   order by x.c
               ),
               array(select o.group_id from loose o order by o.group_id);
    $fn$;
    revoke execute on function public.lead_family_reach(uuid[]) from public, anon, authenticated, service_role;

    -- lock_lead_family, as 20261106901100 made it, also locking what a lead
    -- with no custodian reaches through its Sibling group. A lead with a
    -- custodian locks exactly what it did. Returns the lead's contact, null
    -- when it has none.
    create or replace function public.lock_lead_family(lead_id uuid)
    returns uuid
    language plpgsql
    volatile
    set search_path = ''
    as $fn$
    declare
        contact_id uuid;
        reach record;
        read_contact uuid;
        read_reach record;
    begin
        loop
            select l.guardian_contact_id into contact_id from public.leads l where l.id = lock_lead_family.lead_id;
            select * into reach from public.lead_family_reach(array[lock_lead_family.lead_id]);
            if cardinality(reach.contacts) = 0 and cardinality(reach.groups) = 0 then
                return contact_id;
            end if;
            begin
                perform public.lock_families(reach.contacts);
                perform public.lock_sibling_groups(reach.groups);
                select l.guardian_contact_id into read_contact from public.leads l where l.id = lock_lead_family.lead_id;
                select * into read_reach from public.lead_family_reach(array[lock_lead_family.lead_id]);
                if read_contact is not distinct from contact_id
                   and read_reach.contacts = reach.contacts and read_reach.groups = reach.groups then
                    return contact_id;
                end if;
                -- Moved while this waited: the block's locks go, and it reads again.
                raise exception using errcode = 'P0113', message = 'family_moved';
            exception when sqlstate 'P0113' then
                null;
            end;
        end loop;
    end;
    $fn$;

    -- lock_lead_families, as 20261213100100 made it, with the same reach.
    create or replace function public.lock_lead_families(lead_ids uuid[])
    returns void
    language plpgsql
    volatile
    set search_path = ''
    as $fn$
    declare
        reach record;
        read_reach record;
    begin
        loop
            select * into reach from public.lead_family_reach(lock_lead_families.lead_ids);
            begin
                perform public.lock_families(reach.contacts);
                perform public.lock_sibling_groups(reach.groups);
                select * into read_reach from public.lead_family_reach(lock_lead_families.lead_ids);
                if read_reach.contacts = reach.contacts and read_reach.groups = reach.groups then
                    return;
                end if;
                raise exception using errcode = 'P0113', message = 'family_moved';
            exception when sqlstate 'P0113' then
                null;
            end;
        end loop;
    end;
    $fn$;

    -- sibling_rule_result, as 20261213100100 made it: a current student
    -- with no custodian is judged like any lead (the prior-sibling tick, a
    -- locked result, the Sibling group); any other lead with no contact
    -- still has no Family.
    create or replace function public.sibling_rule_result(
        lead_id uuid,
        out result public.sibling_result,
        out source public.sibling_result_source,
        out reason text
    )
    language plpgsql
    stable
    set search_path = ''
    as $fn$
    #variable_conflict use_column
    declare
        lead record;
        own record;
    begin
        result := 'none';
        source := 'auto';

        select l.id, l.status, l.closure, l.current_student, g.id as contact_id, g.pending_family_match_id,
               coalesce(p.prior_sibling, false) as tick, r.locked_result
        into lead
        from public.leads l
        left join public.guardian_contacts g on g.id = l.guardian_contact_id
        left join public.lead_fee_profiles p on p.lead_id = l.id
        left join public.lead_sibling_results r on r.lead_id = l.id
        where l.id = sibling_rule_result.lead_id;

        if lead.id is null or (lead.contact_id is null and not lead.current_student)
           or lead.pending_family_match_id is not null then
            reason := 'no_family';
            return;
        end if;
        if lead.locked_result = 'ten' then
            result := 'ten'; source := 'locked'; reason := 'locked';
            return;
        end if;
        if lead.tick then
            result := 'ten'; source := 'prior_sibling'; reason := 'prior_sibling';
            return;
        end if;
        if lead.locked_result = 'full' then
            result := 'full'; source := 'locked'; reason := 'locked';
            return;
        end if;

        select m.group_id, m.legacy, m.basis, grp.legacy_contact_id, grp.full_payer_lead_id
        into own
        from public.sibling_group_members m
        join public.sibling_groups grp on grp.id = m.group_id
        where m.lead_id = sibling_rule_result.lead_id;

        if own.group_id is null then
            reason := 'no_group';
            return;
        end if;
        if lead.status = 'Enrolled' then
            reason := 'enrolled';
            return;
        end if;

        if own.legacy then
            -- Today's rule. While every member is legacy they all sit on the
            -- group's contact (a legacy member that moves contact leaves),
            -- so the probe goes through the contact and status index, as
            -- 20261212100100 did.
            if not exists (
                select 1 from public.sibling_group_members c
                where c.group_id = own.group_id and c.group_id is not null and not c.legacy
            ) then
                if exists (
                    select 1
                    from public.leads s
                    where s.guardian_contact_id = own.legacy_contact_id
                      and s.status = 'Enrolled'
                      and s.id <> sibling_rule_result.lead_id
                      and exists (
                          select 1 from public.sibling_group_members o
                          where o.lead_id = s.id and o.group_id = own.group_id and o.legacy
                      )
                ) then
                    result := 'ten'; reason := 'legacy_enrolled_sibling';
                else
                    reason := 'legacy_no_enrolled_sibling';
                end if;
                return;
            end if;
            if exists (
                select 1
                from public.sibling_group_members o
                join public.leads s on s.id = o.lead_id
                where o.group_id = own.group_id
                  and o.lead_id <> sibling_rule_result.lead_id
                  and s.status = 'Enrolled'
                  and (o.legacy or public.sibling_basis_counts(o.basis))
            ) then
                result := 'ten'; reason := 'legacy_enrolled_sibling';
            else
                reason := 'legacy_no_enrolled_sibling';
            end if;
            return;
        end if;

        if not public.sibling_basis_counts(own.basis) then
            reason := 'basis_' || own.basis;
            return;
        end if;
        if lead.status = 'Declined' then
            reason := 'declined';
            return;
        end if;
        if lead.closure is not null then
            reason := 'closed';
            return;
        end if;

        -- An anchor: a counting member Enrolled without the 10%. A larger
        -- discount replaces the 10%, so a member holding one is an anchor.
        if exists (
            select 1
            from public.sibling_group_members o
            join public.leads s on s.id = o.lead_id
            where o.group_id = own.group_id
              and o.lead_id <> sibling_rule_result.lead_id
              and s.status = 'Enrolled'
              and s.closure is null
              and (o.legacy or public.sibling_basis_counts(o.basis))
              and (
                  not exists (
                      select 1 from public.lead_sibling_results rr where rr.lead_id = s.id and rr.result = 'ten'
                  )
                  or exists (
                      select 1 from public.discount_requests d
                      where d.lead_id = s.id and d.state = 'granted' and d.kind in ('staff_child', 'qualified_orphan')
                  )
              )
        ) then
            result := 'ten'; reason := 'anchor';
            return;
        end if;

        if own.full_payer_lead_id = sibling_rule_result.lead_id then
            result := 'full'; reason := 'full_payer';
            return;
        end if;

        if exists (
            select 1
            from public.sibling_group_members o
            join public.leads s on s.id = o.lead_id
            where o.group_id = own.group_id
              and o.lead_id = own.full_payer_lead_id
              and not o.legacy
              and public.sibling_basis_counts(o.basis)
              and s.status not in ('Enrolled', 'Declined')
              and s.closure is null
              -- Out of Enrolled with a result fixed at enrolment, it gives
              -- no sibling the 10%.
              and not exists (
                  select 1 from public.lead_sibling_results rp where rp.lead_id = s.id and rp.locked_result is not null
              )
        ) then
            result := 'ten'; reason := 'full_payer_sibling';
            return;
        end if;

        reason := 'no_full_payer';
    end;
    $fn$;

    -- recompute_sibling_group, as 20261213100100 made it: a member with no
    -- custodian adds no contact. A null in the array made the loop below
    -- never end.
    create or replace function public.recompute_sibling_group(group_id uuid, cause text)
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        contacts uuid[];
        read_again uuid[];
        each_lead uuid;
    begin
        if group_id is null then
            return;
        end if;
        select coalesce(array_agg(distinct l.guardian_contact_id) filter (where l.guardian_contact_id is not null), '{}') into contacts
        from public.sibling_group_members m join public.leads l on l.id = m.lead_id
        where m.group_id = recompute_sibling_group.group_id;
        loop
            perform public.lock_families(contacts);
            perform public.lock_sibling_groups(array[group_id]);
            select coalesce(array_agg(distinct l.guardian_contact_id) filter (where l.guardian_contact_id is not null), '{}')
            into read_again
            from public.sibling_group_members m join public.leads l on l.id = m.lead_id
            where m.group_id = recompute_sibling_group.group_id;
            exit when read_again <@ contacts;
            contacts := contacts || read_again;
        end loop;

        perform public.choose_full_payer(group_id);

        for each_lead in
            select m.lead_id
            from public.sibling_group_members m join public.leads l on l.id = m.lead_id
            where m.group_id = recompute_sibling_group.group_id and l.status not in ('Enrolled', 'Declined')
            order by m.lead_id
        loop
            perform public.recompute_lead_fee(each_lead, recompute_sibling_group.cause);
        end loop;

        for each_lead in
            select m.lead_id
            from public.sibling_group_members m join public.leads l on l.id = m.lead_id
            where m.group_id = recompute_sibling_group.group_id and l.status = 'Declined'
            order by m.lead_id
        loop
            perform public.refresh_sibling_result(each_lead, recompute_sibling_group.cause);
        end loop;
    end;
    $fn$;

    -- link_sibling_locked, as 20261216100100 made it: a new group for a
    -- sibling with no custodian starts with no contact.
    create or replace function public.link_sibling_locked(
        lead_id uuid,
        sibling_of_lead_id uuid,
        father_full_name text,
        sibling_father_full_name text,
        answer text,
        spelling text,
        deferred boolean
    )
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        x public.leads;
        t public.leads;
        mx public.sibling_group_members;
        mt public.sibling_group_members;
        gx uuid;
        gt uuid;
        x_name text;
        t_name text;
        x_name_given boolean := false;
        t_name_given boolean := false;
        t_needs_name boolean;
        t_basis text;
        x_basis text;
        checked record;
        merging boolean := false;
        moving_out uuid;
        clean_spelling text;
        replaced text;
        kept uuid[];
        side_x uuid[];
        side_t uuid[];
    begin
        if link_sibling_locked.lead_id is null or link_sibling_locked.sibling_of_lead_id is null
           or link_sibling_locked.lead_id = link_sibling_locked.sibling_of_lead_id then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'sibling_of')::text;
        end if;
        if link_sibling_locked.answer is not null and link_sibling_locked.answer not in ('typo', 'different') then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'answer')::text;
        end if;

        perform 1 from public.leads l
        where l.id in (link_sibling_locked.lead_id, link_sibling_locked.sibling_of_lead_id)
        order by l.id
        for update;
        select * into x from public.leads l where l.id = link_sibling_locked.lead_id;
        select * into t from public.leads l where l.id = link_sibling_locked.sibling_of_lead_id;
        if x.id is null or t.id is null then
            raise exception 'not_found';
        end if;
        perform public.assert_lead_open(x.id);
        perform public.assert_lead_open(t.id);
        if exists (
            select 1 from public.guardian_contacts g
            where g.id in (x.guardian_contact_id, t.guardian_contact_id) and g.pending_family_match_id is not null
        ) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'family_match')::text;
        end if;

        select * into mx from public.sibling_group_members m where m.lead_id = x.id for update;
        select * into mt from public.sibling_group_members m where m.lead_id = t.id for update;
        gx := mx.group_id;
        gt := mt.group_id;

        if gx is not null and gx = gt and not mx.legacy then
            return jsonb_build_object('result', 'linked', 'basis', mx.basis, 'group_id', gx, 'left_group', null);
        end if;

        if link_sibling_locked.father_full_name is not null then
            if gx is not null and not mx.legacy then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'father_full_name')::text;
            end if;
            x_name := public.clean_father_name(link_sibling_locked.father_full_name);
            if x_name is null or char_length(x_name) > 200 then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'father_full_name')::text;
            end if;
            x_name_given := true;
        elsif x.father_full_name is null or x.father_full_name_source = 'backfilled' then
            return jsonb_build_object('result', 'father_name_needed', 'lead_id', x.id);
        else
            x_name := x.father_full_name;
        end if;

        t_needs_name := (gt is not null and mt.legacy)
            or (gt is null and (t.father_full_name is null or t.father_full_name_source = 'backfilled'));
        if link_sibling_locked.sibling_father_full_name is not null then
            if not t_needs_name then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'sibling_father_full_name')::text;
            end if;
            t_name := public.clean_father_name(link_sibling_locked.sibling_father_full_name);
            if t_name is null or char_length(t_name) > 200 then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'sibling_father_full_name')::text;
            end if;
            t_name_given := true;
        elsif t_needs_name then
            return jsonb_build_object('result', 'sibling_father_name_needed', 'lead_id', t.id);
        else
            t_name := t.father_full_name;
        end if;

        if gt is null then
            t_basis := 'matched';
        elsif mt.legacy then
            select * into checked from public.sibling_name_check(t.id, t_name, gt, x.id, null);
            t_basis := case when checked.verdict is null or checked.verdict = 'same' then 'matched' else 'request_needed' end;
        else
            t_basis := mt.basis;
        end if;

        select * into checked
        from public.sibling_name_check(
            x.id, x_name, gt,
            case when public.sibling_basis_counts(t_basis) then t.id end,
            case when public.sibling_basis_counts(t_basis) then t_name end
        );

        if gx is not null and not mx.legacy and mx.basis in ('request_needed', 'refused') then
            -- A linked lead that waits on a request, or was refused, keeps
            -- that state wherever it is linked next: only a granted request
            -- makes it count (S2, R36). No question, no new check. A granted
            -- member joining another group is checked like any lead: its
            -- grant was for the group it leaves.
            x_basis := mx.basis;
        elsif checked.verdict = 'same' then
            x_basis := 'matched';
        elsif checked.verdict = 'close' then
            if link_sibling_locked.answer is null then
                return jsonb_build_object(
                    'result', 'name_question',
                    'father_full_name', x_name,
                    'sibling_lead_id', checked.other_lead_id,
                    'sibling_father_full_name', checked.other_name
                );
            elsif link_sibling_locked.answer = 'typo' then
                clean_spelling := public.clean_father_name(link_sibling_locked.spelling);
                if clean_spelling is null
                   or not (public.father_name_match(clean_spelling, x_name) = 'same'
                           or public.father_name_match(clean_spelling, checked.other_name) = 'same') then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'spelling')::text;
                end if;
                replaced := case when public.father_name_match(clean_spelling, x_name) = 'same'
                                 then checked.other_name else x_name end;
                x_basis := 'typo_confirmed';
            else
                x_basis := 'request_needed';
            end if;
        else
            if link_sibling_locked.answer = 'typo' then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'answer')::text;
            end if;
            x_basis := 'request_needed';
        end if;

        merging := gx is not null and gx is distinct from gt and not mx.legacy and exists (
            select 1 from public.sibling_group_members o
            where o.group_id = gx and o.lead_id <> x.id and not o.legacy
        );
        if merging and not public.sibling_basis_counts(x_basis) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'sibling_of', 'reason', 'merge_needs_match')::text;
        end if;

        -- A refusal holds (S2, R36): no match, typo answer or name edit gets
        -- round it.
        side_x := case
            when merging then array(
                select m.lead_id from public.sibling_group_members m
                where m.group_id = gx and not m.legacy order by m.lead_id
            )
            else array[x.id]
        end;
        side_t := case when gt is null then array[t.id] else public.sibling_group_leads(gt) end;
        if public.sibling_refusal_between(side_x, case when gx is not null and not mx.legacy then gx end, side_t, gt) then
            if merging then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'sibling_of', 'reason', 'refused_request')::text;
            end if;
            x_basis := 'refused';
            clean_spelling := null;
        end if;

        if not link_sibling_locked.deferred then
            kept := array(
                select m.lead_id
                from public.sibling_group_members m
                join public.lead_sibling_results r on r.lead_id = m.lead_id
                where m.group_id in (gx, gt) and r.result = 'ten' and r.source = 'auto'
            );
            perform set_config('app.sibling_keep_ten', array_to_string(kept, ','), true);
        end if;

        if x_name_given and x_name is distinct from x.father_full_name then
            update public.leads l set father_full_name = x_name, father_full_name_source = 'edited' where l.id = x.id;
        elsif x_name_given and x.father_full_name_source = 'backfilled' then
            update public.leads l set father_full_name_source = 'edited' where l.id = x.id;
        end if;
        if t_name_given and t_name is distinct from t.father_full_name then
            update public.leads l set father_full_name = t_name, father_full_name_source = 'edited' where l.id = t.id;
        elsif t_name_given and t.father_full_name_source = 'backfilled' then
            update public.leads l set father_full_name_source = 'edited' where l.id = t.id;
        end if;

        if gt is null then
            insert into public.sibling_groups (cause, contact_ids)
            values ('sibling_link', array_remove(array[t.guardian_contact_id], null))
            returning id into gt;
            perform public.lock_sibling_groups(array[gt]);
            insert into public.sibling_group_members as m (lead_id, group_id, legacy, basis, cause, joined_at)
            values (t.id, gt, false, 'matched', 'sibling_link', now())
            on conflict on constraint sibling_group_members_lead_id_key do update
            set group_id = excluded.group_id,
                legacy = false,
                basis = excluded.basis,
                sibling_of_lead_id = null,
                cause = excluded.cause,
                joined_at = excluded.joined_at,
                updated_at = now();
        elsif mt.legacy then
            update public.sibling_group_members m
            set legacy = false, basis = t_basis, cause = 'sibling_link', updated_at = now()
            where m.id = mt.id;
        end if;

        if merging then
            perform public.merge_sibling_groups(gx, gt, x.id);
        end if;

        if gx is not null and gx is distinct from gt then
            moving_out := gx;
        end if;
        insert into public.sibling_group_members as m (lead_id, group_id, legacy, basis, sibling_of_lead_id, cause, joined_at)
        values (x.id, gt, false, x_basis, t.id, 'sibling_link', now())
        on conflict on constraint sibling_group_members_lead_id_key do update
        set group_id = excluded.group_id,
            legacy = false,
            basis = excluded.basis,
            sibling_of_lead_id = excluded.sibling_of_lead_id,
            cause = excluded.cause,
            joined_at = case when m.group_id = excluded.group_id then m.joined_at else excluded.joined_at end,
            updated_at = now();

        if x_basis = 'typo_confirmed' then
            perform public.write_typo_spelling(gt, clean_spelling, replaced);
        end if;

        perform public.refresh_sibling_group_contacts(gt);
        perform public.refresh_sibling_group_contacts(moving_out);

        if not link_sibling_locked.deferred then
            perform public.recompute_sibling_group(gt, 'sibling');
            perform public.recompute_sibling_group(moving_out, 'sibling');

            perform public.withdraw_stale_sibling_requests(
                public.sibling_group_leads(gt) || public.sibling_group_leads(moving_out) || array[x.id]
            );

            perform set_config('app.sibling_keep_ten', '', true);
        end if;
        return jsonb_build_object('result', 'linked', 'basis', x_basis, 'group_id', gt, 'left_group', moving_out);
    end;
    $fn$;

    -- enrol_from_academic_year_start, as 20261106901100 made it: it takes
    -- its candidates' locks through lock_lead_families, so a candidate with
    -- no custodian has its Sibling group's Families locked before any row;
    -- and its count keeps a candidate with no custodian.
    create or replace function public.enrol_from_academic_year_start(as_of date)
    returns integer
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        each_lead uuid;
        candidates uuid[];
        waiting uuid[];
        earlier_as_of text;
        enrolled integer := 0;
    begin
        if as_of is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'as_of')::text;
        end if;

        perform pg_advisory_xact_lock(hashtext('enrol_from_academic_year_start'));

        select coalesce(array_agg(l.id order by l.id), '{}')
        into candidates
        from public.leads l
        join public.fee_schedules s on s.enrollment_year = l.enrollment_year
        where s.academic_year_start <= enrol_from_academic_year_start.as_of
          and l.status not in ('Enrolled', 'Declined')
          and exists (select 1 from public.school_fee_payments p where p.lead_id = l.id)
          and (public.lead_seat_priority(l.id)).priority = 'First instalment';

        perform public.lock_lead_families(candidates);

        -- A lead something else enrolled or declined since the list was read is
        -- dropped, so it isn't counted. Every recompute takes the Family lock,
        -- and this run now holds them, so no other run moves these leads into
        -- Enrolled from here on.
        select coalesce(array_agg(l.id order by l.id), '{}')
        into candidates
        from public.leads l
        where l.id = any(candidates) and l.status not in ('Enrolled', 'Declined');

        -- Every lead in these Families not yet Enrolled: a candidate's enrolment
        -- may enrol a sibling below the First instalment line, through the
        -- cascade, and the count includes it.
        select coalesce(array_agg(w.id), '{}')
        into waiting
        from public.leads w
        where (w.id = any (candidates)
               or w.guardian_contact_id in (select l.guardian_contact_id from public.leads l where l.id = any(candidates))
               -- A candidate's Sibling group, whatever contacts its members sit on, or none.
               or exists (
                   select 1
                   from public.sibling_group_members mine
                   join public.sibling_group_members theirs on theirs.group_id = mine.group_id
                   where mine.lead_id = any (candidates) and theirs.lead_id = w.id
               ))
          and w.status not in ('Enrolled', 'Declined');

        -- The cascade's recomputes are judged on this run's date too.
        earlier_as_of := coalesce(current_setting('app.recompute_as_of', true), '');
        perform set_config('app.recompute_as_of', enrol_from_academic_year_start.as_of::text, true);

        foreach each_lead in array candidates loop
            -- An earlier sibling's enrolment may have enrolled it already, and
            -- a decline may have reached it while this run waited.
            perform 1 from public.leads l
            where l.id = each_lead and l.status not in ('Enrolled', 'Declined')
            for update;
            if not found then
                continue;
            end if;
            perform public.recompute_lead_fee(each_lead, 'academic_year_start', enrol_from_academic_year_start.as_of);
        end loop;

        perform set_config('app.recompute_as_of', earlier_as_of, true);

        -- Counted at the end, so a lead its sibling's enrolment enrolled in this
        -- run counts too.
        select count(*)::integer into enrolled
        from public.leads l
        where l.id = any(waiting) and l.status = 'Enrolled';

        return enrolled;
    end;
    $$;

    -- recompute_year_fees, as 20261106901100 made it: it takes its leads'
    -- locks through lock_lead_families, as the Academic-year start does: a
    -- paid lead with no custodian has its Sibling group's Families locked
    -- before any row.
    create or replace function public.recompute_year_fees(schedule_year integer, cause text)
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        each_lead uuid;
        leads_to_recompute uuid[];
    begin
        select coalesce(array_agg(l.id order by l.id), '{}')
        into leads_to_recompute
        from public.leads l
        where l.enrollment_year = schedule_year
          and l.status <> 'Declined'
          and exists (select 1 from public.school_fee_payments p where p.lead_id = l.id);

        perform public.lock_lead_families(leads_to_recompute);

        foreach each_lead in array leads_to_recompute loop
            perform public.recompute_lead_fee(each_lead, recompute_year_fees.cause);
        end loop;
    end;
    $$;

    -- lock_registration, as 20261216100100 made it, reaching through
    -- lead_family_reach: a lead with no custodian among `lead_ids` (a current
    -- student chosen as Sibling of) adds the Families of its Sibling group, so
    -- they are held before the group's lock and before any row. With no such
    -- lead it locks exactly what it did.
    create or replace function public.lock_registration(contact_ids uuid[], lead_ids uuid[])
    returns void
    language plpgsql
    volatile
    set search_path = ''
    as $fn$
    declare
        contacts uuid[];
        groups uuid[];
        reach record;
        read_again uuid[];
    begin
        select * into reach from public.lead_family_reach(lock_registration.lead_ids);
        contacts := array(
            select distinct c from unnest(lock_registration.contact_ids || reach.contacts) c where c is not null order by 1
        );
        groups := reach.groups;
        loop
            begin
                perform public.lock_families(contacts);
                -- After the Family locks, as the order says: the groups of the
                -- leads with no custodian, read before any lock was taken and
                -- again below.
                perform public.lock_sibling_groups(groups);
                select * into reach from public.lead_family_reach(lock_registration.lead_ids);
                read_again := array(
                    select distinct c from unnest(lock_registration.contact_ids || reach.contacts) c where c is not null order by 1
                );
                if read_again <@ contacts and reach.groups <@ groups then
                    exit;
                end if;
                raise exception using errcode = 'P0113', message = 'family_moved';
            exception when sqlstate 'P0113' then
                contacts := array(select distinct c from unnest(contacts || read_again) c order by 1);
                groups := array(select distinct g from unnest(groups || reach.groups) g order by 1);
            end;
        end loop;

        -- Held already through the contacts (a group lists every contact
        -- its members sit on); taken again for certain, after the Family
        -- locks as the order says.
        perform public.lock_sibling_groups(array(
            select m.group_id from public.sibling_group_members m
            where m.lead_id = any (lock_registration.lead_ids) and m.group_id is not null
        ));
    end;
    $fn$;

    -- -----------------------------------------------------------------------
    -- 3b. A custodian with no relationship (a current student's parent).
    -- -----------------------------------------------------------------------

    -- contact_first_child_relationship, as 20270117100100 made it: the
    -- first child that has a relationship: a current student's parent may
    -- have none on that child.
    create or replace function public.contact_first_child_relationship(
        contact_id uuid,
        out custodian_relationship public.guardian_relationship,
        out custodian_relationship_description text
    )
    language sql
    stable
    set search_path = ''
    as $fn$
        select l.custodian_relationship, l.custodian_relationship_description
        from public.leads l
        where l.guardian_contact_id = contact_first_child_relationship.contact_id
          and l.custodian_relationship is not null
        order by l.created_at, l.id
        limit 1;
    $fn$;

    -- lead_family, as 20270117100100 made it: the matched parent's
    -- relationship is read from their first child that has one.
    create or replace function public.lead_family(lead_id uuid)
     RETURNS jsonb
     LANGUAGE plpgsql
     STABLE
     SET search_path TO ''
    AS $function$
    declare
        lead public.leads;
        contact public.guardian_contacts;
        matched public.guardian_contacts;
    begin
        if not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;

        select * into lead from public.leads l where l.id = lead_family.lead_id;
        if not found then
            raise exception 'not_found';
        end if;
        select * into contact from public.guardian_contacts g where g.id = lead.guardian_contact_id;

        if contact.pending_family_match_id is not null then
            select * into matched from public.guardian_contacts g where g.id = contact.pending_family_match_id;
        end if;

        return jsonb_build_object(
            'contact_id', contact.id,
            'pending_match', case when matched.id is not null then jsonb_build_object(
                'id', matched.id,
                'full_name', matched.full_name,
                -- The matched parent's relationship to their first child (#312),
                -- empty when no child is on that contact.
                'relationship', (
                    select l.custodian_relationship from public.leads l
                    where l.guardian_contact_id = matched.id and l.custodian_relationship is not null
                    order by l.created_at, l.id limit 1
                ),
                'relationship_description', (
                    select l.custodian_relationship_description from public.leads l
                    where l.guardian_contact_id = matched.id and l.custodian_relationship is not null
                    order by l.created_at, l.id limit 1
                ),
                'phone', matched.phone,
                'whatsapp', matched.whatsapp
            ) end,
            'children', public.family_children(coalesce(matched.id, contact.id))
        );
    end;
    $function$;

    -- record_re_application, as 20270117100100 made it: a relationship sent
    -- for a child whose parent has none on file counts as differing.
    create or replace function public.record_re_application(lead_id uuid, submission_key uuid, submitted jsonb)
     RETURNS uuid
     LANGUAGE plpgsql
     SECURITY DEFINER
     SET search_path TO ''
    AS $function$
        declare
            lead public.leads;
            contact public.guardian_contacts;
            sent_contact jsonb := coalesce(submitted -> 'contact', '{}'::jsonb);
            sent_student jsonb := coalesce(submitted -> 'student', '{}'::jsonb);
            contact_name text;
            contact_relationship public.guardian_relationship;
            contact_description text;
            phone_as_sent text;
            whatsapp_as_sent text;
            contact_phone text;
            contact_whatsapp text;
            pupil_name text;
            sent_father text;
            student_class public.lead_class;
            student_year integer;
            student_boarding public.day_or_boarding;
            sent_gender public.student_gender;
            sent_code text;
            differing text[] := '{}';
            existing uuid;
            new_id uuid;
            earlier_override text;
        begin
            perform public.set_audit_actor('public_form', null);

            if record_re_application.lead_id is null or record_re_application.submission_key is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'submission_key')::text;
            end if;

            -- The parent or guardian, checked as create_lead checks a new contact.
            contact_name := btrim(coalesce(sent_contact ->> 'full_name', ''));
            if contact_name = '' then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'contact_name')::text;
            end if;
            begin
                contact_relationship := (sent_contact ->> 'relationship')::public.guardian_relationship;
            exception when invalid_text_representation then
                contact_relationship := null;
            end;
            if contact_relationship is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'relationship')::text;
            end if;
            contact_description := nullif(btrim(coalesce(sent_contact ->> 'relationship_description', '')), '');
            if contact_relationship = 'Other' and contact_description is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'relationship_description')::text;
            end if;
            if contact_relationship <> 'Other' then
                contact_description := null;
            end if;

            phone_as_sent := btrim(coalesce(sent_contact ->> 'phone', ''));
            contact_phone := public.normalize_phone(phone_as_sent);
            if contact_phone is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'phone')::text;
            end if;
            whatsapp_as_sent := nullif(btrim(coalesce(sent_contact ->> 'whatsapp', '')), '');
            if whatsapp_as_sent is not null then
                contact_whatsapp := public.normalize_phone(whatsapp_as_sent);
                if contact_whatsapp is null then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'whatsapp')::text;
                end if;
                if contact_whatsapp = contact_phone then
                    contact_whatsapp := null;
                end if;
            end if;

            -- The child.
            pupil_name := regexp_replace(btrim(coalesce(sent_student ->> 'full_name', '')), '\s+', ' ', 'g');
            -- The father's full name the form built from its three parts (#400),
            -- kept as sent, never put on the lead. Empty from a one-box form.
            sent_father := public.clean_father_name(sent_student ->> 'father_full_name');
            if char_length(sent_father) > 200 then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'father_full_name')::text;
            end if;
            if pupil_name = '' then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'student_name')::text;
            end if;
            begin
                student_class := (sent_student ->> 'class_name')::public.lead_class;
            exception when invalid_text_representation then
                student_class := null;
            end;
            if student_class is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'class_name')::text;
            end if;
            begin
                student_year := (sent_student ->> 'enrollment_year')::integer;
            exception when invalid_text_representation or numeric_value_out_of_range then
                student_year := null;
            end;
            if student_year is null or student_year not between 2000 and 2100 then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'enrollment_year')::text;
            end if;
            begin
                student_boarding := (sent_student ->> 'day_or_boarding')::public.day_or_boarding;
            exception when invalid_text_representation then
                student_boarding := null;
            end;
            if student_boarding is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'day_or_boarding')::text;
            end if;
            sent_gender := public.student_gender_of(sent_student -> 'gender', null);

            -- The Discount code, normalized as every path normalizes it. An empty one
            -- is none.
            if nullif(btrim(coalesce(sent_student ->> 'discount_code', '')), '') is not null then
                sent_code := public.normalize_referral_code(sent_student ->> 'discount_code');
                if sent_code is null then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'discount_code')::text;
                end if;
            end if;

            -- Held, so the differing fields are read against the lead as it stands
            -- and two sends of one form record it once.
            select * into lead from public.leads l where l.id = record_re_application.lead_id for update;
            if not found then
                raise exception 'not_found';
            end if;

            select r.id into existing
            from public.re_applications r
            where r.lead_id = lead.id and r.submission_key = record_re_application.submission_key;
            if found then
                return existing;
            end if;

            select * into contact from public.guardian_contacts g where g.id = lead.guardian_contact_id for share;

            if pupil_name <> lead.student_name then differing := array_append(differing, 'student_name'); end if;
            if student_class <> lead.class_name then differing := array_append(differing, 'class_name'); end if;
            if student_year <> lead.enrollment_year then differing := array_append(differing, 'enrollment_year'); end if;
            if student_boarding <> lead.day_or_boarding then differing := array_append(differing, 'day_or_boarding'); end if;
            if contact_name <> contact.full_name then differing := array_append(differing, 'contact_name'); end if;
            -- Against this child's own relationship (#312).
            if contact_relationship is distinct from lead.custodian_relationship then differing := array_append(differing, 'relationship'); end if;
            if contact_description is distinct from lead.custodian_relationship_description then
                differing := array_append(differing, 'relationship_description');
            end if;
            if contact_phone <> contact.phone then differing := array_append(differing, 'phone'); end if;
            if contact_whatsapp is distinct from contact.whatsapp then differing := array_append(differing, 'whatsapp'); end if;
            if sent_code is not null and sent_code is distinct from lead.referral_code then
                differing := array_append(differing, 'discount_code');
            end if;

            insert into public.re_applications (
                lead_id, submission_key, contact_name, relationship, relationship_description,
                phone_as_sent, whatsapp_as_sent, phone, whatsapp,
                student_name, class_name, enrollment_year, day_or_boarding, discount_code, differing_fields, father_full_name
            ) values (
                lead.id, record_re_application.submission_key, contact_name, contact_relationship, contact_description,
                phone_as_sent, whatsapp_as_sent, contact_phone, contact_whatsapp,
                pupil_name, student_class, student_year, student_boarding, sent_code, differing, sent_father
            )
            returning id into new_id;

            -- A child on file with no Boy / Girl answer takes the one sent; an
            -- answer already there is never overwritten (#449, Q20).
            if not lead.returning_family_reapplied or (lead.gender is null and sent_gender is not null) then
                earlier_override := coalesce(current_setting('app.lead_lifecycle_override', true), '');
                perform public.set_lead_lifecycle_override('re_application');
                update public.leads l
                set returning_family_reapplied = true,
                    gender = coalesce(l.gender, sent_gender)
                where l.id = lead.id;
                perform set_config('app.lead_lifecycle_override', earlier_override, true);
            end if;

            return new_id;
        end;
        $function$;

    -- -----------------------------------------------------------------------
    -- 4. Who may change a current student.
    -- -----------------------------------------------------------------------

    -- decline_lead, as 20261211200100 made it: a current student is removed
    -- only by remove_current_student.
    create or replace function public.decline_lead(lead_id uuid, reason text, explanation text default null)
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        target public.leads;
        chosen public.declined_reason;
        note text := nullif(btrim(coalesce(decline_lead.explanation, '')), '');
        staff_id uuid;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.decline') then
            raise exception 'not_permitted';
        end if;

        begin
            chosen := decline_lead.reason::public.declined_reason;
        exception when invalid_text_representation then
            chosen := null;
        end;
        if chosen is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'reason')::text;
        end if;
        if chosen = 'No seat available' and not public.has_permission('academic_years.manage') then
            raise exception 'not_permitted';
        end if;
        if (chosen = 'Other' and note is null) or char_length(note) > 1000 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'explanation')::text;
        end if;

        -- The Family lock first (#298): declining an Enrolled lead recomputes its
        -- siblings under this lock, and a contact correction takes it before the
        -- contact's leads, so taking it after the row lock could deadlock.
        perform public.lock_lead_family(decline_lead.lead_id);
        -- Locked, so two staff declining the same lead at once decline it once:
        -- whoever comes second finds it closed.
        select * into target from public.leads l where l.id = decline_lead.lead_id for update;
        if not found then
            raise exception 'not_found';
        end if;
        if target.current_student then
            raise exception 'not_permitted';
        end if;
        perform public.assert_lead_open(target.id);

        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        update public.leads l
        set status = 'Declined',
            declined_reason = chosen,
            declined_explanation = note,
            declined_at = now(),
            declined_by = staff_id,
            status_before_decline = target.status
        where l.id = target.id;
    end;
    $$;

    -- mark_lead, as 20261213100100 made it: a current student is never
    -- marked Inactive or Archived.
    create or replace function public.mark_lead(lead_id uuid, mark text, reason text, note text default null)
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        target public.leads;
        chosen_mark public.lead_closure;
        chosen_reason public.closure_reason;
        clean_note text := nullif(btrim(coalesce(mark_lead.note, '')), '');
        staff_id uuid;
        earlier_override text;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.close') then
            raise exception 'not_permitted';
        end if;

        begin
            chosen_mark := mark_lead.mark::public.lead_closure;
        exception when invalid_text_representation then
            chosen_mark := null;
        end;
        if chosen_mark is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'mark')::text;
        end if;

        begin
            chosen_reason := mark_lead.reason::public.closure_reason;
        exception when invalid_text_representation then
            chosen_reason := null;
        end;
        if chosen_reason is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'reason')::text;
        end if;
        if char_length(clean_note) > 1000 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'note')::text;
        end if;

        perform public.lock_lead_family(mark_lead.lead_id);
        select * into target from public.leads l where l.id = mark_lead.lead_id for update;
        if not found then
            raise exception 'not_found';
        end if;
        if target.current_student then
            raise exception 'not_permitted';
        end if;
        if not (target.closure is null or (target.closure = 'Inactive' and chosen_mark = 'Archived')) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'mark')::text;
        end if;

        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        earlier_override := coalesce(current_setting('app.lead_lifecycle_override', true), '');
        perform public.set_lead_lifecycle_override('close');

        update public.leads l
        set closure = chosen_mark,
            closure_reason = chosen_reason,
            closure_note = clean_note,
            closed_at = now(),
            closed_by = staff_id
        where l.id = target.id;

        perform set_config('app.lead_lifecycle_override', earlier_override, true);
    end;
    $fn$;

    -- schedule_follow_up, as 20261018700100 made it: a current student has
    -- no follow-ups.
    create or replace function public.schedule_follow_up(lead_id uuid, due_on date, note text default null)
    returns uuid
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        plan_note text := nullif(btrim(coalesce(schedule_follow_up.note, '')), '');
        new_id uuid;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('follow_ups.record') then
            raise exception 'not_permitted';
        end if;
        -- The lead is held shared first, so a decline or closure running
        -- alongside finishes before this and is seen. Then two staff scheduling
        -- the same lead at once schedule it once: whoever comes second finds the
        -- open follow-up. Always the row first, then the advisory lock.
        perform 1 from public.leads l where l.id = schedule_follow_up.lead_id for share;
        if not found then
            raise exception 'not_found';
        end if;
        if (select l.current_student from public.leads l where l.id = schedule_follow_up.lead_id) then
            raise exception 'not_permitted';
        end if;
        perform pg_advisory_xact_lock(hashtextextended('follow-up-lead:' || schedule_follow_up.lead_id::text, 0));
        perform public.assert_lead_open(schedule_follow_up.lead_id);
        perform public.check_follow_up_plan(schedule_follow_up.due_on, plan_note);

        if (public.open_follow_up(schedule_follow_up.lead_id)).id is not null then
            raise exception 'conflict';
        end if;

        insert into public.follow_ups (lead_id, due_on, note)
        values (schedule_follow_up.lead_id, schedule_follow_up.due_on, plan_note)
        returning id into new_id;

        return new_id;
    end;
    $$;

    -- record_follow_up, as 20261211200100 made it: a current student has no
    -- follow-ups.
    create or replace function public.record_follow_up(
        lead_id uuid,
        follow_up_id uuid,
        comment text,
        method text,
        contacted_by uuid,
        contacted_at timestamptz,
        outcome text,
        next_due_on date default null,
        next_note text default null,
        decline_reason text default null,
        decline_note text default null
    )
    returns uuid
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        lead_status public.lead_status;
        contact_comment text := btrim(coalesce(record_follow_up.comment, ''));
        plan_note text := nullif(btrim(coalesce(record_follow_up.next_note, '')), '');
        next_id uuid;
        record_id uuid;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('follow_ups.record') then
            raise exception 'not_permitted';
        end if;
        -- The same lock order as the other follow-up writes: the lead row, then
        -- the lead's advisory lock. Two staff recording the same follow-up at
        -- once record it once: whoever comes second finds it closed. A decline
        -- holds the row exclusively, since decline_lead updates it.
        if record_follow_up.outcome = 'lead_declined' then
            -- The Family lock before the row (#298): decline_lead takes it, and a
            -- contact correction takes it before the contact's leads.
            perform public.lock_lead_family(record_follow_up.lead_id);
            select l.status into lead_status from public.leads l where l.id = record_follow_up.lead_id for update;
        else
            select l.status into lead_status from public.leads l where l.id = record_follow_up.lead_id for share;
        end if;
        if not found then
            raise exception 'not_found';
        end if;
        if (select l.current_student from public.leads l where l.id = record_follow_up.lead_id) then
            raise exception 'not_permitted';
        end if;
        perform pg_advisory_xact_lock(hashtextextended('follow-up-lead:' || record_follow_up.lead_id::text, 0));
        perform public.assert_lead_open(record_follow_up.lead_id);

        if char_length(contact_comment) not between 3 and 2000 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'comment')::text;
        end if;
        if record_follow_up.method is null
           or not record_follow_up.method = any (enum_range(null::public.follow_up_contact_method)::text[]) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'method')::text;
        end if;
        if record_follow_up.contacted_by is null or not public.is_contact_staff(record_follow_up.contacted_by) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'contacted_by')::text;
        end if;
        if record_follow_up.contacted_at is null or record_follow_up.contacted_at > clock_timestamp() then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'contacted_at')::text;
        end if;

        -- On an Applied, Visited or Interviewed lead the next date is required,
        -- unless the lead is declined. An Enrolled lead may end with none.
        if record_follow_up.outcome = 'next_date' then
            if record_follow_up.next_due_on is null
               or record_follow_up.next_due_on <= public.tanzania_today()
               or record_follow_up.next_due_on > public.tanzania_today() + 365 then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'next_due_on')::text;
            end if;
            if plan_note is not null and char_length(plan_note) > 500 then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'next_note')::text;
            end if;
        elsif record_follow_up.outcome = 'lead_enrolled' then
            if lead_status <> 'Enrolled' then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'outcome')::text;
            end if;
        elsif record_follow_up.outcome is distinct from 'lead_declined' then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'outcome')::text;
        end if;

        -- Recorded, replaced or newly planned since the form loaded.
        if (public.open_follow_up(record_follow_up.lead_id)).id is distinct from record_follow_up.follow_up_id then
            raise exception 'conflict';
        end if;

        if record_follow_up.outcome = 'next_date' then
            insert into public.follow_ups (lead_id, due_on, note)
            values (record_follow_up.lead_id, record_follow_up.next_due_on, plan_note)
            returning id into next_id;
        end if;

        insert into public.follow_up_records (
            lead_id, follow_up_id, kind, outcome, comment, method, contacted_by, contacted_at, next_follow_up_id
        ) values (
            record_follow_up.lead_id,
            record_follow_up.follow_up_id,
            'contact',
            record_follow_up.outcome::public.follow_up_outcome,
            contact_comment,
            record_follow_up.method::public.follow_up_contact_method,
            record_follow_up.contacted_by,
            record_follow_up.contacted_at,
            next_id
        )
        returning id into record_id;

        -- After the record, so the follow-up it closed is no longer open when
        -- the lead closes. decline_lead checks its own permissions and reason; a
        -- refusal undoes the record too.
        if record_follow_up.outcome = 'lead_declined' then
            perform public.decline_lead(record_follow_up.lead_id, record_follow_up.decline_reason, record_follow_up.decline_note);
        end if;

        return record_id;
    end;
    $$;

    -- set_lead_referral_code, as 20261204130200 made it: a current student
    -- takes no Discount code.
    create or replace function public.set_lead_referral_code(lead_id uuid, code text)
    returns text
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        current_code text;
        new_code text;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
            raise exception 'not_permitted';
        end if;

        -- Locked, so two corrections made at once never both pass the
        -- no_change check against the same old value.
        select l.referral_code into current_code
        from public.leads l
        where l.id = set_lead_referral_code.lead_id
        for update;
        if not found then
            raise exception 'not_found';
        end if;
        if (select l.current_student from public.leads l where l.id = set_lead_referral_code.lead_id) then
            raise exception 'not_permitted';
        end if;
        perform public.assert_lead_open(set_lead_referral_code.lead_id);

        if set_lead_referral_code.code is not null then
            new_code := public.normalize_referral_code(set_lead_referral_code.code);
            if new_code is null then
                raise exception 'unknown_code';
            end if;
            if not exists (select 1 from public.agent_for_code(new_code))
               and not exists (select 1 from public.promo_codes p where p.code = new_code) then
                if public.agent_code_issued(new_code) then
                    raise exception 'retired_code';
                end if;
                raise exception 'unknown_code';
            end if;
        end if;

        if new_code is not distinct from current_code then
            raise exception 'no_change';
        end if;

        update public.leads l
        set referral_code = new_code,
            referral_notice_version = case when new_code is null then null else 'staff_reminder' end
        where l.id = set_lead_referral_code.lead_id;

        return new_code;
    end;
    $$;

    -- register_for_interview, as 20261109500500 made it: a current student
    -- sits no interview.
    create or replace function public.register_for_interview(lead_id uuid)
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        target public.leads;
        kind text;
        staff_id uuid;
        issued integer;
        new_id uuid;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('interviews.record') then
            raise exception 'not_permitted';
        end if;

        -- Locked, so two staff registering the same lead at once register it
        -- once: whoever comes second finds the interview, first or retaken.
        select * into target from public.leads l where l.id = register_for_interview.lead_id for update;
        if not found then
            raise exception 'not_found';
        end if;
        if target.current_student then
            raise exception 'not_permitted';
        end if;
        perform public.assert_lead_open(target.id);

        if target.status = 'Enrolled' then
            raise exception 'lead_enrolled';
        end if;
        kind := public.interview_registration_kind(target.id);
        if kind is null then
            raise exception 'already_registered';
        end if;

        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        insert into public.interview_serial_counters as c (enrollment_year, last_number)
        values (target.enrollment_year, 1)
        on conflict (enrollment_year) do update set last_number = c.last_number + 1
        returning c.last_number into issued;

        -- Stamped with the time of the insert, not the start of the transaction.
        -- A registration that began before an approval and waited on the lead's
        -- lock until it committed would otherwise carry a time before that
        -- approval's, and the retake rule would not count it as the retake.
        insert into public.interviews (lead, serial_number, serial_year, registered_by, registered_at)
        values (target.id, issued, target.enrollment_year, staff_id, clock_timestamp())
        returning id into new_id;

        return jsonb_build_object(
            'interview_id', new_id,
            'serial_number', issued,
            'serial_year', target.enrollment_year,
            'retake', kind = 'retake'
        );
    end;
    $$;

    -- update_lead_details, as 20270123100100 made it: a current student's
    -- class and year change only through move_current_student; and a lead
    -- with no custodian has no phone to check a new name against.
    create or replace function public.update_lead_details(lead_id uuid, changes jsonb)
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        lead public.leads;
        contact public.guardian_contacts;
        pupil_name text;
        student_class public.lead_class;
        student_year integer;
        student_boarding public.day_or_boarding;
        student_gender public.student_gender;
        this_year integer := extract(year from public.tanzania_today());
        phones text[];
        match public.leads;
        brought_name text;
        brought_phone text;
        brought_relationship text;
        school_name text;
        school_type public.previous_school_type;
        school_region text;
        school_not_known boolean;
        school_country text;
        has_parts boolean;
        named record;
        last_from public.student_last_name_from;
        father_name text;
        father_source public.father_name_source;
        effective_father text;
        father_answer text;
        father_spelling text;
        member public.sibling_group_members;
        check_verdict text;
        check_other_lead uuid;
        check_other_name text;
        typo_replaced text;
        typo_mode boolean := false;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
            raise exception 'not_permitted';
        end if;

        perform public.lock_lead_family(update_lead_details.lead_id);
        select * into lead from public.leads l where l.id = update_lead_details.lead_id for update;
        if not found then
            raise exception 'not_found';
        end if;
        perform public.assert_lead_open(lead.id);

        -- Name parts (first_name, father_first, father_middle, father_last, with
        -- optional last_name_from) build student_name and father_full_name through
        -- registration_name. last_name_from is refused without name parts. A
        -- one-box full_name change clears last_name_from; a father_full_name
        -- change leaves both student_name and last_name_from untouched (#511).
        has_parts := changes ?| array['first_name', 'father_first', 'father_middle', 'father_last'];
        if changes ? 'last_name_from' and not has_parts then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'last_name_from')::text;
        end if;

        pupil_name := lead.student_name;
        last_from := lead.last_name_from;
        father_name := lead.father_full_name;
        father_source := lead.father_full_name_source;

        if has_parts then
            if changes ? 'full_name' then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'student_name')::text;
            end if;
            if changes ? 'father_full_name' then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'father_full_name')::text;
            end if;
            select * into named from public.registration_name(changes, null);
            pupil_name := named.student_name;
            last_from := public.registration_last_name_from(changes, null);
            father_name := named.father_full_name;
            father_source := case
                when father_name is not distinct from lead.father_full_name
                     and lead.father_full_name_source in ('entered', 'edited', 'typo_confirmed')
                    then lead.father_full_name_source
                else 'edited'
            end;
            effective_father := father_name;
        else
            if changes ? 'full_name' then
                pupil_name := btrim(coalesce(changes ->> 'full_name', ''));
                if pupil_name = '' then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'student_name')::text;
                end if;
                if pupil_name is distinct from lead.student_name then
                    last_from := null;
                end if;
            end if;

            -- The father's full name (#301). Left out, it stays, or follows a
            -- corrected student name while it was derived or backfilled (the
            -- derive trigger does that on the update below).
            if changes ? 'father_full_name' then
                father_name := public.clean_father_name(changes ->> 'father_full_name');
                if father_name is null or char_length(father_name) > 200 then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'father_full_name')::text;
                end if;
                father_source := case
                    when father_name is not distinct from lead.father_full_name
                         and lead.father_full_name_source in ('edited', 'typo_confirmed')
                        then lead.father_full_name_source
                    else 'edited'
                end;
                effective_father := father_name;
            elsif pupil_name is distinct from lead.student_name and lead.father_full_name_source in ('derived', 'backfilled') then
                effective_father := public.derive_father_full_name(pupil_name);
            else
                effective_father := lead.father_full_name;
            end if;
        end if;

        student_class := lead.class_name;
        if changes ? 'class_name' then
            begin
                student_class := (changes ->> 'class_name')::public.lead_class;
            exception when invalid_text_representation then
                student_class := null;
            end;
            if student_class is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'class_name')::text;
            end if;
        end if;

        student_year := lead.enrollment_year;
        if changes ? 'enrollment_year' then
            begin
                student_year := (changes ->> 'enrollment_year')::integer;
            exception when invalid_text_representation or numeric_value_out_of_range then
                student_year := null;
            end;
            if student_year is null
               or (student_year <> lead.enrollment_year and student_year not between this_year and this_year + 2) then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'enrollment_year')::text;
            end if;
        end if;

        if lead.current_student and (student_class <> lead.class_name or student_year <> lead.enrollment_year) then
            raise exception 'not_permitted';
        end if;

        student_boarding := lead.day_or_boarding;
        if changes ? 'day_or_boarding' then
            begin
                student_boarding := (changes ->> 'day_or_boarding')::public.day_or_boarding;
            exception when invalid_text_representation then
                student_boarding := null;
            end;
            if student_boarding is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'day_or_boarding')::text;
            end if;
        end if;

        -- Boy or girl: staff may give or correct it, never clear it.
        student_gender := lead.gender;
        if changes ? 'gender' then
            student_gender := public.student_gender_of(changes -> 'gender', null);
            if student_gender is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'gender')::text;
            end if;
        end if;

        brought_name := lead.brought_by_name;
        if changes ? 'brought_by_name' then
            brought_name := nullif(btrim(coalesce(changes ->> 'brought_by_name', '')), '');
            if char_length(brought_name) > 120 then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'brought_by_name')::text;
            end if;
        end if;

        brought_phone := lead.brought_by_phone;
        if changes ? 'brought_by_phone' then
            brought_phone := nullif(btrim(coalesce(changes ->> 'brought_by_phone', '')), '');
            if brought_phone is not null then
                brought_phone := public.normalize_phone(brought_phone);
                if brought_phone is null then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'brought_by_phone')::text;
                end if;
            end if;
        end if;

        brought_relationship := lead.brought_by_relationship;
        if changes ? 'brought_by_relationship' then
            brought_relationship := nullif(btrim(coalesce(changes ->> 'brought_by_relationship', '')), '');
            if char_length(brought_relationship) > 60 then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'brought_by_relationship')::text;
            end if;
        end if;

        if brought_name is null and (brought_phone is not null or brought_relationship is not null) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'brought_by_name')::text;
        end if;

        school_name := lead.previous_school_name;
        if changes ? 'previous_school_name' then
            school_name := nullif(btrim(coalesce(changes ->> 'previous_school_name', '')), '');
            if char_length(school_name) not between 2 and 120 then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'previous_school_name')::text;
            end if;
        end if;

        school_type := lead.previous_school_type;
        if changes ? 'previous_school_type' then
            if nullif(btrim(coalesce(changes ->> 'previous_school_type', '')), '') is null then
                school_type := null;
            else
                begin
                    school_type := (changes ->> 'previous_school_type')::public.previous_school_type;
                exception when invalid_text_representation then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'previous_school_type')::text;
                end;
            end if;
        end if;

        school_region := lead.previous_school_region;
        if changes ? 'previous_school_region' then
            if nullif(btrim(coalesce(changes ->> 'previous_school_region', '')), '') is null then
                school_region := null;
            else
                school_region := public.previous_school_region(changes ->> 'previous_school_region');
                if school_region is null then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'previous_school_region')::text;
                end if;
            end if;
        end if;

        school_not_known := lead.previous_school_not_known;
        if changes ? 'previous_school_not_known' then
            if jsonb_typeof(changes -> 'previous_school_not_known') is distinct from 'boolean' then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'previous_school_not_known')::text;
            end if;
            school_not_known := (changes ->> 'previous_school_not_known')::boolean;
        end if;

        if school_not_known and (school_name is not null or school_type is not null or school_region is not null) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'previous_school_not_known')::text;
        end if;
        if school_name is not null or school_type is not null or school_region is not null then
            if school_name is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'previous_school_name')::text;
            elsif school_type is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'previous_school_type')::text;
            elsif school_region is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'previous_school_region')::text;
            end if;
        end if;

        -- The country of a school Outside Tanzania (#511): kept while the
        -- region stays Outside Tanzania, also when an empty one is sent;
        -- cleared with any other region or Not known yet. A country with any
        -- other region, or off the list, is refused.
        school_country := lead.previous_school_country;
        if changes ? 'previous_school_country' then
            if nullif(btrim(coalesce(changes ->> 'previous_school_country', '')), '') is not null then
                school_country := public.previous_school_country(changes ->> 'previous_school_country');
                if school_country is null or school_region is distinct from 'Outside Tanzania' then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'previous_school_country')::text;
                end if;
            end if;
        end if;
        if school_region is distinct from 'Outside Tanzania' then
            school_country := null;
        end if;
        -- #511, PR 2: a school entered, or with its name or region changed,
        -- Outside Tanzania needs its country sent: the stored one is not kept for
        -- another school. Private or public alone keeps the stored country, and a
        -- school saved before the country list, unchanged, stays valid without one.
        if (upper(public.clean_name_part(school_name)) is distinct from upper(public.clean_name_part(lead.previous_school_name))
            or school_region is distinct from lead.previous_school_region)
           and nullif(btrim(coalesce(changes ->> 'previous_school_country', '')), '') is null then
            school_country := null;
            if school_region = 'Outside Tanzania' then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'previous_school_country')::text;
            end if;
        end if;

        father_answer := nullif(btrim(coalesce(changes ->> 'father_name_answer', '')), '');
        if father_answer is not null and father_answer not in ('typo', 'different') then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'father_name_answer')::text;
        end if;

        -- A new name must not make this child a duplicate of another lead, a
        -- brother or sister on the same contact included.
        if public.normalize_student_name(pupil_name) <> lead.student_name_key and lead.guardian_contact_id is not null then
            select * into contact from public.guardian_contacts g where g.id = lead.guardian_contact_id for share;
            phones := array[contact.phone, contact.whatsapp];
            perform public.lock_lead_phones(phones);
            match := public.find_duplicate_lead(public.normalize_student_name(pupil_name), phones, lead.id);
            if match.id is not null then
                return public.duplicate_result(match);
            end if;
        end if;

        -- A member that counts by its name, about to get a name close to its
        -- group's: the typing-mistake question first (S5, R36).
        select * into member from public.sibling_group_members m where m.lead_id = lead.id;
        if member.group_id is not null and not member.legacy and member.basis in ('matched', 'typo_confirmed')
           and public.father_name_match(lead.father_full_name, effective_father) is distinct from 'same' then
            select c.verdict, c.other_lead_id, c.other_name into check_verdict, check_other_lead, check_other_name
            from public.sibling_name_check(lead.id, effective_father, member.group_id) c;
        end if;
        if check_verdict = 'close' then
            if father_answer is null then
                raise exception 'father_name_question' using detail = jsonb_build_object(
                    'father_full_name', effective_father,
                    'sibling_lead_id', check_other_lead,
                    'sibling_father_full_name', check_other_name
                )::text;
            elsif father_answer = 'typo' then
                father_spelling := public.clean_father_name(changes ->> 'father_name_spelling');
                if father_spelling is null
                   or not (public.father_name_match(father_spelling, effective_father) = 'same'
                           or public.father_name_match(father_spelling, check_other_name) = 'same') then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'father_name_spelling')::text;
                end if;
                typo_replaced := case when public.father_name_match(father_spelling, effective_father) = 'same'
                                      then check_other_name else effective_father end;
                father_name := father_spelling;
                father_source := 'typo_confirmed';
                typo_mode := true;
            end if;
        elsif father_answer is not null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'father_name_answer')::text;
        end if;

        if typo_mode then
            perform set_config('app.sibling_typo_group', member.group_id::text, true);
        end if;

        update public.leads l
        set student_name = pupil_name,
            class_name = student_class,
            enrollment_year = student_year,
            day_or_boarding = student_boarding,
            gender = student_gender,
            brought_by_name = brought_name,
            brought_by_phone = brought_phone,
            brought_by_relationship = brought_relationship,
            previous_school_name = school_name,
            previous_school_type = school_type,
            previous_school_region = school_region,
            previous_school_not_known = school_not_known,
            previous_school_country = school_country,
            last_name_from = last_from,
            father_full_name = father_name,
            father_full_name_source = father_source
        where l.id = lead.id;

        if typo_mode then
            perform public.write_typo_spelling(member.group_id, father_spelling, typo_replaced);
            update public.sibling_group_members m
            set basis = 'typo_confirmed', cause = 'father_name', updated_at = now()
            where m.id = member.id and m.basis is distinct from 'typo_confirmed';
        end if;

        return jsonb_build_object('result', 'updated');
    end;
    $fn$;

    -- approve_reopening_request, as 20261211200100 made it: a removed
    -- current student comes back to enrol with no interview, whatever the
    -- caller chose.
    create or replace function public.approve_reopening_request(request_id uuid, enrol_without_retake boolean default null)
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        request public.reopening_requests;
        target public.leads;
        staff_id uuid;
        was_declined boolean;
        status_before public.lead_status;
        restored public.lead_status;
        retake_applies boolean;
        earlier_override text;
        retake_choice boolean := approve_reopening_request.enrol_without_retake;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('reopenings.approve') then
            raise exception 'not_permitted';
        end if;

        -- The Family lock first (#298): reopening recomputes the lead under this
        -- lock, and a contact correction takes it before the contact's leads, so
        -- taking it after the lead's row lock could deadlock. A request never
        -- changes lead, so its lead is read before the request is locked.
        perform public.lock_lead_family(
            (select r.lead_id from public.reopening_requests r where r.id = approve_reopening_request.request_id)
        );

        -- Locked, so an approval, a rejection and a withdrawal at the same moment
        -- take the request out of Pending once.
        select * into request from public.reopening_requests r where r.id = approve_reopening_request.request_id for update;
        if not found then
            raise exception 'not_found';
        end if;

        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        -- A current student never retakes an interview (#581).
        if (select l.current_student from public.leads l where l.id = request.lead_id) then
            retake_choice := true;
        end if;

        if request.state <> 'pending' then
            -- The same approval again, as a retried click sends: already done.
            if request.state = 'approved'
               and request.decided_by = staff_id
               and request.enrol_without_retake is not distinct from retake_choice then
                return;
            end if;
            raise exception 'not_pending';
        end if;

        -- Locked, so a mark or a payment recompute on the lead waits for this.
        select * into target from public.leads l where l.id = request.lead_id for update;

        was_declined := target.status = 'Declined';
        if was_declined then
            -- A lead declined before declines recorded the earlier status goes
            -- back to the earliest status its Visit date allows.
            status_before := coalesce(
                target.status_before_decline,
                case when target.visit_date is null then 'Applied' else 'Visited' end::public.lead_status
            );
            restored := case when status_before = 'Enrolled' then 'Interviewed' else status_before end;
        else
            restored := target.status;
        end if;

        retake_applies := was_declined and status_before in ('Interviewed', 'Enrolled');
        if target.current_student and not retake_applies then
            retake_choice := null;
        end if;
        if retake_applies is distinct from (retake_choice is not null) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'enrol_without_retake')::text;
        end if;

        earlier_override := coalesce(current_setting('app.lead_lifecycle_override', true), '');
        perform public.set_lead_lifecycle_override('reopen');

        update public.leads l
        set status = restored,
            declined_reason = null,
            declined_explanation = null,
            declined_at = null,
            declined_by = null,
            status_before_decline = null,
            initially_declined = l.initially_declined or was_declined,
            closure = null,
            closure_reason = null,
            closure_note = null,
            closed_at = null,
            closed_by = null
        where l.id = target.id;

        perform set_config('app.lead_lifecycle_override', earlier_override, true);

        update public.reopening_requests r
        set state = 'approved',
            decided_by = staff_id,
            decided_at = now(),
            enrol_without_retake = retake_choice,
            lead_was_declined = was_declined,
            restored_status = restored
        where r.id = request.id;
    end;
    $$;

    -- lead_group_invitation, as 20261117110200 made it: a current student
    -- is offered no invitation.
    create or replace function public.lead_group_invitation(lead_id uuid)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $$
    declare
        lead_row public.leads;
        current_url text;
        blocked text;
        can_send boolean := public.has_permission('leads.edit');
        offered record;
        channel text;
        phone text;
        latest record;
        latest_json jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'forbidden';
        end if;

        select * into lead_row from public.leads l where l.id = lead_group_invitation.lead_id;
        if not found then
            raise exception 'not-found';
        end if;

        select g.url into current_url from public.whatsapp_group_links g where g.enrollment_year = lead_row.enrollment_year;

        if lead_row.status = 'Declined' or lead_row.closure is not null then
            blocked := 'lead_closed';
        elsif lead_row.current_student then
            blocked := 'current_student';
        elsif lead_row.status = 'Applied' then
            blocked := 'not_visited';
        elsif current_url is null then
            blocked := 'no_link';
        end if;

        if blocked is null and can_send then
            select * into offered from public.result_release_channel(lead_row.id);
            if offered.channel = 'whatsapp' then
                channel := case when offered.number_used = 'whatsapp' then 'whatsapp' else 'phone' end;
                phone := offered.phone;
            else
                channel := 'copy';
            end if;
        end if;

        select i.*, s.full_name as sent_by_name
        into latest
        from public.whatsapp_group_invitations i
        left join public.staff_members s on s.id = i.sent_by
        where i.lead_id = lead_row.id or i.sibling_lead_ids @> array[lead_row.id]
        order by i.sent_at desc, i.id desc
        limit 1;

        if found then
            latest_json := jsonb_build_object(
                'sent_at', latest.sent_at,
                'sent_by', latest.sent_by_name,
                'enrollment_year', latest.enrollment_year,
                'channel', latest.channel,
                'from_lead_id', latest.lead_id,
                -- The other children the invitation covered, oldest lead first:
                -- the lead it was sent from, then its siblings, without this one.
                'with_names', (
                    select coalesce(jsonb_agg(c.student_name order by c.ord), '[]'::jsonb)
                    from (
                        select l.student_name, x.ord
                        from unnest(array[latest.lead_id] || latest.sibling_lead_ids) with ordinality as x (id, ord)
                        join public.leads l on l.id = x.id
                        where x.id <> lead_row.id
                    ) c
                ),
                'earlier_link', latest.url is distinct from (
                    select g.url from public.whatsapp_group_links g where g.enrollment_year = latest.enrollment_year
                )
            );
        end if;

        return jsonb_build_object(
            'enrollment_year', lead_row.enrollment_year,
            'blocked', blocked,
            'can_send', can_send,
            'url', current_url,
            'channel', channel,
            'phone', phone,
            'latest', latest_json
        );
    end;
    $$;

    -- send_group_invitation, as 20261117110200 made it: a current student
    -- is sent no invitation, and a brother's or sister's invitation does
    -- not count them.
    create or replace function public.send_group_invitation(lead_id uuid, method text, link_year integer, link_seen text, template_version text)
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
        lead_row public.leads;
        contact public.guardian_contacts;
        current_url text;
        offered record;
        used text;
        siblings uuid[];
        staff_id uuid;
        invitation_id uuid;
    begin
        -- Both: sending needs leads.edit, and the reply carries the family's
        -- number and sibling IDs, which only leads.view may read.
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('leads.edit')
           or not public.has_permission('leads.view') then
            raise exception 'forbidden';
        end if;
        if send_group_invitation.method is null or send_group_invitation.method not in ('link', 'copy') then
            raise exception 'invalid_method';
        end if;
        if send_group_invitation.template_version is null
           or send_group_invitation.template_version !~ '^group_invitation_v[0-9]+$' then
            raise exception 'invalid_template';
        end if;

        select * into lead_row from public.leads l where l.id = send_group_invitation.lead_id for share;
        if not found then
            raise exception 'not-found';
        end if;
        perform public.assert_lead_open(lead_row.id);
        if lead_row.current_student then
            raise exception 'forbidden';
        end if;
        if lead_row.status = 'Applied' then
            raise exception 'not_visited';
        end if;

        select g.url into current_url
        from public.whatsapp_group_links g
        where g.enrollment_year = lead_row.enrollment_year
        for share;
        if current_url is null then
            raise exception 'no_link';
        end if;
        if lead_row.enrollment_year is distinct from send_group_invitation.link_year
           or current_url is distinct from send_group_invitation.link_seen then
            raise exception 'stale_link';
        end if;

        select * into contact from public.guardian_contacts c where c.id = lead_row.guardian_contact_id for share;

        if send_group_invitation.method = 'link' then
            select * into offered from public.result_release_channel(lead_row.id);
            if offered.channel is distinct from 'whatsapp' then
                raise exception 'no_whatsapp_number';
            end if;
            used := case when offered.number_used = 'whatsapp' then 'whatsapp' else 'phone' end;
        else
            used := 'copy';
        end if;

        select coalesce(array_agg(s.id order by s.created_at, s.id), '{}') into siblings
        from public.leads s
        where contact.pending_family_match_id is null
          and s.guardian_contact_id = contact.id
          and s.id <> lead_row.id
          and not s.current_student
          and s.enrollment_year = lead_row.enrollment_year;

        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        insert into public.whatsapp_group_invitations
            (lead_id, enrollment_year, url, template_version, channel, sibling_lead_ids, sent_by)
        values
            (lead_row.id, lead_row.enrollment_year, current_url, send_group_invitation.template_version, used, siblings, staff_id)
        returning id into invitation_id;

        return jsonb_build_object(
            'id', invitation_id,
            'channel', used,
            -- The number the wa.me link opens, without copying it into the row.
            'phone', case used when 'whatsapp' then contact.whatsapp when 'phone' then contact.phone end,
            'url', current_url,
            'enrollment_year', lead_row.enrollment_year,
            'sibling_lead_ids', to_jsonb(siblings)
        );
    end;
    $$;

    -- remove_current_student(lead): the student left the school. Declined,
    -- with the reason Other and "Left the school"; the seat is freed at
    -- commit and a waiting child takes it. Refused with `has_payments` once a
    -- school-fee payment counts for them: a refund is not built yet. Undone
    -- through a reopening request.
    create function public.remove_current_student(lead_id uuid)
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        target public.leads;
        staff_id uuid;
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('current_students.manage')
           or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;

        -- The Family lock before the row, as decline_lead takes them.
        perform public.lock_lead_family(remove_current_student.lead_id);
        select * into target from public.leads l where l.id = remove_current_student.lead_id for update;
        if not found or not target.current_student then
            raise exception 'not_found';
        end if;
        perform public.assert_lead_open(target.id);
        if exists (select 1 from public.effective_school_fee_payments(target.id)) then
            raise exception 'has_payments';
        end if;

        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        perform set_config('app.current_student_path', 'remove', true);
        update public.leads l
        set status = 'Declined',
            declined_reason = 'Other',
            declined_explanation = 'Left the school',
            declined_at = now(),
            declined_by = staff_id,
            status_before_decline = target.status
        where l.id = target.id;
        perform set_config('app.current_student_path', '', true);
    end;
    $fn$;
    revoke execute on function public.remove_current_student(uuid) from public, anon, authenticated, service_role;
    grant execute on function public.remove_current_student(uuid) to authenticated;

    -- move_current_student(lead, class): the student repeats a class or skips
    -- one. The fee follows the new class, the old class's seat is freed at
    -- commit and the new class places the child or has them wait.
    create function public.move_current_student(lead_id uuid, class_name text)
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        target public.leads;
        new_class public.lead_class;
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('current_students.manage')
           or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;
        begin
            new_class := move_current_student.class_name::public.lead_class;
        exception when invalid_text_representation then
            new_class := null;
        end;
        if new_class is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'class_name')::text;
        end if;

        perform public.lock_lead_family(move_current_student.lead_id);
        select * into target from public.leads l where l.id = move_current_student.lead_id for update;
        if not found or not target.current_student then
            raise exception 'not_found';
        end if;
        perform public.assert_lead_open(target.id);
        if new_class = target.class_name then
            raise exception 'no_change';
        end if;

        -- The update's trigger recomputes the fee, which queues the seat.
        perform set_config('app.current_student_path', 'move', true);
        update public.leads l set class_name = new_class where l.id = target.id;
        perform set_config('app.current_student_path', '', true);
    end;
    $fn$;
    revoke execute on function public.move_current_student(uuid, text) from public, anon, authenticated, service_role;
    grant execute on function public.move_current_student(uuid, text) to authenticated;

    -- -----------------------------------------------------------------------
    -- 5. The Occupied seat.
    -- -----------------------------------------------------------------------

    -- class_seat_holders, as 20270107100100 made it: a current student
    -- holds a seat with no payment, and ranks before every new student.
    -- Same columns.
    create or replace function public.class_seat_holders(schedule_year integer, class public.lead_class)
    returns table (lead_id uuid, gender public.student_gender, place bigint)
    language sql
    stable
    set search_path = ''
    as $fn$
        select l.id, l.gender,
               row_number() over (
                   order by l.current_student desc, seat.priority desc nulls last, seat.reached_on nulls last, l.admission_number
               )
        from public.leads l
        cross join lateral public.lead_seat_priority(l.id) seat
        where l.enrollment_year = class_seat_holders.schedule_year
          and l.class_name = class_seat_holders.class
          and l.status <> 'Declined'
          and (l.current_student
               or (l.id in (select p.lead_id from public.school_fee_payments p) and seat.priority is not null));
    $fn$;

    -- seat_holders, as 20261026900600 made it: with current students, whose
    -- priority is empty until they pay. Same columns.
    create or replace function public.seat_holders(schedule_year integer)
    returns table (
        lead_id uuid,
        admission_number text,
        student_name text,
        class_name public.lead_class,
        day_or_boarding public.day_or_boarding,
        closure public.lead_closure,
        priority public.seat_priority,
        reached_on date
    )
    language sql
    stable
    set search_path = ''
    as $$
        select l.id, l.admission_number, l.student_name, l.class_name, l.day_or_boarding, l.closure,
               seat.priority, seat.reached_on
        from public.leads l
        cross join lateral public.lead_seat_priority(l.id) seat
        where l.enrollment_year = seat_holders.schedule_year
          and l.status <> 'Declined'
          and (l.current_student
               or (l.id in (select p.lead_id from public.school_fee_payments p) and seat.priority is not null));
    $$;

    -- The free seats of each stream of a class once every child who holds a
    -- seat there and is not placed has taken theirs, in the order the sync
    -- serves them; null when the class has no streams. `leaving_out` is a
    -- child who must not count against their own seat. stream_fit, as
    -- 20270107100100 made it, kept this loop inside; it is its own function so
    -- that anything that foresees seats for several children starts from the
    -- same answer. Reads only; meaningful under the seat lock.
    create function public.free_seats_after_waiting(schedule_year integer, class public.lead_class, leaving_out uuid)
    returns jsonb
    language plpgsql
    stable
    set search_path = ''
    as $fn$
    declare
        free_seats jsonb;
        holder record;
        target uuid;
    begin
        select jsonb_object_agg(s.id::text, s.seats - (
                   select count(*) from public.seat_placements p where p.stream_id = s.id
               ))
        into free_seats
        from public.streams s
        where s.enrollment_year = schedule_year and s.class_name = class;
        if free_seats is null then
            return null;
        end if;

        -- The sync's order (reconcile_class_seats, step 3): current students,
        -- then the children already waiting, then the rest. A request's retry
        -- is no turn.
        for holder in
            select h.lead_id, h.gender, hl.moved_up_from_label as label
            from public.class_seat_holders(schedule_year, class) h
            join public.leads hl on hl.id = h.lead_id
            left join public.seat_placements p on p.lead_id = h.lead_id
            where p.stream_id is null and h.lead_id is distinct from leaving_out
            order by hl.current_student desc, coalesce(
                exists (
                    select 1 from public.seat_sync_queue q
                    where q.retry and not q.for_request
                      and q.lead_id = h.lead_id and q.retry_year = schedule_year and q.retry_class = class
                )
                or (p.waiting_year = schedule_year and p.waiting_class = class),
                false
            ) desc,
            h.place
        loop
            select s.id into target
            from public.streams s
            where s.enrollment_year = schedule_year and s.class_name = class
              and public.stream_takes_child(s.takes, holder.gender)
              and (free_seats ->> s.id::text)::integer > 0
            order by coalesce(lower(s.label) = lower(holder.label), false) desc, s.position
            limit 1;
            if target is not null then
                free_seats := jsonb_set(free_seats, array[target::text], to_jsonb((free_seats ->> target::text)::integer - 1));
            end if;
        end loop;
        return free_seats;
    end;
    $fn$;
    revoke execute on function public.free_seats_after_waiting(integer, public.lead_class, uuid)
        from public, anon, authenticated, service_role;

    -- stream_fit, as 20270107100100 made it, reading the free seats from
    -- free_seats_after_waiting: the children already waiting take theirs first,
    -- each trying the stream with their old label, and so does the child
    -- asking.
    create or replace function public.stream_fit(
        schedule_year integer,
        class public.lead_class,
        gender public.student_gender,
        any_child boolean,
        leaving_out uuid
    )
    returns uuid
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        free_seats jsonb := public.free_seats_after_waiting(schedule_year, class, leaving_out);
        target uuid;
        own_label text;
    begin
        if free_seats is null then
            return null;
        end if;
        select l.moved_up_from_label into own_label from public.leads l where l.id = leaving_out;
        select s.id into target
        from public.streams s
        where s.enrollment_year = schedule_year and s.class_name = class
          and (any_child or public.stream_takes_child(s.takes, gender))
          and (free_seats ->> s.id::text)::integer > 0
        order by coalesce(lower(s.label) = lower(own_label), false) desc, s.position
        limit 1;
        return target;
    end;
    $fn$;

    -- reconcile_class_seats, as 20270107100100 made it: a holder's
    -- candidate streams start with the one labelled as their old stream (no
    -- label and another case never match); stream_fit, lead_gender_outlook
    -- and the Seats screen's afterQueue keep the same order.
    create or replace function public.reconcile_class_seats(
        schedule_year integer,
        class public.lead_class,
        causes jsonb,
        default_cause text,
        retried text[]
    )
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        free_seats jsonb := '{}'::jsonb;
        holder record;
        placed record;
        stale record;
        target uuid;
        settled uuid[] := '{}';
        why text;
        this_xact xid8 := pg_current_xact_id();
        holders jsonb;
    begin
        if not exists (
            select 1 from public.streams s
            where s.enrollment_year = schedule_year and s.class_name = class
        ) then
            -- No streams here: no seats to give, and nobody waits here.
            for stale in
                select p.lead_id from public.seat_placements p
                where p.waiting_year = schedule_year and p.waiting_class = class
            loop
                if not public.set_seat_placement(stale.lead_id, null, null, null,
                        coalesce(causes ->> stale.lead_id::text, default_cause)) then
                    perform public.queue_seat_retry(stale.lead_id, schedule_year, class);
                end if;
            end loop;
            perform public.resolve_stream_requests(schedule_year, class);
            return;
        end if;

        select coalesce(jsonb_agg(jsonb_build_object(
                   'lead_id', h.lead_id, 'gender', h.gender, 'place', h.place, 'label', l.moved_up_from_label,
                   'is_current', l.current_student
               )), '[]'::jsonb)
        into holders
        from public.class_seat_holders(schedule_year, class) h
        join public.leads l on l.id = h.lead_id;

        -- 1. Seats no longer held, or in a stream that no longer takes the child.
        for placed in
            select p.lead_id, s.takes, h.lead_id is not null as holds, h.gender
            from public.seat_placements p
            join public.streams s on s.id = p.stream_id
            left join jsonb_to_recordset(holders) as h (lead_id uuid, gender public.student_gender, place bigint) on h.lead_id = p.lead_id
            where s.enrollment_year = schedule_year and s.class_name = class
            order by p.lead_id
        loop
            if placed.holds and public.stream_takes_child(placed.takes, placed.gender) then
                settled := settled || placed.lead_id;
            elsif not public.set_seat_placement(placed.lead_id, null, null, null,
                    case when placed.holds then 'gender'
                         else coalesce(causes ->> placed.lead_id::text, default_cause) end) then
                -- Busy: the seat stays counted until the retry clears it.
                settled := settled || placed.lead_id;
                perform public.queue_seat_retry(placed.lead_id, schedule_year, class);
            end if;
        end loop;

        -- 2. Waiting here, but no longer holding a seat here.
        for stale in
            select p.lead_id from public.seat_placements p
            where p.waiting_year = schedule_year and p.waiting_class = class
              and not exists (
                  select 1 from jsonb_to_recordset(holders) as h (lead_id uuid, gender public.student_gender, place bigint)
                  where h.lead_id = p.lead_id
              )
        loop
            if not public.set_seat_placement(stale.lead_id, null, null, null,
                    coalesce(causes ->> stale.lead_id::text, default_cause)) then
                perform public.queue_seat_retry(stale.lead_id, schedule_year, class);
            end if;
        end loop;

        select coalesce(jsonb_object_agg(s.id::text, s.seats - (
                   select count(*) from public.seat_placements p where p.stream_id = s.id
               )), '{}'::jsonb)
        into free_seats
        from public.streams s
        where s.enrollment_year = schedule_year and s.class_name = class;

        -- 3. Children already waiting here first, then the rest; each group
        -- in rank order.
        for holder in
            select h.lead_id, h.gender, h.label
            from jsonb_to_recordset(holders) as h (
                lead_id uuid, gender public.student_gender, place bigint, label text, is_current boolean
            )
            left join public.seat_placements p on p.lead_id = h.lead_id
            where not (h.lead_id = any (settled))
            -- coalesce: a child with no row has no waiting, and a null
            -- would sort first under desc. A current student comes before
            -- every new student, one already waiting included (#581): a desk
            -- that opens as a current student loses theirs is theirs.
            order by h.is_current desc, coalesce(
                (h.lead_id::text || '|' || schedule_year || '|' || class) = any (coalesce(retried, '{}'))
                or exists (
                    select 1 from public.seat_sync_queue q
                    where q.retry and not q.for_request
                      and q.lead_id = h.lead_id and q.retry_year = schedule_year and q.retry_class = class
                )
                or (p.waiting_year = schedule_year and p.waiting_class = class and p.waiting_xid <> this_xact),
                false
            ) desc,
            h.place
        loop
            why := coalesce(causes ->> holder.lead_id::text, default_cause);
            select s.id into target
            from public.streams s
            where s.enrollment_year = schedule_year and s.class_name = class
              and public.stream_takes_child(s.takes, holder.gender)
              and (free_seats ->> s.id::text)::integer > 0
            order by coalesce(lower(s.label) = lower(holder.label), false) desc, s.position
            limit 1;

            if target is not null then
                -- The seat is counted as taken whether or not the row was
                -- free, so a busy child is never passed.
                free_seats := jsonb_set(free_seats, array[target::text], to_jsonb((free_seats ->> target::text)::integer - 1));
            end if;
            if not public.set_seat_placement(
                holder.lead_id, target,
                case when target is null then schedule_year end,
                case when target is null then class end,
                why
            ) then
                perform public.queue_seat_retry(holder.lead_id, schedule_year, class);
            end if;
        end loop;

        -- Requests its seats now answer (slice 4b).
        perform public.resolve_stream_requests(schedule_year, class);
    end;
    $fn$;

    -- lead_gender_outlook, as 20270110100100 made it: the same order as the
    -- sync: current students first, and the stream with the old label
    -- first.
    create or replace function public.lead_gender_outlook(lead_id uuid, gender public.student_gender)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        child public.leads;
        placed public.streams;
        fit public.streams;
        moves boolean := false;
        free_seats jsonb;
        holder record;
        target uuid;
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('leads.view')
           or not public.has_permission('leads.edit') then
            raise exception 'forbidden';
        end if;
        select * into child from public.leads l where l.id = lead_gender_outlook.lead_id;
        if not found then
            raise exception 'not_found';
        end if;

        if public.seat_mode() = 'named' then
            select s.* into placed from public.seat_placements p join public.streams s on s.id = p.stream_id
            where p.lead_id = child.id;
        end if;
        if placed.id is not null and not public.stream_takes_child(placed.takes, lead_gender_outlook.gender) then
            moves := true;
            -- Free seats with the child's own seat given back.
            select jsonb_object_agg(s.id::text, s.seats - (
                       select count(*) from public.seat_placements p where p.stream_id = s.id
                   ) + case when s.id = placed.id then 1 else 0 end)
            into free_seats
            from public.streams s
            where s.enrollment_year = child.enrollment_year and s.class_name = child.class_name;

            -- reconcile_class_seats' step 3: children already waiting here
            -- first, then the rest, each in rank order; the child, unplaced by
            -- the correction, is one of the rest.
            for holder in
                select h.lead_id, hl.moved_up_from_label as label,
                       case when h.lead_id = child.id then lead_gender_outlook.gender else h.gender end as gender
                from public.class_seat_holders(child.enrollment_year, child.class_name) h
                join public.leads hl on hl.id = h.lead_id
                left join public.seat_placements p on p.lead_id = h.lead_id
                where p.stream_id is null or h.lead_id = child.id
                order by hl.current_student desc, coalesce(
                    h.lead_id <> child.id and (
                        exists (
                            select 1 from public.seat_sync_queue q
                            where q.retry and not q.for_request
                              and q.lead_id = h.lead_id and q.retry_year = child.enrollment_year and q.retry_class = child.class_name
                        )
                        or (p.waiting_year = child.enrollment_year and p.waiting_class = child.class_name)
                    ),
                    false
                ) desc,
                h.place
            loop
                select s.id into target
                from public.streams s
                where s.enrollment_year = child.enrollment_year and s.class_name = child.class_name
                  and public.stream_takes_child(s.takes, holder.gender)
                  and (free_seats ->> s.id::text)::integer > 0
                order by coalesce(lower(s.label) = lower(holder.label), false) desc, s.position
                limit 1;
                if holder.lead_id = child.id then
                    select s.* into fit from public.streams s where s.id = target;
                    exit;
                end if;
                if target is not null then
                    free_seats := jsonb_set(free_seats, array[target::text], to_jsonb((free_seats ->> target::text)::integer - 1));
                end if;
            end loop;
        end if;

        return jsonb_build_object(
            'placed', case when placed.id is null then null else jsonb_build_object(
                'id', placed.id, 'class_name', placed.class_name, 'label', placed.label, 'takes', placed.takes
            ) end,
            'moves', moves,
            'would_take', case when fit.id is null then null else jsonb_build_object(
                'id', fit.id, 'class_name', fit.class_name, 'label', fit.label, 'takes', fit.takes
            ) end
        );
    end;
    $fn$;

    -- payment_needs_stream, as 20270107100100 made it: a current student's
    -- payment is never refused for want of a seat: they hold their place,
    -- placed or waiting.
    create or replace function public.payment_needs_stream(lead_id uuid)
    returns boolean
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        target public.leads;
    begin
        if public.seat_mode() <> 'named' then
            return false;
        end if;
        select * into target from public.leads l where l.id = payment_needs_stream.lead_id;
        if not found or not exists (
            select 1 from public.streams s
            where s.enrollment_year = target.enrollment_year and s.class_name = target.class_name
        ) then
            return false;
        end if;
        if target.current_student then
            return false;
        end if;
        if (select seat.priority from public.lead_seat_priority(target.id) seat) is not null
           or exists (select 1 from public.seat_placements p where p.lead_id = target.id and p.stream_id is not null) then
            return false;
        end if;
        return public.stream_fit(target.enrollment_year, target.class_name, target.gender, false, target.id) is null;
    end;
    $fn$;

    -- check_school_fee_payment, as 20270205100200 made it: a current
    -- student pays with no interview.
    create or replace function public.check_school_fee_payment(
        lead_id uuid,
        payment_type text,
        amount numeric,
        paid_on date
    )
    returns void
    language plpgsql
    stable
    set search_path = ''
    as $fn$
    declare
        current_result public.interview_result;
        current_from_import boolean;
        lead_year integer;
        from_workbook boolean;
        is_current boolean;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.record') then
            raise exception 'not_permitted';
        end if;

        select l.enrollment_year, l.imported_as_enrolled, l.current_student into lead_year, from_workbook, is_current
        from public.leads l where l.id = check_school_fee_payment.lead_id;
        if not found then
            raise exception 'not_found';
        end if;
        perform public.assert_lead_open(check_school_fee_payment.lead_id);

        select i.result, i.import_batch_id is not null into current_result, current_from_import
        from public.interviews i
        where i.lead = check_school_fee_payment.lead_id
        order by i.registered_at desc, i.serial_number desc
        limit 1;
        -- The workbook pass holds only while the current interview is still the
        -- one the import registered, with no result. A retake after a reopening,
        -- or a result recorded on the imported interview, puts the lead back
        -- under the usual rule.
        if (current_result is null or current_result not in ('Passed', 'Conditional'))
           and not is_current
           and not public.reopened_to_enrol(check_school_fee_payment.lead_id)
           and not (from_workbook and coalesce(current_from_import, false) and current_result is null) then
            raise exception 'not_passed';
        end if;

        if not exists (select 1 from public.fee_schedules s where s.enrollment_year = lead_year) then
            raise exception 'no_schedule';
        end if;

        if payment_type is null or payment_type not in (
            'full_payment', 'initial_deposit', 'first_instalment', 'second_instalment', 'third_instalment', 'fee_waived',
            'pre_form_one_fee'
        ) then
            raise exception 'invalid_type';
        end if;

        if payment_type = 'pre_form_one_fee'
           and not (select p.applies from public.lead_pre_form_one(check_school_fee_payment.lead_id) p) then
            raise exception 'not_pre_form_one';
        end if;

        if payment_type = 'fee_waived' then
            if not exists (
                select 1 from public.discount_requests r
                where r.lead_id = check_school_fee_payment.lead_id and r.kind = 'qualified_orphan' and r.state = 'granted'
            ) then
                raise exception 'not_waivable';
            end if;
            if amount is not null then
                raise exception 'amount_not_allowed';
            end if;
            if exists (
                select 1 from public.effective_school_fee_payments(check_school_fee_payment.lead_id) e
                where e.payment_type = 'fee_waived'
            ) then
                raise exception 'already_waived';
            end if;
        else
            if amount is null or amount <= 0 then
                raise exception 'amount_not_positive';
            end if;
            if amount <> trunc(amount) then
                raise exception 'amount_not_whole';
            end if;
            if amount > 2147483647 then
                raise exception 'amount_too_large';
            end if;
        end if;

        if paid_on is null then
            raise exception 'date_missing';
        end if;
        if paid_on > public.tanzania_today() then
            raise exception 'date_in_future';
        end if;

        -- Streams (#449): a school-fee payment by a child with no Seat priority
        -- and no seat, in a class and year with streams, waits for a stream that
        -- can take them. Any amount; never the Pre-Form One fee.
        if payment_type <> 'pre_form_one_fee' and public.payment_needs_stream(check_school_fee_payment.lead_id) then
            raise exception 'no_class';
        end if;
    end;
    $fn$;

    -- record_school_fee_payment, as 20270107100100 made it: a current
    -- student's first payment is not checked again for a seat: it is theirs
    -- already.
    create or replace function public.record_school_fee_payment(
        lead_id uuid,
        payment_type text,
        amount numeric,
        paid_on date,
        request_id uuid
    )
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        staff_id uuid;
        new_id uuid;
        seat record;
        earlier public.school_fee_payments;
        had_priority boolean;
        child public.leads;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.record') then
            raise exception 'not_permitted';
        end if;
        if record_school_fee_payment.request_id is null then
            raise exception 'request_missing';
        end if;
        perform public.lock_lead_family(record_school_fee_payment.lead_id);
        perform 1 from public.leads l where l.id = record_school_fee_payment.lead_id for update;

        -- A retry of a payment already recorded: hand back that payment instead
        -- of recording it again. The lead's row lock above makes two retries
        -- take turns, so the second sees the first. The same id with a different
        -- payment is a caller's mistake, refused rather than guessed at.
        select * into earlier from public.school_fee_payments p
        where p.request_id = record_school_fee_payment.request_id;
        if found then
            if earlier.lead_id <> record_school_fee_payment.lead_id
                or earlier.payment_type::text <> record_school_fee_payment.payment_type
                or earlier.amount is distinct from record_school_fee_payment.amount
                or earlier.paid_on <> record_school_fee_payment.paid_on
            then
                raise exception 'request_reused';
            end if;
            select * into seat from public.lead_seat_priority(record_school_fee_payment.lead_id);
            return jsonb_build_object(
                'payment_id', earlier.id,
                'total_paid', seat.total_paid,
                'priority', seat.priority
            );
        end if;

        perform public.check_school_fee_payment(lead_id, payment_type, amount, paid_on);
        had_priority := (select s.priority from public.lead_seat_priority(record_school_fee_payment.lead_id) s) is not null;

        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        insert into public.school_fee_payments (lead_id, payment_type, amount, paid_on, recorded_by, request_id)
        values (
            record_school_fee_payment.lead_id,
            record_school_fee_payment.payment_type::public.school_fee_payment_type,
            record_school_fee_payment.amount::integer,
            record_school_fee_payment.paid_on,
            staff_id,
            record_school_fee_payment.request_id
        )
        returning id into new_id;

        perform public.recompute_lead_fee(record_school_fee_payment.lead_id, 'payment');

        -- Streams (#449): a child who had no Seat priority is checked again after
        -- the sync, under the seat lock, so two families never both pay for the
        -- last seat. Not placed and no stream can take them: the whole payment
        -- rolls back. A payment that gives no priority is kept while a seat is
        -- free and books nothing (Q33 A).
        if not had_priority and record_school_fee_payment.payment_type <> 'pre_form_one_fee'
           and public.seat_mode() = 'named'
           and not (select l.current_student from public.leads l where l.id = record_school_fee_payment.lead_id) then
            perform public.flush_seat_queue();
            perform 1 from public.staff_members s where s.id = staff_id for key share;
            perform public.seat_lock();
            select * into child from public.leads l where l.id = record_school_fee_payment.lead_id;
            if exists (
                   select 1 from public.streams s
                   where s.enrollment_year = child.enrollment_year and s.class_name = child.class_name
               )
               and not exists (select 1 from public.seat_placements p where p.lead_id = child.id and p.stream_id is not null)
               and public.stream_fit(child.enrollment_year, child.class_name, child.gender, false, child.id) is null then
                raise exception 'no_class';
            end if;
        end if;

        select * into seat from public.lead_seat_priority(record_school_fee_payment.lead_id);

        return jsonb_build_object(
            'payment_id', new_id,
            'total_paid', seat.total_paid,
            'priority', seat.priority
        );
    end;
    $fn$;

    -- lead_seat_outlook, as 20270107100100 made it: a current student with
    -- no desk waits, payment or not; and the answer says they are one.
    create or replace function public.lead_seat_outlook(lead_id uuid)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        child public.leads;
        fee record;
        seat record;
        schedule public.fee_schedules;
        placed public.streams;
        fit public.streams;
        first_amount bigint;
        books bigint;
        books_kind text;
        has_streams boolean;
        request jsonb;
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('leads.view')
           or not public.has_permission('payments.view') then
            raise exception 'forbidden';
        end if;
        select * into child from public.leads l where l.id = lead_seat_outlook.lead_id;
        if not found then
            raise exception 'not_found';
        end if;

        select * into fee from public.lead_fee_amounts(child.id);
        select * into seat from public.lead_seat_priority(child.id);
        select * into schedule from public.fee_schedules s where s.enrollment_year = child.enrollment_year;
        if fee.has_schedule then
            first_amount := ceil(fee.school_fee::numeric * schedule.first_share / 100);
            books := least(schedule.minimum_deposit::bigint, first_amount, fee.school_fee::bigint);
            books_kind := case
                when fee.school_fee = 0 then 'waived'
                when books = schedule.minimum_deposit then 'deposit'
                when books = fee.school_fee then 'full'
                else 'first_share'
            end;
        end if;

        select exists (
            select 1 from public.streams s where s.enrollment_year = child.enrollment_year and s.class_name = child.class_name
        ) into has_streams;
        select s.* into placed from public.seat_placements p join public.streams s on s.id = p.stream_id
        where p.lead_id = child.id;
        if has_streams and placed.id is null then
            select s.* into fit from public.streams s
            where s.id = public.stream_fit(child.enrollment_year, child.class_name, child.gender, false, child.id);
        end if;

        select jsonb_build_object(
                   'id', r.id, 'need', r.need, 'requested_by_name', s.full_name, 'requested_at', r.requested_at,
                   'resolved_at', r.resolved_at
               )
        into request
        from public.stream_requests r
        join public.staff_members s on s.id = r.requested_by
        where r.lead_id = child.id
        order by r.resolved_at nulls first, r.requested_at desc
        limit 1;

        return jsonb_build_object(
            'mode', public.seat_mode(),
            'has_streams', has_streams,
            'gender', child.gender,
            'priority', seat.priority,
            'total_paid', seat.total_paid,
            'placed', case when placed.id is null then null else jsonb_build_object(
                'id', placed.id, 'class_name', placed.class_name, 'label', placed.label, 'takes', placed.takes
            ) end,
            'waiting', has_streams and placed.id is null and (seat.priority is not null or child.current_student)
                       and child.status <> 'Declined',
            'current_student', child.current_student,
            'would_take', case when fit.id is null then null else jsonb_build_object(
                'id', fit.id, 'class_name', fit.class_name, 'label', fit.label, 'takes', fit.takes
            ) end,
            'blocked', public.payment_needs_stream(child.id),
            'books_at', books,
            'books_kind', books_kind,
            'request', request
        );
    end;
    $fn$;

    -- year_streams, as 20270201100100 made it: names only for leads.view
    -- (payments.view alone opens Seats); a waiting current student has no
    -- priority yet and is marked, with the label the sync tries first.
    create or replace function public.year_streams(schedule_year integer)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        out_classes jsonb := '[]'::jsonb;
        each_class public.lead_class;
        stream_list jsonb;
        waiting jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
            raise exception 'not_permitted';
        end if;

        for each_class in
            select distinct s.class_name from public.streams s where s.enrollment_year = schedule_year order by 1
        loop
            select coalesce(jsonb_agg(jsonb_build_object(
                       'id', s.id, 'label', s.label, 'takes', s.takes, 'seats', s.seats, 'position', s.position,
                       'brought_up_from', s.brought_up_from,
                       'placed', (select count(*) from public.seat_placements p where p.stream_id = s.id),
                       'boys', (select count(*) from public.seat_placements p join public.leads l on l.id = p.lead_id
                                where p.stream_id = s.id and l.gender = 'Boy'),
                       'girls', (select count(*) from public.seat_placements p join public.leads l on l.id = p.lead_id
                                 where p.stream_id = s.id and l.gender = 'Girl')
                   ) order by s.position), '[]'::jsonb)
            into stream_list
            from public.streams s
            where s.enrollment_year = schedule_year and s.class_name = each_class;

            select coalesce(jsonb_agg(jsonb_build_object(
                       'lead_id', l.id, 'admission_number', l.admission_number,
                       'student_name', case when public.has_permission('leads.view') then l.student_name end,
                       'gender', l.gender, 'priority', sh.priority, 'reached_on', sh.reached_on, 'rank', h.place,
                       'current_student', l.current_student, 'old_label', l.moved_up_from_label
                   ) order by h.place), '[]'::jsonb)
            into waiting
            from public.class_seat_holders(schedule_year, each_class) h
            join public.leads l on l.id = h.lead_id
            join public.seat_holders(schedule_year) sh on sh.lead_id = h.lead_id
            left join public.seat_placements p on p.lead_id = h.lead_id
            where p.stream_id is null;

            out_classes := out_classes || jsonb_build_object(
                'class_name', each_class,
                'streams', stream_list,
                'free_for_boy', public.stream_fit(schedule_year, each_class, 'Boy', false, null) is not null,
                'free_for_girl', public.stream_fit(schedule_year, each_class, 'Girl', false, null) is not null,
                'free_for_any', public.stream_fit(schedule_year, each_class, null, true, null) is not null,
                'waiting', waiting
            );
        end loop;

        return jsonb_build_object(
            'mode', public.seat_mode(),
            'enrollment_year', schedule_year,
            'classes', out_classes,
            'requests', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'id', r.id, 'class_name', r.class_name, 'need', r.need,
                    'lead_id', r.lead_id,
                    'student_name', case when public.has_permission('leads.view') then l.student_name end,
                    'requested_by_name', s.full_name, 'requested_by_role', ro.name,
                    'requested_at', r.requested_at, 'resolved_at', r.resolved_at,
                    'resolved_by_stream_id', r.resolved_by_stream_id
                ) order by r.resolved_at nulls first, r.requested_at)
                from public.stream_requests r
                join public.staff_members s on s.id = r.requested_by
                left join public.roles ro on ro.id = s.role_id
                left join public.leads l on l.id = r.lead_id
                where r.enrollment_year = schedule_year
            ), '[]'::jsonb)
        );
    end;
    $fn$;

    -- year_stream_children, as 20270201100100 made it: names only for
    -- leads.view; each child comes with their Admission Number and the
    -- label the sync tries first.
    create or replace function public.year_stream_children(schedule_year integer)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        out_children jsonb := '[]'::jsonb;
        each_class public.lead_class;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('academic_years.manage') then
            raise exception 'not_permitted';
        end if;

        for each_class in
            select distinct s.class_name from public.streams s where s.enrollment_year = schedule_year order by 1
        loop
            out_children := out_children || coalesce((
                select jsonb_agg(jsonb_build_object(
                           'lead_id', l.id,
                           'student_name', case when public.has_permission('leads.view') then l.student_name end,
                           'admission_number', l.admission_number, 'old_label', l.moved_up_from_label,
                           'current_student', l.current_student, 'gender', l.gender,
                           'class_name', s.class_name, 'stream_id', s.id, 'rank', h.place
                       ) order by h.place nulls last, l.id)
                from public.streams s
                join public.seat_placements p on p.stream_id = s.id
                join public.leads l on l.id = p.lead_id
                left join public.class_seat_holders(schedule_year, each_class) h on h.lead_id = l.id
                where s.enrollment_year = schedule_year and s.class_name = each_class
            ), '[]'::jsonb);
        end loop;
        return out_children;
    end;
    $fn$;

    -- stream_seats, as 20270211810100 made it: current students are listed,
    -- first, with the kind `occupied` until a payment gives them a Seat
    -- priority. Their order among themselves is when they were placed, then
    -- the Admission Number, never what they have paid, so a payment changes
    -- a desk's kind and not its place. The columns are unchanged.
    create or replace function public.stream_seats(stream_id uuid)
    returns table (
        seat integer,
        lead_id uuid,
        admission_number text,
        student_name text,
        kind text,
        locked boolean,
        current_student boolean,
        booked_on date,
        paid bigint,
        school_fee integer
    )
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        names boolean;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
            raise exception 'not_permitted';
        end if;
        if not exists (select 1 from public.streams s where s.id = stream_seats.stream_id) then
            raise exception 'stream_not_found';
        end if;
        names := public.has_permission('leads.view');

        -- The Seat priority as lead_seat_priority reads it, from one call of
        -- lead_fee_crossings per child. A new student left in a seat for a
        -- moment after a payment is voided, with no priority, is not listed,
        -- as seat_holders leaves them out; a current student holds the seat
        -- with no priority (#581, ADR 0009).
        return query
        with crossed as (
            select l.id, l.admission_number, l.student_name, l.current_student, p.changed_at as placed_at,
                   fc.school_fee, fc.total_paid,
                   case when not fc.has_schedule or fc.payments = 0 then null
                        when fc.full_on is not null then 'Full'
                        when fc.first_on is not null then 'First instalment'
                        when fc.deposit_on is not null then 'Deposit'
                   end as priority,
                   least(fc.deposit_on, fc.first_on, fc.full_on) as booked_on,
                   (select min(e.recorded_at) from public.effective_school_fee_payments(l.id) e
                    where e.payment_type <> 'pre_form_one_fee') as first_recorded
            from public.seat_placements p
            join public.leads l on l.id = p.lead_id
            cross join lateral public.lead_fee_crossings(l.id) fc
            where p.stream_id = stream_seats.stream_id
        )
        select (row_number() over (
                   order by x.current_student desc,
                            case when x.current_student then x.placed_at end,
                            case when not x.current_student then x.booked_on end,
                            case when not x.current_student then x.first_recorded end nulls last,
                            x.admission_number
               ))::integer,
               x.id,
               x.admission_number,
               case when names then x.student_name end,
               case when x.priority = 'Deposit' then 'booked' when x.priority is null then 'occupied' else 'taken' end,
               coalesce(x.priority = 'Full', false),
               x.current_student,
               x.booked_on,
               coalesce(x.total_paid, 0)::bigint,
               x.school_fee
        from crossed x
        where x.priority is not null or x.current_student
        order by 1;
    end;
    $fn$;

    -- year_seat_figures, as 20270111100100 made it: `occupied` counts the
    -- current students who have not paid, by stream and by class.
    create or replace function public.year_seat_figures(schedule_year integer)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        out_classes jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
            raise exception 'not_permitted';
        end if;

        with holders as (
            select h.lead_id, h.class_name, h.priority, p.stream_id
            from public.seat_holders(schedule_year) h
            left join public.seat_placements p on p.lead_id = h.lead_id
        ),
        stream_rows as (
            select s.class_name,
                   jsonb_agg(jsonb_build_object(
                       'id', s.id, 'label', s.label, 'takes', s.takes, 'seats', s.seats, 'position', s.position,
                       'full', (select count(*) from holders x where x.stream_id = s.id and x.priority = 'Full'),
                       'first_instalment', (select count(*) from holders x where x.stream_id = s.id and x.priority = 'First instalment'),
                       'deposit', (select count(*) from holders x where x.stream_id = s.id and x.priority = 'Deposit'),
                       'occupied', (select count(*) from holders x where x.stream_id = s.id and x.priority is null),
                       'free', greatest(s.seats - (select count(*) from public.seat_placements p where p.stream_id = s.id), 0)
                   ) order by s.position) as streams
            from public.streams s
            where s.enrollment_year = schedule_year
            group by s.class_name
        ),
        classes as (
            select class_name from stream_rows
            union
            select class_name from holders
        )
        select coalesce(jsonb_agg(jsonb_build_object(
                   'class_name', c.class_name,
                   'streams', coalesce(r.streams, '[]'::jsonb),
                   'full', (select count(*) from holders x where x.class_name = c.class_name and x.priority = 'Full'),
                   'first_instalment', (select count(*) from holders x where x.class_name = c.class_name and x.priority = 'First instalment'),
                   'deposit', (select count(*) from holders x where x.class_name = c.class_name and x.priority = 'Deposit'),
                   'occupied', (select count(*) from holders x where x.class_name = c.class_name and x.priority is null),
                   'waiting', case when r.streams is null then 0
                                   else (select count(*) from holders x where x.class_name = c.class_name and x.stream_id is null) end
               ) order by c.class_name), '[]'::jsonb)
        into out_classes
        from classes c
        left join stream_rows r on r.class_name = c.class_name;

        return jsonb_build_object('enrollment_year', schedule_year, 'classes', out_classes);
    end;
    $fn$;

    -- -----------------------------------------------------------------------
    -- 6. Admissions lists and counts leave current students out.
    -- -----------------------------------------------------------------------

    -- home_applications_by_day, as 20270204950100 made it: a current
    -- student is no application.
    create or replace function public.home_applications_by_day(from_day date, to_day date)
    returns table (day date, application_count bigint)
    language sql
    stable
    security invoker
    set search_path = ''
    as $$
        select d.day, count(*)
        from (
            select case
                when l.import_batch_id is not null and l.visit_date is not null then l.visit_date
                else (l.created_at at time zone 'Africa/Dar_es_Salaam')::date
            end as day
            from public.leads l
            where not l.current_student
        ) d
        where d.day between home_applications_by_day.from_day and home_applications_by_day.to_day
        group by d.day;
    $$;

    -- home_chart_counts, as 20270203950100 made it: a current student is no
    -- application.
    create or replace function public.home_chart_counts(year integer)
    returns table (dimension text, bucket text, application_count bigint)
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $$
    begin
        if not public.has_permission('leads.view') then
            raise exception 'forbidden';
        end if;
        if home_chart_counts.year is null then
            raise exception 'invalid';
        end if;

        return query
            with applications as (
                select
                    l.class_name,
                    l.status,
                    to_char(
                        case
                            when l.import_batch_id is not null and l.visit_date is not null then l.visit_date
                            else (l.created_at at time zone 'Africa/Dar_es_Salaam')::date
                        end,
                        'YYYY-MM') as applied_month,
                    case
                        when l.referral_code is not null
                             and exists (select 1 from public.promo_codes p where p.code = l.referral_code)
                            then 'promo_code'
                        when l.referral_code is not null
                            then 'agent_code'
                        when exists (
                            select 1 from public.audit_log a
                            where a.table_name = 'leads'
                              and a.row_id = l.id
                              and a.action = 'insert'
                              and a.actor_kind = 'public_form')
                            then 'admission_form'
                        else 'walk_in'
                    end as source
                from public.leads l
                where l.enrollment_year = home_chart_counts.year
                  and not l.current_student
            )
            select 'month', a.applied_month, count(*) from applications a group by a.applied_month
            union all
            select 'class', a.class_name::text, count(*) from applications a group by a.class_name
            union all
            select 'status', a.status::text, count(*) from applications a group by a.status
            union all
            select 'source', a.source, count(*) from applications a group by a.source;
    end;
    $$;

    -- dashboard_count, as 20270205100200 made it: Enrolled students counts
    -- new students only (owner, 2026-11-30); the visit count leaves current
    -- students out too.
    create or replace function public.dashboard_count(metric text, period_kind text, anchor date, enrollment_year integer)
    returns bigint
    language plpgsql
    stable
    security invoker
    set search_path = ''
    as $$
    declare
        bounds record;
    begin
        if not public.has_permission('leads.view') then
            raise exception 'forbidden';
        end if;

        select * into bounds from public.dashboard_period_bounds(period_kind, anchor);

        case metric
            when 'visited_leads' then
                return (
                    select count(*)
                    from public.leads l
                    where l.visit_date is not null
                      and not l.current_student
                      and (bounds.starts is null or (l.visit_date >= bounds.starts and l.visit_date < bounds.ends))
                      and (dashboard_count.enrollment_year is null or l.enrollment_year = dashboard_count.enrollment_year)
                );
            when 'interviewed_leads', 'passed_interviews', 'conditional_interviews', 'failed_interviews' then
                return (
                    select case dashboard_count.metric
                        when 'interviewed_leads' then count(distinct i.lead)
                        when 'passed_interviews' then count(*) filter (where i.result = 'Passed')
                        when 'conditional_interviews' then count(*) filter (where i.result = 'Conditional')
                        else count(*) filter (where i.result = 'Failed')
                    end
                    from public.interviews i
                    join public.leads l on l.id = i.lead
                    where i.result is not null
                      and (bounds.starts is null or (i.interview_date >= bounds.starts and i.interview_date < bounds.ends))
                      and (dashboard_count.enrollment_year is null or l.enrollment_year = dashboard_count.enrollment_year)
                );
            when 'enrolled_students' then
                return (
                    select count(*)
                    from public.leads l
                    join public.lead_fee_profiles p on p.lead_id = l.id
                    where l.status = 'Enrolled'
                      and not l.current_student
                      and p.enrolled_on is not null
                      and (bounds.starts is null or (p.enrolled_on >= bounds.starts and p.enrolled_on < bounds.ends))
                      and (dashboard_count.enrollment_year is null or l.enrollment_year = dashboard_count.enrollment_year)
                );
            else
                raise exception 'invalid';
        end case;
    end;
    $$;

    -- dashboard_leads_by_class, as 20261015950200 made it: a current
    -- student is no application.
    create or replace function public.dashboard_leads_by_class(period_kind text, anchor date, enrollment_year integer)
    returns table (class_name public.lead_class, lead_count bigint)
    language plpgsql
    stable
    security invoker
    set search_path = ''
    as $$
    declare
        bounds record;
    begin
        if not public.has_permission('leads.view') then
            raise exception 'forbidden';
        end if;

        select * into bounds from public.dashboard_period_bounds(period_kind, anchor);

        return query
            select c.value, count(l.id)
            from unnest(enum_range(null::public.lead_class)) with ordinality as c (value, position)
            left join public.leads l
                on l.class_name = c.value
               and not l.current_student
               and (bounds.starts is null or (
                       (l.created_at at time zone 'Africa/Dar_es_Salaam')::date >= bounds.starts
                   and (l.created_at at time zone 'Africa/Dar_es_Salaam')::date < bounds.ends))
               and (dashboard_leads_by_class.enrollment_year is null
                    or l.enrollment_year = dashboard_leads_by_class.enrollment_year)
            group by c.value, c.position
            order by c.position;
    end;
    $$;

    -- open_follow_ups, as 20261226100100 made it: never a current
    -- student's. The follow-up queue, its count and Home's log read through
    -- it.
    create or replace function public.open_follow_ups()
    returns table (lead_id uuid, follow_up_id uuid, due_on date, note text)
    language sql
    stable
    security invoker
    set search_path = ''
    as $fn$
        -- Open follow-ups: no later follow-up replaces them and no record closes
        -- them, on a lead neither Declined, Enrolled nor closed.
        select f.lead_id, f.id, f.due_on, f.note
        from public.follow_ups f
        join public.leads l on l.id = f.lead_id
        where l.status not in ('Declined', 'Enrolled')
          and not l.current_student
          and l.closure is null
          and not exists (select 1 from public.follow_ups r where r.replaces_id = f.id)
          and not exists (select 1 from public.follow_up_records c where c.follow_up_id = f.id);
    $fn$;

    -- follow_up_date_needed, as 20261111700600 made it: a reopened current
    -- student needs no follow-up date.
    create or replace function public.follow_up_date_needed()
    returns table (lead_id uuid, approved_at timestamptz)
    language sql
    stable
    security invoker
    set search_path = ''
    as $$
        select l.id, approval.decided_at
        from public.leads l
        join lateral (
            select r.decided_at
            from public.reopening_requests r
            where r.lead_id = l.id
              and r.state = 'approved'
            order by r.decided_at desc
            limit 1
        ) approval on true
        where l.status in ('Applied', 'Visited', 'Interviewed')
          and not l.current_student
          and l.closure is null
          and not exists (
              select 1
              from public.follow_ups f
              where f.lead_id = l.id
                and f.created_at > approval.decided_at
          );
    $$;

    -- check_in_waiting, as 20270210130100 made it: never a current student.
    create or replace function public.check_in_waiting()
    returns table (
        lead_id uuid,
        admission_number text,
        student_name text,
        student_name_key text,
        class_name text,
        -- When the form was sent, and the child's place on it.
        sent_at timestamptz,
        sent_on date,
        form_position integer,
        family_waiting integer
    )
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $$
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;

        return query
            with created as (
                select distinct on (x.lead_id) x.lead_id, x.submission_key, x.created_at, x.form_position
                from (
                    select (o.value ->> 'lead_id')::uuid as lead_id, s.submission_key, s.created_at, (o.key)::integer as form_position
                    from public.admission_submissions s
                    cross join lateral jsonb_each(s.outcomes) o
                    where o.value ->> 'result' = 'created'
                ) x
                order by x.lead_id, x.created_at
            ),
            waiting as (
                select c.submission_key, c.created_at, c.form_position, l.id, l.admission_number, l.student_name, l.student_name_key, l.class_name
                from created c
                join public.leads l on l.id = c.lead_id
                where l.status = 'Applied' and l.closure is null and not l.current_student
            )
            select
                w.id,
                w.admission_number,
                w.student_name,
                w.student_name_key,
                w.class_name::text,
                w.created_at,
                (w.created_at at time zone 'Africa/Dar_es_Salaam')::date,
                w.form_position,
                (count(*) over (partition by w.submission_key))::integer
            from waiting w;
    end;
    $$;

    -- export_leads, as 20270117100100 made it: the export is applicants
    -- with their parents' numbers; current students are not in it.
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
              and (batch_filter is null or l.import_batch_id = batch_filter);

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
            values (staff_id, 'students', export_leads.columns, found_count, filter_set);

            return jsonb_build_object('rows', answer, 'row_count', found_count);
        end;
        $function$;

    -- sibling_lead_counts, as 20261218100100 made it: the previous-school
    -- count asks only applicants.
    create or replace function public.sibling_lead_counts(year integer default null)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        typo jsonb;
        school jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;

        with confirmed as (
            select m.lead_id, m.group_id, who.actor_staff_id as staff_id, who.created_at as confirmed_at
            from public.sibling_group_members m
            join public.leads l on l.id = m.lead_id
            left join lateral (
                select a.actor_staff_id, a.created_at
                from public.audit_log a
                where a.table_name = 'sibling_group_members'
                  and a.row_id = m.id
                  and a.new_values ->> 'basis' = 'typo_confirmed'
                order by a.created_at desc, a.id desc
                limit 1
            ) who on true
            where m.basis = 'typo_confirmed'
              and (sibling_lead_counts.year is null or l.enrollment_year = sibling_lead_counts.year)
        ),
        by_staff as (
            select c.staff_id, s.full_name, count(*)::integer as n
            from confirmed c
            left join public.staff_members s on s.id = c.staff_id
            group by c.staff_id, s.full_name
        )
        select jsonb_build_object(
                   'count', (select count(*) from confirmed),
                   'by_staff', coalesce((
                       select jsonb_agg(jsonb_build_object('staff_id', b.staff_id, 'staff_name', b.full_name, 'count', b.n)
                                        order by b.n desc, b.full_name nulls last, b.staff_id)
                       from by_staff b
                   ), '[]'::jsonb),
                   'members', coalesce((
                       select jsonb_agg(jsonb_build_object(
                                  'lead_id', c.lead_id, 'group_id', c.group_id,
                                  'staff_id', c.staff_id, 'confirmed_at', c.confirmed_at
                              ) order by c.confirmed_at desc nulls last, c.lead_id)
                       from confirmed c
                   ), '[]'::jsonb)
               )
        into typo;

        with asked as (
            select l.id, l.previous_school_not_known as not_known
            from public.leads l
            where public.previous_school_asked(l.class_name)
              and not l.current_student
              and l.status <> 'Declined' and l.closure is null
              and (l.previous_school_not_known
                   or public.previous_school_answer_missing(l.class_name, l.previous_school_name, l.previous_school_not_known))
              and (sibling_lead_counts.year is null or l.enrollment_year = sibling_lead_counts.year)
        )
        select jsonb_build_object(
                   'count', (select count(*) from asked),
                   'not_known', (select count(*) from asked where not_known),
                   'missing', (select count(*) from asked where not not_known),
                   'not_known_lead_ids', coalesce((select jsonb_agg(id order by id) from asked where not_known), '[]'::jsonb),
                   'missing_lead_ids', coalesce((select jsonb_agg(id order by id) from asked where not not_known), '[]'::jsonb)
               )
        into school;

        return jsonb_build_object('typo_confirmed', typo, 'previous_school', school);
    end;
    $fn$;

    -- agent_students, as 20270209120100 made it: never a current student,
    -- whatever code the row holds.
    create or replace function public.agent_students(
        search text default null,
        page_limit integer default 20,
        page_offset integer default 0,
        step text default null,
        year integer default null
    )
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $$
    declare
        agent public.marketing_agents;
        access_on boolean;
        state text;
        name_key text;
        today date := public.tanzania_today();
        current_year integer;
        shown_year integer;
        total bigint;
        all_total bigint;
        matched bigint;
        students jsonb;
        steps jsonb;
        years jsonb;
        reminders jsonb;
        recent jsonb;
    begin
        select a.* into agent
        from public.current_principal() p
        join public.marketing_agents a on a.id = p.agent_id
        where p.kind = 'agent';
        if agent.id is null then
            return null;
        end if;

        select acc.enabled into access_on from public.agent_access() acc;
        state := case
            when not access_on then 'access_off'
            when agent.retired_at is not null then 'retired'
            when agent.switched_off_at is not null then 'switched_off'
            when agent.status <> 'Approved' then 'not_approved'
            else 'active'
        end;
        if state <> 'active' then
            return jsonb_build_object('state', state);
        end if;

        if page_limit is null or page_limit not between 1 and 200 or page_offset is null or page_offset < 0
           or (step is not null and step not in ('Applied', 'Visited', 'Interviewed', 'Enrolled', 'Declined'))
           or (agent_students.year is not null and agent_students.year not between 2000 and 2100) then
            raise exception 'invalid';
        end if;

        -- The school's current admission year (lib/school-calendar.ts, currentAdmissionYear).
        current_year := date_part('year', today)::integer + case when date_part('month', today) >= 6 then 1 else 0 end;
        shown_year := coalesce(agent_students.year, current_year);
        name_key := nullif(public.normalize_student_name(coalesce(search, '')), '');

        with mine as (
            select l.*
            from public.agent_for_code(agent.code) ac
            join public.leads l on l.referral_code = ac.code
            where ac.id = agent.id
              and not l.current_student
        ),
        -- What the list counts: the year shown, or every year for a name search.
        scope as (
            select m.*
            from mine m
            where name_key is not null or m.enrollment_year = shown_year
        ),
        found as (
            select s.*
            from scope s
            where (name_key is null or strpos(s.student_name_key, name_key) > 0)
              and (step is null or s.status::text = step)
        ),
        page as (
            select f.*
            from found f
            order by f.student_name_key, f.id
            limit page_limit offset page_offset
        ),
        this_year as (
            select m.* from mine m where m.enrollment_year = current_year
        ),
        waiting as (
            select
                m.id,
                m.student_name,
                m.class_name,
                m.status::text as at_step,
                m.created_at,
                case m.status::text
                    when 'Applied' then today - (m.created_at at time zone 'Africa/Dar_es_Salaam')::date
                    when 'Visited' then today - m.visit_date
                    when 'Interviewed' then today - latest.interview_date
                end as days
            from this_year m
            left join lateral (
                select i.interview_date, i.result, i.fee_status
                from public.interviews i
                where i.lead = m.id
                order by i.registered_at desc, i.id desc
                limit 1
            ) latest on true
            where m.closure is null
              and (
                  m.status::text in ('Applied', 'Visited')
                  or (
                      m.status::text = 'Interviewed'
                      and latest.fee_status = 'Paid'
                      and latest.result = 'Passed'
                      and latest.interview_date is not null
                  )
              )
        ),
        changed as (
            select
                m.id,
                m.student_name,
                m.status,
                greatest(
                    m.created_at,
                    (
                        select max(al.created_at)
                        from public.audit_log al
                        where al.lead_id = m.id and al.table_name in ('leads', 'interviews')
                    )
                ) as changed_at
            from this_year m
        ),
        recent_rows as (
            select
                c.id,
                c.student_name,
                c.status,
                c.changed_at,
                greatest(0, today - (c.changed_at at time zone 'Africa/Dar_es_Salaam')::date) as days
            from changed c
            where today - (c.changed_at at time zone 'Africa/Dar_es_Salaam')::date <= 7
            order by c.changed_at desc, c.id desc
            limit 5
        )
        select
            (select count(*) from scope),
            (select count(*) from mine),
            (select count(*) from found),
            coalesce(
                (
                    select jsonb_agg(
                        jsonb_build_object(
                            'id', p.id,
                            'student_name', p.student_name,
                            'class_name', p.class_name,
                            'enrollment_year', p.enrollment_year,
                            'status', p.status,
                            'not_active', p.closure is not null,
                            'last_change', (
                                greatest(
                                    p.created_at,
                                    (
                                        select max(al.created_at)
                                        from public.audit_log al
                                        where al.lead_id = p.id and al.table_name in ('leads', 'interviews')
                                    )
                                ) at time zone 'Africa/Dar_es_Salaam'
                            )::date,
                            'declined_reason', case when p.status = 'Declined' then p.declined_reason end,
                            'interview_registered', latest.id is not null,
                            'interview_result', case when latest.fee_status = 'Paid' then latest.result end,
                            'interview_score', case when latest.fee_status = 'Paid' then latest.score end
                        )
                        order by p.student_name_key, p.id
                    )
                    from page p
                    left join lateral (
                        select i.id, i.fee_status, i.result, i.score
                        from public.interviews i
                        where i.lead = p.id
                        order by i.registered_at desc, i.id desc
                        limit 1
                    ) latest on true
                ),
                '[]'::jsonb
            ),
            (
                select jsonb_build_object(
                    'Applied', count(*) filter (where s.status::text = 'Applied'),
                    'Visited', count(*) filter (where s.status::text = 'Visited'),
                    'Interviewed', count(*) filter (where s.status::text = 'Interviewed'),
                    'Enrolled', count(*) filter (where s.status::text = 'Enrolled'),
                    'Declined', count(*) filter (where s.status::text = 'Declined')
                )
                from scope s
            ),
            coalesce(
                (
                    select jsonb_agg(
                        jsonb_build_object('year', y.enrollment_year, 'total', y.total, 'enrolled', y.enrolled)
                        order by y.enrollment_year desc
                    )
                    from (
                        select m.enrollment_year, count(*) as total, count(*) filter (where m.status::text = 'Enrolled') as enrolled
                        from mine m
                        group by m.enrollment_year
                    ) y
                ),
                '[]'::jsonb
            ),
            coalesce(
                (
                    select jsonb_agg(
                        jsonb_build_object('id', w.id, 'student_name', w.student_name, 'class_name', w.class_name, 'step', w.at_step, 'days', w.days)
                        order by w.days desc, w.created_at desc, w.id desc
                    )
                    from waiting w
                    where w.days >= case w.at_step when 'Interviewed' then 7 else 14 end
                ),
                '[]'::jsonb
            ),
            coalesce(
                (
                    select jsonb_agg(
                        jsonb_build_object(
                            'id', r.id,
                            'student_name', r.student_name,
                            'status', r.status,
                            'days', r.days,
                            'changed_at', r.changed_at
                        )
                        order by r.changed_at desc, r.id desc
                    )
                    from recent_rows r
                ),
                '[]'::jsonb
            )
        into total, all_total, matched, students, steps, years, reminders, recent;

        return jsonb_build_object(
            'state', 'active',
            'code', agent.code,
            'phone', agent.phone,
            'year', shown_year,
            'current_year', current_year,
            'total', total,
            'all_total', all_total,
            'matched', matched,
            'students', students,
            'steps', steps,
            'years', years,
            'reminders', reminders,
            'recent', recent,
            'discount', public.agent_discount_amount(agent)
        );
    end;
    $$;

    -- agent_student, as 20270209120100 made it: never a current student.
    create or replace function public.agent_student(lead_id uuid)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $$
    declare
        agent public.marketing_agents;
        access_on boolean;
        state text;
        today date := public.tanzania_today();
        current_year integer;
        student jsonb;
    begin
        select a.* into agent
        from public.current_principal() p
        join public.marketing_agents a on a.id = p.agent_id
        where p.kind = 'agent';
        if agent.id is null then
            return null;
        end if;

        select acc.enabled into access_on from public.agent_access() acc;
        state := case
            when not access_on then 'access_off'
            when agent.retired_at is not null then 'retired'
            when agent.switched_off_at is not null then 'switched_off'
            when agent.status <> 'Approved' then 'not_approved'
            else 'active'
        end;
        if state <> 'active' then
            return jsonb_build_object('state', state);
        end if;

        if lead_id is null then
            return jsonb_build_object('state', 'active', 'student', null);
        end if;

        -- The school's current admission year, as in agent_students.
        current_year := date_part('year', today)::integer + case when date_part('month', today) >= 6 then 1 else 0 end;

        with matched as (
            select l.*
            from public.agent_for_code(agent.code) ac
            join public.leads l on l.referral_code = ac.code
            where ac.id = agent.id
              and l.id = lead_id
              and not l.current_student
            limit 1
        ),
        enriched as (
            select
                m.*,
                latest.id as latest_interview_id,
                latest.fee_status as latest_fee_status,
                latest.result as latest_result,
                latest.score as latest_score,
                latest.interview_date as latest_interview_date,
                case
                    when m.closure is not null then null
                    when m.enrollment_year <> current_year then null
                    when m.status::text = 'Applied' then today - (m.created_at at time zone 'Africa/Dar_es_Salaam')::date
                    when m.status::text = 'Visited' then today - m.visit_date
                    when m.status::text = 'Interviewed'
                         and latest.fee_status = 'Paid'
                         and latest.result = 'Passed'
                         and latest.interview_date is not null
                        then today - latest.interview_date
                    else null
                end as wait_days
            from matched m
            left join lateral (
                select i.id, i.fee_status, i.result, i.score, i.interview_date
                from public.interviews i
                where i.lead = m.id
                order by i.registered_at desc, i.id desc
                limit 1
            ) latest on true
        )
        select jsonb_build_object(
            'id', e.id,
            'student_name', e.student_name,
            'class_name', e.class_name,
            'enrollment_year', e.enrollment_year,
            'status', e.status,
            'not_active', e.closure is not null,
            'last_change', (
                greatest(
                    e.created_at,
                    (
                        select max(al.created_at)
                        from public.audit_log al
                        where al.lead_id = e.id and al.table_name in ('leads', 'interviews')
                    )
                ) at time zone 'Africa/Dar_es_Salaam'
            )::date,
            'declined_reason', case when e.status = 'Declined' then e.declined_reason end,
            'interview_registered', e.latest_interview_id is not null,
            'interview_result', case when e.latest_fee_status = 'Paid' then e.latest_result end,
            'interview_score', case when e.latest_fee_status = 'Paid' then e.latest_score end,
            'reminder_step', case
                when e.wait_days >= case e.status::text when 'Interviewed' then 7 else 14 end
                    then e.status::text
            end,
            'reminder_days', case
                when e.wait_days >= case e.status::text when 'Interviewed' then 7 else 14 end
                    then e.wait_days
            end
        )
        into student
        from enriched e;

        return jsonb_build_object('state', 'active', 'student', student);
    end;
    $$;

    -- lead_count, as 20261112120100 made it: never a current student.
    create or replace function public.lead_count(agent public.marketing_agents)
    returns bigint
    language sql
    stable
    security definer
    set search_path = ''
    as $$
        select count(*)
        from public.agent_for_code(agent.code) a
        join public.leads l on l.referral_code = a.code
        where a.id = agent.id
          and not l.current_student
          and public.has_permission('leads.view');
    $$;

    perform set_config('audit.actor_kind', '', true);
end;
$migration$;
