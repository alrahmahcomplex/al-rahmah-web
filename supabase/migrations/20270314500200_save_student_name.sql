-- The name sheet's sibling step (#797, spec #794 part 3 of 5): one call
-- saves a student's name and, when the father's name changes on a student
-- whose brothers or sisters hold the same father's name, where the new name
-- goes. It replaces the "One name, or two?" question in the name flow.
--
--   * save_student_name(lead_id, changes, father_choice, request_id).
--     `changes` holds only name keys, as update_lead_details takes them:
--     full_name, father_full_name, or the parts first_name, father_first,
--     father_middle, father_last with last_name_from; and optionally
--     father_full_name_before, the father's name the screen showed, which
--     refuses the save as father_changed when the record no longer holds it
--     (unless it already holds the new name: a retry of a lost answer).
--   * The siblings are the other members of the student's sibling group
--     whose father's name is the student's stored one, asked about only for
--     a student counting by its father's name (matched or typo_confirmed),
--     the members the father's-name trigger re-checks. Without a choice,
--     a father's-name change with siblings the caller sees is refused as
--     father_name_choice, naming them, and nothing is saved.
--   * father_choice `all`: the new name goes on every sibling too. Every
--     sibling written passes require_lead_access, so one the caller may not
--     see refuses the whole save (sibling_not_seen). Their names stay the same as
--     each other, so no one leaves the group and no fee moves.
--   * `own`: only this student's name changes. The father's-name trigger
--     takes the student out of the group's count until a Sibling request is
--     granted, and the group's fees are recomputed, as today.
--   * `request`: `own`, then a Sibling request for this student with the
--     note "Same mother.", in the same transaction.
--
-- No table changes. The hosted runner applies each statement on its own:
-- the statements here are one create or replace, a revoke and a grant, so a
-- run stopped part way through is finished by running the file again.
--
-- Rollback: drop the function; nothing else depends on it.

create or replace function public.save_student_name(
    lead_id uuid,
    changes jsonb,
    father_choice text default null,
    request_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
    declare
        lead public.leads;
        member public.sibling_group_members;
        new_father text;
        named record;
        siblings uuid[] := '{}';
        seen uuid[] := '{}';
        sibling uuid;
        counted_before boolean := false;
        by_name boolean := false;
        father_sent boolean := true;
        member_group uuid;
        in_view uuid[] := '{}';
        check_verdict text;
        details jsonb;
        saved jsonb;
        request_state text;
        written integer := 0;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a student in a class the caller may not see.
        perform public.require_lead_access(save_student_name.lead_id);

        if save_student_name.father_choice is not null
           and save_student_name.father_choice not in ('all', 'own', 'request') then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'father_choice')::text;
        end if;
        if save_student_name.father_choice = 'request' and save_student_name.request_id is null then
            raise exception 'request_missing';
        end if;
        if save_student_name.changes is null or jsonb_typeof(save_student_name.changes) <> 'object'
           or (save_student_name.changes - 'father_full_name_before') = '{}'::jsonb
           or exists (
               select 1 from jsonb_object_keys(save_student_name.changes) k
               where k not in ('full_name', 'father_full_name', 'first_name', 'father_first', 'father_middle', 'father_last', 'last_name_from', 'father_full_name_before')
           ) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'changes')::text;
        end if;

        -- Family locks (which reach the sibling groups) before the row.
        perform public.lock_lead_family(save_student_name.lead_id);
        select * into lead from public.leads l where l.id = save_student_name.lead_id for update;
        if not found then
            raise exception 'not_found';
        end if;
        -- Again under the lock: the class may have moved while this waited.
        perform public.require_lead_access(lead.id);
        perform public.assert_lead_open(lead.id);

        -- The father's name these changes give, as update_lead_details builds
        -- it: a derived or backfilled one follows a corrected student name.
        if save_student_name.changes ?| array['first_name', 'father_first', 'father_middle', 'father_last'] then
            select * into named from public.registration_name(save_student_name.changes, null);
            new_father := named.father_full_name;
        elsif save_student_name.changes ? 'father_full_name' then
            new_father := public.clean_father_name(save_student_name.changes ->> 'father_full_name');
        elsif save_student_name.changes ? 'full_name'
              and btrim(coalesce(save_student_name.changes ->> 'full_name', '')) is distinct from lead.student_name
              and lead.father_full_name_source in ('derived', 'backfilled') then
            new_father := public.derive_father_full_name(btrim(save_student_name.changes ->> 'full_name'));
        else
            new_father := lead.father_full_name;
            -- Changes that leave the father's name alone hold it only when
            -- they change nothing: the repeat of a save that went through.
            father_sent := save_student_name.changes ? 'full_name'
                and btrim(coalesce(save_student_name.changes ->> 'full_name', '')) = lead.student_name;
        end if;

        -- The father's name the screen showed: a save from a sheet opened
        -- before someone else changed it never undoes their change. A record
        -- that already holds the new name is a repeat of this save, whose
        -- answer was lost, and goes on.
        if save_student_name.changes ? 'father_full_name_before'
           and public.normalize_father_name(save_student_name.changes ->> 'father_full_name_before')
               is distinct from public.normalize_father_name(lead.father_full_name)
           and not (father_sent
                    and public.normalize_father_name(new_father) is not distinct from public.normalize_father_name(lead.father_full_name)) then
            raise exception 'father_changed';
        end if;

        select * into member from public.sibling_group_members m where m.lead_id = lead.id;
        counted_before := member.group_id is not null and not member.legacy and public.sibling_basis_counts(member.basis);
        -- Counts by its father's name, so a new one can take it out of the
        -- count (the father's-name trigger's own test). A granted member
        -- counts by a Manager's decision and is never asked.
        by_name := member.group_id is not null and not member.legacy and member.basis in ('matched', 'typo_confirmed');

        -- The siblings: members holding the student's stored father's name,
        -- as write_typo_spelling finds them.
        if by_name
           and lead.father_full_name is not null and new_father is not null
           and public.father_name_match(lead.father_full_name, new_father) is distinct from 'same' then
            select coalesce(array_agg(l.id order by l.id), '{}'),
                   coalesce(array_agg(l.id order by l.id) filter (
                       where l.class_name is null or l.class_name = any ((select public.staff_classes())::public.lead_class[])
                   ), '{}')
            into siblings, seen
            from public.sibling_group_members m
            join public.leads l on l.id = m.lead_id
            where m.group_id = member.group_id
              and m.lead_id <> lead.id
              and public.normalize_father_name(l.father_full_name) = public.normalize_father_name(lead.father_full_name);
        end if;

        if cardinality(seen) > 0 and save_student_name.father_choice is null then
            raise exception 'father_name_choice' using detail = jsonb_build_object(
                'father_full_name', new_father,
                'siblings', (
                    select jsonb_agg(jsonb_build_object(
                        'lead_id', l.id, 'student_name', l.student_name, 'father_full_name', l.father_full_name
                    ) order by l.student_name, l.id)
                    from public.leads l where l.id = any (seen)
                )
            )::text;
        end if;

        -- `all` writes every sibling, seen or not: one the caller may not see
        -- refuses the whole save, it is never skipped.
        if save_student_name.father_choice = 'all' then
            foreach sibling in array siblings loop
                begin
                    perform public.require_lead_access(sibling);
                exception when raise_exception then
                    if sqlerrm <> 'no_access' then
                        raise;
                    end if;
                    raise exception 'sibling_not_seen';
                end;
            end loop;
        end if;

        if cardinality(siblings) = 0 and save_student_name.father_choice is not null then
            -- A repeat of a save that went through: the name is already the
            -- one sent. Anything else means the group changed since the step.
            if not (new_father is not null and public.father_name_match(lead.father_full_name, new_father) = 'same') then
                raise exception 'siblings_changed';
            end if;
            -- The repeat answers the choice that went through: `all` left no
            -- sibling on the name the screen showed, `own` and `request` left
            -- them on it. A different choice after a lost answer is refused,
            -- never reported as saved.
            if save_student_name.changes ? 'father_full_name_before' and member.group_id is not null
               and public.normalize_father_name(save_student_name.changes ->> 'father_full_name_before')
                   is distinct from public.normalize_father_name(lead.father_full_name)
               and (save_student_name.father_choice = 'all') = exists (
                   select 1 from public.sibling_group_members m
                   join public.leads l on l.id = m.lead_id
                   where m.group_id = member.group_id and m.lead_id <> lead.id
                     and public.normalize_father_name(l.father_full_name)
                         = public.normalize_father_name(save_student_name.changes ->> 'father_full_name_before')
               ) then
                raise exception 'siblings_changed';
            end if;
            if save_student_name.father_choice = 'request' then
                select 'sent' into request_state from public.discount_requests r
                where r.request_id = save_student_name.request_id and r.lead_id = lead.id;
                if request_state is null and exists (
                    select 1 from public.discount_requests r
                    where r.lead_id = lead.id and r.kind = 'sibling' and r.state = 'pending'
                ) then
                    request_state := 'already_pending';
                end if;
                if request_state is null then
                    raise exception 'siblings_changed';
                end if;
            elsif save_student_name.father_choice = 'own' and save_student_name.request_id is not null and exists (
                -- This step's own Sibling request went: `request` went through.
                select 1 from public.discount_requests r where r.request_id = save_student_name.request_id
            ) then
                raise exception 'siblings_changed';
            end if;
        end if;

        details := save_student_name.changes - 'father_full_name_before';
        begin
            if cardinality(siblings) > 0 and save_student_name.father_choice = 'all' then
                -- Writes the new name on this student and every sibling
                -- holding the old one, under the group's mark so the
                -- father's-name trigger leaves their basis alone.
                perform public.write_typo_spelling(member.group_id, new_father, lead.father_full_name);
                written := cardinality(siblings);
            elsif by_name and new_father is not null
                  and public.father_name_match(lead.father_full_name, new_father) is distinct from 'same' then
                -- `own`, `request` or no siblings: a name close to a counting
                -- member's is saved as a different name. The trigger then
                -- takes the student out of the count, as today.
                select c.verdict into check_verdict
                from public.seen_sibling_name_check(lead.id, new_father, member.group_id) c;
                if check_verdict = 'close' then
                    details := details || jsonb_build_object('father_name_answer', 'different');
                end if;
            end if;

            saved := public.update_lead_details(lead.id, details);
            if saved ->> 'result' = 'duplicate' then
                -- Undo the siblings' names with it.
                raise exception using errcode = 'P0797', message = 'duplicate_name';
            end if;

            if cardinality(siblings) > 0 and save_student_name.father_choice = 'request' then
                begin
                    perform public.request_sibling_discount(lead.id, 'Same mother.', save_student_name.request_id, null);
                    request_state := 'sent';
                exception when raise_exception then
                    -- A Sibling request already open for the student stays as it is.
                    if sqlerrm <> 'already_pending' then
                        raise;
                    end if;
                    request_state := 'already_pending';
                end;
            end if;
        exception when sqlstate 'P0797' then
            return saved;
        end;

        -- Every member the caller sees: `own` and `request` move the group's fees.
        member_group := member.group_id;
        select coalesce(array_agg(m.lead_id order by m.lead_id), '{}') into in_view
        from public.sibling_group_members m
        join public.leads l on l.id = m.lead_id
        where m.group_id = member_group
          and m.lead_id <> lead.id
          and (l.class_name is null or l.class_name = any ((select public.staff_classes())::public.lead_class[]));

        select * into member from public.sibling_group_members m where m.lead_id = lead.id;
        return jsonb_build_object(
            'result', 'updated',
            'assignee_cleared', saved -> 'assignee_cleared',
            'siblings_written', written,
            -- The group's members the caller sees, for the screens to refresh.
            'sibling_ids', to_jsonb(in_view),
            'left_group', counted_before and not (
                member.group_id is not null and not member.legacy and public.sibling_basis_counts(member.basis)
            ),
            'request', request_state
        );
    end;
$function$;

revoke execute on function public.save_student_name(uuid, jsonb, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_student_name(uuid, jsonb, text, uuid) to authenticated;
