-- School split, part 3b (#617, spec #614, ADR 0011): family writes about
-- students the caller may see compare against those students only.
--
--   * find_duplicate_lead finds only a student the caller may see (the
--     server's secret key, as for the Admission form, still finds every
--     one). Every staff duplicate check goes through it: a contact's new
--     numbers, a renamed student, registration and a confirmed Family match.
--   * update_guardian_contact (and update_guardian_contact_for_lead, which
--     calls it) compares the children it was given, checks that the contact
--     still has an open child, and copies a relationship, over the children
--     the caller may see. Its duplicate check runs for those children only.
--   * confirm_family_match and reject_family_match (check_pending_match)
--     compare the children they were given over the children the caller
--     may see. A closed child still refuses the match, hidden or not:
--     confirming moves every child of the contact, the hidden ones too,
--     since the parent is one record.
--   * The father's-name question when a student's details are edited
--     (update_lead_details) never names a child the caller may not see or
--     that child's father (seen_sibling_name_check, part 3a). When only such
--     a child's father's name is close, there is no question.
--
-- A name or number change still reaches the parent of a child in the other
-- school: the contact is shared.

-- public.find_duplicate_lead(name_key text, phones text[], except_lead_id uuid, except_contact_id uuid)
create or replace function public.find_duplicate_lead(
    name_key text,
    phones text[],
    except_lead_id uuid,
    except_contact_id uuid default null
)
returns public.leads
language sql
stable
set search_path = ''
as $$
    select l.*
    from public.leads l
    join public.guardian_contacts g on g.id = l.guardian_contact_id
    where l.student_name_key = find_duplicate_lead.name_key
      and l.id is distinct from find_duplicate_lead.except_lead_id
      and l.guardian_contact_id is distinct from find_duplicate_lead.except_contact_id
      and (g.phone = any (find_duplicate_lead.phones) or g.whatsapp = any (find_duplicate_lead.phones))
      -- School split (ADR 0011): staff match only students they may see.
      and (auth.role() is distinct from 'authenticated' or l.class_name = any ((select public.staff_classes())::public.lead_class[]))
    order by l.created_at, l.id
    limit 1;
$$;

-- public.check_pending_match(contact guardian_contacts, expected_lead_ids uuid[])
create or replace function public.check_pending_match(contact public.guardian_contacts, expected_lead_ids uuid[])
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
    if contact.pending_family_match_id is null then
        raise exception 'no_pending_match';
    end if;
    if exists (
        select 1 from public.leads l
        where l.guardian_contact_id = contact.id and (l.status = 'Declined' or l.closure is not null)
    ) then
        raise exception 'closed';
    end if;
    -- School split (ADR 0011): the children compared are those the caller
    -- may see. A closed child, above, refuses whoever's it is: confirming
    -- moves every child.
    if expected_lead_ids is not null and exists (
        (select l.id from public.leads l where l.guardian_contact_id = contact.id and (auth.role() is distinct from 'authenticated' or l.class_name = any ((select public.staff_classes())::public.lead_class[]))
         except select unnest(expected_lead_ids))
        union all
        (select unnest(expected_lead_ids)
         except select l.id from public.leads l where l.guardian_contact_id = contact.id and (auth.role() is distinct from 'authenticated' or l.class_name = any ((select public.staff_classes())::public.lead_class[])))
    ) then
        raise exception 'children_changed';
    end if;
end;
$$;

-- public.confirm_family_match(lead_id uuid, expected_lead_ids uuid[])
create or replace function public.confirm_family_match(lead_id uuid, expected_lead_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    locked record;
    contact public.guardian_contacts;
    family public.guardian_contacts;
    phones text[];
    match public.leads;
begin
    select * into locked from public.lock_lead_contact(confirm_family_match.lead_id);
    contact := locked.contact;
    perform public.check_pending_match(contact, expected_lead_ids);

    -- Shared, so the matched contact's numbers hold while the children are
    -- checked against them.
    select * into family from public.guardian_contacts g where g.id = contact.pending_family_match_id for share;

    -- Once moved, each child answers to the matched contact's numbers, so
    -- none may share a name with a lead already on file under them.
    phones := array[family.phone, family.whatsapp];
    perform public.lock_lead_phones(phones);
    select m.* into match
    from public.leads child
    cross join lateral public.find_duplicate_lead(child.student_name_key, phones, child.id, contact.id) m
    where child.guardian_contact_id = contact.id and m.id is not null
      -- School split (ADR 0011): the children the caller may see.
      and (auth.role() is distinct from 'authenticated' or child.class_name = any ((select public.staff_classes())::public.lead_class[]))
    order by m.created_at, m.id
    limit 1;
    if match.id is not null then
        return public.duplicate_result(match);
    end if;

    update public.leads l set guardian_contact_id = family.id where l.guardian_contact_id = contact.id;
    update public.guardian_contacts g set pending_family_match_id = null where g.id = contact.id;

    return jsonb_build_object('result', 'confirmed');
end;
$$;

-- public.update_guardian_contact(contact_id uuid, changes jsonb, expected_lead_ids uuid[], lead_id uuid)
CREATE OR REPLACE FUNCTION public.update_guardian_contact(contact_id uuid, changes jsonb, expected_lead_ids uuid[] DEFAULT NULL::uuid[], lead_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        contact public.guardian_contacts;
        child public.leads;
        contact_name text;
        child_relationship public.guardian_relationship;
        child_description text;
        relationship_given boolean := changes ?| array['relationship', 'relationship_description'];
        contact_phone text;
        contact_whatsapp text;
        phones text[];
        match public.leads;
        earlier_override text;
        seen_child uuid;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        -- The named student, and the contact's children: refused unless one of
        -- them is in a class the caller may see.
        if update_guardian_contact.lead_id is not null then
            perform public.require_lead_access(update_guardian_contact.lead_id);
        end if;
        select l.id into seen_child
        from public.leads l
        where l.guardian_contact_id = update_guardian_contact.contact_id
        order by coalesce(l.class_name = any ((select public.staff_classes())::public.lead_class[]), true) desc, l.id
        limit 1;
        if found then
            perform public.require_lead_access(seen_child);
        end if;

        -- The Family, then its children (#298), then the contact.
        perform public.lock_families(array[update_guardian_contact.contact_id]);
        perform 1 from public.leads l
        where l.guardian_contact_id = update_guardian_contact.contact_id
        order by l.id
        for update;

        -- Locked, so a child renamed at the same moment is checked against the
        -- numbers this saves, or this against the new name.
        select * into contact from public.guardian_contacts g where g.id = update_guardian_contact.contact_id for update;
        if not found then
            raise exception 'not_found';
        end if;
        if not exists (
            select 1 from public.leads l
            where l.guardian_contact_id = contact.id and l.status <> 'Declined' and l.closure is null
              and l.class_name = any ((select public.staff_classes())::public.lead_class[])
        ) then
            raise exception 'closed';
        end if;
        -- School split (ADR 0011): from here on, the children compared,
        -- checked and changed are those the caller may see.
        if expected_lead_ids is not null and exists (
            (select l.id from public.leads l where l.guardian_contact_id = contact.id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
             except select unnest(expected_lead_ids))
            union all
            (select unnest(expected_lead_ids)
             except select l.id from public.leads l where l.guardian_contact_id = contact.id and l.class_name = any ((select public.staff_classes())::public.lead_class[]))
        ) then
            raise exception 'children_changed';
        end if;
        -- The child staff edited is one of this contact's.
        if update_guardian_contact.lead_id is not null then
            select * into child from public.leads l where l.id = update_guardian_contact.lead_id;
            if not found or child.guardian_contact_id is distinct from contact.id then
                raise exception 'children_changed';
            end if;
        end if;

        contact_name := contact.full_name;
        if changes ? 'full_name' then
            contact_name := btrim(coalesce(changes ->> 'full_name', ''));
            if contact_name = '' then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'contact_name')::text;
            end if;
        end if;

        -- The relationship, starting from the edited child's.
        if relationship_given then
            child_relationship := child.custodian_relationship;
            child_description := child.custodian_relationship_description;
            if changes ? 'relationship' then
                begin
                    child_relationship := (changes ->> 'relationship')::public.guardian_relationship;
                exception when invalid_text_representation then
                    child_relationship := null;
                end;
                if child_relationship is null then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'relationship')::text;
                end if;
            end if;
            if changes ? 'relationship_description' then
                child_description := nullif(btrim(coalesce(changes ->> 'relationship_description', '')), '');
            end if;
            if child_relationship is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'relationship')::text;
            end if;
            if child_relationship = 'Other' and child_description is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'relationship_description')::text;
            end if;
            if child_relationship <> 'Other' then
                child_description := null;
            end if;
            -- With no child named, nothing says whose relationship this is:
            -- it is accepted only when no child would change.
            if child.id is null and exists (
                select 1 from public.leads l
                where l.guardian_contact_id = contact.id
                  and l.class_name = any ((select public.staff_classes())::public.lead_class[])
                  and (l.custodian_relationship, l.custodian_relationship_description)
                      is distinct from (child_relationship, child_description)
            ) then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'relationship')::text;
            end if;
        end if;

        contact_phone := contact.phone;
        if changes ? 'phone' then
            contact_phone := public.normalize_phone(coalesce(changes ->> 'phone', ''));
            if contact_phone is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'phone')::text;
            end if;
        end if;

        contact_whatsapp := contact.whatsapp;
        if changes ? 'whatsapp' then
            contact_whatsapp := nullif(btrim(coalesce(changes ->> 'whatsapp', '')), '');
            if contact_whatsapp is not null then
                contact_whatsapp := public.normalize_phone(contact_whatsapp);
                if contact_whatsapp is null then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'whatsapp')::text;
                end if;
            end if;
        end if;
        if contact_whatsapp = contact_phone then
            contact_whatsapp := null;
        end if;

        -- New numbers must not make any child on this contact a duplicate of a
        -- lead on another contact. Children on one contact never share a name,
        -- so the contact's own leads are left out.
        phones := array(
            select p from unnest(array[contact_phone, contact_whatsapp]) p
            where p is not null and p is distinct from contact.phone and p is distinct from contact.whatsapp
        );
        if cardinality(phones) > 0 then
            perform public.lock_lead_phones(array[contact_phone, contact_whatsapp]);
            select m.* into match
            from public.leads l
            cross join lateral public.find_duplicate_lead(l.student_name_key, phones, l.id, contact.id) m
            where l.guardian_contact_id = contact.id and m.id is not null
              and l.class_name = any ((select public.staff_classes())::public.lead_class[])
            order by m.created_at, m.id
            limit 1;
            if match.id is not null then
                return public.duplicate_result(match);
            end if;
        end if;

        update public.guardian_contacts g
        set full_name = contact_name,
            phone = contact_phone,
            whatsapp = contact_whatsapp
        where g.id = contact.id;

        -- The edited child and every child that held the same relationship
        -- before it, closed ones included, as the contact-to-lead copy did,
        -- under the same lifecycle override (custodian_sync), which lets only
        -- these two columns change on a closed child.
        if relationship_given
           and child.id is not null
           and (child_relationship, child_description)
               is distinct from (child.custodian_relationship, child.custodian_relationship_description) then
            earlier_override := coalesce(current_setting('app.lead_lifecycle_override', true), '');
            perform set_config('app.lead_lifecycle_override', 'custodian_sync', true);
            update public.leads l
            set custodian_relationship = child_relationship,
                custodian_relationship_description = child_description
            where l.guardian_contact_id = contact.id
              and l.class_name = any ((select public.staff_classes())::public.lead_class[])
              and (l.custodian_relationship, l.custodian_relationship_description)
                  is not distinct from (child.custodian_relationship, child.custodian_relationship_description);
            perform set_config('app.lead_lifecycle_override', earlier_override, true);
        end if;

        return jsonb_build_object('result', 'updated');
    end;
    $function$
;

-- public.update_lead_details(lead_id uuid, changes jsonb)
CREATE OR REPLACE FUNCTION public.update_lead_details(lead_id uuid, changes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(update_lead_details.lead_id);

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
            -- School split (ADR 0011): never about a child the caller may not see.
            from public.seen_sibling_name_check(lead.id, effective_father, member.group_id) c;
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
    $function$
;
