-- School split, part 3a (#617, spec #614, ADR 0011): family and sibling
-- reads show a brother or sister in a class the caller may not see as name
-- and class only.
--
-- Such a member appears as {lead_id, student_name, class_name, hidden: true}
-- and nothing else. lead_id stays as a key: every function about one lead
-- refuses it with no_access. Group sums (the full payer, the highest fee,
-- the 10% and who gets it) still count the member, and a fee change still
-- reaches it.
--
--   * explain_sibling_group answers the full payer's tie itself
--     (full_payer_tie), so the tie note keeps working when the payer is in
--     the other school.
--   * The fee-edit, Sibling grant and father's-name previews, and a saved
--     fee edit's answer, list only fee changes of students the caller may see.
--   * admission_form_family redacts the form's children and the children on
--     file.
--   * A Sibling request names its sibling without the father's name when the
--     sibling is in a class the caller may not see.
--   * The registration and visit forms don't ask the same-father question
--     about a child the caller may not see (until the owner's decision on
--     linking across schools).
--   * Linking a sibling (the link itself, and registration and check-in
--     through save_sibling_choice) asks the father's-name question only
--     about a child the caller may see (seen_sibling_name_check). When only
--     a hidden child's father's name is close, there is no question and the
--     link needs a Sibling request.
--   * lead_family adds hidden_children: the family's children the caller
--     may not see, as name and class (family_hidden_children). The screens
--     ignore it until part 6.

-- public.seen_fee_changes(changes jsonb)
-- The entries of a fee-change list whose student the caller may see. For
-- the functions below; not callable by staff.
create function public.seen_fee_changes(changes jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
    select coalesce(jsonb_agg(c.value order by c.position), '[]'::jsonb)
    from jsonb_array_elements(coalesce(seen_fee_changes.changes, '[]'::jsonb)) with ordinality as c (value, position)
    where exists (
        select 1 from public.leads l
        where l.id = (c.value ->> 'lead_id')::uuid
          and l.class_name = any ((select public.staff_classes())::public.lead_class[])
    );
$$;

revoke execute on function public.seen_fee_changes(jsonb) from public, anon, authenticated, service_role;

-- public.family_hidden_children(family_contact_id uuid)
-- The children of a Family (the contact and the contacts waiting on it)
-- in classes the caller may not see, as name and class, for lead_family.
-- Nothing unless the caller may see a child of the same Family.
create function public.family_hidden_children(family_contact_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(jsonb_agg(jsonb_build_object(
               'lead_id', l.id,
               'student_name', l.student_name,
               'class_name', l.class_name,
               'hidden', true
           ) order by l.created_at, l.id), '[]'::jsonb)
    from public.guardian_contacts g
    join public.leads l on l.guardian_contact_id = g.id
    where auth.role() = 'authenticated'
      and public.has_permission('leads.view')
      and (g.id = family_hidden_children.family_contact_id or g.pending_family_match_id = family_hidden_children.family_contact_id)
      and not l.class_name = any ((select public.staff_classes())::public.lead_class[])
      and exists (
          select 1
          from public.guardian_contacts g2
          join public.leads l2 on l2.guardian_contact_id = g2.id
          where (g2.id = family_hidden_children.family_contact_id or g2.pending_family_match_id = family_hidden_children.family_contact_id)
            and l2.class_name = any ((select public.staff_classes())::public.lead_class[])
      );
$$;

revoke execute on function public.family_hidden_children(uuid) from public, anon;
grant execute on function public.family_hidden_children(uuid) to authenticated;

-- public.explain_sibling_group(lead_id uuid)
CREATE OR REPLACE FUNCTION public.explain_sibling_group(lead_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        fees_visible boolean;
        own_group uuid;
        grp public.sibling_groups;
        paused boolean := public.sibling_grants_paused();
        group_anchors uuid[] := '{}';
        mem record;
        target public.leads;
        stored public.lead_sibling_results;
        answer record;
        tick boolean;
        pending public.discount_requests;
        decided public.discount_requests;
        larger text;
        needed boolean;
        my_anchors uuid[];
        enrolled_siblings uuid[];
        payer_waiting boolean;
        code text;
        notes text[];
        because uuid[];
        highest boolean;
        last_edit jsonb;
        members jsonb := '[]'::jsonb;
        seen public.lead_class[] := ((select public.staff_classes())::public.lead_class[]);
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(explain_sibling_group.lead_id);
        if not exists (select 1 from public.leads l where l.id = explain_sibling_group.lead_id) then
            raise exception 'not_found';
        end if;
        fees_visible := public.has_permission('payments.view');

        own_group := public.lead_sibling_group(explain_sibling_group.lead_id);
        if own_group is not null then
            select * into grp from public.sibling_groups g where g.id = own_group;
            group_anchors := public.sibling_group_anchors(own_group);
        end if;

        for mem in
            select x.lead_id, x.legacy, x.basis, x.full_payer, x.reason
            from public.sibling_group_results(own_group) x
            where own_group is not null
            union all
            select l.id, false, null, false,
                   case when r.source = 'manual' then 'manual'
                        when r.source = 'legacy' then 'kept_when_leaving_legacy'
                        else a.reason end
            from public.leads l
            left join public.lead_sibling_results r on r.lead_id = l.id
            cross join lateral public.sibling_rule_result(l.id) a
            where own_group is null and l.id = explain_sibling_group.lead_id
            order by 1
        loop
            select * into target from public.leads l where l.id = mem.lead_id;
            -- School split (ADR 0011): a member in a class the caller may
            -- not see is its name and class only.
            if not target.class_name = any (seen) then
                members := members || jsonb_build_array(jsonb_build_object(
                    'lead_id', target.id,
                    'student_name', target.student_name,
                    'class_name', target.class_name,
                    'hidden', true
                ));
                continue;
            end if;
            select * into stored from public.lead_sibling_results r where r.lead_id = mem.lead_id;
            select * into answer from public.sibling_rule_result(mem.lead_id);
            select coalesce(p.prior_sibling, false) into tick
            from (select 1) one left join public.lead_fee_profiles p on p.lead_id = mem.lead_id;

            pending := null;
            select * into pending from public.discount_requests d
            where d.lead_id = mem.lead_id and d.kind = 'sibling' and d.state = 'pending'
            order by d.requested_at desc, d.id limit 1;
            decided := null;
            select * into decided from public.discount_requests d
            where d.lead_id = mem.lead_id and d.kind = 'sibling' and d.state <> 'pending'
            order by d.decided_at desc, d.id limit 1;
            select d.discount into larger from public.lead_discount(mem.lead_id) d;
            larger := case when larger in ('staff_child', 'qualified_orphan') then larger end;
            needed := exists (
                select 1 from public.discount_requests d
                where d.lead_id = mem.lead_id and d.kind = 'sibling' and d.state = 'granted' and d.fee_edit = 'needed'
            );

            my_anchors := array_remove(group_anchors, mem.lead_id);
            enrolled_siblings := array(
                select o.lead_id
                from public.sibling_group_members o
                join public.leads s on s.id = o.lead_id
                left join public.lead_sibling_results rs on rs.lead_id = s.id
                where own_group is not null and o.group_id = own_group and o.lead_id <> mem.lead_id
                  and s.status = 'Enrolled' and (o.legacy or public.sibling_basis_counts(o.basis))
                order by rs.locked_at nulls last, s.id
            );
            -- The full payer as sibling_rule_result counts it for its
            -- siblings: not legacy, counting, open, not yet Enrolled, and
            -- never Enrolled (one out of Enrolled since a payment correction
            -- keeps its fixed result and pays nobody's place).
            payer_waiting := grp.full_payer_lead_id is not null
                and grp.full_payer_lead_id <> mem.lead_id
                and exists (
                    select 1
                    from public.sibling_group_members o
                    join public.leads s on s.id = o.lead_id
                    where o.lead_id = grp.full_payer_lead_id and o.group_id = own_group
                      and not o.legacy
                      and public.sibling_basis_counts(o.basis)
                      and s.status not in ('Enrolled', 'Declined') and s.closure is null
                      and not exists (
                          select 1 from public.lead_sibling_results rp
                          where rp.lead_id = s.id and rp.locked_result is not null
                      )
                );

            code := case
                when stored.source = 'manual' then 'manual_' || stored.result::text
                when stored.source = 'legacy' then 'kept_when_leaving_legacy'
                -- The tick explains a 10%, also once enrolment has fixed it.
                when stored.source = 'prior_sibling' or (tick and stored.result = 'ten') then 'prior_sibling'
                when stored.locked_result is not null and target.status = 'Enrolled' then
                    case
                        when stored.locked_result = 'full' then 'enrolled_full'
                        when cardinality(my_anchors) > 0 then 'enrolled_ten_anchor'
                        when payer_waiting then 'enrolled_ten_full_payer_waiting'
                        else 'enrolled_ten_no_full'
                    end
                when stored.locked_result is not null then 'locked_not_enrolled'
                else case mem.reason
                    when 'no_group' then 'on_own'
                    when 'enrolled' then 'enrolled_unlocked'
                    when 'locked' then 'locked_not_enrolled'
                    when 'legacy_enrolled_sibling' then 'legacy_sibling_enrolled'
                    when 'legacy_no_enrolled_sibling' then 'legacy_no_sibling_enrolled'
                    when 'basis_request_needed' then case when pending.id is not null then 'request_pending' else 'request_needed' end
                    when 'basis_refused' then 'request_refused'
                    else mem.reason
                end
            end;

            because := case code
                when 'enrolled_ten_anchor' then my_anchors
                when 'anchor' then my_anchors
                when 'legacy_sibling_enrolled' then enrolled_siblings
                when 'full_payer_sibling' then array[grp.full_payer_lead_id]
                when 'enrolled_ten_full_payer_waiting' then array[grp.full_payer_lead_id]
                when 'request_pending' then array_remove(array[pending.sibling_of_lead_id], null)
                when 'request_refused' then
                    case when decided.state = 'refused' then array_remove(array[decided.sibling_of_lead_id], null) else '{}' end
                else '{}'
            end;

            notes := '{}';
            if mem.basis = 'granted' then notes := notes || 'granted'::text; end if;
            if pending.id is not null then notes := notes || 'request_pending'::text; end if;
            if needed then notes := notes || 'fee_edit_needed'::text; end if;
            if larger is not null then notes := notes || 'larger_discount'::text; end if;
            if tick then notes := notes || 'prior_sibling_tick'::text; end if;
            if paused and answer.result = 'ten' and answer.source = 'auto'
               and coalesce(stored.result, 'none') <> 'ten' and coalesce(stored.source::text, 'auto') = 'auto' then
                notes := notes || 'grants_paused'::text;
            end if;
            if public.sibling_result_out_of_step(mem.lead_id) then
                notes := notes || 'result_out_of_step'::text;
            end if;

            -- Whether the full payer still has the highest School fee before
            -- discount among the members ranked for the place. Fees need
            -- payments.view.
            highest := null;
            if code = 'full_payer' and fees_visible then
                select coalesce(
                           (select f.band_fee from public.lead_fee_amounts(mem.lead_id) f)
                           >= coalesce(max(fee.band_fee), 0),
                           false)
                into highest
                from public.sibling_group_members o
                join public.leads s on s.id = o.lead_id
                left join public.lead_sibling_results rs on rs.lead_id = s.id
                cross join lateral public.lead_fee_amounts(s.id) fee
                where o.group_id = own_group and o.lead_id <> mem.lead_id
                  and (o.legacy or public.sibling_basis_counts(o.basis))
                  and s.status not in ('Enrolled', 'Declined') and s.closure is null
                  and coalesce(rs.source::text, 'auto') <> 'manual'
                  and rs.locked_result is null
                  and not exists (
                      select 1 from public.discount_requests d
                      where d.lead_id = s.id and d.state = 'granted' and d.kind in ('staff_child', 'qualified_orphan')
                  );
            end if;

            last_edit := null;
            if fees_visible then
                select jsonb_build_object(
                           'edit_id', e.id, 'value', e.value, 'reason', e.reason, 'created_at', e.created_at,
                           'staff_id', e.staff_id, 'staff_name', s.full_name
                       )
                into last_edit
                from public.sibling_fee_edits e
                join public.staff_members s on s.id = e.staff_id
                where e.lead_id = mem.lead_id
                order by e.created_at desc, e.id
                limit 1;
            end if;

            members := members || jsonb_build_array(jsonb_build_object(
                'lead_id', target.id,
                'student_name', target.student_name,
                'class_name', target.class_name,
                'status', target.status,
                'lead_open', target.status <> 'Declined' and target.closure is null,
                'legacy', mem.legacy,
                'basis', mem.basis,
                'sibling_of_lead_id', (select m.sibling_of_lead_id from public.sibling_group_members m where m.lead_id = target.id),
                'full_payer', mem.full_payer,
                'result', coalesce(stored.result, 'none'),
                'source', coalesce(stored.source, 'auto'),
                'locked_result', stored.locked_result,
                'reason', code,
                'notes', to_jsonb(notes),
                'because_of', to_jsonb(because),
                'pending_request', case when pending.id is null then null else jsonb_build_object(
                    'request_id', pending.id,
                    'sibling_of_lead_id', pending.sibling_of_lead_id,
                    'across_groups', pending.merge_from_group_id is not null,
                    'requested_at', pending.requested_at
                ) end,
                'decided_request', case when decided.id is null then null else jsonb_build_object(
                    'request_id', decided.id,
                    'state', decided.state,
                    'sibling_of_lead_id', decided.sibling_of_lead_id,
                    'decided_at', decided.decided_at,
                    'fee_edit', decided.fee_edit
                ) end,
                'larger_discount', larger,
                'highest_fee', highest,
                'fee_edit', last_edit
            ));
        end loop;

        return jsonb_build_object(
            'lead_id', explain_sibling_group.lead_id,
            'group_id', own_group,
            'all_legacy', case when own_group is null then null else not exists (
                select 1 from public.sibling_group_members m where m.group_id = own_group and not m.legacy
            ) end,
            'full_payer_lead_id', grp.full_payer_lead_id,
            -- The full payer's tie, read here so a payer in another school
            -- keeps the note (sibling_full_payer_tie would refuse it).
            'full_payer_tie', case when grp.full_payer_lead_id is null then null
                                   else public.sibling_full_payer_tie_of(grp.full_payer_lead_id) end,
            'anchors', to_jsonb(group_anchors),
            'grants_paused', paused,
            'members', members
        );
    end;
    $function$
;

-- public.preview_sibling_fee_edit(lead_id uuid, value text)
CREATE OR REPLACE FUNCTION public.preview_sibling_fee_edit(lead_id uuid, value text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        chosen public.sibling_fee_edit_value;
        answer jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.record') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(preview_sibling_fee_edit.lead_id);
        chosen := public.sibling_fee_edit_value_of(preview_sibling_fee_edit.value);

        -- The save's own steps, rolled back: what it lists is what the save
        -- would do from the same state.
        begin
            answer := public.sibling_fee_edit_run(preview_sibling_fee_edit.lead_id, chosen);
            raise exception using errcode = 'P0114', message = 'sibling_fee_edit_preview';
        exception when sqlstate 'P0114' then
            null;
        end;

        return jsonb_build_object('result', 'preview') || answer
            || jsonb_build_object('changes', public.seen_fee_changes(answer -> 'changes'));
    end;
    $function$
;

-- public.edit_sibling_fee(lead_id uuid, value text, reason text, note text, request_id uuid)
CREATE OR REPLACE FUNCTION public.edit_sibling_fee(lead_id uuid, value text, reason text, note text, request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        chosen public.sibling_fee_edit_value;
        chosen_reason public.sibling_fee_edit_reason;
        clean_note text := nullif(btrim(coalesce(edit_sibling_fee.note, '')), '');
        staff_id uuid;
        earlier public.sibling_fee_edits;
        answer jsonb;
        new_id uuid;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.record') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(edit_sibling_fee.lead_id);
        if edit_sibling_fee.request_id is null then
            raise exception 'request_missing';
        end if;
        chosen := public.sibling_fee_edit_value_of(edit_sibling_fee.value);
        begin
            chosen_reason := edit_sibling_fee.reason::public.sibling_fee_edit_reason;
        exception when invalid_text_representation then
            chosen_reason := null;
        end;
        if chosen_reason is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'reason')::text;
        end if;
        if char_length(clean_note) > 1000 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'note')::text;
        end if;
        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();
        if staff_id is null then
            raise exception 'not_permitted';
        end if;

        -- The locks first, so a retry waits for the first try and then sees it.
        perform public.lock_lead_family(edit_sibling_fee.lead_id);
        perform 1 from public.leads l where l.id = edit_sibling_fee.lead_id for update;

        select * into earlier from public.sibling_fee_edits e where e.request_id = edit_sibling_fee.request_id;
        if found then
            if earlier.lead_id is distinct from edit_sibling_fee.lead_id
               or earlier.value is distinct from chosen
               or earlier.reason is distinct from chosen_reason
               or earlier.note is distinct from clean_note then
                raise exception 'request_reused';
            end if;
            return jsonb_build_object(
                'result', 'saved',
                'edit_id', earlier.id,
                'lead_id', earlier.lead_id,
                'value', earlier.value,
                'old', jsonb_build_object('result', earlier.old_result, 'source', earlier.old_source),
                'new', jsonb_build_object('result', earlier.new_result, 'source', earlier.new_source),
                'changes', public.seen_fee_changes(earlier.changes)
            );
        end if;

        answer := public.sibling_fee_edit_run(edit_sibling_fee.lead_id, chosen);

        -- The locks above serialize retries on one lead. The same request_id
        -- used at the same moment on another family's lead passes the check
        -- above and stops here on the unique key: that is a reused request,
        -- and the whole edit rolls back.
        begin
            insert into public.sibling_fee_edits (
                request_id, lead_id, staff_id, value, reason, note,
                old_result, old_source, new_result, new_source, changes
            ) values (
                edit_sibling_fee.request_id, edit_sibling_fee.lead_id, staff_id, chosen, chosen_reason, clean_note,
                (answer #>> '{old,result}')::public.sibling_result,
                (answer #>> '{old,source}')::public.sibling_result_source,
                (answer #>> '{new,result}')::public.sibling_result,
                (answer #>> '{new,source}')::public.sibling_result_source,
                answer -> 'changes'
            )
            returning id into new_id;
        exception when unique_violation then
            raise exception 'request_reused';
        end;

        if chosen = 'ten' then
            perform public.clear_sibling_fee_edit_needed(edit_sibling_fee.lead_id, chosen_reason::text);
        end if;

        return jsonb_build_object('result', 'saved', 'edit_id', new_id) || answer
            || jsonb_build_object('changes', public.seen_fee_changes(answer -> 'changes'));
    end;
    $function$
;

-- public.preview_sibling_grant(request_id uuid)
CREATE OR REPLACE FUNCTION public.preview_sibling_grant(request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    request public.discount_requests;
    fees_visible boolean;
    reach uuid[];
    fees_before jsonb;
    fees_after jsonb;
    explanation jsonb;
    changes jsonb;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('discounts.approve') then
        raise exception 'not_permitted';
    end if;
    select * into request
    from public.discount_requests r
    where r.id = preview_sibling_grant.request_id;
    if not found then
        raise exception 'not_found';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(request.lead_id);
    if request.kind <> 'sibling' then
        raise exception 'not_found';
    end if;
    fees_visible := public.has_permission('payments.view');

    -- The grant's own steps, rolled back: what this returns is what the
    -- grant would do from the same state. Variables keep their values after
    -- the rollback; the rows don't.
    begin
        -- The grant's locks first, so the fees read before it are the ones
        -- it starts from.
        perform public.lock_lead_families(array_remove(array[request.lead_id, request.sibling_of_lead_id], null));
        reach := public.sibling_fee_edit_reach(request.lead_id);
        if request.sibling_of_lead_id is not null then
            reach := array(select distinct x from unnest(reach || public.sibling_fee_edit_reach(request.sibling_of_lead_id)) x);
        end if;
        fees_before := public.sibling_fee_edit_fees(reach);

        perform public.decide_discount(request.id, 'grant', null);

        reach := array(select distinct x from unnest(reach || public.sibling_fee_edit_reach(request.lead_id)) x);
        fees_after := public.sibling_fee_edit_fees(reach);
        -- The group is named only to staff who may view leads; a role that
        -- may approve discounts without it still gets the fees below.
        if public.has_permission('leads.view') then
            explanation := public.explain_sibling_group(request.lead_id);
            explanation := explanation || jsonb_build_object(
                'full_payer_tie',
                case when explanation ->> 'full_payer_lead_id' is null then null
                     -- The full payer may be in another school: read
                     -- without its guard, as before the split.
                     else public.sibling_full_payer_tie_of((explanation ->> 'full_payer_lead_id')::uuid) end
            );
        end if;

        if fees_visible then
            select coalesce(jsonb_agg(jsonb_build_object(
                       'lead_id', x,
                       -- Named here, so staff who may see fees but not leads
                       -- still read whose fee moves. Without leads.view only
                       -- the students the request itself names are named
                       -- (as pending_sibling_requests names them); any other
                       -- member whose fee moves stays unnamed.
                       'student_name', case
                           when public.has_permission('leads.view')
                                or x = request.lead_id or x = request.sibling_of_lead_id
                               then (select l.student_name from public.leads l where l.id = x)
                       end,
                       'before', (fees_before -> x::text ->> 'school_fee')::integer,
                       'after', (fees_after -> x::text ->> 'school_fee')::integer
                   ) order by x), '[]'::jsonb)
            into changes
            from unnest(reach) x
            where (fees_before -> x::text ->> 'school_fee') is distinct from (fees_after -> x::text ->> 'school_fee')
              -- School split (ADR 0011): only students the caller may see.
              and exists (select 1 from public.leads l where l.id = x and l.class_name = any ((select public.staff_classes())::public.lead_class[]));
        end if;

        raise exception using errcode = 'P0116', message = 'sibling_grant_preview';
    exception when sqlstate 'P0116' then
        null;
    end;

    return jsonb_build_object('explanation', explanation, 'changes', changes);
end;
$function$;

-- public.preview_father_name_change(lead_id uuid, father_full_name text)
CREATE OR REPLACE FUNCTION public.preview_father_name_change(lead_id uuid, father_full_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        member public.sibling_group_members;
        counted boolean := false;
        member_ids uuid[];
        after_basis text;
        sees_fees boolean;
        own_before integer;
        own_after integer;
        fees_before jsonb := '{}'::jsonb;
        fees_after jsonb := '{}'::jsonb;
        fees jsonb := '[]'::jsonb;
        other uuid;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(preview_father_name_change.lead_id);
        -- lead_school_fee's own rule: leads.view and payments.view. The other
        -- members' fees are read through lead_fee_amounts, its unguarded
        -- source, so a sibling in another school doesn't refuse the preview.
        sees_fees := public.has_permission('leads.view') and public.has_permission('payments.view');

        -- Everything below runs and is rolled back. Only this block raises
        -- U0421, so any other error is the save's own refusal and leaves the
        -- function. The save's lock comes first, so the group and the fees
        -- read before it are the ones the save starts from. Variables keep
        -- their values after the rollback; the rows don't.
        begin
            perform public.lock_lead_family(preview_father_name_change.lead_id);

            -- Only a member that counts by its father's name can stop counting.
            select * into member from public.sibling_group_members m where m.lead_id = preview_father_name_change.lead_id;
            if member.group_id is null or member.legacy or coalesce(member.basis::text, '') not in ('matched', 'typo_confirmed') then
                raise exception 'preview_only' using errcode = 'U0421';
            end if;
            counted := true;

            member_ids := array(select x from unnest(public.sibling_fee_edit_reach(preview_father_name_change.lead_id)) x order by x);
            -- The lead's own School fee is read for everyone: whether it
            -- rises is the warning's subject, not an amount.
            own_before := (select f.school_fee from public.lead_fee_amounts(preview_father_name_change.lead_id) f);
            if sees_fees then
                foreach other in array member_ids loop
                    fees_before := fees_before || jsonb_build_object(other::text, (select f.school_fee from public.lead_fee_amounts(other) f));
                end loop;
            end if;

            perform public.update_lead_details(
                preview_father_name_change.lead_id,
                jsonb_build_object('father_full_name', preview_father_name_change.father_full_name)
            );

            select m.basis::text into after_basis
            from public.sibling_group_members m
            where m.lead_id = preview_father_name_change.lead_id;
            own_after := (select f.school_fee from public.lead_fee_amounts(preview_father_name_change.lead_id) f);
            if sees_fees then
                foreach other in array member_ids loop
                    fees_after := fees_after || jsonb_build_object(other::text, (select f.school_fee from public.lead_fee_amounts(other) f));
                end loop;
            end if;
            raise exception 'preview_only' using errcode = 'U0421';
        exception when sqlstate 'U0421' then
            null;
        end;

        if not counted then
            return jsonb_build_object('stops_counting', false, 'fee_rises', false, 'fees', null);
        end if;

        if sees_fees then
            foreach other in array member_ids loop
                if (fees_before -> other::text) is distinct from (fees_after -> other::text)
                   -- School split (ADR 0011): only students the caller may see.
                   and exists (select 1 from public.leads l where l.id = other and l.class_name = any ((select public.staff_classes())::public.lead_class[])) then
                    fees := fees || jsonb_build_array(jsonb_build_object(
                        'lead_id', other,
                        'before', fees_before -> other::text,
                        'after', fees_after -> other::text
                    ));
                end if;
            end loop;
        end if;

        return jsonb_build_object(
            'stops_counting', after_basis is null or after_basis not in ('matched', 'typo_confirmed'),
            'fee_rises', coalesce(own_after > own_before, false),
            'fees', case when sees_fees then fees end
        );
    end;
    $function$
;

-- public.admission_form_family(lead_id uuid)
CREATE OR REPLACE FUNCTION public.admission_form_family(lead_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    submission public.admission_submissions;
    found_lead boolean;
    child_ids uuid[];
    contact public.guardian_contacts;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(l.id) from public.leads l where l.id = admission_form_family.lead_id;

    select exists (select 1 from public.leads l where l.id = admission_form_family.lead_id) into found_lead;
    if not found_lead then
        return jsonb_build_object('result', 'not_found');
    end if;

    select s.* into submission
    from public.admission_submissions s
    cross join lateral jsonb_each(s.outcomes) o
    where o.value ->> 'result' = 'created' and o.value ->> 'lead_id' = admission_form_family.lead_id::text
    order by s.created_at
    limit 1;
    if submission.submission_key is null then
        return jsonb_build_object('result', 'not_admission_form');
    end if;

    child_ids := array(
        select (o.value ->> 'lead_id')::uuid
        from jsonb_each(submission.outcomes) o
        where o.value ->> 'result' = 'created'
        order by (o.key)::integer
    );

    select g.* into contact
    from public.leads l
    join public.guardian_contacts g on g.id = l.guardian_contact_id
    where l.id = admission_form_family.lead_id;

    return jsonb_build_object(
        'result', 'family',
        'sent_on', (submission.created_at at time zone 'Africa/Dar_es_Salaam')::date,
        'contact', case when contact.id is null then null else jsonb_build_object(
            'id', contact.id,
            'full_name', contact.full_name,
            -- The looked-up child's own relationship to the parent (#312).
            'relationship', (select l.custodian_relationship from public.leads l where l.id = admission_form_family.lead_id),
            'relationship_description', (
                select l.custodian_relationship_description from public.leads l where l.id = admission_form_family.lead_id
            ),
            'phone', contact.phone,
            'whatsapp', contact.whatsapp,
            'family_match', contact.pending_family_match_id is not null
        ) end,
        'children', coalesce((
            select jsonb_agg(case when not l.class_name = any ((select public.staff_classes())::public.lead_class[]) then jsonb_build_object(
                'lead_id', l.id, 'student_name', l.student_name, 'class_name', l.class_name, 'hidden', true
            ) else jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'father_full_name', l.father_full_name,
                'gender', l.gender,
                'class_name', l.class_name,
                'enrollment_year', l.enrollment_year,
                'day_or_boarding', l.day_or_boarding,
                'status', l.status,
                'closure', l.closure,
                'previous_school_name', l.previous_school_name,
                'previous_school_type', l.previous_school_type,
                'previous_school_region', l.previous_school_region,
                'previous_school_not_known', l.previous_school_not_known,
                'previous_school_country', l.previous_school_country,
                'last_name_from', l.last_name_from,
                'brought_by_name', l.brought_by_name,
                'contact_id', l.guardian_contact_id,
                'linked', m.group_id is not null,
                'group_id', m.group_id
            ) end order by x.position)
            from unnest(child_ids) with ordinality as x (id, position)
            join public.leads l on l.id = x.id
            -- One membership row per lead (sibling_group_members_lead_id_key).
            left join public.sibling_group_members m on m.lead_id = l.id and m.group_id is not null and not m.legacy
        ), '[]'::jsonb),
        'on_file', coalesce((
            select jsonb_agg(case when not l.class_name = any ((select public.staff_classes())::public.lead_class[]) then jsonb_build_object(
                'lead_id', l.id, 'student_name', l.student_name, 'class_name', l.class_name, 'hidden', true
            ) else jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'status', l.status,
                'closure', l.closure,
                'father_full_name', l.father_full_name
            ) end order by l.created_at, l.id)
            from public.leads l
            where contact.id is not null
              and l.guardian_contact_id = contact.id
              -- The same rule as waitingChildren in lib/services/admission-form-family.ts.
              and not (l.id = any (child_ids) and l.status = 'Applied' and l.closure is null)
        ), '[]'::jsonb)
    );
end;
$function$
;

-- public.sibling_request_json(request discount_requests)
-- The sibling's father's name only when the caller may see the sibling.
create or replace function public.sibling_request_json(request public.discount_requests)
returns jsonb
language sql
stable
set search_path = ''
as $fn$
    select jsonb_build_object(
        'id', request.id,
        'lead_id', request.lead_id,
        'state', request.state,
        'note', request.note,
        'group_id', request.group_id,
        'across_groups', request.merge_from_group_id is not null,
        'sibling_of_lead_id', request.sibling_of_lead_id,
        'sibling_of_student_name', (select l.student_name from public.leads l where l.id = request.sibling_of_lead_id),
        'sibling_of_father_full_name', (
            select l.father_full_name from public.leads l
            where l.id = request.sibling_of_lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
        ),
        'requested_at', request.requested_at,
        'requested_by_id', request.requested_by,
        'requested_by', (select s.full_name from public.staff_members s where s.id = request.requested_by),
        'decided_at', request.decided_at,
        'decided_by', (select s.full_name from public.staff_members s where s.id = request.decided_by),
        'refusal_reason', request.refusal_reason,
        'withdrawn_by', (select s.full_name from public.staff_members s where s.id = request.withdrawn_by),
        'withdrawn_reason', request.withdrawn_reason,
        'fee_edit', request.fee_edit,
        'fee_edit_closed_at', request.fee_edit_closed_at,
        'fee_edit_closed_by', (select s.full_name from public.staff_members s where s.id = request.fee_edit_closed_by),
        'fee_edit_reason', request.fee_edit_reason
    );
$fn$;

-- public.register_students(visited_on date, people jsonb, students jsonb)
CREATE OR REPLACE FUNCTION public.register_students(visited_on date, people jsonb, students jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        this_year integer := extract(year from public.tanzania_today());
        n integer;
        np integer;
        i integer;
        j integer;
        k integer;
        item jsonb;
        person jsonb;
        -- People, by number.
        p_contact uuid[] := '{}';
        p_name text[] := '{}';
        p_phone text[] := '{}';
        p_whatsapp text[] := '{}';
        p_extra jsonb[] := '{}';
        p_rel public.guardian_relationship[] := '{}';
        p_desc text[] := '{}';
        p_used boolean[] := '{}';
        p_father_name text[] := '{}';
        -- The relationship stored on each person once saved.
        p_stored_rel public.guardian_relationship[] := '{}';
        p_stored_desc text[] := '{}';
        one_phone text;
        extra text[];
        -- Students, by number.
        s_name text[] := '{}';
        s_father text[] := '{}';
        s_class public.lead_class[] := '{}';
        s_year integer[] := '{}';
        s_boarding public.day_or_boarding[] := '{}';
        s_gender public.student_gender[] := '{}';
        s_person integer[] := '{}';
        s_rel public.guardian_relationship[] := '{}';
        s_desc text[] := '{}';
        s_by_name text[] := '{}';
        s_by_phone text[] := '{}';
        s_by_rel text[] := '{}';
        s_school text[] := '{}';
        s_school_type public.previous_school_type[] := '{}';
        s_school_region text[] := '{}';
        s_school_unknown boolean[] := '{}';
        s_school_country text[] := '{}';
        s_last_from public.student_last_name_from[] := '{}';
        s_sib_student integer[] := '{}';
        s_sib_lead uuid[] := '{}';
        s_not_sibling boolean[] := '{}';
        s_choice jsonb[] := '{}';
        s_lead uuid[] := '{}';
        s_number text[] := '{}';
        s_comp integer[] := '{}';
        s_sibling jsonb[] := '{}';
        parsed record;
        custodian record;
        target uuid;
        targets uuid[] := '{}';
        existing uuid[] := '{}';
        contact public.guardian_contacts;
        phones text[];
        student_phones text[];
        match public.leads;
        duplicates jsonb := '[]';
        questions jsonb := '[]';
        changed boolean;
        attempt integer;
        new_number text;
        new_id uuid;
        kept uuid[];
        touched uuid[] := '{}';
        pending integer[];
        blocked boolean[] := '{}';
        progressed boolean;
        saved jsonb;
        same_lead public.leads;
        result_rows jsonb := '[]';
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('leads.create')
           or not public.has_permission('visits.record') then
            raise exception 'not_permitted';
        end if;

        if register_students.visited_on is null or register_students.visited_on > public.tanzania_today() then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'visit_date')::text;
        end if;
        if register_students.students is null or jsonb_typeof(register_students.students) <> 'array'
           or jsonb_array_length(register_students.students) = 0 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'students')::text;
        end if;
        n := jsonb_array_length(register_students.students);
        -- At most 8 students on one form (decision 1).
        if n > 8 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'students', 'reason', 'too_many')::text;
        end if;
        if register_students.people is null or jsonb_typeof(register_students.people) <> 'array'
           or jsonb_array_length(register_students.people) = 0 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'people')::text;
        end if;
        np := jsonb_array_length(register_students.people);
        if np > n then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'people', 'reason', 'too_many')::text;
        end if;

        -- ------------------------------------------------------------------
        -- The people.
        -- ------------------------------------------------------------------
        for k in 1..np loop
            person := register_students.people -> (k - 1);
            if jsonb_typeof(person) <> 'object' then
                raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'person')::text;
            end if;
            p_used[k] := false;
            p_rel[k] := null;
            p_desc[k] := null;
            p_father_name[k] := null;
            if nullif(person ->> 'contact_id', '') is not null then
                begin
                    p_contact[k] := (person ->> 'contact_id')::uuid;
                exception when invalid_text_representation then
                    raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'contact')::text;
                end;
                if p_contact[k] = any (p_contact[1:k - 1]) then
                    raise exception 'invalid'
                        using detail = jsonb_build_object('person', k, 'field', 'contact', 'reason', 'repeated_on_form')::text;
                end if;
                -- The stored person is kept (S6): nothing typed may replace it.
                if nullif(btrim(coalesce(person ->> 'full_name', '')), '') is not null
                   or public.name_part(person ->> 'first_name') is not null
                   or public.name_part(person ->> 'middle_name') is not null
                   or public.name_part(person ->> 'last_name') is not null
                   or nullif(btrim(coalesce(person ->> 'phone', '')), '') is not null
                   or nullif(btrim(coalesce(person ->> 'whatsapp', '')), '') is not null then
                    raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'contact')::text;
                end if;
                extra := '{}';
                if person -> 'also_check_phones' is not null and jsonb_typeof(person -> 'also_check_phones') <> 'null' then
                    if jsonb_typeof(person -> 'also_check_phones') <> 'array' then
                        raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'also_check_phones')::text;
                    end if;
                    extra := array(
                        select x from jsonb_array_elements_text(person -> 'also_check_phones') e, public.normalize_phone(e) x
                        where x is not null
                    );
                end if;
                p_extra[k] := to_jsonb(extra);
                p_name[k] := null;
                p_phone[k] := null;
                p_whatsapp[k] := null;
            else
                p_contact[k] := null;
                p_extra[k] := '[]';
                -- The name in its three parts (#400). A one-box name is
                -- refused, so no caller stores one by mistake.
                if nullif(btrim(coalesce(person ->> 'full_name', '')), '') is not null then
                    raise exception 'invalid'
                        using detail = jsonb_build_object('person', k, 'field', 'contact_name', 'reason', 'name_parts')::text;
                end if;
                p_name[k] := public.registration_person_name(person, k);
                p_phone[k] := public.normalize_phone(coalesce(person ->> 'phone', ''));
                if p_phone[k] is null then
                    raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'phone')::text;
                end if;
                p_whatsapp[k] := nullif(btrim(coalesce(person ->> 'whatsapp', '')), '');
                if p_whatsapp[k] is not null then
                    p_whatsapp[k] := public.normalize_phone(p_whatsapp[k]);
                    if p_whatsapp[k] is null then
                        raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'whatsapp')::text;
                    end if;
                    if p_whatsapp[k] = p_phone[k] then
                        p_whatsapp[k] := null;
                    end if;
                end if;
                -- A person is stored once per phone: two new people on one
                -- form never share a number.
                for j in 1..k - 1 loop
                    if p_contact[j] is null
                       and array[p_phone[k], p_whatsapp[k]] && array_remove(array[p_phone[j], p_whatsapp[j]], null) then
                        raise exception 'invalid'
                            using detail = jsonb_build_object('person', k, 'field', 'phone', 'reason', 'repeated_on_form')::text;
                    end if;
                end loop;
            end if;
        end loop;

        -- ------------------------------------------------------------------
        -- The students.
        -- ------------------------------------------------------------------
        for i in 1..n loop
            item := register_students.students -> (i - 1);
            if jsonb_typeof(item) <> 'object' then
                raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'student')::text;
            end if;

            select * into parsed from public.registration_name(item, i);
            s_name[i] := parsed.student_name;
            s_father[i] := parsed.father_full_name;
            s_last_from[i] := public.registration_last_name_from(item, i);

            begin
                s_class[i] := (item ->> 'class_name')::public.lead_class;
            exception when invalid_text_representation then
                s_class[i] := null;
            end;
            if s_class[i] is null then
                raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'class_name')::text;
            end if;
            begin
                s_year[i] := (item ->> 'enrollment_year')::integer;
            exception when invalid_text_representation or numeric_value_out_of_range then
                s_year[i] := null;
            end;
            -- Staff choose from the current year and the next two.
            if s_year[i] is null or s_year[i] not between this_year and this_year + 2 then
                raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'enrollment_year')::text;
            end if;
            begin
                s_boarding[i] := (item ->> 'day_or_boarding')::public.day_or_boarding;
            exception when invalid_text_representation then
                s_boarding[i] := null;
            end;
            if s_boarding[i] is null then
                raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'day_or_boarding')::text;
            end if;
            s_gender[i] := public.student_gender_of(item -> 'gender', i);

            select * into custodian from public.registration_custodian(item -> 'custodian', i);
            begin
                k := (item -> 'custodian' ->> 'person')::integer;
            exception when invalid_text_representation or numeric_value_out_of_range then
                k := null;
            end;
            if k is null or k not between 1 and np then
                raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'custodian')::text;
            end if;
            s_person[i] := k;
            s_rel[i] := custodian.custodian_relationship;
            s_desc[i] := custodian.custodian_relationship_description;
            if not p_used[k] then
                p_used[k] := true;
                p_rel[k] := custodian.custodian_relationship;
                p_desc[k] := custodian.custodian_relationship_description;
            end if;
            -- "The father is the main custodian": a new person with no name
            -- typed takes the father's full name. Two children can share
            -- that person only with the same father's name.
            if custodian.father and p_contact[k] is null and p_name[k] is null then
                if p_father_name[k] is null then
                    p_father_name[k] := s_father[i];
                elsif public.normalize_father_name(p_father_name[k]) <> public.normalize_father_name(s_father[i]) then
                    raise exception 'invalid'
                        using detail = jsonb_build_object('student', i, 'field', 'custodian', 'reason', 'father_names_differ')::text;
                end if;
            end if;

            select * into parsed from public.registration_brought_by(item -> 'brought_by', i);
            s_by_name[i] := parsed.name;
            s_by_phone[i] := parsed.phone;
            s_by_rel[i] := parsed.brought_by_relationship;

            select * into parsed from public.registration_previous_school(item -> 'previous_school', s_class[i], i);
            s_school[i] := parsed.name;
            s_school_type[i] := parsed.school_type;
            s_school_region[i] := parsed.region;
            s_school_unknown[i] := parsed.not_known;
            s_school_country[i] := public.registration_previous_school_country(item -> 'previous_school', s_school_region[i], i);

            -- The sibling choice: another student on the form, a lead on
            -- file, or none.
            s_sib_student[i] := null;
            s_sib_lead[i] := null;
            s_not_sibling[i] := coalesce(item -> 'not_a_sibling' = 'true'::jsonb, false);
            if item -> 'sibling_of' is not null and jsonb_typeof(item -> 'sibling_of') <> 'null' then
                if s_not_sibling[i] or jsonb_typeof(item -> 'sibling_of') <> 'object' then
                    raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'sibling_of')::text;
                end if;
                if item -> 'sibling_of' ? 'student' then
                    begin
                        s_sib_student[i] := (item -> 'sibling_of' ->> 'student')::integer;
                    exception when invalid_text_representation or numeric_value_out_of_range then
                        s_sib_student[i] := null;
                    end;
                    if s_sib_student[i] is null or s_sib_student[i] not between 1 and n or s_sib_student[i] = i then
                        raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'sibling_of')::text;
                    end if;
                else
                    begin
                        s_sib_lead[i] := (item -> 'sibling_of' ->> 'lead_id')::uuid;
                    exception when invalid_text_representation then
                        s_sib_lead[i] := null;
                    end;
                    if s_sib_lead[i] is null then
                        raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'sibling_of')::text;
                    end if;
                    targets := targets || s_sib_lead[i];
                end if;
            end if;
            -- The answers the link may need. The student's own father's
            -- name comes from its name fields, never from here.
            s_choice[i] := jsonb_strip_nulls(jsonb_build_object(
                'sibling_father_full_name', item -> 'sibling_father_full_name',
                'name_answer', item -> 'name_answer',
                'request_note', item -> 'request_note',
                'request_id', item -> 'request_id'
            ));
        end loop;

        for k in 1..np loop
            if not p_used[k] then
                raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'person', 'reason', 'unused')::text;
            end if;
            if p_contact[k] is null then
                p_name[k] := coalesce(p_name[k], p_father_name[k]);
                if p_name[k] is null then
                    raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'contact_name')::text;
                end if;
            else
                existing := existing || p_contact[k];
            end if;
        end loop;

        if exists (select 1 from unnest(s_sib_student) x where x is not null) or cardinality(targets) > 0 then
            if not public.has_permission('leads.edit') then
                raise exception 'not_permitted';
            end if;
        end if;

        -- School split (ADR 0011): the students on file it links new children
        -- to. A missing one keeps its own answer below.
        perform public.require_lead_access(l.id) from public.leads l where l.id = any (targets);

        -- ------------------------------------------------------------------
        -- Every lock, before the first write.
        -- ------------------------------------------------------------------
        perform public.lock_registration(existing, targets);

        -- The known people's rows, shared, so a correction to their numbers
        -- waits for this form, or this form checks the corrected numbers.
        perform 1 from public.guardian_contacts g where g.id = any (existing) order by g.id for share;
        for k in 1..np loop
            if p_contact[k] is not null then
                select * into contact from public.guardian_contacts g where g.id = p_contact[k];
                if not found then
                    raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'contact')::text;
                end if;
                p_phone[k] := contact.phone;
                p_whatsapp[k] := contact.whatsapp;
                -- The person's relationship is the one their first child holds
                -- (#312); a person with no child yet takes this form's.
                p_stored_rel[k] := (
                    select r.custodian_relationship from public.contact_first_child_relationship(p_contact[k]) r
                );
                p_stored_desc[k] := (
                    select r.custodian_relationship_description from public.contact_first_child_relationship(p_contact[k]) r
                );
                if p_stored_rel[k] is null then
                    p_stored_rel[k] := p_rel[k];
                    p_stored_desc[k] := p_desc[k];
                end if;
            else
                p_stored_rel[k] := p_rel[k];
                p_stored_desc[k] := p_desc[k];
            end if;
        end loop;

        -- The same student twice on the form: the same name with custodians
        -- sharing any phone, known people included (their stored numbers and
        -- the ones staff typed).
        for i in 2..n loop
            for j in 1..i - 1 loop
                if public.normalize_student_name(s_name[i]) = public.normalize_student_name(s_name[j])
                   and array_remove(
                           array[p_phone[s_person[i]], p_whatsapp[s_person[i]]]
                               || array(select jsonb_array_elements_text(p_extra[s_person[i]])), null)
                       && array_remove(
                           array[p_phone[s_person[j]], p_whatsapp[s_person[j]]]
                               || array(select jsonb_array_elements_text(p_extra[s_person[j]])), null) then
                    raise exception 'invalid'
                        using detail = jsonb_build_object('student', i, 'field', 'student_name', 'reason', 'repeated_on_form', 'same_as_student', j)::text;
                end if;
            end loop;
        end loop;

        -- Creations that share a phone number one after the other, in one
        -- order (as create_lead).
        phones := array(
            select distinct p from (
                select unnest(p_phone) as p
                union all select unnest(p_whatsapp)
                union all select jsonb_array_elements_text(e) from unnest(p_extra) e
            ) s where p is not null order by p
        );
        foreach one_phone in array phones loop
            perform pg_advisory_xact_lock(hashtextextended('lead-phone:' || one_phone, 0));
        end loop;

        -- The on-file siblings' rows, in id order.
        perform 1 from public.leads l where l.id = any (targets) order by l.id for update;
        for i in 1..n loop
            if s_sib_lead[i] is not null and not exists (select 1 from public.leads l where l.id = s_sib_lead[i]) then
                raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'sibling_of', 'reason', 'not_found')::text;
            end if;
        end loop;

        -- ------------------------------------------------------------------
        -- Duplicates: the same name with the same custodian phone, on file
        -- under any status or closure mark (as create_lead).
        -- ------------------------------------------------------------------
        for i in 1..n loop
            k := s_person[i];
            student_phones := array_remove(
                array[p_phone[k], p_whatsapp[k]] || array(select jsonb_array_elements_text(p_extra[k])), null
            );
            select l.* into match
            from public.leads l
            join public.guardian_contacts g on g.id = l.guardian_contact_id
            where l.student_name_key = public.normalize_student_name(s_name[i])
              and (g.phone = any (student_phones) or g.whatsapp = any (student_phones))
            order by l.created_at, l.id
            limit 1;
            if found then
                duplicates := duplicates || jsonb_build_array(jsonb_build_object(
                    'student', i,
                    'lead_id', match.id,
                    'admission_number', match.admission_number,
                    'status', match.status,
                    'closure', match.closure
                ));
            end if;
        end loop;
        if jsonb_array_length(duplicates) > 0 then
            return jsonb_build_object('result', 'duplicate', 'duplicates', duplicates);
        end if;

        -- ------------------------------------------------------------------
        -- Same father, no choice (R8): staff are asked "Sibling of [X]?".
        -- Students linked to each other on the form, directly or through
        -- others, are one set; an on-file lead one of them links to belongs
        -- to that set.
        -- ------------------------------------------------------------------
        for i in 1..n loop
            s_comp[i] := i;
        end loop;
        loop
            changed := false;
            for i in 1..n loop
                j := s_sib_student[i];
                if j is not null and s_comp[i] <> s_comp[j] then
                    s_comp[i] := least(s_comp[i], s_comp[j]);
                    s_comp[j] := s_comp[i];
                    changed := true;
                end if;
            end loop;
            exit when not changed;
        end loop;

        for i in 1..n loop
            if s_sib_student[i] is not null or s_sib_lead[i] is not null or s_not_sibling[i] then
                continue;
            end if;
            for j in 1..n loop
                if j <> i and s_comp[j] <> s_comp[i]
                   and public.normalize_father_name(s_father[j]) = public.normalize_father_name(s_father[i])
                   -- A student that answered Not a sibling settled it. Two
                   -- students with no choice: the later one is asked.
                   and not s_not_sibling[j]
                   and (s_sib_student[j] is not null or s_sib_lead[j] is not null or j < i) then
                    questions := questions || jsonb_build_array(jsonb_build_object(
                        'student', i, 'question', 'same_father', 'other_student', j
                    ));
                    exit;
                end if;
            end loop;
            if exists (select 1 from jsonb_array_elements(questions) q where (q ->> 'student')::integer = i) then
                continue;
            end if;
            select l.* into same_lead
            from public.leads l
            where l.guardian_contact_id = any (existing)
              and l.status <> 'Declined' and l.closure is null
              and public.normalize_father_name(l.father_full_name) = public.normalize_father_name(s_father[i])
              -- School split (ADR 0011): not a child the caller may not see,
              -- until the owner decides on linking across schools.
              and l.class_name = any ((select public.staff_classes())::public.lead_class[])
              and not exists (
                  select 1 from generate_subscripts(s_sib_lead, 1) x
                  where s_comp[x] = s_comp[i] and s_sib_lead[x] = l.id
              )
            order by l.created_at, l.id
            limit 1;
            if found then
                questions := questions || jsonb_build_array(jsonb_build_object(
                    'student', i, 'question', 'same_father',
                    'other_lead_id', same_lead.id, 'other_admission_number', same_lead.admission_number
                ));
            end if;
        end loop;

        -- ------------------------------------------------------------------
        -- The writes, in one subtransaction: a question undoes them all.
        -- ------------------------------------------------------------------
        begin
            -- New people.
            for k in 1..np loop
                if p_contact[k] is null then
                    insert into public.guardian_contacts (
                        full_name, phone, whatsapp, origin, pending_family_match_id
                    ) values (
                        p_name[k], p_phone[k], p_whatsapp[k], 'front_desk', null
                    )
                    returning id into new_id;
                    p_contact[k] := new_id;
                end if;
            end loop;

            -- The students, with no legacy group (S1, R5).
            perform set_config('app.sibling_registration', 'on', true);
            for i in 1..n loop
                k := s_person[i];
                -- ADMSN- and five random digits. The unique constraint
                -- catches a collision and the loop draws again.
                for attempt in 1..20 loop
                    new_number := 'ADMSN-' || lpad(floor(random() * 100000)::integer::text, 5, '0');
                    begin
                        insert into public.leads (
                            admission_number, student_name, class_name, enrollment_year, day_or_boarding,
                            status, visit_date, guardian_contact_id, returning_family_joined,
                            father_full_name, father_full_name_source,
                            custodian_relationship, custodian_relationship_description, custodian_relationship_own,
                            brought_by_name, brought_by_phone, brought_by_relationship,
                            previous_school_name, previous_school_type, previous_school_region, previous_school_not_known,
                            previous_school_country, gender, last_name_from
                        ) values (
                            new_number, s_name[i], s_class[i], s_year[i], s_boarding[i],
                            'Visited', register_students.visited_on, p_contact[k],
                            -- Joining a known Family at the front desk.
                            p_contact[k] = any (existing),
                            s_father[i], 'entered',
                            s_rel[i], s_desc[i],
                            -- Its own when it differs from the person's.
                            (s_rel[i], s_desc[i]) is distinct from (p_stored_rel[k], p_stored_desc[k]),
                            s_by_name[i], s_by_phone[i], s_by_rel[i],
                            s_school[i], s_school_type[i], s_school_region[i], s_school_unknown[i],
                            s_school_country[i], s_gender[i], s_last_from[i]
                        )
                        returning id into new_id;
                        exit;
                    exception when unique_violation then
                        if attempt = 20 then
                            raise exception 'unavailable';
                        end if;
                    end;
                end loop;
                s_lead[i] := new_id;
                s_number[i] := new_number;
                insert into public.sibling_group_members (lead_id, group_id, legacy, cause, sibling_choice_made)
                values (new_id, null, false, 'registration', true);
            end loop;
            perform set_config('app.sibling_registration', '', true);

            -- A link never raises a fee by itself (R38): every member of an
            -- on-file sibling's group holding an automatic 10% keeps it.
            kept := array(
                select m.lead_id
                from public.sibling_group_members m
                join public.lead_sibling_results r on r.lead_id = m.lead_id
                where m.group_id in (
                    select t.group_id from public.sibling_group_members t
                    where t.lead_id = any (targets) and t.group_id is not null
                )
                  and r.result = 'ten' and r.source = 'auto'
            );
            perform set_config('app.sibling_keep_ten', array_to_string(kept, ','), true);

            -- The links: a student after the student it links to, so a
            -- student joins its target's group before anyone joins its own.
            -- A link waiting on an answer holds back the students linked to
            -- it, so they get no question built on a group that may change.
            pending := array(select x from generate_series(1, n) x where s_sib_student[x] is not null or s_sib_lead[x] is not null);
            for i in 1..n loop
                blocked[i] := false;
                s_sibling[i] := null;
            end loop;
            while cardinality(pending) > 0 loop
                progressed := false;
                foreach i in array pending loop
                    j := s_sib_student[i];
                    if j is not null and j = any (pending) then
                        continue;
                    end if;
                    pending := array_remove(pending, i);
                    progressed := true;
                    if j is not null and blocked[j] then
                        blocked[i] := true;
                        continue;
                    end if;
                    target := coalesce(s_lead[j], s_sib_lead[i]);
                    saved := public.save_sibling_choice(s_lead[i], target, s_choice[i], i);
                    if saved ->> 'result' = 'question' then
                        blocked[i] := true;
                        questions := questions || jsonb_build_array(saved - 'result');
                    else
                        s_sibling[i] := saved - 'result' - 'left_group';
                        touched := touched || (saved ->> 'group_id')::uuid || (saved ->> 'left_group')::uuid;
                    end if;
                end loop;
                if not progressed then
                    -- Students linked in a ring: the lowest number goes first.
                    i := (select min(x) from unnest(pending) x);
                    pending := array_remove(pending, i);
                    saved := public.save_sibling_choice(s_lead[i], s_lead[s_sib_student[i]], s_choice[i], i);
                    if saved ->> 'result' = 'question' then
                        blocked[i] := true;
                        questions := questions || jsonb_build_array(saved - 'result');
                    else
                        s_sibling[i] := saved - 'result' - 'left_group';
                        touched := touched || (saved ->> 'group_id')::uuid || (saved ->> 'left_group')::uuid;
                    end if;
                end if;
            end loop;

            if jsonb_array_length(questions) > 0 then
                raise exception using errcode = 'P0114', message = 'registration_questions';
            end if;

            -- Each touched group once, then requests that no longer ask
            -- anything.
            perform public.recompute_sibling_groups_once(touched, 'sibling');
            perform public.withdraw_stale_sibling_requests(array(
                select distinct x from (
                    select unnest(public.sibling_group_leads(g)) as x
                    from unnest(touched) g where g is not null
                    union all select unnest(s_lead)
                ) s
            ));
            perform set_config('app.sibling_keep_ten', '', true);
        exception when sqlstate 'P0114' then
            -- A student on this form is named by its number: its lead was
            -- rolled back with everything else.
            return jsonb_build_object(
                'result', 'questions',
                'questions', (
                    select jsonb_agg(
                        case
                            when x.n is not null then (q - 'sibling_lead_id') || jsonb_build_object('sibling_student', x.n)
                            else q
                        end
                        order by (q ->> 'student')::integer, q ->> 'question')
                    from jsonb_array_elements(questions) q
                    left join lateral (
                        select y as n from generate_subscripts(s_lead, 1) y
                        where s_lead[y]::text = q ->> 'sibling_lead_id'
                    ) x on true
                )
            );
        end;

        for i in 1..n loop
            result_rows := result_rows || jsonb_build_array(jsonb_build_object(
                'student', i,
                'lead_id', s_lead[i],
                'admission_number', s_number[i],
                'sibling', s_sibling[i]
            ));
        end loop;
        return jsonb_build_object('result', 'created', 'students', result_rows);
    end;
    $function$;

-- public.complete_admission_visit(visited_on date, people jsonb, students jsonb)
CREATE OR REPLACE FUNCTION public.complete_admission_visit(visited_on date, people jsonb, students jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        n integer;
        np integer;
        i integer;
        j integer;
        k integer;
        item jsonb;
        person jsonb;
        -- People, by number.
        p_contact uuid[] := '{}';
        p_known boolean[] := '{}';
        p_name text[] := '{}';
        p_phone text[] := '{}';
        p_whatsapp text[] := '{}';
        p_extra jsonb[] := '{}';
        extra text[];
        p_rel public.guardian_relationship[] := '{}';
        p_desc text[] := '{}';
        p_stored_rel public.guardian_relationship[] := '{}';
        p_stored_desc text[] := '{}';
        p_used boolean[] := '{}';
        p_father_name text[] := '{}';
        -- Students, by number.
        s_lead uuid[] := '{}';
        s_item jsonb[] := '{}';
        s_name text[] := '{}';
        s_father text[] := '{}';
        s_person integer[] := '{}';
        s_rel public.guardian_relationship[] := '{}';
        s_desc text[] := '{}';
        s_by_given boolean[] := '{}';
        s_by_name text[] := '{}';
        s_by_phone text[] := '{}';
        s_by_rel text[] := '{}';
        s_school_given boolean[] := '{}';
        s_school text[] := '{}';
        s_school_type public.previous_school_type[] := '{}';
        s_school_region text[] := '{}';
        s_school_unknown boolean[] := '{}';
        s_school_country text[] := '{}';
        s_last_from public.student_last_name_from[] := '{}';
        s_gender public.student_gender[] := '{}';
        s_sib_student integer[] := '{}';
        s_sib_lead uuid[] := '{}';
        s_not_sibling boolean[] := '{}';
        s_linked boolean[] := '{}';
        s_choice jsonb[] := '{}';
        s_comp integer[] := '{}';
        s_sibling jsonb[] := '{}';
        s_number text[] := '{}';
        parsed record;
        custodian record;
        lead public.leads;
        member public.sibling_group_members;
        contact public.guardian_contacts;
        targets uuid[] := '{}';
        existing uuid[] := '{}';
        all_leads uuid[];
        submission uuid;
        one_phone text;
        phones text[];
        match public.leads;
        same_lead public.leads;
        duplicates jsonb := '[]';
        questions jsonb := '[]';
        changed boolean;
        new_id uuid;
        kept uuid[];
        touched uuid[] := '{}';
        pending integer[];
        blocked boolean[] := '{}';
        progressed boolean;
        target uuid;
        saved jsonb;
        old_group uuid;
        result_rows jsonb := '[]';
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('visits.record')
           or not public.has_permission('leads.edit') then
            raise exception 'not_permitted';
        end if;

        if complete_admission_visit.visited_on is null or complete_admission_visit.visited_on > public.tanzania_today() then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'visit_date')::text;
        end if;
        if complete_admission_visit.students is null or jsonb_typeof(complete_admission_visit.students) <> 'array'
           or jsonb_array_length(complete_admission_visit.students) = 0 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'students')::text;
        end if;
        n := jsonb_array_length(complete_admission_visit.students);
        -- One Admission form holds at most 8 children.
        if n > 8 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'students', 'reason', 'too_many')::text;
        end if;
        if complete_admission_visit.people is null or jsonb_typeof(complete_admission_visit.people) <> 'array'
           or jsonb_array_length(complete_admission_visit.people) = 0 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'people')::text;
        end if;
        np := jsonb_array_length(complete_admission_visit.people);
        if np > n then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'people', 'reason', 'too_many')::text;
        end if;

        -- ------------------------------------------------------------------
        -- The people, as register_students reads them.
        -- ------------------------------------------------------------------
        for k in 1..np loop
            person := complete_admission_visit.people -> (k - 1);
            if jsonb_typeof(person) <> 'object' then
                raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'person')::text;
            end if;
            p_used[k] := false;
            p_rel[k] := null;
            p_desc[k] := null;
            p_father_name[k] := null;
            if nullif(person ->> 'contact_id', '') is not null then
                begin
                    p_contact[k] := (person ->> 'contact_id')::uuid;
                exception when invalid_text_representation then
                    raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'contact')::text;
                end;
                if p_contact[k] = any (p_contact[1:k - 1]) then
                    raise exception 'invalid'
                        using detail = jsonb_build_object('person', k, 'field', 'contact', 'reason', 'repeated_on_form')::text;
                end if;
                -- The stored person is kept (S6): nothing typed may replace it.
                if nullif(btrim(coalesce(person ->> 'full_name', '')), '') is not null
                   or public.name_part(person ->> 'first_name') is not null
                   or public.name_part(person ->> 'middle_name') is not null
                   or public.name_part(person ->> 'last_name') is not null
                   or nullif(btrim(coalesce(person ->> 'phone', '')), '') is not null
                   or nullif(btrim(coalesce(person ->> 'whatsapp', '')), '') is not null then
                    raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'contact')::text;
                end if;
                -- The numbers staff typed for the person they confirmed,
                -- which the stored person may not hold: the duplicate check
                -- covers them too.
                extra := '{}';
                if person -> 'also_check_phones' is not null and jsonb_typeof(person -> 'also_check_phones') <> 'null' then
                    if jsonb_typeof(person -> 'also_check_phones') <> 'array' then
                        raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'also_check_phones')::text;
                    end if;
                    extra := array(
                        select x from jsonb_array_elements_text(person -> 'also_check_phones') e, public.normalize_phone(e) x
                        where x is not null
                    );
                end if;
                p_extra[k] := to_jsonb(extra);
                p_known[k] := true;
                p_name[k] := null;
                p_phone[k] := null;
                p_whatsapp[k] := null;
                existing := existing || p_contact[k];
            else
                p_known[k] := false;
                p_extra[k] := '[]';
                p_contact[k] := null;
                -- The name in its three parts (#400). A one-box name is
                -- refused, so no caller stores one by mistake.
                if nullif(btrim(coalesce(person ->> 'full_name', '')), '') is not null then
                    raise exception 'invalid'
                        using detail = jsonb_build_object('person', k, 'field', 'contact_name', 'reason', 'name_parts')::text;
                end if;
                p_name[k] := public.registration_person_name(person, k);
                p_phone[k] := public.normalize_phone(coalesce(person ->> 'phone', ''));
                if p_phone[k] is null then
                    raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'phone')::text;
                end if;
                p_whatsapp[k] := nullif(btrim(coalesce(person ->> 'whatsapp', '')), '');
                if p_whatsapp[k] is not null then
                    p_whatsapp[k] := public.normalize_phone(p_whatsapp[k]);
                    if p_whatsapp[k] is null then
                        raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'whatsapp')::text;
                    end if;
                    if p_whatsapp[k] = p_phone[k] then
                        p_whatsapp[k] := null;
                    end if;
                end if;
                for j in 1..k - 1 loop
                    if not p_known[j]
                       and array[p_phone[k], p_whatsapp[k]] && array_remove(array[p_phone[j], p_whatsapp[j]], null) then
                        raise exception 'invalid'
                            using detail = jsonb_build_object('person', k, 'field', 'phone', 'reason', 'repeated_on_form')::text;
                    end if;
                end loop;
            end if;
        end loop;

        -- ------------------------------------------------------------------
        -- The students: what does not need the stored lead.
        -- ------------------------------------------------------------------
        for i in 1..n loop
            item := complete_admission_visit.students -> (i - 1);
            if jsonb_typeof(item) <> 'object' then
                raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'student')::text;
            end if;
            s_item[i] := item;
            begin
                s_lead[i] := (item ->> 'lead_id')::uuid;
            exception when invalid_text_representation then
                s_lead[i] := null;
            end;
            if s_lead[i] is null then
                raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'lead_id')::text;
            end if;
            if s_lead[i] = any (s_lead[1:i - 1]) then
                raise exception 'invalid'
                    using detail = jsonb_build_object('student', i, 'field', 'lead_id', 'reason', 'repeated_on_form')::text;
            end if;

            select * into parsed from public.registration_name(item, i);
            s_name[i] := parsed.student_name;
            s_father[i] := parsed.father_full_name;
            s_last_from[i] := public.registration_last_name_from(item, i);

            select * into custodian from public.registration_custodian(item -> 'custodian', i);
            begin
                k := (item -> 'custodian' ->> 'person')::integer;
            exception when invalid_text_representation or numeric_value_out_of_range then
                k := null;
            end;
            if k is null or k not between 1 and np then
                raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'custodian')::text;
            end if;
            s_person[i] := k;
            s_rel[i] := custodian.custodian_relationship;
            s_desc[i] := custodian.custodian_relationship_description;
            if not p_used[k] then
                p_used[k] := true;
                p_rel[k] := custodian.custodian_relationship;
                p_desc[k] := custodian.custodian_relationship_description;
            end if;
            -- "The father is the main custodian": a new person with no name
            -- typed takes the father's full name.
            if custodian.father and not p_known[k] and p_name[k] is null then
                if p_father_name[k] is null then
                    p_father_name[k] := s_father[i];
                elsif public.normalize_father_name(p_father_name[k]) <> public.normalize_father_name(s_father[i]) then
                    raise exception 'invalid'
                        using detail = jsonb_build_object('student', i, 'field', 'custodian', 'reason', 'father_names_differ')::text;
                end if;
            end if;

            s_by_given[i] := item -> 'brought_by' is not null and jsonb_typeof(item -> 'brought_by') <> 'null';
            select * into parsed from public.registration_brought_by(item -> 'brought_by', i);
            s_by_name[i] := parsed.name;
            s_by_phone[i] := parsed.phone;
            s_by_rel[i] := parsed.brought_by_relationship;

            s_sib_student[i] := null;
            s_sib_lead[i] := null;
            s_not_sibling[i] := coalesce(item -> 'not_a_sibling' = 'true'::jsonb, false);
            if item -> 'sibling_of' is not null and jsonb_typeof(item -> 'sibling_of') <> 'null' then
                if s_not_sibling[i] or jsonb_typeof(item -> 'sibling_of') <> 'object' then
                    raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'sibling_of')::text;
                end if;
                if item -> 'sibling_of' ? 'student' then
                    begin
                        s_sib_student[i] := (item -> 'sibling_of' ->> 'student')::integer;
                    exception when invalid_text_representation or numeric_value_out_of_range then
                        s_sib_student[i] := null;
                    end;
                    if s_sib_student[i] is null or s_sib_student[i] not between 1 and n or s_sib_student[i] = i then
                        raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'sibling_of')::text;
                    end if;
                else
                    begin
                        s_sib_lead[i] := (item -> 'sibling_of' ->> 'lead_id')::uuid;
                    exception when invalid_text_representation then
                        s_sib_lead[i] := null;
                    end;
                    if s_sib_lead[i] is null or s_sib_lead[i] = s_lead[i] then
                        raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'sibling_of')::text;
                    end if;
                end if;
            end if;
            s_choice[i] := jsonb_strip_nulls(jsonb_build_object(
                'sibling_father_full_name', item -> 'sibling_father_full_name',
                'name_answer', item -> 'name_answer',
                'request_note', item -> 'request_note',
                'request_id', item -> 'request_id'
            ));
        end loop;

        -- A lead on file that is another child of this form is that student.
        for i in 1..n loop
            if s_sib_lead[i] is not null then
                j := array_position(s_lead, s_sib_lead[i]);
                if j is not null then
                    s_sib_student[i] := j;
                    s_sib_lead[i] := null;
                else
                    targets := targets || s_sib_lead[i];
                end if;
            end if;
        end loop;

        for k in 1..np loop
            if not p_used[k] then
                raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'person', 'reason', 'unused')::text;
            end if;
            if not p_known[k] then
                p_name[k] := coalesce(p_name[k], p_father_name[k]);
                if p_name[k] is null then
                    raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'contact_name')::text;
                end if;
            end if;
        end loop;

        -- School split (ADR 0011): every student on file the form names, its
        -- children and the siblings it links them to. A missing one keeps its
        -- own answer below.
        perform public.require_lead_access(l.id) from public.leads l where l.id = any (s_lead || targets);

        -- ------------------------------------------------------------------
        -- Every lock, before the first write.
        -- ------------------------------------------------------------------
        all_leads := array(select distinct x from unnest(s_lead || targets) x order by 1);
        perform public.lock_registration(existing, all_leads);

        perform 1 from public.guardian_contacts g where g.id = any (existing) order by g.id for share;
        for k in 1..np loop
            if p_known[k] then
                select * into contact from public.guardian_contacts g where g.id = p_contact[k];
                if not found then
                    raise exception 'invalid' using detail = jsonb_build_object('person', k, 'field', 'contact')::text;
                end if;
                if contact.pending_family_match_id is not null then
                    raise exception 'invalid'
                        using detail = jsonb_build_object('person', k, 'field', 'family_match')::text;
                end if;
                p_phone[k] := contact.phone;
                p_whatsapp[k] := contact.whatsapp;
                -- The person's relationship is the one their first child holds
                -- (#312); a person with no child yet takes this form's.
                p_stored_rel[k] := (
                    select r.custodian_relationship from public.contact_first_child_relationship(p_contact[k]) r
                );
                p_stored_desc[k] := (
                    select r.custodian_relationship_description from public.contact_first_child_relationship(p_contact[k]) r
                );
                if p_stored_rel[k] is null then
                    p_stored_rel[k] := p_rel[k];
                    p_stored_desc[k] := p_desc[k];
                end if;
            else
                p_stored_rel[k] := p_rel[k];
                p_stored_desc[k] := p_desc[k];
            end if;
        end loop;

        -- The same student twice on the form: the same name with custodians
        -- sharing any phone, known people included.
        for i in 2..n loop
            for j in 1..i - 1 loop
                if public.normalize_student_name(s_name[i]) = public.normalize_student_name(s_name[j])
                   and array_remove(
                           array[p_phone[s_person[i]], p_whatsapp[s_person[i]]]
                               || array(select jsonb_array_elements_text(p_extra[s_person[i]])), null)
                       && array_remove(
                           array[p_phone[s_person[j]], p_whatsapp[s_person[j]]]
                               || array(select jsonb_array_elements_text(p_extra[s_person[j]])), null) then
                    raise exception 'invalid'
                        using detail = jsonb_build_object('student', i, 'field', 'student_name', 'reason', 'repeated_on_form', 'same_as_student', j)::text;
                end if;
            end loop;
        end loop;

        phones := array(
            select distinct p from (
                select unnest(p_phone) as p
                union all select unnest(p_whatsapp)
                union all select jsonb_array_elements_text(e) from unnest(p_extra) e
            ) s where p is not null order by p
        );
        foreach one_phone in array phones loop
            perform pg_advisory_xact_lock(hashtextextended('lead-phone:' || one_phone, 0));
        end loop;

        perform 1 from public.leads l where l.id = any (all_leads) order by l.id for update;

        -- ------------------------------------------------------------------
        -- The stored leads: one submission's Applied children.
        -- ------------------------------------------------------------------
        select s.submission_key into submission
        from public.admission_submissions s
        cross join lateral jsonb_each(s.outcomes) o
        where o.value ->> 'result' = 'created' and o.value ->> 'lead_id' = s_lead[1]::text
        limit 1;
        if submission is null then
            raise exception 'invalid'
                using detail = jsonb_build_object('student', 1, 'field', 'lead_id', 'reason', 'not_admission_form')::text;
        end if;

        for i in 1..n loop
            select * into lead from public.leads l where l.id = s_lead[i];
            if not found then
                raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'lead_id', 'reason', 'not_found')::text;
            end if;
            if not exists (
                select 1 from public.admission_submissions s cross join lateral jsonb_each(s.outcomes) o
                where s.submission_key = submission
                  and o.value ->> 'result' = 'created' and o.value ->> 'lead_id' = s_lead[i]::text
            ) then
                raise exception 'invalid'
                    using detail = jsonb_build_object('student', i, 'field', 'lead_id', 'reason', 'other_submission')::text;
            end if;
            if lead.closure is not null or lead.status = 'Declined' then
                raise exception 'lead_closed' using detail = jsonb_build_object('student', i)::text;
            end if;
            if lead.status <> 'Applied' then
                raise exception 'not_applied' using detail = jsonb_build_object('student', i)::text;
            end if;
            if exists (
                select 1 from public.guardian_contacts g
                where g.id = lead.guardian_contact_id and g.pending_family_match_id is not null
            ) then
                raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'family_match')::text;
            end if;
            s_number[i] := lead.admission_number;

            -- The previous school: what staff give, or what the lead holds.
            item := s_item[i];
            s_school_given[i] := (item -> 'previous_school' is not null and jsonb_typeof(item -> 'previous_school') <> 'null')
                or not (lead.previous_school_name is not null or lead.previous_school_not_known);
            if s_school_given[i] then
                select * into parsed from public.registration_previous_school(item -> 'previous_school', lead.class_name, i);
                s_school[i] := parsed.name;
                s_school_type[i] := parsed.school_type;
                s_school_region[i] := parsed.region;
                s_school_unknown[i] := parsed.not_known;
                -- The school on file, Outside Tanzania, sent back with the same
                -- name (in any capitals and spacing) and no country: it keeps the
                -- country the lead holds, none on a school saved before the
                -- country list. Entered or with another name, it needs its country.
                if s_school_region[i] = 'Outside Tanzania'
                   and lead.previous_school_region = 'Outside Tanzania'
                   and upper(s_school[i]) is not distinct from upper(public.clean_name_part(lead.previous_school_name))
                   and nullif(btrim(coalesce(item -> 'previous_school' ->> 'country', '')), '') is null then
                    s_school_country[i] := lead.previous_school_country;
                else
                    s_school_country[i] := public.registration_previous_school_country(item -> 'previous_school', s_school_region[i], i);
                end if;
            end if;

            -- Boy or girl: what staff give, or what the family gave.
            s_gender[i] := public.student_gender_of(item -> 'gender', i);

            -- A child linked before check-in keeps its link (rule 5).
            select * into member from public.sibling_group_members m where m.lead_id = lead.id;
            s_linked[i] := member.group_id is not null and not member.legacy;
            if s_linked[i] and s_not_sibling[i] then
                raise exception 'invalid'
                    using detail = jsonb_build_object('student', i, 'field', 'sibling_of', 'reason', 'already_linked')::text;
            end if;
            if s_linked[i] and member.basis in ('matched', 'typo_confirmed')
               and public.father_name_match(lead.father_full_name, s_father[i]) is distinct from 'same' then
                raise exception 'invalid'
                    using detail = jsonb_build_object('student', i, 'field', 'father_full_name', 'reason', 'linked_member')::text;
            end if;
        end loop;

        for i in 1..n loop
            if s_sib_lead[i] is not null and not exists (select 1 from public.leads l where l.id = s_sib_lead[i]) then
                raise exception 'invalid' using detail = jsonb_build_object('student', i, 'field', 'sibling_of', 'reason', 'not_found')::text;
            end if;
        end loop;

        -- ------------------------------------------------------------------
        -- Duplicates: a corrected name, the new custodian's phones, or a number
        -- staff typed for the person they confirmed.
        -- ------------------------------------------------------------------
        for i in 1..n loop
            k := s_person[i];
            select * into lead from public.leads l where l.id = s_lead[i];
            if public.normalize_student_name(s_name[i]) <> lead.student_name_key
               or p_contact[k] is distinct from lead.guardian_contact_id
               or jsonb_array_length(p_extra[k]) > 0 then
                match := public.find_duplicate_lead(
                    public.normalize_student_name(s_name[i]),
                    array_remove(array[p_phone[k], p_whatsapp[k]] || array(select jsonb_array_elements_text(p_extra[k])), null),
                    lead.id
                );
                if match.id is not null then
                    duplicates := duplicates || jsonb_build_array(jsonb_build_object(
                        'student', i,
                        'lead_id', match.id,
                        'admission_number', match.admission_number,
                        'status', match.status,
                        'closure', match.closure
                    ));
                end if;
            end if;
        end loop;
        if jsonb_array_length(duplicates) > 0 then
            return jsonb_build_object('result', 'duplicate', 'duplicates', duplicates);
        end if;

        -- ------------------------------------------------------------------
        -- Same father, no choice (R8), as register_students asks it. The
        -- children on file are those of every contact the form's children
        -- sit on or move to.
        -- ------------------------------------------------------------------
        for i in 1..n loop
            s_comp[i] := i;
        end loop;
        loop
            changed := false;
            for i in 1..n loop
                j := s_sib_student[i];
                if j is not null and s_comp[i] <> s_comp[j] then
                    s_comp[i] := least(s_comp[i], s_comp[j]);
                    s_comp[j] := s_comp[i];
                    changed := true;
                end if;
            end loop;
            exit when not changed;
        end loop;

        for i in 1..n loop
            if s_sib_student[i] is not null or s_sib_lead[i] is not null or s_not_sibling[i] or s_linked[i] then
                continue;
            end if;
            for j in 1..n loop
                if j <> i and s_comp[j] <> s_comp[i]
                   and public.normalize_father_name(s_father[j]) = public.normalize_father_name(s_father[i])
                   and not s_not_sibling[j]
                   and (s_sib_student[j] is not null or s_sib_lead[j] is not null or s_linked[j] or j < i) then
                    questions := questions || jsonb_build_array(jsonb_build_object(
                        'student', i, 'question', 'same_father', 'other_student', j
                    ));
                    exit;
                end if;
            end loop;
            if exists (select 1 from jsonb_array_elements(questions) q where (q ->> 'student')::integer = i) then
                continue;
            end if;
            select l.* into same_lead
            from public.leads l
            where l.guardian_contact_id in (
                      select x from unnest(existing) x
                      union select l2.guardian_contact_id from public.leads l2 where l2.id = any (s_lead)
                  )
              and l.id <> all (s_lead)
              and l.status <> 'Declined' and l.closure is null
              and public.normalize_father_name(l.father_full_name) = public.normalize_father_name(s_father[i])
              -- School split (ADR 0011): not a child the caller may not see,
              -- until the owner decides on linking across schools.
              and l.class_name = any ((select public.staff_classes())::public.lead_class[])
              and not exists (
                  select 1 from generate_subscripts(s_sib_lead, 1) x
                  where s_comp[x] = s_comp[i] and s_sib_lead[x] = l.id
              )
            order by l.created_at, l.id
            limit 1;
            if found then
                questions := questions || jsonb_build_array(jsonb_build_object(
                    'student', i, 'question', 'same_father',
                    'other_lead_id', same_lead.id, 'other_admission_number', same_lead.admission_number
                ));
            end if;
        end loop;

        -- ------------------------------------------------------------------
        -- The writes, in one subtransaction: a question undoes them all.
        -- ------------------------------------------------------------------
        begin
            for k in 1..np loop
                if not p_known[k] then
                    insert into public.guardian_contacts (
                        full_name, phone, whatsapp, origin, pending_family_match_id
                    ) values (
                        p_name[k], p_phone[k], p_whatsapp[k], 'front_desk', null
                    )
                    returning id into new_id;
                    p_contact[k] := new_id;
                end if;
            end loop;

            -- Never a fee raise (R38): every automatic 10% in a group this
            -- call reaches, and each child's own, is kept.
            kept := array(
                select r.lead_id
                from public.lead_sibling_results r
                where r.result = 'ten' and r.source = 'auto'
                  and (
                      r.lead_id = any (s_lead)
                      or exists (
                          select 1 from public.sibling_group_members m
                          join public.sibling_groups g on g.id = m.group_id
                          where m.lead_id = r.lead_id
                            and (
                                g.contact_ids && (existing || array(
                                    select l.guardian_contact_id from public.leads l where l.id = any (all_leads)
                                ))
                                or g.id in (
                                    select t.group_id from public.sibling_group_members t
                                    where t.lead_id = any (all_leads) and t.group_id is not null
                                )
                            )
                      )
                  )
            );
            perform set_config('app.sibling_keep_ten', array_to_string(kept, ','), true);

            -- Each child's choice is made here: it never joins a Family's
            -- legacy group again.
            for i in 1..n loop
                insert into public.sibling_group_members as m (lead_id, group_id, legacy, cause, sibling_choice_made)
                values (s_lead[i], null, false, 'visit_completion', true)
                on conflict on constraint sibling_group_members_lead_id_key do update
                set sibling_choice_made = true,
                    updated_at = now()
                where not m.sibling_choice_made;
            end loop;

            -- The details staff confirmed or completed, and the visit.
            for i in 1..n loop
                select * into lead from public.leads l where l.id = s_lead[i];
                update public.leads l
                set student_name = s_name[i],
                    last_name_from = s_last_from[i],
                    father_full_name = s_father[i],
                    father_full_name_source = case
                        when s_father[i] is not distinct from lead.father_full_name
                             and lead.father_full_name_source in ('edited', 'typo_confirmed')
                            then lead.father_full_name_source
                        else 'entered'
                    end,
                    brought_by_name = case when s_by_given[i] then s_by_name[i] else l.brought_by_name end,
                    brought_by_phone = case when s_by_given[i] then s_by_phone[i] else l.brought_by_phone end,
                    brought_by_relationship = case when s_by_given[i] then s_by_rel[i] else l.brought_by_relationship end,
                    previous_school_name = case when s_school_given[i] then s_school[i] else l.previous_school_name end,
                    previous_school_type = case when s_school_given[i] then s_school_type[i] else l.previous_school_type end,
                    previous_school_region = case when s_school_given[i] then s_school_region[i] else l.previous_school_region end,
                    previous_school_not_known = case when s_school_given[i] then s_school_unknown[i] else l.previous_school_not_known end,
                    previous_school_country = case when s_school_given[i] then s_school_country[i] else l.previous_school_country end,
                    gender = coalesce(s_gender[i], l.gender),
                    status = 'Visited',
                    visit_date = complete_admission_visit.visited_on
                where l.id = s_lead[i];
            end loop;

            -- Every child leaves its Family's legacy group before any link,
            -- so the links alone make the groups: two pairs of siblings on
            -- one form make two groups, and a child left out of the check-in
            -- stays legacy in the old one, outside them.
            for i in 1..n loop
                select * into member from public.sibling_group_members m where m.lead_id = s_lead[i];
                if member.legacy and member.group_id is not null then
                    touched := touched || member.group_id;
                    perform public.leave_legacy_sibling_group(s_lead[i], 'visit_completion');
                    perform public.refresh_sibling_group_contacts(member.group_id);
                end if;
            end loop;

            -- The custodians, before any link. The move's trigger leaves
            -- its recomputes to the final pass below (a child linked before
            -- check-in keeps its group through the move), so no group is
            -- recomputed before every link is made.
            perform set_config('app.sibling_defer_contact_recompute', 'on', true);
            for i in 1..n loop
                k := s_person[i];
                select * into lead from public.leads l where l.id = s_lead[i];
                if lead.guardian_contact_id is distinct from p_contact[k] then
                    old_group := public.lead_sibling_group(lead.id);
                    touched := touched || old_group;
                    update public.leads l
                    set guardian_contact_id = p_contact[k],
                        -- Joining a known Family at the front desk.
                        returning_family_joined = p_known[k]
                    where l.id = lead.id;
                    -- The group the move left the child in, should it differ.
                    touched := touched || public.lead_sibling_group(lead.id);
                end if;
                -- Its own relationship when it differs from the person's.
                update public.leads l
                set custodian_relationship = s_rel[i],
                    custodian_relationship_description = s_desc[i],
                    custodian_relationship_own = (s_rel[i], s_desc[i]) is distinct from (p_stored_rel[k], p_stored_desc[k])
                where l.id = lead.id
                  and (l.custodian_relationship, l.custodian_relationship_description, l.custodian_relationship_own)
                      is distinct from (s_rel[i], s_desc[i], (s_rel[i], s_desc[i]) is distinct from (p_stored_rel[k], p_stored_desc[k]));
            end loop;
            perform set_config('app.sibling_defer_contact_recompute', '', true);

            -- The links, as register_students makes them: a student after
            -- the student it links to.
            pending := array(select x from generate_series(1, n) x where s_sib_student[x] is not null or s_sib_lead[x] is not null);
            for i in 1..n loop
                blocked[i] := false;
                s_sibling[i] := null;
            end loop;
            while cardinality(pending) > 0 loop
                progressed := false;
                foreach i in array pending loop
                    j := s_sib_student[i];
                    if j is not null and j = any (pending) then
                        continue;
                    end if;
                    pending := array_remove(pending, i);
                    progressed := true;
                    if j is not null and blocked[j] then
                        blocked[i] := true;
                        continue;
                    end if;
                    target := coalesce(s_lead[j], s_sib_lead[i]);
                    saved := public.save_sibling_choice(s_lead[i], target, s_choice[i], i);
                    if saved ->> 'result' = 'question' then
                        blocked[i] := true;
                        questions := questions || jsonb_build_array(saved - 'result');
                    else
                        s_sibling[i] := saved - 'result' - 'left_group';
                        touched := touched || (saved ->> 'group_id')::uuid || (saved ->> 'left_group')::uuid;
                    end if;
                end loop;
                if not progressed then
                    -- Students linked in a ring: the lowest number goes first.
                    i := (select min(x) from unnest(pending) x);
                    pending := array_remove(pending, i);
                    saved := public.save_sibling_choice(s_lead[i], s_lead[s_sib_student[i]], s_choice[i], i);
                    if saved ->> 'result' = 'question' then
                        blocked[i] := true;
                        questions := questions || jsonb_build_array(saved - 'result');
                    else
                        s_sibling[i] := saved - 'result' - 'left_group';
                        touched := touched || (saved ->> 'group_id')::uuid || (saved ->> 'left_group')::uuid;
                    end if;
                end if;
            end loop;

            if jsonb_array_length(questions) > 0 then
                raise exception using errcode = 'P0114', message = 'registration_questions';
            end if;

            -- Each touched group once, then each child's own result, then
            -- requests that no longer ask anything.
            perform public.recompute_sibling_groups_once(touched, 'sibling');
            for i in 1..n loop
                perform public.recompute_lead_fee(s_lead[i], 'sibling');
            end loop;
            perform public.withdraw_stale_sibling_requests(array(
                select distinct x from (
                    select unnest(public.sibling_group_leads(g)) as x
                    from unnest(touched) g where g is not null
                    union all select unnest(s_lead)
                ) s
            ));
            perform set_config('app.sibling_keep_ten', '', true);
        exception when sqlstate 'P0114' then
            return jsonb_build_object(
                'result', 'questions',
                -- Another child of this form is named by its number.
                'questions', (
                    select jsonb_agg(
                        case
                            when x.n is not null then (q - 'sibling_lead_id') || jsonb_build_object('sibling_student', x.n)
                            else q
                        end
                        order by (q ->> 'student')::integer, q ->> 'question')
                    from jsonb_array_elements(questions) q
                    left join lateral (
                        select y as n from generate_subscripts(s_lead, 1) y
                        where s_lead[y]::text = q ->> 'sibling_lead_id'
                    ) x on true
                )
            );
        end;

        for i in 1..n loop
            result_rows := result_rows || jsonb_build_array(jsonb_build_object(
                'student', i,
                'lead_id', s_lead[i],
                'admission_number', s_number[i],
                'sibling', s_sibling[i]
            ));
        end loop;
        return jsonb_build_object('result', 'completed', 'students', result_rows);
    end;
    $function$;

-- public.lead_family(lead_id uuid)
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
            'children', public.family_children(coalesce(matched.id, contact.id)),
            -- School split (ADR 0011): the children the caller may not see,
            -- as name and class. Screens ignore it until part 6.
            'hidden_children', public.family_hidden_children(coalesce(matched.id, contact.id))
        );
    end;
    $function$;

-- public.seen_sibling_name_check(lead_id uuid, father_name text, group_id uuid, extra_lead_id uuid, extra_name text)
-- sibling_name_check for the father's-name question: when the closest name
-- is a child the caller may not see, the closest among the children the
-- caller may see instead, or no row. The question never names a hidden
-- child or its father (linking across schools waits on the owner's
-- decision). Internal.
create function public.seen_sibling_name_check(
    lead_id uuid,
    father_name text,
    group_id uuid,
    extra_lead_id uuid default null,
    extra_name text default null,
    out verdict text,
    out other_lead_id uuid,
    out other_name text
)
returns setof record
language plpgsql
stable
set search_path = ''
as $fn$
declare
    best record;
begin
    select c.verdict, c.other_lead_id, c.other_name into best
    from public.sibling_name_check(
        seen_sibling_name_check.lead_id, seen_sibling_name_check.father_name, seen_sibling_name_check.group_id,
        seen_sibling_name_check.extra_lead_id, seen_sibling_name_check.extra_name
    ) c;
    if best.verdict is null then
        return;
    end if;
    if best.verdict <> 'close' or best.other_lead_id is null or exists (
        select 1 from public.leads l where l.id = best.other_lead_id and (auth.role() is distinct from 'authenticated' or l.class_name = any ((select public.staff_classes())::public.lead_class[]))
    ) then
        verdict := best.verdict;
        other_lead_id := best.other_lead_id;
        other_name := best.other_name;
        return next;
        return;
    end if;

    return query
        select coalesce(public.father_name_match(seen_sibling_name_check.father_name, o.name), 'different'), o.id, o.name
        from (
            select l.id, l.father_full_name as name
            from public.sibling_group_members m
            join public.leads l on l.id = m.lead_id
            where seen_sibling_name_check.group_id is not null
              and m.group_id = seen_sibling_name_check.group_id
              and not m.legacy
              and public.sibling_basis_counts(m.basis)
              and m.lead_id <> seen_sibling_name_check.lead_id
              and m.lead_id is distinct from seen_sibling_name_check.extra_lead_id
              and l.father_full_name is not null
              and (auth.role() is distinct from 'authenticated' or l.class_name = any ((select public.staff_classes())::public.lead_class[]))
            union all
            select seen_sibling_name_check.extra_lead_id, seen_sibling_name_check.extra_name
            where seen_sibling_name_check.extra_lead_id is not null and seen_sibling_name_check.extra_name is not null
              and exists (select 1 from public.leads l where l.id = seen_sibling_name_check.extra_lead_id and (auth.role() is distinct from 'authenticated' or l.class_name = any ((select public.staff_classes())::public.lead_class[])))
        ) o
        order by case coalesce(public.father_name_match(seen_sibling_name_check.father_name, o.name), 'different')
                     when 'same' then 0 when 'close' then 1 else 2 end,
                 o.id
        limit 1;
end;
$fn$;

revoke execute on function public.seen_sibling_name_check(uuid, text, uuid, uuid, text) from public, anon, authenticated, service_role;

-- public.link_sibling_locked(lead_id uuid, sibling_of_lead_id uuid, father_full_name text, sibling_father_full_name text, answer text, spelling text, deferred boolean)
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

        -- School split (ADR 0011): the question never names a child the
        -- caller may not see; with only such a child close, no question,
        -- and the lead needs a request.
        select * into checked
        from public.seen_sibling_name_check(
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
