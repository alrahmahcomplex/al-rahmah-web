-- The re-application of a current student (#590, slice C5; prototype "Seat
-- Map Build 2" v3, view Re-application).
--
-- An Admission form that names a current student is a Re-application on that
-- student's record, never a second application. A student with a parent on
-- file is matched as before, by name and the parent's phone. A current
-- student with no parent on file is matched by full name (the same
-- normalized key), class and year, when exactly one fits.
--
-- 1. re_applications: `matched_by` (phone or name), `sent_form` (the form
--    as sent, kept for a name match only) and the Not this child columns
--    (`not_this_child_at`, `_by`, `_lead_id`), set together and once.
-- 2. create_lead: the name, class and year match, after the phone match, for
--    the Admission form only; and the Not this child replay
--    (`app.create_lead_path` = not_this_child), which skips that match and
--    keeps the staff member as the actor.
-- 3. submit_admission_form_child passes how the child was matched to
--    record_re_application.
-- 4. record_re_application: on a student with no parent, the parent sent
--    counts as differing; a name match keeps the form and writes nothing
--    onto the record (no Returning family flag, no Boy/Girl).
-- 5. apply_re_application_parent(re_application_id), under leads.edit: Apply
--    on a student with no parent gives the student the parent the form sent
--    (name, phone, WhatsApp and relationship together), by
--    add_current_student_parent's Family rule.
-- 6. re_application_not_this_child(re_application_id), under leads.edit:
--    makes a new application from a form matched by name, as if no match had
--    happened: the form's stored outcome for that child becomes the new
--    application, so Check-in and a retry of the form find it. It marks the
--    re-application reviewed and records the new application on it. Once
--    only, and not once the student has a parent.
--
-- Refusal codes. apply_re_application_parent: not_permitted, not_found,
-- not_this_child, has_parent, lead_closed. re_application_not_this_child:
-- not_permitted, not_found, not_matched_by_name, already_used, has_parent,
-- duplicate (detail: the Admission Number of the application that already
-- holds the child and the form's phone).
--
-- Locks: both new functions hold the re-application row first. Then
-- apply_re_application_parent takes the Family locks and the lead row, as
-- add_current_student_parent does; Not this child takes create_lead's.
--
-- One block: any failure leaves the database as it was. Existing rows keep
-- matched_by phone. Rollback: drop the two new functions, put back
-- create_lead (20270120100100), submit_admission_form_child and
-- record_re_application (20270117100100, record_re_application as
-- 20270212100100 made it), then drop the new columns.

do $migration$
begin
    perform public.set_audit_actor('system');

    -- -----------------------------------------------------------------------
    -- 1. re_applications
    -- -----------------------------------------------------------------------
    alter table public.re_applications
        add column matched_by text not null default 'phone',
        add column sent_form jsonb,
        add column not_this_child_at timestamptz,
        add column not_this_child_by uuid references public.staff_members (id),
        add column not_this_child_lead_id uuid references public.leads (id),
        add constraint re_applications_matched_by_check check (matched_by in ('phone', 'name')),
        add constraint re_applications_sent_form_check
            check ((matched_by = 'name') = (sent_form is not null) and (sent_form is null or jsonb_typeof(sent_form) = 'object')),
        add constraint re_applications_not_this_child_check
            check (
                (not_this_child_at is null) = (not_this_child_by is null)
                and (not_this_child_at is null) = (not_this_child_lead_id is null)
                and (not_this_child_at is null or (matched_by = 'name' and reviewed_at is not null))
            );

    create index re_applications_not_this_child_by_idx
        on public.re_applications (not_this_child_by) where not_this_child_by is not null;
    create index re_applications_not_this_child_lead_idx
        on public.re_applications (not_this_child_lead_id) where not_this_child_lead_id is not null;

    comment on column public.re_applications.matched_by is
        'How the Admission form matched the lead: phone (the student''s name and the parent''s phone) or name (a current student with no parent on file, by full name, class and year; #590).';
    comment on column public.re_applications.sent_form is
        'The form as sent ({contact, student}), kept for a name match only, so Not this child can make the application it would have made.';
    comment on column public.re_applications.not_this_child_lead_id is
        'The application Not this child made from this form. Set once, with not_this_child_at and not_this_child_by.';

    -- -----------------------------------------------------------------------
    -- 2. create_lead
    -- -----------------------------------------------------------------------
    create or replace function public.create_lead(start_kind text, existing_contact_id uuid, new_contact jsonb, student_details jsonb, visited_on date DEFAULT NULL::date, also_check_phones text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        -- The student's last name: the father's last or middle name (#511). Null for a one-box name.
        pupil_last_from public.student_last_name_from;
        walk_in boolean;
        caller_role text := auth.role();
        contact public.guardian_contacts;
        contact_id uuid := existing_contact_id;
        contact_name text;
        contact_relationship public.guardian_relationship;
        contact_description text;
        contact_phone text;
        contact_whatsapp text;
        pupil_name text;
        pupil_father text;
        named record;
        student_class public.lead_class;
        student_year integer;
        student_boarding public.day_or_boarding;
        student_gender public.student_gender;
        this_year integer := extract(year from public.tanzania_today());
        phones text[];
        extra_phones text[] := '{}';
        one_phone text;
        match public.leads;
        pending_match uuid;
        matched_contact public.guardian_contacts;
        joined boolean := false;
        new_lead_id uuid;
        new_number text;
        attempt integer;
        -- Not this child (#590): staff replay a form a name match took for
        -- a current student, as if that match had not happened.
        replay boolean := coalesce(current_setting('app.create_lead_path', true), '') = 'not_this_child';
        name_matches integer;
        name_match_id uuid;
    begin
        -- Who may start which way. The staff start is refused from the secret
        -- key and the form start from any staff session, so neither can write as
        -- the other.
        if start_kind = 'walk_in' then
            walk_in := true;
            if caller_role is distinct from 'authenticated'
               or not public.has_permission('leads.create')
               or not public.has_permission('visits.record') then
                raise exception 'not_permitted';
            end if;
        elsif start_kind = 'admission_form' then
            walk_in := false;
            if replay then
                -- re_application_not_this_child set the path and checked the
                -- caller; the staff member stays the actor.
                if caller_role is distinct from 'authenticated' or not public.has_permission('leads.edit') then
                    raise exception 'not_permitted';
                end if;
            else
                if caller_role is distinct from 'service_role' then
                    raise exception 'not_permitted';
                end if;
                -- Each RPC is its own transaction, so the actor is set here.
                perform public.set_audit_actor('public_form', null);
            end if;
        else
            raise exception 'invalid' using detail = jsonb_build_object('field', 'start')::text;
        end if;

        -- The guardian.
        if contact_id is not null then
            -- The Family lock first (#297): the new lead joins this Family, and
            -- confirming a match into it takes this lock before the phone locks
            -- below, so taking it after them could deadlock.
            perform public.lock_families(array[contact_id]);
            -- Shared, so a correction to this contact's numbers waits for this
            -- child, or this child is checked against the corrected numbers.
            select * into contact from public.guardian_contacts g where g.id = contact_id for share;
            if not found or (not walk_in and contact.origin <> 'admission_form') then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'contact')::text;
            end if;
            contact_phone := contact.phone;
            contact_whatsapp := contact.whatsapp;

            -- The child's own relationship (#312): the one sent with it, as
            -- the Admission form sends for each of its children, or else the
            -- one the contact's first child holds.
            if new_contact ? 'relationship' then
                select r.custodian_relationship, r.custodian_relationship_description
                into contact_relationship, contact_description
                from public.custodian_relationship_sent(new_contact) r;
            else
                select r.custodian_relationship, r.custodian_relationship_description
                into contact_relationship, contact_description
                from public.contact_first_child_relationship(contact_id) r;
                if contact_relationship is null then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'relationship')::text;
                end if;
            end if;

            -- The numbers staff typed for a walk-in parent they confirmed, which
            -- the stored contact may not hold. The duplicate check covers them
            -- too, so keeping the stored details never lets through a child who
            -- is on file under the other number.
            if also_check_phones is not null then
                if not walk_in then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'contact')::text;
                end if;
                extra_phones := array(
                    select n from unnest(also_check_phones) p, public.normalize_phone(p) n where n is not null
                );
            end if;
        else
            -- The three name parts (#400), or the one box of the live
            -- Admission form, stored as typed.
            if new_contact ?| array['first_name', 'middle_name', 'last_name'] then
                contact_name := coalesce(public.registration_person_name(new_contact, null), '');
                if contact_name = '' then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'contact_first_name')::text;
                end if;
            else
                contact_name := btrim(coalesce(new_contact ->> 'full_name', ''));
            end if;
            if contact_name = '' then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'contact_name')::text;
            end if;

            -- The child's relationship to the parent (#312).
            select r.custodian_relationship, r.custodian_relationship_description
            into contact_relationship, contact_description
            from public.custodian_relationship_sent(new_contact) r;

            contact_phone := public.normalize_phone(coalesce(new_contact ->> 'phone', ''));
            if contact_phone is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'phone')::text;
            end if;

            contact_whatsapp := nullif(btrim(coalesce(new_contact ->> 'whatsapp', '')), '');
            if contact_whatsapp is not null then
                contact_whatsapp := public.normalize_phone(contact_whatsapp);
                if contact_whatsapp is null then
                    raise exception 'invalid' using detail = jsonb_build_object('field', 'whatsapp')::text;
                end if;
                if contact_whatsapp = contact_phone then
                    contact_whatsapp := null;
                end if;
            end if;
        end if;

        -- The student: the student's own name and the father's three names
        -- (#400), or the one box of the live Admission form, stored as
        -- typed, whose father's name the insert trigger derives as before.
        if student_details ?| array['first_name', 'father_first', 'father_middle', 'father_last'] then
            select * into named from public.registration_name(student_details, null);
            pupil_name := named.student_name;
            pupil_father := named.father_full_name;
            pupil_last_from := public.registration_last_name_from(student_details, null);
        else
            pupil_name := btrim(coalesce(student_details ->> 'full_name', ''));
        end if;
        if pupil_name = '' then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'student_name')::text;
        end if;

        begin
            student_class := (student_details ->> 'class_name')::public.lead_class;
        exception when invalid_text_representation then
            student_class := null;
        end;
        if student_class is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'class_name')::text;
        end if;

        begin
            student_year := (student_details ->> 'enrollment_year')::integer;
        exception when invalid_text_representation or numeric_value_out_of_range then
            student_year := null;
        end;
        -- Staff choose from the current year and the next two.
        if student_year is null
           or (walk_in and student_year not between this_year and this_year + 2)
           or student_year not between 2000 and 2100 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'enrollment_year')::text;
        end if;

        begin
            student_boarding := (student_details ->> 'day_or_boarding')::public.day_or_boarding;
        exception when invalid_text_representation then
            student_boarding := null;
        end;
        if student_boarding is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'day_or_boarding')::text;
        end if;

        -- Boy or girl (#449): empty from a form that does not ask it yet.
        student_gender := public.student_gender_of(student_details -> 'gender', null);

        -- A walk-in has a Visit date, never later than today in Tanzania; the
        -- Admission form starts at Applied and has none.
        if walk_in then
            if visited_on is null or visited_on > public.tanzania_today() then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'visit_date')::text;
            end if;
        elsif visited_on is not null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'visit_date')::text;
        end if;

        -- Serialize creations that share a phone number, in a fixed order so two
        -- callers can never wait on each other. Whoever comes second sees the
        -- first one's lead when it checks for a duplicate.
        phones := array(
            select distinct p from unnest(array[contact_phone, contact_whatsapp] || extra_phones) p
            where p is not null order by p
        );
        foreach one_phone in array phones loop
            perform pg_advisory_xact_lock(hashtextextended('lead-phone:' || one_phone, 0));
        end loop;

        -- A duplicate is the same student name with the same parent phone, in a
        -- lead of any status or closure mark.
        select l.* into match
        from public.leads l
        join public.guardian_contacts g on g.id = l.guardian_contact_id
        where l.student_name_key = public.normalize_student_name(pupil_name)
          and (g.phone = any (phones) or g.whatsapp = any (phones))
        order by l.created_at, l.id
        limit 1;
        if found then
            return jsonb_build_object(
                'result', 'duplicate',
                'lead_id', match.id,
                'admission_number', match.admission_number,
                'status', match.status,
                'closure', match.closure
            );
        end if;

        -- A current student with no parent on file has no phone to match
        -- (#590): the Admission form matches one by the student's full name
        -- (the same key), class and year. Only one such student: two of one
        -- name in one class and year make a new application, never a guess.
        -- A withdrawn import was never a student. Walk-ins are left alone.
        if not walk_in and not replay then
            select count(*), (array_agg(l.id order by l.created_at, l.id))[1]
            into name_matches, name_match_id
            from public.leads l
            where l.student_name_key = public.normalize_student_name(pupil_name)
              and l.current_student
              and not l.current_student_withdrawn
              and l.guardian_contact_id is null
              and l.class_name = student_class
              and l.enrollment_year = student_year;
            if name_matches = 1 then
                select l.* into match from public.leads l where l.id = name_match_id;
                return public.duplicate_result(match) || jsonb_build_object('matched_by', 'name');
            end if;
        end if;

        -- The Family link and the Returning family cause.
        if contact_id is not null then
            -- Joining a known Family at the front desk, or an Admission form
            -- child sharing its sibling's contact and that contact's pending match.
            joined := case when walk_in then true else contact.pending_family_match_id is not null end;
        elsif not walk_in then
            -- The form never joins a Family by itself: a known number leaves a
            -- pending match for staff to confirm.
            -- A contact with children, a settled one before one that is itself
            -- still waiting on staff, then the oldest. Held shared, so staff
            -- settling that contact's own match wait for this, or this reads
            -- how they settled it.
            select g.* into matched_contact
            from public.guardian_contacts g
            where (g.phone = any (phones) or g.whatsapp = any (phones))
              and exists (select 1 from public.leads l where l.guardian_contact_id = g.id)
            order by g.pending_family_match_id is not null, g.created_at, g.id
            limit 1
            for share of g;
            -- A contact still waiting on staff is not a Family: the match goes to
            -- the Family it waits on. A match always points at a contact with no
            -- match of its own, so there is never a chain to follow, and that
            -- contact keeps its children: confirming only adds to them, and
            -- separating never takes the last one.
            pending_match := coalesce(matched_contact.pending_family_match_id, matched_contact.id);
            joined := pending_match is not null;
        end if;

        if contact_id is null then
            insert into public.guardian_contacts (
                full_name, phone, whatsapp, origin, pending_family_match_id
            ) values (
                contact_name, contact_phone, contact_whatsapp,
                case when walk_in then 'front_desk'::public.contact_origin else 'admission_form'::public.contact_origin end,
                pending_match
            )
            returning id into contact_id;
        end if;

        -- ADMSN- and five random digits. The unique constraint catches a
        -- collision and the loop draws again.
        for attempt in 1..20 loop
            new_number := 'ADMSN-' || lpad(floor(random() * 100000)::integer::text, 5, '0');
            begin
                insert into public.leads (
                    admission_number, student_name, class_name, enrollment_year, day_or_boarding,
                    status, visit_date, guardian_contact_id, returning_family_joined,
                    father_full_name, father_full_name_source, gender, last_name_from,
                    custodian_relationship, custodian_relationship_description
                ) values (
                    new_number, pupil_name, student_class, student_year, student_boarding,
                    case when walk_in then 'Visited'::public.lead_status else 'Applied'::public.lead_status end,
                    visited_on, contact_id, joined,
                    -- Empty for a one-box name: the insert trigger derives it.
                    pupil_father, case when pupil_father is not null then 'entered'::public.father_name_source end,
                    student_gender, pupil_last_from,
                    contact_relationship, contact_description
                )
                returning id into new_lead_id;
                exit;
            exception when unique_violation then
                if attempt = 20 then
                    raise exception 'unavailable';
                end if;
            end;
        end loop;

        return jsonb_build_object('result', 'created', 'lead_id', new_lead_id, 'admission_number', new_number);
    end;
    $function$;

    -- -----------------------------------------------------------------------
    -- 3. submit_admission_form_child
    -- -----------------------------------------------------------------------
    create or replace function public.submit_admission_form_child(submission_key uuid, payload_hash text, child_count integer, child_index integer, new_contact jsonb, student_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        submission public.admission_submissions;
        stored jsonb;
        created jsonb;
        outcome jsonb;
        created_contact uuid;
        re_application_id uuid;
        named record;
        built_contact_name text;
    begin
        if auth.role() is distinct from 'service_role' then
            raise exception 'not_permitted';
        end if;
        if submit_admission_form_child.submission_key is null
           or submit_admission_form_child.payload_hash is null
           or submit_admission_form_child.payload_hash !~ '^[0-9a-f]{64}$' then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'submission_key')::text;
        end if;
        if submit_admission_form_child.child_count is null or submit_admission_form_child.child_count not between 1 and 8
           or child_index is null or child_index not between 0 and submit_admission_form_child.child_count - 1 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'children')::text;
        end if;

        perform pg_advisory_xact_lock(
            hashtextextended('admission-submission:' || submit_admission_form_child.submission_key::text, 0)
        );

        insert into public.admission_submissions (submission_key, payload_hash, child_count)
        values (
            submit_admission_form_child.submission_key,
            submit_admission_form_child.payload_hash,
            submit_admission_form_child.child_count
        )
        on conflict on constraint admission_submissions_pkey do nothing;

        select * into submission
        from public.admission_submissions s
        where s.submission_key = submit_admission_form_child.submission_key;

        if submission.payload_hash <> submit_admission_form_child.payload_hash then
            if submission.outcomes = '{}'::jsonb then
                update public.admission_submissions s
                set payload_hash = submit_admission_form_child.payload_hash,
                    child_count = submit_admission_form_child.child_count,
                    updated_at = now()
                where s.submission_key = submit_admission_form_child.submission_key;
            else
                raise exception 'submission_key_reused' using detail = jsonb_build_object(
                    'complete', (select count(*) from jsonb_object_keys(submission.outcomes)) = submission.child_count,
                    'children', (
                        select jsonb_agg(
                            jsonb_build_object('full_name', o.value ->> 'full_name', 'admission_number', o.value ->> 'admission_number')
                            order by o.key::integer
                        )
                        from jsonb_each(submission.outcomes) o
                    )
                )::text;
            end if;
        end if;

        stored := submission.outcomes -> child_index::text;
        if stored is not null then
            return stored || jsonb_build_object('replayed', true);
        end if;

        -- The names built from their parts (#400), as create_lead builds
        -- them again: the outcome and a Re-application carry the full
        -- names. One-box names pass through unchanged.
        if student_details ?| array['first_name', 'father_first', 'father_middle', 'father_last'] then
            select * into named from public.registration_name(student_details, null);
            student_details := student_details
                || jsonb_build_object('full_name', named.student_name, 'father_full_name', named.father_full_name);
        end if;
        if new_contact ?| array['first_name', 'middle_name', 'last_name'] then
            built_contact_name := public.registration_person_name(new_contact, null);
            if built_contact_name is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'contact_first_name')::text;
            end if;
            new_contact := new_contact || jsonb_build_object('full_name', built_contact_name);
        end if;

        -- create_lead sets the Admission form as the actor itself.
        created := public.create_lead(
            'admission_form',
            submission.contact_id,
            -- Every child, so each one carries the form's relationship (#312);
            -- a contact already made takes nothing else from it.
            new_contact,
            student_details
        );

        if created ->> 'result' = 'created' then
            if submission.contact_id is null then
                select l.guardian_contact_id into created_contact
                from public.leads l
                where l.id = (created ->> 'lead_id')::uuid;
            end if;
            outcome := created;
        elsif created ->> 'result' = 'duplicate' then
            if exists (
                select 1 from jsonb_each(submission.outcomes) o
                where o.value ->> 'lead_id' = created ->> 'lead_id'
            ) then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'duplicate_child')::text;
            end if;
            re_application_id := public.record_re_application(
                (created ->> 'lead_id')::uuid,
                submit_admission_form_child.submission_key,
                -- How create_lead matched it (#590): by the parent's phone, or
                -- a current student with no parent by name, class and year.
                jsonb_build_object(
                    'contact', new_contact,
                    'student', student_details,
                    'matched_by', coalesce(created ->> 'matched_by', 'phone')
                )
            );
            outcome := jsonb_build_object(
                'result', 're_applied',
                'lead_id', created ->> 'lead_id',
                'admission_number', created ->> 'admission_number',
                're_application_id', re_application_id
            );
        else
            return created;
        end if;

        update public.admission_submissions s
        set outcomes = s.outcomes || jsonb_build_object(
                child_index::text,
                outcome || jsonb_build_object('full_name', student_details ->> 'full_name')
            ),
            contact_id = coalesce(s.contact_id, created_contact),
            updated_at = now()
        where s.submission_key = submit_admission_form_child.submission_key;

        return outcome || jsonb_build_object('replayed', false);
    end;
    $function$;

    -- -----------------------------------------------------------------------
    -- 4. record_re_application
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
    -- 5. Apply the parent the form sent to a student with none on file
    -- -----------------------------------------------------------------------
    create function public.apply_re_application_parent(re_application_id uuid)
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        entry public.re_applications;
        target public.leads;
        family_contact uuid;
        new_contact uuid;
        member_group uuid;
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('leads.edit')
           or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;

        select * into entry
        from public.re_applications r
        where r.id = apply_re_application_parent.re_application_id
        for update;
        if not found then
            raise exception 'not_found';
        end if;
        if entry.not_this_child_at is not null then
            raise exception 'not_this_child';
        end if;

        -- The Family locks before the row, as every fee change takes them.
        perform public.lock_lead_family(entry.lead_id);
        select * into target from public.leads l where l.id = entry.lead_id for update;
        if not found then
            raise exception 'not_found';
        end if;
        if target.guardian_contact_id is not null then
            raise exception 'has_parent';
        end if;
        perform public.assert_lead_open(target.id);

        -- A Family on file with one of the form's numbers waits for staff to
        -- confirm, by add_current_student_parent's rule.
        select coalesce(g.pending_family_match_id, g.id) into family_contact
        from public.guardian_contacts g
        where (g.phone in (entry.phone, entry.whatsapp) or g.whatsapp in (entry.phone, entry.whatsapp))
          and exists (select 1 from public.leads l where l.guardian_contact_id = g.id)
        order by g.pending_family_match_id is not null, g.created_at, g.id
        limit 1;

        insert into public.guardian_contacts (full_name, phone, whatsapp, origin, pending_family_match_id)
        values (entry.contact_name, entry.phone, entry.whatsapp, 'front_desk', family_contact)
        returning id into new_contact;

        update public.leads l
        set guardian_contact_id = new_contact,
            custodian_relationship = entry.relationship,
            custodian_relationship_description = entry.relationship_description
        where l.id = target.id;

        select m.group_id into member_group from public.sibling_group_members m where m.lead_id = target.id;
        if member_group is not null then
            perform public.refresh_sibling_group_contacts(member_group);
        end if;

        return jsonb_build_object('contact_id', new_contact, 'family_match', family_contact is not null);
    end;
    $fn$;
    revoke execute on function public.apply_re_application_parent(uuid) from public, anon, authenticated, service_role;
    grant execute on function public.apply_re_application_parent(uuid) to authenticated;

    -- -----------------------------------------------------------------------
    -- 6. Not this child
    -- -----------------------------------------------------------------------
    create function public.re_application_not_this_child(re_application_id uuid)
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
    declare
        entry public.re_applications;
        staff_id uuid;
        submission_contact uuid;
        earlier_path text;
        created jsonb;
        new_lead uuid;
        sent_code text;
        sent_notice text;
        submission_outcomes jsonb;
        outcome_key text;
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('leads.edit')
           or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;
        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();
        if staff_id is null then
            raise exception 'not_permitted';
        end if;

        -- Held, so a second Not this child, an Apply of the parent or a
        -- review running alongside waits and then finds this one's result.
        select * into entry
        from public.re_applications r
        where r.id = re_application_not_this_child.re_application_id
        for update;
        if not found then
            raise exception 'not_found';
        end if;
        if entry.matched_by <> 'name' then
            raise exception 'not_matched_by_name';
        end if;
        if entry.not_this_child_at is not null then
            raise exception 'already_used';
        end if;
        -- Staff gave the student a parent: the form was taken as this child's.
        if exists (
            select 1 from public.leads l where l.id = entry.lead_id and l.guardian_contact_id is not null
        ) then
            raise exception 'has_parent';
        end if;

        -- The form's stored outcomes, held as a send of the same form holds
        -- them, so a retry of it waits and then finds this child's new one.
        perform pg_advisory_xact_lock(hashtextextended('admission-submission:' || entry.submission_key::text, 0));
        select s.outcomes, s.contact_id into submission_outcomes, submission_contact
        from public.admission_submissions s
        where s.submission_key = entry.submission_key
        for update;
        select o.key into outcome_key
        from jsonb_each(submission_outcomes) o
        where o.value ->> 're_application_id' = entry.id::text;

        -- A child before or after it on the same form made the form's contact:
        -- this one joins it, as it would have. Not once staff confirmed that
        -- contact's Family match and its children moved to the Family: then
        -- the form's phone finds the Family again, as a new form would.
        if submission_contact is not null and not exists (
            select 1 from public.leads l where l.guardian_contact_id = submission_contact
        ) then
            submission_contact := null;
        end if;

        earlier_path := coalesce(current_setting('app.create_lead_path', true), '');
        perform set_config('app.create_lead_path', 'not_this_child', true);
        created := public.create_lead(
            'admission_form', submission_contact, entry.sent_form -> 'contact', entry.sent_form -> 'student'
        );
        perform set_config('app.create_lead_path', earlier_path, true);

        if created ->> 'result' = 'duplicate' then
            raise exception 'duplicate' using detail = jsonb_build_object('admission_number', created ->> 'admission_number')::text;
        end if;
        new_lead := (created ->> 'lead_id')::uuid;

        -- The form's Discount code, as apply_form_discount_code puts it on a
        -- new child.
        sent_code := entry.discount_code;
        if sent_code is not null then
            sent_notice := entry.sent_form -> 'student' ->> 'notice_version';
            if sent_notice is not null and sent_notice not in ('form_v1', 'form_v2') then
                sent_notice := null;
            end if;
            update public.leads l
            set referral_code = sent_code, referral_notice_version = sent_notice
            where l.id = new_lead and l.referral_code is null;
        end if;

        -- The form's outcome for this child is now the new application, as if
        -- no match had happened: Check-in finds it among the form's children,
        -- and a retry of the form returns its Admission Number. A later child
        -- the form sends again joins its contact.
        if outcome_key is not null then
            update public.admission_submissions s
            set outcomes = jsonb_set(
                    s.outcomes,
                    array[outcome_key],
                    jsonb_build_object(
                        'result', 'created',
                        'lead_id', new_lead,
                        'admission_number', created ->> 'admission_number',
                        'full_name', s.outcomes -> outcome_key ->> 'full_name'
                    )
                ),
                contact_id = coalesce(submission_contact, (select l.guardian_contact_id from public.leads l where l.id = new_lead)),
                updated_at = now()
            where s.submission_key = entry.submission_key;
        end if;

        update public.re_applications r
        set not_this_child_at = now(),
            not_this_child_by = staff_id,
            not_this_child_lead_id = new_lead,
            reviewed_at = coalesce(r.reviewed_at, now()),
            reviewed_by = coalesce(r.reviewed_by, staff_id)
        where r.id = entry.id;

        return jsonb_build_object('lead_id', new_lead, 'admission_number', created ->> 'admission_number');
    end;
    $fn$;
    revoke execute on function public.re_application_not_this_child(uuid) from public, anon, authenticated, service_role;
    grant execute on function public.re_application_not_this_child(uuid) to authenticated;
end;
$migration$;
