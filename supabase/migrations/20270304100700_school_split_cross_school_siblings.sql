-- School split, part 3d (#617, spec #614, ADR 0011): brothers and sisters
-- across the two schools (the owner's decision of 2 Dec 2026).
--
--   * A staff member may link a student they see to a brother or sister in
--     the other school, and ask for the Sibling 10% naming them:
--     link_sibling and request_sibling_discount need access only to the
--     student acted on. Linking already counts such a child when the
--     fathers' names are the same (seen_sibling_name_check, part 3a).
--   * Linking never asks for, or writes, the father's name of a brother or
--     sister the caller may not see: when one is needed, or a typing-mistake
--     answer would correct it, the link is refused with no_access.
--   * Registration and check-in (register_students, complete_admission_visit)
--     are unchanged: a child the caller may not see is still never offered
--     as "Sibling of", so the child registers unlinked. That offer comes
--     with its screen in part 6.

-- public.link_sibling(lead_id uuid, sibling_of_lead_id uuid, father_full_name text, sibling_father_full_name text, answer text, spelling text)
create or replace function public.link_sibling(lead_id uuid, sibling_of_lead_id uuid, father_full_name text DEFAULT NULL::text, sibling_father_full_name text DEFAULT NULL::text, answer text DEFAULT NULL::text, spelling text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(link_sibling.lead_id);
        if link_sibling.lead_id is null or link_sibling.sibling_of_lead_id is null
           or link_sibling.lead_id = link_sibling.sibling_of_lead_id then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'sibling_of')::text;
        end if;
        -- School split (ADR 0011): the sibling may be in the other school.
        if link_sibling.answer is not null and link_sibling.answer not in ('typo', 'different') then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'answer')::text;
        end if;

        perform public.lock_lead_families(array[link_sibling.lead_id, link_sibling.sibling_of_lead_id]);
        return public.link_sibling_locked(
            link_sibling.lead_id, link_sibling.sibling_of_lead_id, link_sibling.father_full_name,
            link_sibling.sibling_father_full_name, link_sibling.answer, link_sibling.spelling, false
        ) - 'left_group';
    end;
    $function$
;

-- public.request_sibling_discount(lead_id uuid, note text, request_id uuid, sibling_of_lead_id uuid)
create or replace function public.request_sibling_discount(lead_id uuid, note text, request_id uuid, sibling_of_lead_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        written text := btrim(coalesce(request_sibling_discount.note, ''));
        x public.leads;
        t public.leads;
        mx public.sibling_group_members;
        mt public.sibling_group_members;
        earlier public.discount_requests;
        pending public.discount_requests;
        checked record;
        target_group uuid;
        target_lead uuid;
        from_group uuid;
        staff_id uuid;
        new_id uuid;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(request_sibling_discount.lead_id);
        if request_sibling_discount.request_id is null then
            raise exception 'request_missing';
        end if;
        if written = '' or char_length(written) > 1000 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'note')::text;
        end if;
        if request_sibling_discount.lead_id is null
           or request_sibling_discount.lead_id is not distinct from request_sibling_discount.sibling_of_lead_id then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'sibling_of', 'reason', 'same_group')::text;
        end if;
        -- School split (ADR 0011): the sibling named may be in the other school.

        perform public.lock_lead_families(array_remove(
            array[request_sibling_discount.lead_id, request_sibling_discount.sibling_of_lead_id], null
        ));
        perform 1 from public.leads l
        where l.id in (request_sibling_discount.lead_id, request_sibling_discount.sibling_of_lead_id)
        order by l.id
        for share;
        select * into x from public.leads l where l.id = request_sibling_discount.lead_id;
        if x.id is null then
            raise exception 'not_found';
        end if;
        if request_sibling_discount.sibling_of_lead_id is not null then
            select * into t from public.leads l where l.id = request_sibling_discount.sibling_of_lead_id;
            if t.id is null then
                raise exception 'not_found';
            end if;
        end if;

        select * into earlier from public.discount_requests r where r.request_id = request_sibling_discount.request_id;
        if found then
            if earlier.lead_id <> x.id or earlier.kind <> 'sibling' or earlier.note <> written
               or earlier.sibling_of_lead_id is distinct from request_sibling_discount.sibling_of_lead_id
                  and request_sibling_discount.sibling_of_lead_id is not null then
                raise exception 'request_reused';
            end if;
            return earlier.id;
        end if;

        perform public.assert_lead_open(x.id);

        select * into mx from public.sibling_group_members m where m.lead_id = x.id;
        if mx.group_id is null or mx.legacy then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'sibling_of', 'reason', 'not_linked')::text;
        end if;

        if request_sibling_discount.sibling_of_lead_id is null then
            if public.sibling_basis_counts(mx.basis) then
                raise exception 'already_counts';
            end if;
            target_group := mx.group_id;
            target_lead := mx.sibling_of_lead_id;
        else
            perform public.assert_lead_open(t.id);
            select * into mt from public.sibling_group_members m where m.lead_id = t.id;
            if mt.group_id is null or mt.legacy then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'sibling_of', 'reason', 'not_linked')::text;
            end if;
            if mt.group_id = mx.group_id then
                if public.sibling_basis_counts(mx.basis) then
                    raise exception 'already_counts';
                end if;
                raise exception 'invalid' using detail = jsonb_build_object('field', 'sibling_of', 'reason', 'same_group')::text;
            end if;
            if not public.sibling_basis_counts(mx.basis) then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'sibling_of', 'reason', 'not_counting')::text;
            end if;
            if not exists (
                select 1 from public.sibling_group_members o
                where o.group_id = mx.group_id and o.lead_id <> x.id and not o.legacy
            ) then
                -- Alone, it is simply linked (and needs a request in that group).
                raise exception 'invalid' using detail = jsonb_build_object('field', 'sibling_of', 'reason', 'no_merge')::text;
            end if;
            -- With matching names it is simply linked, unless its own
            -- refusal about that group still stands: then only a new
            -- request's grant brings it in.
            select * into checked from public.sibling_name_check(x.id, x.father_full_name, mt.group_id);
            if checked.verdict = 'same'
               and not public.sibling_refusal_stands(x.id, mt.group_id, public.sibling_group_leads(mt.group_id)) then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'sibling_of', 'reason', 'names_match')::text;
            end if;
            target_group := mt.group_id;
            target_lead := t.id;
            from_group := mx.group_id;
        end if;

        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        for attempt in 1..3 loop
            begin
                insert into public.discount_requests (
                    lead_id, kind, note, requested_by, request_id, group_id, sibling_of_lead_id, merge_from_group_id
                )
                values (x.id, 'sibling', written, staff_id, request_sibling_discount.request_id, target_group, target_lead, from_group)
                returning id into new_id;
                return new_id;
            exception when unique_violation then
                select * into earlier from public.discount_requests r where r.request_id = request_sibling_discount.request_id;
                if found then
                    if earlier.lead_id <> x.id or earlier.kind <> 'sibling' or earlier.note <> written then
                        raise exception 'request_reused';
                    end if;
                    return earlier.id;
                end if;
                select * into pending from public.discount_requests r
                where r.lead_id = x.id and r.state = 'pending' and r.kind = 'sibling';
                if found then
                    raise exception 'already_pending' using detail = jsonb_build_object(
                        'requested_by', (select s.full_name from public.staff_members s where s.id = pending.requested_by),
                        'requested_at', pending.requested_at
                    )::text;
                end if;
            end;
        end loop;

        raise exception 'busy';
    end;
    $function$
;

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
        hidden_class public.lead_class;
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
        -- School split (ADR 0011): the father's name of a sibling the caller
        -- may not see is never asked for or written.
        if t_needs_name and auth.role() = 'authenticated'
           and not (t.class_name = any ((select public.staff_classes())::public.lead_class[])) then
            raise exception 'no_access'
                using detail = jsonb_build_object('school', public.school_of_class(t.class_name))::text;
        end if;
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
            -- School split (ADR 0011): the spelling is written to every
            -- member of the group with the replaced name, those a merge
            -- has just brought in too. Never to a child the caller may
            -- not see: the whole link is refused.
            if auth.role() = 'authenticated' then
                select l.class_name into hidden_class
                from public.sibling_group_members m
                join public.leads l on l.id = m.lead_id
                where m.group_id = gt
                  and public.normalize_father_name(l.father_full_name) = public.normalize_father_name(replaced)
                  and not (l.class_name = any ((select public.staff_classes())::public.lead_class[]))
                order by l.id
                limit 1;
                if hidden_class is not null then
                    raise exception 'no_access'
                        using detail = jsonb_build_object('school', public.school_of_class(hidden_class))::text;
                end if;
            end if;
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
