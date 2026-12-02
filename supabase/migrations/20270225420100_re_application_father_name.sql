-- The father's full name on a Re-application (#421; prototype
-- R7iqdhBfR5fPRu12jTbxMz, approved by the owner on 2026-12-02).
--
-- Since #400 the Admission form sends the father's three names, and
-- record_re_application keeps them as sent (re_applications.father_full_name)
-- without comparing them with the lead. A family that sent a different middle
-- name showed no difference, so staff could not Apply it.
--
-- 1. re_applications.differing_fields may hold `father_full_name`.
-- 2. record_re_application lists `father_full_name` among the differing
--    fields when the form sent a father's name that is not the lead's, as the
--    Father's name check compares them (normalize_father_name: case, spaces
--    and . , ' ’ - ignored). A lead with no father's name differs from any
--    name sent. A one-box form sends none, which never differs.
-- 3. Re-applications not yet reviewed get the same comparison, against the
--    lead as it stands now, so the ones already waiting show the row tagged
--    Differs, with Apply. Audited as the system's change.
-- 4. preview_father_name_change(lead_id, father_full_name), under leads.edit:
--    whether saving that name would take the lead out of its sibling group's
--    count (from Matched or Typing mistake confirmed to not counting),
--    whether the lead's own School fee would rise, and the School fees that
--    would change, with nothing saved. Apply asks staff first, because
--    changing the name back later needs the Admissions Manager (a Sibling
--    request). A lead that does not count by its father's name (no group,
--    legacy, or another basis) can't stop counting and comes back at once,
--    unchecked. For one that counts it takes the save's lock, then runs
--    update_lead_details in a block it rolls back, so the rules, refusals and
--    triggers are the ones a real save meets: father_name_question, invalid
--    and lead_closed come back as the save would raise them. The fees come
--    back only to staff who may view payments (lead_school_fee's rule), and
--    null to anyone else.
-- 5. apply_re_application_father(re_application_id, father_name_answer,
--    father_name_spelling), under leads.edit: Apply on the Father's full name
--    row. It holds the re-application as Not this child holds it, so the two
--    can't cross, refuses one marked Not this child (not_this_child), with
--    no father's name sent (not_found) or whose name did not differ on
--    arrival (not_differing), and saves the name the form sent
--    through update_lead_details with the "One name, or two?" answer, so
--    every rule and refusal of that save applies.
--
-- One block: any failure leaves the database as it was. Rollback: drop
-- apply_re_application_father and preview_father_name_change, put back record_re_application as
-- 20270215300100 made it, remove `father_full_name` from every
-- differing_fields array, then put back the check constraint without it.

do $migration$
begin
    perform public.set_audit_actor('system');

    -- -----------------------------------------------------------------------
    -- 1. The differing fields may name the father's full name.
    -- -----------------------------------------------------------------------
    alter table public.re_applications
        drop constraint re_applications_differing_fields_check,
        add constraint re_applications_differing_fields_check check (
            differing_fields <@ array[
                'student_name', 'class_name', 'enrollment_year', 'day_or_boarding',
                'contact_name', 'relationship', 'relationship_description', 'phone', 'whatsapp',
                'discount_code', 'father_full_name'
            ]::text[]
        );

    -- -----------------------------------------------------------------------
    -- 2. record_re_application, as 20270215300100 made it, also comparing the
    --    father's full name sent with the lead's.
    -- -----------------------------------------------------------------------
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
            matched_by text := coalesce(submitted ->> 'matched_by', 'phone');
        begin
            perform public.set_audit_actor('public_form', null);

            if record_re_application.lead_id is null or record_re_application.submission_key is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'submission_key')::text;
            end if;
            if matched_by not in ('phone', 'name') then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'matched_by')::text;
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
            -- The father's full name sent (#421), as the Father's name check
            -- compares names. A one-box form sends none, which never differs.
            if sent_father is not null
               and public.normalize_father_name(sent_father) is distinct from public.normalize_father_name(lead.father_full_name) then
                differing := array_append(differing, 'father_full_name');
            end if;
            if student_class <> lead.class_name then differing := array_append(differing, 'class_name'); end if;
            if student_year <> lead.enrollment_year then differing := array_append(differing, 'enrollment_year'); end if;
            if student_boarding <> lead.day_or_boarding then differing := array_append(differing, 'day_or_boarding'); end if;
            -- A current student with no parent on file (#590): the parent sent
            -- differs, so staff can Apply it.
            if contact.id is null or contact_name <> contact.full_name then differing := array_append(differing, 'contact_name'); end if;
            -- Against this child's own relationship (#312).
            if contact_relationship is distinct from lead.custodian_relationship then differing := array_append(differing, 'relationship'); end if;
            if contact_description is distinct from lead.custodian_relationship_description then
                differing := array_append(differing, 'relationship_description');
            end if;
            if contact.id is null or contact_phone <> contact.phone then differing := array_append(differing, 'phone'); end if;
            if contact_whatsapp is distinct from contact.whatsapp then differing := array_append(differing, 'whatsapp'); end if;
            if sent_code is not null and sent_code is distinct from lead.referral_code then
                differing := array_append(differing, 'discount_code');
            end if;

            insert into public.re_applications (
                lead_id, submission_key, contact_name, relationship, relationship_description,
                phone_as_sent, whatsapp_as_sent, phone, whatsapp,
                student_name, class_name, enrollment_year, day_or_boarding, discount_code, differing_fields, father_full_name,
                matched_by, sent_form
            ) values (
                lead.id, record_re_application.submission_key, contact_name, contact_relationship, contact_description,
                phone_as_sent, whatsapp_as_sent, contact_phone, contact_whatsapp,
                pupil_name, student_class, student_year, student_boarding, sent_code, differing, sent_father,
                matched_by,
                -- The form as sent, for Not this child to replay.
                case when matched_by = 'name' then jsonb_build_object('contact', sent_contact, 'student', sent_student) end
            )
            returning id into new_id;

            -- A child on file with no Boy / Girl answer takes the one sent; an
            -- answer already there is never overwritten (#449, Q20).
            -- A match by name writes nothing onto the record (#590): staff
            -- Apply what they choose once they know it is this child.
            if matched_by = 'phone'
               and (not lead.returning_family_reapplied or (lead.gender is null and sent_gender is not null)) then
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
    -- 3. The re-applications still waiting for review, against the lead now.
    -- -----------------------------------------------------------------------
    update public.re_applications r
    set differing_fields = array_append(r.differing_fields, 'father_full_name')
    from public.leads l
    where l.id = r.lead_id
      and r.reviewed_at is null
      and r.not_this_child_at is null
      and r.father_full_name is not null
      and not ('father_full_name' = any (r.differing_fields))
      and public.normalize_father_name(r.father_full_name) is distinct from public.normalize_father_name(l.father_full_name);

    -- -----------------------------------------------------------------------
    -- 4. What saving a father's name would do to the sibling count, unsaved.
    -- -----------------------------------------------------------------------
    create function public.preview_father_name_change(lead_id uuid, father_full_name text)
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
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
        -- lead_school_fee's own rule: leads.view and payments.view.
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
                    fees_before := fees_before || jsonb_build_object(other::text, (select f.school_fee from public.lead_school_fee(other) f));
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
                    fees_after := fees_after || jsonb_build_object(other::text, (select f.school_fee from public.lead_school_fee(other) f));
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
                if (fees_before -> other::text) is distinct from (fees_after -> other::text) then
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
    $fn$;
    revoke execute on function public.preview_father_name_change(uuid, text) from public, anon, authenticated, service_role;
    grant execute on function public.preview_father_name_change(uuid, text) to authenticated;

    -- -----------------------------------------------------------------------
    -- 5. Apply the father's full name a re-application sent.
    -- -----------------------------------------------------------------------
    create function public.apply_re_application_father(
        re_application_id uuid,
        father_name_answer text default null,
        father_name_spelling text default null
    )
    returns void
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        entry public.re_applications;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
            raise exception 'not_permitted';
        end if;

        -- Held, as Not this child holds it, so a Not this child running
        -- alongside waits for this save or this one finds its mark.
        select * into entry
        from public.re_applications r
        where r.id = apply_re_application_father.re_application_id
        for update;
        if not found or entry.father_full_name is null then
            raise exception 'not_found';
        end if;
        if entry.not_this_child_at is not null then
            raise exception 'not_this_child';
        end if;
        -- Only a name that differed on arrival is applied, as on every row.
        if not ('father_full_name' = any (entry.differing_fields)) then
            raise exception 'not_differing';
        end if;

        perform public.update_lead_details(
            entry.lead_id,
            jsonb_strip_nulls(jsonb_build_object(
                'father_full_name', entry.father_full_name,
                'father_name_answer', apply_re_application_father.father_name_answer,
                'father_name_spelling', apply_re_application_father.father_name_spelling
            ))
        );
    end;
    $fn$;
    revoke execute on function public.apply_re_application_father(uuid, text, text) from public, anon, authenticated, service_role;
    grant execute on function public.apply_re_application_father(uuid, text, text) to authenticated;
end;
$migration$;
