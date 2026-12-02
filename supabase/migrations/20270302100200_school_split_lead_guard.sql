-- School split, part 2b (#616, spec #614, ADR 0011): every function that acts
-- on one student refuses a student in a class the caller may not see.
--
-- Each function below calls public.require_lead_access (part 2a) for its
-- student, right after its own permission check: not_found for a missing
-- student, no_access with the student's school in detail for one in the other
-- school. Writes are guarded the same way. Functions keyed by an interview,
-- payment, follow-up, request or re-application read that row's student first.
--
--   * update_lead_details checks the class the student is in before the
--     change, so a staff member may move a student they see into the other
--     school.
--   * withdraw_current_student_import refuses a batch holding any student
--     the caller may not see. complete_admission_visit checks each child and
--     each sibling it links them to, register_students each sibling, and
--     link_sibling and request_sibling_discount the sibling they name.
--   * check_school_fee_payment, shared by the payment preview and record,
--     checks the school before anything about the student.
--   * update_guardian_contact refuses when every child of the contact is in
--     the other school, and checks the student it names too.
--   * preview_father_name_change and preview_sibling_grant read the other
--     members of a family without the guard (lead_fee_amounts, the new
--     sibling_full_payer_tie_of), so a sibling in another school doesn't
--     refuse the student asked about. What they show of that sibling is
--     part 3's.
--   * record_action and request_stream check a student only when one is named.
--   * The family-match writes (confirm_family_match, reject_family_match,
--     separate_from_family) are guarded in lock_lead_contact, which each of
--     them calls first.
--   * find_lead_discount_code, follow_up_record_staff and lead_is_closed
--     check a student that exists, so a missing one still answers nothing.
--   * Functions that say 'not-found' for a missing student themselves check
--     the school after that, so the answer keeps its spelling.
--
--   * lead_next_step_inputs and sibling_list_tags call guarded functions for
--     each student; they leave out students the caller may not see, so a
--     list never refuses as a whole.
--
-- Each definition is the latest one with the guard added and nothing else
-- changed. require_lead_access itself comes first, made faster (see there).

-- public.require_lead_access(lead_id uuid)
-- Part 2a's guard, the same answer, faster where it allows: the one school
-- permission the student's class needs is checked first (has_permission
-- applies the same staff row, active, retired and Super Admin rules as
-- staff_classes), and staff_classes, about 0.8 ms a call, is read only when
-- that fails. staff_classes keeps the last word, so a migration making it
-- every class still turns the split off. A change that makes staff_classes
-- narrower than the school permissions must change this check too.
create or replace function public.require_lead_access(lead_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    lead_class public.lead_class;
begin
    select l.class_name into lead_class from public.leads l where l.id = require_lead_access.lead_id;
    if not found then
        raise exception 'not_found';
    end if;
    -- The server's secret key (the public forms among its users) and the
    -- database's own jobs act on any student. Every other caller, a visitor
    -- included, sees only the classes of its schools.
    if auth.role() = 'service_role' or auth.role() is null then
        return;
    end if;
    if lead_class is not null and not public.has_permission('school.' || public.school_of_class(lead_class)) then
        if not (lead_class = any (public.staff_classes())) then
            raise exception 'no_access'
                using detail = jsonb_build_object('school', public.school_of_class(lead_class))::text;
        end if;
    end if;
end;
$$;

-- public.add_current_student_parent(lead_id uuid, full_name text, phone text)
CREATE OR REPLACE FUNCTION public.add_current_student_parent(lead_id uuid, full_name text, phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        target public.leads;
        parent_name text := upper(public.clean_name_part(add_current_student_parent.full_name));
        parent_phone text := public.normalize_phone(coalesce(add_current_student_parent.phone, ''));
        family_contact uuid;
        new_contact uuid;
        member_group uuid;
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('leads.edit')
           or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(add_current_student_parent.lead_id);

        -- The Family locks before the row, as every fee change takes them.
        perform public.lock_lead_family(add_current_student_parent.lead_id);
        select * into target from public.leads l where l.id = add_current_student_parent.lead_id for update;
        if not found or not target.current_student then
            raise exception 'not_found';
        end if;
        perform public.assert_lead_open(target.id);
        if target.guardian_contact_id is not null then
            raise exception 'has_parent';
        end if;

        -- The import's rule for a parent's name and number.
        if parent_name is null or parent_name !~ '[[:alpha:]]' or char_length(parent_name) > 100 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'full_name')::text;
        end if;
        if parent_phone is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'phone')::text;
        end if;

        -- A Family on file with this number: the contact a child is on, or
        -- the Family that contact itself waits on. No number lock is taken:
        -- the writers that take one disagree on its place against the Family
        -- locks and lead rows, so any place here can deadlock with one of
        -- them. Two saves of one new number at the same moment each make a
        -- contact of their own, as two separate parents would; staff can
        -- still link the children with Sibling of.
        select coalesce(g.pending_family_match_id, g.id) into family_contact
        from public.guardian_contacts g
        where (g.phone = parent_phone or g.whatsapp = parent_phone)
          and exists (select 1 from public.leads l where l.guardian_contact_id = g.id)
        order by g.pending_family_match_id is not null, g.created_at, g.id
        limit 1;

        insert into public.guardian_contacts (full_name, phone, whatsapp, origin, pending_family_match_id)
        values (parent_name, parent_phone, null, 'front_desk', family_contact)
        returning id into new_contact;

        update public.leads l set guardian_contact_id = new_contact where l.id = target.id;

        select m.group_id into member_group from public.sibling_group_members m where m.lead_id = target.id;
        if member_group is not null then
            perform public.refresh_sibling_group_contacts(member_group);
        end if;

        return jsonb_build_object('contact_id', new_contact, 'family_match', family_contact is not null);
    end;
    $function$
;

-- public.adjust_school_fee_payment(payment_id uuid, reason text, voided boolean, payment_type text, amount numeric, paid_on date, note text, request_id uuid)
CREATE OR REPLACE FUNCTION public.adjust_school_fee_payment(payment_id uuid, reason text, voided boolean, payment_type text, amount numeric, paid_on date, note text, request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    payment public.school_fee_payments;
    current_values record;
    earlier public.payment_adjustments;
    chosen_reason public.payment_adjustment_reason;
    chosen_type public.school_fee_payment_type;
    chosen_amount integer;
    clean_note text := nullif(btrim(adjust_school_fee_payment.note), '');
    staff_id uuid;
    new_id uuid;
    before_seat record;
    after_seat record;
    actor record;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.record') then
        raise exception 'not_permitted';
    end if;
    if adjust_school_fee_payment.request_id is null then
        raise exception 'request_missing';
    end if;

    select * into payment from public.school_fee_payments p where p.id = adjust_school_fee_payment.payment_id;
    if not found then
        raise exception 'not_found';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(payment.lead_id);
    perform public.lock_lead_family(payment.lead_id);
    perform 1 from public.leads l where l.id = payment.lead_id for update;

    -- A retry of an adjustment already made: hand it back instead of making
    -- it again. The same id with a different adjustment is refused.
    select * into earlier from public.payment_adjustments a
    where a.request_id = adjust_school_fee_payment.request_id;
    if found then
        if earlier.payment_id <> adjust_school_fee_payment.payment_id
            or earlier.reason::text is distinct from adjust_school_fee_payment.reason
            or earlier.voided is distinct from coalesce(adjust_school_fee_payment.voided, false)
            or (not earlier.voided and (
                earlier.payment_type::text is distinct from adjust_school_fee_payment.payment_type
                or (earlier.amount is not null and earlier.amount is distinct from adjust_school_fee_payment.amount)
                or earlier.paid_on is distinct from adjust_school_fee_payment.paid_on
            ))
            or earlier.note is distinct from clean_note
        then
            raise exception 'request_reused';
        end if;
        select * into after_seat from public.lead_seat_priority(payment.lead_id);
        return jsonb_build_object(
            'adjustment_id', earlier.id,
            'total_paid', after_seat.total_paid,
            'priority', after_seat.priority
        );
    end if;

    begin
        chosen_reason := adjust_school_fee_payment.reason::public.payment_adjustment_reason;
    exception when invalid_text_representation then
        chosen_reason := null;
    end;
    if chosen_reason is null or adjust_school_fee_payment.voided is null then
        raise exception 'invalid_reason';
    end if;
    if adjust_school_fee_payment.voided and chosen_reason <> 'Duplicate entry' then
        raise exception 'void_needs_duplicate';
    end if;
    if not adjust_school_fee_payment.voided and chosen_reason = 'Duplicate entry' then
        raise exception 'duplicate_needs_void';
    end if;

    -- The payment as it counts now: its newest adjustment, or as recorded.
    select a.voided, a.payment_type, a.amount, a.paid_on into current_values
    from public.payment_adjustments a
    where a.payment_id = payment.id
    order by a.sequence desc
    limit 1;
    if not found then
        select false as voided, payment.payment_type, payment.amount, payment.paid_on into current_values;
    end if;
    if current_values.voided and chosen_reason <> 'Data-entry correction' then
        raise exception 'restore_needs_correction';
    end if;

    if not adjust_school_fee_payment.voided then
        begin
            chosen_type := adjust_school_fee_payment.payment_type::public.school_fee_payment_type;
        exception when invalid_text_representation then
            chosen_type := null;
        end;
        if chosen_type is null then
            raise exception 'invalid_type';
        end if;
        if payment.payment_type = 'fee_waived' and chosen_type <> 'fee_waived' then
            raise exception 'type_from_fee_waived';
        end if;
        if chosen_type = 'fee_waived' and payment.payment_type <> 'fee_waived' then
            raise exception 'type_to_fee_waived';
        end if;
        if (payment.payment_type = 'pre_form_one_fee') <> (chosen_type = 'pre_form_one_fee') then
            raise exception 'type_pre_form_one';
        end if;

        if chosen_type <> 'fee_waived' then
            if adjust_school_fee_payment.amount is null or adjust_school_fee_payment.amount <= 0 then
                raise exception 'amount_not_positive';
            end if;
            if adjust_school_fee_payment.amount <> trunc(adjust_school_fee_payment.amount) then
                raise exception 'amount_not_whole';
            end if;
            if adjust_school_fee_payment.amount > 2147483647 then
                raise exception 'amount_too_large';
            end if;
            chosen_amount := adjust_school_fee_payment.amount::integer;
        end if;

        if adjust_school_fee_payment.paid_on is null then
            raise exception 'date_missing';
        end if;
        if adjust_school_fee_payment.paid_on > public.tanzania_today() then
            raise exception 'date_in_future';
        end if;
    end if;

    if char_length(clean_note) > 1000 then
        raise exception 'note_too_long';
    end if;

    if not current_values.voided
        and not adjust_school_fee_payment.voided
        and current_values.payment_type = chosen_type
        and current_values.amount is not distinct from chosen_amount
        and current_values.paid_on = adjust_school_fee_payment.paid_on
    then
        raise exception 'unchanged';
    end if;

    select * into before_seat from public.lead_seat_priority(payment.lead_id);
    select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

    insert into public.payment_adjustments (
        payment_id, lead_id, reason, voided, payment_type, amount, paid_on, note, recorded_by, request_id
    ) values (
        payment.id,
        payment.lead_id,
        chosen_reason,
        adjust_school_fee_payment.voided,
        case when not adjust_school_fee_payment.voided then chosen_type end,
        case when not adjust_school_fee_payment.voided then chosen_amount end,
        case when not adjust_school_fee_payment.voided then adjust_school_fee_payment.paid_on end,
        clean_note,
        staff_id,
        adjust_school_fee_payment.request_id
    )
    returning id into new_id;

    perform public.recompute_lead_fee(payment.lead_id, 'payment_adjustment');

    -- The Seat priority is derived when read, so no row records its change.
    -- This entry does, in the lead history beside the adjustment that caused
    -- it. Only this function writes it; record_action knows no such kind, so
    -- nobody can post one by hand.
    select * into after_seat from public.lead_seat_priority(payment.lead_id);
    if after_seat.priority is distinct from before_seat.priority then
        select * into actor from public.audit_actor();
        insert into public.audit_log (row_id, lead_id, action, old_values, new_values, scope, actor_kind, actor_staff_id)
        values (
            new_id,
            payment.lead_id,
            'seat_priority_changed',
            jsonb_build_object('priority', before_seat.priority),
            jsonb_build_object('priority', after_seat.priority, 'cause', 'payment_adjustment'),
            'payment',
            actor.kind,
            actor.staff_id
        );
    end if;

    return jsonb_build_object(
        'adjustment_id', new_id,
        'total_paid', after_seat.total_paid,
        'priority', after_seat.priority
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
            select jsonb_agg(jsonb_build_object(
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
            ) order by x.position)
            from unnest(child_ids) with ordinality as x (id, position)
            join public.leads l on l.id = x.id
            -- One membership row per lead (sibling_group_members_lead_id_key).
            left join public.sibling_group_members m on m.lead_id = l.id and m.group_id is not null and not m.legacy
        ), '[]'::jsonb),
        'on_file', coalesce((
            select jsonb_agg(jsonb_build_object(
                'lead_id', l.id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'status', l.status,
                'closure', l.closure,
                'father_full_name', l.father_full_name
            ) order by l.created_at, l.id)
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

-- public.apply_re_application_father(re_application_id uuid, father_name_answer text, father_name_spelling text)
CREATE OR REPLACE FUNCTION public.apply_re_application_father(re_application_id uuid, father_name_answer text DEFAULT NULL::text, father_name_spelling text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        if not found then
            raise exception 'not_found';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(entry.lead_id);
        if entry.father_full_name is null then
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
    $function$
;

-- public.apply_re_application_parent(re_application_id uuid)
CREATE OR REPLACE FUNCTION public.apply_re_application_parent(re_application_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(entry.lead_id);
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
    $function$
;

-- public.approve_reopening_request(request_id uuid, enrol_without_retake boolean)
CREATE OR REPLACE FUNCTION public.approve_reopening_request(request_id uuid, enrol_without_retake boolean DEFAULT NULL::boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(request.lead_id);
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
    $function$
;

-- public.assign_applicant(lead_id uuid, staff_id uuid)
CREATE OR REPLACE FUNCTION public.assign_applicant(lead_id uuid, staff_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(assign_applicant.lead_id);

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
$function$
;

-- public.change_follow_up_date(follow_up_id uuid, due_on date, reason text, note text)
CREATE OR REPLACE FUNCTION public.change_follow_up_date(follow_up_id uuid, due_on date, reason text, note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    earlier public.follow_ups;
    change_reason text := btrim(coalesce(change_follow_up_date.reason, ''));
    plan_note text;
    new_id uuid;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('follow_ups.record') then
        raise exception 'not_permitted';
    end if;
    select * into earlier from public.follow_ups f where f.id = change_follow_up_date.follow_up_id;
    if not found then
        raise exception 'not_found';
    end if;

    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(earlier.lead_id);
    perform 1 from public.leads l where l.id = earlier.lead_id for share;
    perform pg_advisory_xact_lock(hashtextextended('follow-up-lead:' || earlier.lead_id::text, 0));
    perform public.assert_lead_open(earlier.lead_id);

    plan_note := coalesce(nullif(btrim(coalesce(change_follow_up_date.note, '')), ''), earlier.note);
    perform public.check_follow_up_plan(change_follow_up_date.due_on, plan_note);
    if char_length(change_reason) not between 3 and 500 then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'reason')::text;
    end if;

    -- Replaced or closed since the form was loaded.
    if (public.open_follow_up(earlier.lead_id)).id is distinct from earlier.id then
        raise exception 'conflict';
    end if;
    -- A change moves the date; the same date again would record nothing new.
    if change_follow_up_date.due_on = earlier.due_on then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'due_on')::text;
    end if;

    insert into public.follow_ups (lead_id, due_on, note, replaces_id, change_reason, replaced_due_on)
    values (earlier.lead_id, change_follow_up_date.due_on, plan_note, earlier.id, change_reason, earlier.due_on)
    returning id into new_id;

    return new_id;
end;
$function$
;

-- public.check_school_fee_payment(lead_id uuid, payment_type text, amount numeric, paid_on date)
CREATE OR REPLACE FUNCTION public.check_school_fee_payment(lead_id uuid, payment_type text, amount numeric, paid_on date)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(check_school_fee_payment.lead_id);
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

        -- Who keeps a seat (#590): a school-fee payment by a child no step of
        -- the seat order can seat, who held no seat before, is refused. Never
        -- the Pre-Form One fee.
        if payment_type <> 'pre_form_one_fee'
           and public.seat_claim_outlook(check_school_fee_payment.lead_id, payment_type, amount, paid_on) ->> 'case' = 'refused' then
            raise exception 'needs_new_stream';
        end if;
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

-- public.correct_visit_date(lead_id uuid, visited_on date)
CREATE OR REPLACE FUNCTION public.correct_visit_date(lead_id uuid, visited_on date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    lead public.leads;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('visits.record') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(correct_visit_date.lead_id);

    select * into lead from public.leads l where l.id = correct_visit_date.lead_id;
    if not found then
        raise exception 'not_found';
    end if;
    perform public.assert_lead_open(lead.id);
    if lead.visit_date is null then
        raise exception 'not_visited';
    end if;
    if visited_on is null or visited_on > public.tanzania_today() then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'visit_date')::text;
    end if;

    update public.leads l set visit_date = visited_on where l.id = lead.id;
end;
$function$
;

-- public.decide_discount(request_id uuid, decision text, reason text)
CREATE OR REPLACE FUNCTION public.decide_discount(request_id uuid, decision text, reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        request public.discount_requests;
        why text := nullif(btrim(coalesce(decide_discount.reason, '')), '');
        staff_id uuid;
        granting boolean;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('discounts.approve') then
            raise exception 'not_permitted';
        end if;
        if decide_discount.decision is null or decide_discount.decision not in ('grant', 'refuse') then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'decision')::text;
        end if;
        granting := decide_discount.decision = 'grant';
        if not granting and (why is null or char_length(why) > 1000) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'reason')::text;
        end if;

        select * into request from public.discount_requests r where r.id = decide_discount.request_id;
        if not found then
            raise exception 'not_found';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(request.lead_id);
        if request.kind = 'sibling' then
            perform public.decide_sibling_request(request.id, granting, why);
            return;
        end if;
        perform public.lock_lead_family(request.lead_id);
        perform 1 from public.leads l where l.id = request.lead_id for update;
        select * into request from public.discount_requests r where r.id = decide_discount.request_id for update;

        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        if request.state <> 'pending' then
            if request.decided_by = staff_id
               and ((granting and request.state = 'granted') or (not granting and request.state = 'refused' and request.refusal_reason = why)) then
                return;
            end if;
            raise exception 'not_pending';
        end if;

        if granting then
            perform public.assert_lead_open(request.lead_id);
            update public.discount_requests r
            set state = 'granted',
                decided_by = staff_id,
                decided_at = now()
            where r.id = request.id;
            perform public.recompute_lead_fee(request.lead_id, 'discount');
        else
            update public.discount_requests r
            set state = 'refused',
                decided_by = staff_id,
                decided_at = now(),
                refusal_reason = why
            where r.id = request.id;
        end if;
    end;
    $function$
;

-- public.decline_lead(lead_id uuid, reason text, explanation text)
CREATE OR REPLACE FUNCTION public.decline_lead(lead_id uuid, reason text, explanation text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        target public.leads;
        chosen public.declined_reason;
        note text := nullif(btrim(coalesce(decline_lead.explanation, '')), '');
        staff_id uuid;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.decline') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(decline_lead.lead_id);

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
    $function$
;

-- public.dismiss_sibling_fee_edit(lead_id uuid, reason text)
CREATE OR REPLACE FUNCTION public.dismiss_sibling_fee_edit(lead_id uuid, reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        why text := nullif(btrim(coalesce(dismiss_sibling_fee_edit.reason, '')), '');
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.record') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(dismiss_sibling_fee_edit.lead_id);
        if why is null or char_length(why) > 1000 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'reason')::text;
        end if;
        perform public.lock_lead_family(dismiss_sibling_fee_edit.lead_id);
        perform 1 from public.leads l where l.id = dismiss_sibling_fee_edit.lead_id for update;
        if not found then
            raise exception 'not_found';
        end if;
        if public.close_sibling_fee_edit(dismiss_sibling_fee_edit.lead_id, 'dismissed', why) = 0 then
            raise exception 'not_needed';
        end if;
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
                'changes', earlier.changes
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

        return jsonb_build_object('result', 'saved', 'edit_id', new_id) || answer;
    end;
    $function$
;

-- public.expected_interview_amount(lead_id uuid, OUT amount integer, OUT discount_applied boolean)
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

    select coalesce(max(d.amount_off), 0) into off from public.lead_code_discount(lead_code, sent, imported) d;
    discount_applied := off > 0;
    amount := public.interview_fee(false) - off;
end;
$function$
;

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
            'anchors', to_jsonb(group_anchors),
            'grants_paused', paused,
            'members', members
        );
    end;
    $function$
;

-- public.find_lead_discount_code(lead_id uuid, typed_code text)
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
    cross join lateral public.lead_code_discount(find_lead_discount_code.typed_code, l.created_at, l.import_batch_id is not null) d
    where l.id = find_lead_discount_code.lead_id
      and (public.has_permission('leads.view') or auth.role() is not distinct from 'service_role');
$function$
;

-- public.follow_up_record_staff(lead_id uuid)
CREATE OR REPLACE FUNCTION public.follow_up_record_staff(lead_id uuid)
 RETURNS TABLE(id uuid, full_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    -- School split (ADR 0011): a lead in a class the caller may not see.
    select public.require_lead_access(follow_up_record_staff.lead_id)
    where public.has_permission('leads.view')
      and exists (select 1 from public.leads l where l.id = follow_up_record_staff.lead_id);
    select distinct s.id, s.full_name
    from public.follow_up_records c
    join public.staff_members s on s.id = c.contacted_by
    where c.lead_id = follow_up_record_staff.lead_id
      and public.has_permission('leads.view');
$function$
;

-- public.interview_agreement(interview_id uuid)
CREATE OR REPLACE FUNCTION public.interview_agreement(interview_id uuid)
 RETURNS TABLE(signed_at timestamp with time zone, signed_by text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'forbidden';
    end if;

    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(i.lead) from public.interviews i where i.id = interview_agreement.interview_id;
    return query
    select i.agreement_signed_at, s.full_name
    from public.interviews i
    left join public.staff_members s on s.id = i.agreement_signed_by
    where i.id = interview_agreement.interview_id
      and i.agreement_signed_at is not null;
end;
$function$
;

-- public.interview_registration_open(lead_id uuid)
CREATE OR REPLACE FUNCTION public.interview_registration_open(lead_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(interview_registration_open.lead_id);
    if not exists (select 1 from public.leads l where l.id = interview_registration_open.lead_id) then
        raise exception 'not_found';
    end if;
    return public.interview_registration_kind(interview_registration_open.lead_id);
end;
$function$
;

-- public.latest_result_release(interview_id uuid)
CREATE OR REPLACE FUNCTION public.latest_result_release(interview_id uuid)
 RETURNS TABLE(id bigint, released_at timestamp with time zone, channel text, number_used text, result text, score numeric, template_id text, released_by text, release_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    interview_lead uuid;
begin
    if not public.has_permission('leads.view') then
        raise exception 'forbidden';
    end if;

    select i.lead into interview_lead from public.interviews i where i.id = latest_result_release.interview_id;
    if not found then
        raise exception 'not-found';
    end if;

    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(interview_lead);
    return query
    with releases as (
        select a.*
        from public.audit_log a
        where a.lead_id = interview_lead
          and a.scope = 'lead'
          and a.action = 'result_released'
          and a.new_values ->> 'interview_id' = latest_result_release.interview_id::text
    )
    select n.id, n.created_at, n.new_values ->> 'channel', n.new_values ->> 'number_used',
           n.new_values ->> 'result', (n.new_values ->> 'score')::numeric, n.new_values ->> 'template_id',
           s.full_name, (select count(*) from releases)
    from (select 1) one
    left join lateral (
        select r.* from releases r order by r.created_at desc, r.id desc limit 1
    ) n on true
    left join public.staff_members s on s.id = n.actor_staff_id;
end;
$function$
;

-- public.lead_closure(lead_id uuid)
CREATE OR REPLACE FUNCTION public.lead_closure(lead_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    target public.leads;
    decliner text;
    closer text;
    reopened jsonb;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(lead_closure.lead_id);

    select * into target from public.leads l where l.id = lead_closure.lead_id;
    if not found then
        raise exception 'not_found';
    end if;

    select s.full_name into decliner from public.staff_members s where s.id = target.declined_by;
    select s.full_name into closer from public.staff_members s where s.id = target.closed_by;

    select jsonb_build_object(
        'reopened_at', r.decided_at,
        'approved_by', s.full_name,
        'restored_status', r.restored_status,
        'enrol_without_retake', r.enrol_without_retake
    ) into reopened
    from public.reopening_requests r
    join public.staff_members s on s.id = r.decided_by
    where r.lead_id = target.id and r.state = 'approved' and r.lead_was_declined
    order by r.decided_at desc, r.id
    limit 1;

    return jsonb_build_object(
        'decline',
        case when target.declined_reason is null then null else jsonb_build_object(
            'reason', target.declined_reason,
            'explanation', target.declined_explanation,
            'declined_at', target.declined_at,
            'declined_by', decliner,
            'status_before', target.status_before_decline
        ) end,
        'closure',
        case when target.closure is null then null else jsonb_build_object(
            'mark', target.closure,
            'reason', target.closure_reason,
            'note', target.closure_note,
            'closed_at', target.closed_at,
            'closed_by', closer
        ) end,
        'initially_declined', target.initially_declined,
        'reopened_after_decline', reopened
    );
end;
$function$
;

-- public.lead_details_last_changed(lead_id uuid)
create or replace function public.lead_details_last_changed(lead_id uuid)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    created timestamptz;
    contact uuid;
    changed timestamptz;
    contact_changed timestamptz;
begin
    if not public.has_permission('leads.view') then
        raise exception 'forbidden';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(lead_details_last_changed.lead_id);

    select l.created_at, l.guardian_contact_id into created, contact
    from public.leads l
    where l.id = lead_details_last_changed.lead_id;
    if not found then
        raise exception 'not_found';
    end if;

    select max(a.created_at) into changed
    from public.audit_log a
    where a.table_name = 'leads'
      and a.row_id = lead_details_last_changed.lead_id
      and a.action in ('insert', 'update')
      and a.new_values ?| array[
          'student_name', 'father_full_name', 'class_name', 'enrollment_year',
          'day_or_boarding', 'referral_code', 'guardian_contact_id',
          'custodian_relationship', 'custodian_relationship_description'
      ];

    if contact is not null then
        select max(a.created_at) into contact_changed
        from public.audit_log a
        where a.table_name = 'guardian_contacts'
          and a.row_id = contact
          and a.action in ('insert', 'update')
          and a.new_values ?| array['full_name', 'phone', 'whatsapp'];
    end if;

    -- greatest skips a null, so either half may have no row.
    return coalesce(greatest(changed, contact_changed), created);
end;
$$;

-- public.lead_discount_requests(lead_id uuid)
CREATE OR REPLACE FUNCTION public.lead_discount_requests(lead_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(lead_discount_requests.lead_id);
        if not exists (select 1 from public.leads l where l.id = lead_discount_requests.lead_id) then
            raise exception 'not_found';
        end if;

        return coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', r.id,
                'kind', r.kind,
                'note', r.note,
                'state', r.state,
                'requested_at', r.requested_at,
                'requested_by_id', r.requested_by,
                'requested_by', requester.full_name,
                'decided_at', r.decided_at,
                'decided_by', decider.full_name,
                'refusal_reason', r.refusal_reason
            ) order by r.requested_at desc, r.id)
            from public.discount_requests r
            left join public.staff_members requester on requester.id = r.requested_by
            left join public.staff_members decider on decider.id = r.decided_by
            where r.lead_id = lead_discount_requests.lead_id and r.kind <> 'sibling'
        ), '[]'::jsonb);
    end;
    $function$
;

-- public.lead_gender_outlook(lead_id uuid, gender student_gender)
CREATE OR REPLACE FUNCTION public.lead_gender_outlook(lead_id uuid, gender student_gender)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(lead_gender_outlook.lead_id);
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
            select jsonb_object_agg(s.id::text, public.stream_capacity(s.seats) - (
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
                order by public.counts_as_current(h.lead_id) desc, coalesce(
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
    $function$
;

-- public.lead_group_invitation(lead_id uuid)
CREATE OR REPLACE FUNCTION public.lead_group_invitation(lead_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(lead_group_invitation.lead_id);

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
    $function$
;

-- public.lead_history(lead_id uuid)
CREATE OR REPLACE FUNCTION public.lead_history(lead_id uuid)
 RETURNS TABLE(id bigint, created_at timestamp with time zone, table_name text, row_id uuid, action text, old_values jsonb, new_values jsonb, actor_kind text, actor_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
    if not public.has_permission('audit.view') then
        raise exception 'forbidden';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(lead_history.lead_id);

    if not exists (select 1 from public.leads l where l.id = lead_history.lead_id) then
        raise exception 'not_found';
    end if;

    return query
    with own as (
        select a.*
        from public.audit_log a
        where a.lead_id = lead_history.lead_id
          and a.scope in ('lead', 'payment')
    ),
    contacts as (
        select (o.new_values ->> 'guardian_contact_id')::uuid as contact_id
        from own o
        where o.table_name = 'leads' and o.new_values ? 'guardian_contact_id'
        union
        select (o.old_values ->> 'guardian_contact_id')::uuid
        from own o
        where o.table_name = 'leads' and o.old_values ? 'guardian_contact_id'
    ),
    entries as (
        select * from own
        union all
        select a.*
        from public.audit_log a
        where a.table_name = 'guardian_contacts'
          and a.scope = 'lead'
          and a.row_id in (select c.contact_id from contacts c where c.contact_id is not null)
    )
    select e.id, e.created_at, e.table_name, e.row_id, e.action, e.old_values, e.new_values,
           e.actor_kind, s.full_name
    from entries e
    left join public.staff_members s on s.id = e.actor_staff_id
    order by e.created_at desc, e.id desc;
end;
$function$
;

-- public.lead_interview_discount(lead_id uuid)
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
    left join lateral public.lead_code_discount(lead_code, sent, imported) d on true;
end;
$function$
;

-- public.lead_is_closed(lead_id uuid)
CREATE OR REPLACE FUNCTION public.lead_is_closed(lead_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if auth.role() is distinct from 'service_role' and not public.has_permission('leads.view') then
        raise exception 'forbidden';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    -- A missing one is simply not closed.
    perform public.require_lead_access(l.id) from public.leads l where l.id = lead_is_closed.lead_id;

    return exists (
        select 1 from public.leads l
        where l.id = lead_is_closed.lead_id
          and (l.status = 'Declined' or l.closure is not null)
    );
end;
$function$
;

-- public.lead_next_step_inputs(lead_ids uuid[])
CREATE OR REPLACE FUNCTION public.lead_next_step_inputs(lead_ids uuid[])
 RETURNS TABLE(lead_id uuid, status lead_status, closure lead_closure, interview_fee_status interview_fee_status, interview_amount integer, interview_result interview_result, interview_agreement_signed boolean, registration text, enrol_without_retake boolean, release_blocked text, release_sent boolean, release_changed boolean, fee_readable boolean, seat_priority seat_priority, follow_up_due_on date, follow_up_needs_date boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
    sees_fee boolean := public.has_permission('payments.view');
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'forbidden';
    end if;
    if cardinality(lead_next_step_inputs.lead_ids) > 200 then
        raise exception 'too_many';
    end if;

    return query
    with needs_date as (
        select n.lead_id from public.follow_up_date_needed() n
    )
    select
        l.id,
        l.status,
        l.closure,
        cur.fee_status,
        case
            when cur.id is null then null
            when cur.locked_amount is not null then cur.locked_amount
            else (select e.amount from public.expected_interview_amount(l.id) e)
        end,
        cur.result,
        cur.agreement_signed_at is not null,
        public.interview_registration_kind(l.id),
        public.reopened_to_enrol(l.id),
        case
            when cur.id is null then 'no_interview'
            when l.status = 'Declined' or l.closure is not null then 'lead_closed'
            when cur.result is null then 'no_result'
            when cur.fee_status <> 'Paid' then 'not_paid'
        end,
        rel.last_released_at is not null,
        coalesce(rel.last_released_at is not null and rel.changed_since_sent, false),
        sees_fee and exists (select 1 from public.fee_schedules s where s.enrollment_year = l.enrollment_year),
        case when sees_fee then (select seat.priority from public.lead_seat_priority(l.id) seat) end,
        open_plan.due_on,
        exists (select 1 from needs_date n where n.lead_id = l.id)
    from public.leads l
    left join lateral (
        select i.id, i.fee_status, i.result, i.locked_amount, i.agreement_signed_at
        from public.interviews i
        where i.lead = l.id
        order by i.registered_at desc, i.serial_number desc
        limit 1
    ) cur on true
    left join lateral (
        select s.last_released_at, s.changed_since_sent
        from public.interview_release_status(array[cur.id]) s
    ) rel on true
    left join lateral (
        select f.due_on
        from public.follow_ups f
        where f.lead_id = l.id
          and not exists (select 1 from public.follow_ups r where r.replaces_id = f.id)
          and not exists (select 1 from public.follow_up_records c where c.follow_up_id = f.id)
        order by f.created_at desc, f.id desc
        limit 1
    ) open_plan on true
    where l.id = any (lead_next_step_inputs.lead_ids)
      -- School split (ADR 0011): students the caller may not see are left out.
      and l.class_name = any ((select public.staff_classes())::public.lead_class[]);
end;
$function$;

-- public.lead_reopening_requests(lead_id uuid)
CREATE OR REPLACE FUNCTION public.lead_reopening_requests(lead_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(lead_reopening_requests.lead_id);
    if not exists (select 1 from public.leads l where l.id = lead_reopening_requests.lead_id) then
        raise exception 'not_found';
    end if;

    return coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', r.id,
            'source', r.source,
            'reason', r.reason,
            'state', r.state,
            'requested_at', r.requested_at,
            'requested_by_id', r.requested_by,
            'requested_by', requester.full_name,
            'decided_at', r.decided_at,
            'decided_by', decider.full_name,
            'rejection_reason', r.rejection_reason,
            'enrol_without_retake', r.enrol_without_retake,
            'lead_was_declined', r.lead_was_declined,
            'restored_status', r.restored_status
        ) order by r.requested_at desc, r.id)
        from public.reopening_requests r
        join public.staff_members requester on requester.id = r.requested_by
        left join public.staff_members decider on decider.id = r.decided_by
        where r.lead_id = lead_reopening_requests.lead_id
    ), '[]'::jsonb);
end;
$function$
;

-- public.lead_school_fee_payments(lead_id uuid)
CREATE OR REPLACE FUNCTION public.lead_school_fee_payments(lead_id uuid)
 RETURNS TABLE(id uuid, payment_type school_fee_payment_type, amount integer, paid_on date, recorded_at timestamp with time zone, recorded_by_name text, voided boolean, effective_type school_fee_payment_type, effective_amount integer, effective_paid_on date, adjustments jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('leads.view')
       or not public.has_permission('payments.view') then
        raise exception 'forbidden';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(lead_school_fee_payments.lead_id);
    if not exists (select 1 from public.leads l where l.id = lead_school_fee_payments.lead_id) then
        raise exception 'not_found';
    end if;

    return query
    select p.id, p.payment_type, p.amount, p.paid_on, p.recorded_at, s.full_name,
           coalesce(latest.voided, false),
           case when latest.voided then null else coalesce(latest.payment_type, p.payment_type) end,
           case when latest.voided then null when latest.id is null then p.amount else latest.amount end,
           case when latest.voided then null else coalesce(latest.paid_on, p.paid_on) end,
           coalesce(made.adjustments, '[]'::jsonb)
    from public.school_fee_payments p
    left join public.staff_members s on s.id = p.recorded_by
    left join lateral (
        select x.id, x.voided, x.payment_type, x.amount, x.paid_on
        from public.payment_adjustments x
        where x.payment_id = p.id
        order by x.sequence desc
        limit 1
    ) latest on true
    left join lateral (
        select jsonb_agg(
                   jsonb_build_object(
                       'id', x.id,
                       'reason', x.reason,
                       'voided', x.voided,
                       'payment_type', x.payment_type,
                       'amount', x.amount,
                       'paid_on', x.paid_on,
                       'note', x.note,
                       'recorded_at', x.recorded_at,
                       'recorded_by_name', r.full_name
                   )
                   order by x.sequence
               ) as adjustments
        from public.payment_adjustments x
        left join public.staff_members r on r.id = x.recorded_by
        where x.payment_id = p.id
    ) made on true
    where p.lead_id = lead_school_fee_payments.lead_id
    order by case when latest.voided then p.paid_on else coalesce(latest.paid_on, p.paid_on) end desc,
             p.recorded_at desc,
             p.id desc;
end;
$function$
;

-- public.lead_school_fee_refunds(lead_id uuid)
CREATE OR REPLACE FUNCTION public.lead_school_fee_refunds(lead_id uuid)
 RETURNS TABLE(id uuid, amount integer, refunded_on date, note text, lost_seat_id uuid, recorded_at timestamp with time zone, recorded_by_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
        raise exception 'forbidden';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(lead_school_fee_refunds.lead_id);
    if not exists (select 1 from public.leads l where l.id = lead_school_fee_refunds.lead_id) then
        raise exception 'not_found';
    end if;

    return query
    select r.id, r.amount, r.refunded_on, r.note, r.lost_seat_id, r.recorded_at, s.full_name
    from public.school_fee_refunds r
    left join public.staff_members s on s.id = r.recorded_by
    where r.lead_id = lead_school_fee_refunds.lead_id
    order by r.refunded_on desc, r.recorded_at desc, r.id desc;
end;
$function$
;

-- public.lead_school_fee(lead_id uuid, OUT enrollment_year integer, OUT band fee_band, OUT day_or_boarding day_or_boarding, OUT has_schedule boolean, OUT school_fee integer, OUT total_paid bigint, OUT balance bigint, OUT first_amount integer, OUT first_due date, OUT second_amount integer, OUT second_due date, OUT third_amount integer, OUT third_due date, OUT priority seat_priority, OUT priority_reached_on date, OUT enrolled_trigger text, OUT enrolled_on date, OUT enrolled_payment_type school_fee_payment_type, OUT enrolled_payment_amount integer, OUT band_fee integer, OUT discount text, OUT discount_percent integer, OUT pre_form_one boolean, OUT pre_form_one_offered boolean, OUT pre_form_one_applies boolean, OUT pre_form_one_fee integer, OUT pre_form_one_paid bigint, OUT pre_form_one_balance bigint)
CREATE OR REPLACE FUNCTION public.lead_school_fee(lead_id uuid, OUT enrollment_year integer, OUT band fee_band, OUT day_or_boarding day_or_boarding, OUT has_schedule boolean, OUT school_fee integer, OUT total_paid bigint, OUT balance bigint, OUT first_amount integer, OUT first_due date, OUT second_amount integer, OUT second_due date, OUT third_amount integer, OUT third_due date, OUT priority seat_priority, OUT priority_reached_on date, OUT enrolled_trigger text, OUT enrolled_on date, OUT enrolled_payment_type school_fee_payment_type, OUT enrolled_payment_amount integer, OUT band_fee integer, OUT discount text, OUT discount_percent integer, OUT pre_form_one boolean, OUT pre_form_one_offered boolean, OUT pre_form_one_applies boolean, OUT pre_form_one_fee integer, OUT pre_form_one_paid bigint, OUT pre_form_one_balance bigint)
 RETURNS record
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    fee record;
    seat record;
    programme record;
    profile public.lead_fee_profiles;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('leads.view')
       or not public.has_permission('payments.view') then
        raise exception 'forbidden';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(lead_school_fee.lead_id);

    select * into fee from public.lead_fee_amounts(lead_school_fee.lead_id);

    enrollment_year := fee.enrollment_year;
    band := fee.band;
    day_or_boarding := fee.day_or_boarding;
    has_schedule := fee.has_schedule;
    discount := fee.discount;
    discount_percent := fee.discount_percent;

    select * into programme from public.lead_pre_form_one(lead_school_fee.lead_id);
    pre_form_one := programme.ticked;
    pre_form_one_offered := programme.offered;
    pre_form_one_applies := programme.applies;
    pre_form_one_fee := programme.fee;
    pre_form_one_paid := programme.paid;
    pre_form_one_balance := programme.fee - programme.paid;

    if not has_schedule then
        return;
    end if;

    select * into seat from public.lead_seat_priority(lead_school_fee.lead_id);

    band_fee := fee.band_fee;
    school_fee := fee.school_fee;
    total_paid := seat.total_paid;
    balance := school_fee - total_paid;
    first_amount := fee.first_amount;
    first_due := fee.first_due;
    second_amount := fee.second_amount;
    second_due := fee.second_due;
    third_amount := fee.third_amount;
    third_due := fee.third_due;
    priority := seat.priority;
    priority_reached_on := seat.reached_on;

    -- The trigger is set while recompute_lead_fee has the lead Enrolled. A
    -- lead declined while Enrolled keeps its profile, since nothing changes a
    -- Declined lead, but it is no longer Enrolled, so it says nothing.
    if not exists (
        select 1 from public.leads l where l.id = lead_school_fee.lead_id and l.status = 'Enrolled'
    ) then
        return;
    end if;
    select * into profile from public.lead_fee_profiles p where p.lead_id = lead_school_fee.lead_id;
    enrolled_trigger := profile.enrolled_trigger;
    enrolled_on := profile.enrolled_on;
    if profile.enrolled_trigger_payment_id is not null then
        select e.payment_type, e.amount into enrolled_payment_type, enrolled_payment_amount
        from public.effective_school_fee_payments(lead_school_fee.lead_id) e
        where e.payment_id = profile.enrolled_trigger_payment_id;
    end if;
end;
$function$
;

-- public.lead_seat_outlook(lead_id uuid)
CREATE OR REPLACE FUNCTION public.lead_seat_outlook(lead_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        holds boolean;
        waiting boolean;
        refused boolean := false;
        whole_fee_only boolean := false;
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('leads.view')
           or not public.has_permission('payments.view') then
            raise exception 'forbidden';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(lead_seat_outlook.lead_id);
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
        holds := seat.priority is not null or public.counts_as_current(child.id);
        waiting := has_streams and placed.id is null and holds and child.status <> 'Declined';
        if has_streams and placed.id is null then
            select s.* into fit from public.streams s
            where s.id = public.stream_fit(child.enrollment_year, child.class_name, child.gender, false, child.id);
            -- Not even the whole fee can seat the child (step 5).
            if public.seat_mode() = 'named' and not holds and child.status <> 'Declined' then
                refused := public.seat_claim_plan(child.id, 'Full', public.tanzania_today(), false, false) ->> 'case' = 'refused';
                -- The whole fee can seat the child, the deposit can't: no
                -- empty seat, no orange seat that can go, no place below 50.
                whole_fee_only := not refused
                    and public.seat_claim_plan(child.id, 'Deposit', public.tanzania_today(), false, false) ->> 'case' = 'refused';
            end if;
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
            'waiting', waiting,
            'current_student', child.current_student,
            'would_take', case when fit.id is null then null else jsonb_build_object(
                'id', fit.id, 'class_name', fit.class_name, 'label', fit.label, 'takes', fit.takes
            ) end,
            'blocked', refused,
            'whole_fee_only', whole_fee_only,
            'no_empty_seat', public.seat_mode() = 'named' and has_streams and placed.id is null and not holds
                             and fit.id is null,
            'books_at', books,
            'books_kind', books_kind,
            'request', request
        );
    end;
    $function$
;

-- public.lead_sibling_requests(lead_id uuid)
CREATE OR REPLACE FUNCTION public.lead_sibling_requests(lead_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(lead_sibling_requests.lead_id);
        if not exists (select 1 from public.leads l where l.id = lead_sibling_requests.lead_id) then
            raise exception 'not_found';
        end if;
        return coalesce((
            select jsonb_agg(public.sibling_request_json(r) order by r.requested_at desc, r.id)
            from public.discount_requests r
            where r.lead_id = lead_sibling_requests.lead_id and r.kind = 'sibling'
        ), '[]'::jsonb);
    end;
    $function$
;

-- public.lead_status_since(lead_id uuid)
CREATE OR REPLACE FUNCTION public.lead_status_since(lead_id uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    created timestamptz;
    changed timestamptz;
begin
    if not public.has_permission('leads.view') then
        raise exception 'forbidden';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(lead_status_since.lead_id);

    select l.created_at into created from public.leads l where l.id = lead_status_since.lead_id;
    if not found then
        raise exception 'not_found';
    end if;

    select max(a.created_at) into changed
    from public.audit_log a
    where a.table_name = 'leads'
      and a.row_id = lead_status_since.lead_id
      and a.action = 'update'
      and a.new_values ? 'status';
    return coalesce(changed, created);
end;
$function$
;

-- public.link_sibling(lead_id uuid, sibling_of_lead_id uuid, father_full_name text, sibling_father_full_name text, answer text, spelling text)
CREATE OR REPLACE FUNCTION public.link_sibling(lead_id uuid, sibling_of_lead_id uuid, father_full_name text DEFAULT NULL::text, sibling_father_full_name text DEFAULT NULL::text, answer text DEFAULT NULL::text, spelling text DEFAULT NULL::text)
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
        -- The sibling too: a link writes to both.
        perform public.require_lead_access(l.id) from public.leads l where l.id = link_sibling.sibling_of_lead_id;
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

-- public.lock_lead_contact(lead_id uuid)
CREATE OR REPLACE FUNCTION public.lock_lead_contact(lead_id uuid, OUT lead leads, OUT contact guardian_contacts)
 RETURNS record
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
        raise exception 'not_permitted';
    end if;

    select * into lead from public.leads l where l.id = lock_lead_contact.lead_id;
    if not found then
        raise exception 'not_found';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(lock_lead_contact.lead_id);
    perform public.lock_families(array[
        lead.guardian_contact_id,
        (select g.pending_family_match_id from public.guardian_contacts g where g.id = lead.guardian_contact_id)
    ]);
    perform 1 from public.leads l where l.guardian_contact_id = lead.guardian_contact_id order by l.id for update;
    select * into contact from public.guardian_contacts g where g.id = lead.guardian_contact_id for update;
    select * into lead from public.leads l where l.id = lock_lead_contact.lead_id;
    if lead.guardian_contact_id is distinct from contact.id then
        raise exception 'children_changed';
    end if;
end;
$function$;

-- public.mark_agreement_signed(interview_id uuid)
CREATE OR REPLACE FUNCTION public.mark_agreement_signed(interview_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    target public.interviews;
    current_id uuid;
    marker uuid := public.current_staff_id();
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('agreements.mark') or marker is null then
        raise exception 'not_permitted';
    end if;

    select * into target from public.interviews i where i.id = mark_agreement_signed.interview_id;
    if not found then
        raise exception 'not_found';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(target.lead);
    -- The lead, then the interview, in the order record_interview_result
    -- takes them, so a correction and the mark never pass each other.
    perform 1 from public.leads l where l.id = target.lead for update;
    perform public.assert_lead_open(target.lead);

    select i.id into current_id
    from public.interviews i
    where i.lead = target.lead
    order by i.registered_at desc, i.serial_number desc
    limit 1;
    if current_id is distinct from target.id then
        raise exception 'not_current';
    end if;

    select * into target from public.interviews i where i.id = target.id for update;
    if target.result is distinct from 'Conditional' then
        raise exception 'not_conditional';
    end if;

    if target.agreement_signed_at is not null then
        return jsonb_build_object('interview_id', target.id, 'signed_at', target.agreement_signed_at, 'already_signed', true);
    end if;

    update public.interviews i
    set agreement_signed_at = now(),
        agreement_signed_by = marker
    where i.id = target.id
    returning * into target;

    return jsonb_build_object('interview_id', target.id, 'signed_at', target.agreement_signed_at, 'already_signed', false);
end;
$function$
;

-- public.mark_lead(lead_id uuid, mark text, reason text, note text)
CREATE OR REPLACE FUNCTION public.mark_lead(lead_id uuid, mark text, reason text, note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(mark_lead.lead_id);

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
    $function$
;

-- public.mark_re_application_reviewed(re_application_id uuid)
CREATE OR REPLACE FUNCTION public.mark_re_application_reviewed(re_application_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    re_application public.re_applications;
    reviewer uuid;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
        raise exception 'not_permitted';
    end if;

    select s.id into reviewer from public.staff_members s where s.user_id = auth.uid();
    if reviewer is null then
        raise exception 'not_permitted';
    end if;

    -- Held, so a second review running alongside waits and then finds it
    -- reviewed.
    select * into re_application
    from public.re_applications r
    where r.id = mark_re_application_reviewed.re_application_id
    for update;
    if not found then
        raise exception 'not_found';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(re_application.lead_id);
    if re_application.reviewed_at is not null then
        raise exception 'no_change';
    end if;

    update public.re_applications r
    set reviewed_at = now(), reviewed_by = reviewer
    where r.id = re_application.id;
end;
$function$
;

-- public.move_current_student(lead_id uuid, class_name text)
CREATE OR REPLACE FUNCTION public.move_current_student(lead_id uuid, class_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        target public.leads;
        new_class public.lead_class;
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('current_students.manage')
           or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(move_current_student.lead_id);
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
    $function$
;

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
    $function$
;

-- public.preview_school_fee_payment(lead_id uuid, payment_type text, amount numeric, paid_on date)
CREATE OR REPLACE FUNCTION public.preview_school_fee_payment(lead_id uuid, payment_type text, amount numeric, paid_on date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        now_seat record;
        after_seat record;
        programme record;
        for_programme boolean := preview_school_fee_payment.payment_type = 'pre_form_one_fee';
        programme_paid_after bigint;
    begin
        -- School split (ADR 0011): checked first in check_school_fee_payment.
        perform public.check_school_fee_payment(lead_id, payment_type, amount, paid_on);

        select * into now_seat from public.lead_seat_priority(preview_school_fee_payment.lead_id);
        if for_programme then
            after_seat := now_seat;
        else
            select * into after_seat
            from public.lead_seat_priority(preview_school_fee_payment.lead_id, amount::integer, paid_on);
        end if;
        select * into programme from public.lead_pre_form_one(preview_school_fee_payment.lead_id);
        programme_paid_after := programme.paid + case when for_programme then amount::bigint else 0 end;

        return jsonb_build_object(
            'school_fee', after_seat.school_fee,
            'total_paid', now_seat.total_paid,
            'total_paid_after', after_seat.total_paid,
            'balance_after', after_seat.school_fee - after_seat.total_paid,
            'priority', now_seat.priority,
            'priority_after', after_seat.priority,
            'priority_reached_on_after', after_seat.reached_on,
            'pre_form_one_fee', programme.fee,
            'pre_form_one_paid', programme.paid,
            'pre_form_one_paid_after', programme_paid_after,
            'pre_form_one_balance_after', programme.fee - programme_paid_after,
            'seat', public.seat_claim_json(public.seat_claim_outlook(
                preview_school_fee_payment.lead_id, payment_type, amount, paid_on
            ))
        );
    end;
    $function$
;

-- public.preview_school_fee_refund(lead_id uuid, amount numeric, refunded_on date)
CREATE OR REPLACE FUNCTION public.preview_school_fee_refund(lead_id uuid, amount numeric, refunded_on date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    lost public.lost_seats;
    now_seat record;
    after_seat record;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.record') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(preview_school_fee_refund.lead_id);

    lost := public.check_school_fee_refund(preview_school_fee_refund.lead_id, preview_school_fee_refund.amount,
                                           preview_school_fee_refund.refunded_on, null);

    select * into now_seat from public.lead_seat_priority(preview_school_fee_refund.lead_id);
    select * into after_seat from public.lead_seat_priority(
        preview_school_fee_refund.lead_id, -(preview_school_fee_refund.amount::integer), preview_school_fee_refund.refunded_on
    );

    return jsonb_build_object(
        'amount', preview_school_fee_refund.amount::integer,
        'refunded_on', preview_school_fee_refund.refunded_on,
        'total_paid', now_seat.total_paid,
        'total_paid_after', after_seat.total_paid,
        'priority', now_seat.priority,
        'priority_after', after_seat.priority,
        'lost_seat', jsonb_build_object(
            'id', lost.id, 'enrollment_year', lost.enrollment_year, 'class_name', lost.class_name,
            'stream_label', lost.stream_label, 'stream_takes', lost.stream_takes, 'lost_at', lost.lost_at, 'rule', lost.rule
        ),
        'status_after', 'Declined',
        'declined_reason_after', 'No seat available'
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

        return jsonb_build_object('result', 'preview') || answer;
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
            where (fees_before -> x::text ->> 'school_fee') is distinct from (fees_after -> x::text ->> 'school_fee');
        end if;

        raise exception using errcode = 'P0116', message = 'sibling_grant_preview';
    exception when sqlstate 'P0116' then
        null;
    end;

    return jsonb_build_object('explanation', explanation, 'changes', changes);
end;
$function$;

-- public.raise_reopening_request(lead_id uuid, reason text, source text)
CREATE OR REPLACE FUNCTION public.raise_reopening_request(lead_id uuid, reason text, source text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        target public.leads;
        chosen public.reopening_source;
        why text := btrim(coalesce(raise_reopening_request.reason, ''));
        staff_id uuid;
        new_id uuid;
        pending public.reopening_requests;
    begin
        if auth.role() is distinct from 'authenticated'
           or not (public.has_permission('leads.create') or public.has_permission('leads.edit')) then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(raise_reopening_request.lead_id);

        begin
            chosen := raise_reopening_request.source::public.reopening_source;
        exception when invalid_text_representation then
            chosen := null;
        end;
        if chosen is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'source')::text;
        end if;
        if why = '' or char_length(why) > 1000 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'reason')::text;
        end if;

        -- Held shared, so an approval or a closure running alongside finishes
        -- first and is seen.
        select * into target from public.leads l where l.id = raise_reopening_request.lead_id for share;
        if not found then
            raise exception 'not_found';
        end if;
        if target.status <> 'Declined' and target.closure is null then
            raise exception 'lead_open';
        end if;
        if target.current_student_withdrawn then
            raise exception 'not_permitted';
        end if;

        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        -- Two staff raising at once both pass a check made here, so the unique
        -- index decides: whoever inserts second waits for the first to commit and
        -- is then refused, naming the request that won. If that request was
        -- withdrawn or decided before it could be read, there is no winner to
        -- name and a new request is allowed again, so the insert is tried again.
        for attempt in 1..3 loop
            begin
                insert into public.reopening_requests (lead_id, source, reason, requested_by)
                values (target.id, chosen, why, staff_id)
                returning id into new_id;
                return new_id;
            exception when unique_violation then
                select * into pending from public.reopening_requests r where r.lead_id = target.id and r.state = 'pending';
                if found then
                    raise exception 'already_pending' using detail = jsonb_build_object(
                        'requested_by', (select s.full_name from public.staff_members s where s.id = pending.requested_by),
                        'requested_at', pending.requested_at
                    )::text;
                end if;
            end;
        end loop;

        -- Requests kept coming and going faster than this could insert; the
        -- caller is told to try again.
        raise exception 'busy';
    end;
    $function$
;

-- public.re_application_not_this_child(re_application_id uuid)
CREATE OR REPLACE FUNCTION public.re_application_not_this_child(re_application_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(entry.lead_id);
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
    $function$
;

-- public.record_action(kind text, lead_id uuid, details jsonb)
CREATE OR REPLACE FUNCTION public.record_action(kind text, lead_id uuid DEFAULT NULL::uuid, details jsonb DEFAULT '{}'::jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    action_kind public.audit_action_kinds;
    actor record;
    logged_id bigint;
begin
    select * into action_kind from public.audit_action_kinds k where k.kind = record_action.kind;
    if not found then
        raise exception 'unknown_action_kind' using detail = record_action.kind;
    end if;

    if action_kind.permission is null then
        if not public.manages_any_staff() then
            raise exception 'not_permitted' using detail = record_action.kind;
        end if;
    elsif not public.has_permission(action_kind.permission) then
        raise exception 'not_permitted' using detail = action_kind.permission;
    end if;

    if action_kind.scope = 'lead' and record_action.lead_id is null then
        raise exception 'lead_required' using detail = record_action.kind;
    end if;

    -- School split (ADR 0011): a lead in a class the caller may not see.
    if record_action.lead_id is not null then
        perform public.require_lead_access(record_action.lead_id);
    end if;
    select * into actor from public.audit_actor();
    if actor.kind is null then
        raise exception 'no_audit_actor' using detail = record_action.kind;
    end if;

    insert into public.audit_log (lead_id, action, new_values, scope, actor_kind, actor_staff_id)
    values (
        record_action.lead_id, action_kind.kind, coalesce(details, '{}'),
        action_kind.scope, actor.kind, actor.staff_id
    )
    returning id into logged_id;
    return logged_id;
end;
$function$
;

-- public.record_fee_announcement(payment_id uuid, channel text, template_id text)
CREATE OR REPLACE FUNCTION public.record_fee_announcement(payment_id uuid, channel text, template_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    payment public.school_fee_payments;
    staff uuid;
    saved public.fee_announcements;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('leads.view')
       or not public.has_permission('leads.edit')
       or not public.has_permission('payments.view') then
        raise exception 'forbidden';
    end if;
    staff := public.current_staff_id();
    if staff is null then
        raise exception 'forbidden';
    end if;
    if record_fee_announcement.channel is null or record_fee_announcement.channel not in ('whatsapp', 'copy') then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'channel')::text;
    end if;
    if record_fee_announcement.template_id is distinct from 'fee_announcement_v1' then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'template_id')::text;
    end if;

    select * into payment from public.school_fee_payments p where p.id = record_fee_announcement.payment_id;
    if not found then
        raise exception 'not_found';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(payment.lead_id);
    -- The lead's row is locked here, so two announcements of one child, or
    -- an announcement beside an adjustment of its payments, take turns.
    perform 1 from public.leads l where l.id = payment.lead_id for key share;
    perform public.assert_lead_open(payment.lead_id);
    if payment.recorded_at < (select s.since from public.fee_announcements_start s) then
        raise exception 'before_announcing';
    end if;
    if exists (select 1 from public.leads l where l.id = payment.lead_id and l.current_student) then
        raise exception 'current_student';
    end if;
    if public.first_school_fee_payment(payment.lead_id) is distinct from payment.id then
        raise exception 'not_first';
    end if;

    insert into public.fee_announcements (lead_id, payment_id, channel, template_id, announced_by)
    values (payment.lead_id, payment.id, record_fee_announcement.channel, record_fee_announcement.template_id, staff)
    on conflict (lead_id) do nothing
    returning * into saved;
    if saved.id is null then
        raise exception 'already_announced';
    end if;

    return jsonb_build_object(
        'announced_at', saved.announced_at,
        'announced_by', (select s.full_name from public.staff_members s where s.id = staff)
    );
end;
$function$;

-- public.record_follow_up(lead_id uuid, follow_up_id uuid, comment text, method text, contacted_by uuid, contacted_at timestamp with time zone, outcome text, next_due_on date, next_note text, decline_reason text, decline_note text)
CREATE OR REPLACE FUNCTION public.record_follow_up(lead_id uuid, follow_up_id uuid, comment text, method text, contacted_by uuid, contacted_at timestamp with time zone, outcome text, next_due_on date DEFAULT NULL::date, next_note text DEFAULT NULL::text, decline_reason text DEFAULT NULL::text, decline_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(record_follow_up.lead_id);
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
    $function$
;

-- public.record_interview_result(interview_id uuid, interviewed_on date, outcome text, score numeric)
CREATE OR REPLACE FUNCTION public.record_interview_result(interview_id uuid, interviewed_on date, outcome text, score numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    target public.interviews;
    the_lead public.leads;
    current_id uuid;
    first_recording boolean;
    changed boolean;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('interviews.record') then
        raise exception 'not_permitted';
    end if;

    select * into target from public.interviews i where i.id = record_interview_result.interview_id;
    if not found then
        raise exception 'not_found';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(target.lead);
    -- The lead is locked before the interview, in the order registration
    -- takes them, so two staff recording the same first result at once move
    -- the lead once.
    select * into the_lead from public.leads l where l.id = target.lead for update;
    perform public.assert_lead_open(the_lead.id);
    select * into target from public.interviews i where i.id = target.id for update;

    if interviewed_on is null or score is null or outcome is null or outcome not in ('Passed', 'Conditional', 'Failed') then
        raise exception 'incomplete';
    end if;
    if score < 0 or score > 100 then
        raise exception 'score_out_of_range';
    end if;
    if score <> round(score, 1) then
        raise exception 'score_too_precise';
    end if;
    if interviewed_on > public.tanzania_today() then
        raise exception 'date_in_future';
    end if;
    if interviewed_on < (target.registered_at at time zone 'Africa/Dar_es_Salaam')::date then
        raise exception 'date_before_registration';
    end if;

    first_recording := target.result is null;
    changed := first_recording
        or target.interview_date is distinct from interviewed_on
        or target.result::text is distinct from outcome
        or target.score is distinct from score;

    -- The lead's current interview is its newest registration.
    select i.id into current_id
    from public.interviews i
    where i.lead = the_lead.id
    order by i.registered_at desc, i.serial_number desc
    limit 1;

    if first_recording and current_id = target.id and the_lead.status in ('Applied', 'Visited') then
        if the_lead.status = 'Applied' then
            -- Checks visits.record itself, refusing with not_permitted.
            perform public.record_visit(the_lead.id, interviewed_on);
        end if;
        update public.leads l set status = 'Interviewed' where l.id = the_lead.id;
    end if;

    -- An unchanged correction writes nothing, so the history holds only real
    -- changes.
    if changed then
        update public.interviews i
        set interview_date = interviewed_on,
            result = outcome::public.interview_result,
            score = record_interview_result.score
        where i.id = target.id;
    end if;

    return jsonb_build_object(
        'interview_id', target.id,
        'first_recording', first_recording,
        'changed', changed
    );
end;
$function$
;

-- public.record_school_fee_payment(lead_id uuid, payment_type text, amount numeric, paid_on date, request_id uuid, expected_case text, expected_loser_lead_id uuid)
CREATE OR REPLACE FUNCTION public.record_school_fee_payment(lead_id uuid, payment_type text, amount numeric, paid_on date, request_id uuid, expected_case text DEFAULT NULL::text, expected_loser_lead_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        staff_id uuid;
        new_id uuid;
        seat record;
        earlier public.school_fee_payments;
        had_priority boolean;
        placed_before boolean;
        holder_before boolean;
        plan jsonb;
        seat_json jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.record') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(record_school_fee_payment.lead_id);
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
        -- The child's seat before the payment. Their row is held, so no seat
        -- write can change these until the commit.
        had_priority := (select s.priority from public.lead_seat_priority(record_school_fee_payment.lead_id) s) is not null;
        placed_before := exists (
            select 1 from public.seat_placements p where p.lead_id = record_school_fee_payment.lead_id and p.stream_id is not null
        );
        holder_before := not placed_before and (had_priority or public.counts_as_current(record_school_fee_payment.lead_id));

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

        -- Who keeps a seat (#590): after the sync, under the seat lock, so two
        -- payments never take the same place or seat. Lock order: Family,
        -- the child's row, the flush, the staff member, the seat lock.
        if record_school_fee_payment.payment_type <> 'pre_form_one_fee' and public.seat_mode() = 'named' then
            perform public.flush_seat_queue();
            perform 1 from public.staff_members s where s.id = staff_id for key share;
            perform public.seat_lock();

            select * into seat from public.lead_seat_priority(record_school_fee_payment.lead_id);
            plan := public.seat_claim_plan(
                record_school_fee_payment.lead_id, seat.priority, seat.reached_on, holder_before, placed_before
            );
            if plan ->> 'case' = 'refused' then
                raise exception 'needs_new_stream';
            end if;
            if record_school_fee_payment.expected_case is not null then
                if plan ->> 'case' is distinct from record_school_fee_payment.expected_case
                   or (plan ->> 'loser_lead_id')::uuid is distinct from record_school_fee_payment.expected_loser_lead_id then
                    raise exception 'seat_outcome_changed';
                end if;
            elsif plan ->> 'case' in ('orange', 'over', 'whole_fee') then
                -- No case sent means the review showed no seat move: a child
                -- who held a seat goes on waiting, as before Build 2; any
                -- other is refused.
                if not holder_before then
                    raise exception 'seat_outcome_changed';
                end if;
                plan := jsonb_build_object('case', 'waits');
            end if;
            plan := plan || jsonb_build_object('held_seat', holder_before);
            perform public.claim_seat(record_school_fee_payment.lead_id, new_id, plan);
            seat_json := public.seat_claim_json(plan);
        end if;

        select * into seat from public.lead_seat_priority(record_school_fee_payment.lead_id);

        return jsonb_build_object(
            'payment_id', new_id,
            'total_paid', seat.total_paid,
            'priority', seat.priority,
            'seat', seat_json
        );
    end;
    $function$
;

-- public.record_school_fee_refund(lead_id uuid, amount numeric, refunded_on date, note text, request_id uuid)
CREATE OR REPLACE FUNCTION public.record_school_fee_refund(lead_id uuid, amount numeric, refunded_on date, note text, request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    staff uuid := public.current_staff_id();
    clean_note text := nullif(btrim(record_school_fee_refund.note), '');
    child public.leads;
    earlier public.school_fee_refunds;
    lost public.lost_seats;
    made public.school_fee_refunds;
    before_seat record;
    after_seat record;
    actor record;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.record') or staff is null then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(record_school_fee_refund.lead_id);
    if record_school_fee_refund.request_id is null then
        raise exception 'request_missing';
    end if;
    if record_school_fee_refund.lead_id is null then
        raise exception 'not_found';
    end if;

    -- The Family lock, then the child's row, as a payment takes them: a
    -- refund, a payment and an adjustment on one child take turns.
    perform public.lock_lead_family(record_school_fee_refund.lead_id);
    select * into child from public.leads l where l.id = record_school_fee_refund.lead_id for update;
    if not found then
        raise exception 'not_found';
    end if;

    select * into earlier from public.school_fee_refunds r where r.request_id = record_school_fee_refund.request_id;
    if found then
        if earlier.lead_id <> record_school_fee_refund.lead_id
           or earlier.amount is distinct from record_school_fee_refund.amount
           or earlier.refunded_on is distinct from record_school_fee_refund.refunded_on
           or earlier.note is distinct from clean_note then
            raise exception 'request_reused';
        end if;
        select * into after_seat from public.lead_seat_priority(child.id);
        return jsonb_build_object(
            'refund_id', earlier.id,
            'total_paid', after_seat.total_paid,
            'priority', after_seat.priority,
            'status', child.status
        );
    end if;

    lost := public.check_school_fee_refund(child.id, record_school_fee_refund.amount,
                                           record_school_fee_refund.refunded_on, clean_note);

    select * into before_seat from public.lead_seat_priority(child.id);

    insert into public.school_fee_refunds (lead_id, lost_seat_id, amount, refunded_on, note, recorded_by, request_id)
    values (
        child.id, lost.id, record_school_fee_refund.amount::integer, record_school_fee_refund.refunded_on,
        clean_note, staff, record_school_fee_refund.request_id
    )
    returning * into made;

    -- Seat priority and Enrolled follow the net Total paid, while the
    -- application is still open.
    perform public.recompute_lead_fee(child.id, 'refund');

    -- The Seat priority is derived when read; this entry records its change
    -- in the lead history beside the refund, as an adjustment's does.
    select * into after_seat from public.lead_seat_priority(child.id);
    if after_seat.priority is distinct from before_seat.priority then
        select * into actor from public.audit_actor();
        insert into public.audit_log (row_id, lead_id, action, old_values, new_values, scope, actor_kind, actor_staff_id)
        values (
            made.id,
            child.id,
            'seat_priority_changed',
            jsonb_build_object('priority', before_seat.priority),
            jsonb_build_object('priority', after_seat.priority, 'cause', 'refund'),
            'payment',
            actor.kind,
            actor.staff_id
        );
    end if;

    -- Off Lost seats as refunded, before the decline would clear it as
    -- declined.
    perform public.clear_lost_seat(child.id, 'refunded');

    -- The application closes: Declined, No seat available, the system's rule.
    select * into child from public.leads l where l.id = child.id;
    perform set_config('app.current_student_path', 'refund', true);
    update public.leads l
    set status = 'Declined',
        declined_reason = 'No seat available',
        declined_explanation = null,
        declined_at = now(),
        declined_by = staff,
        status_before_decline = child.status
    where l.id = child.id;
    perform set_config('app.current_student_path', '', true);

    return jsonb_build_object(
        'refund_id', made.id,
        'total_paid', after_seat.total_paid,
        'priority', after_seat.priority,
        'status', 'Declined'
    );
end;
$function$
;

-- public.record_seat_call(lead_id uuid, kind text, outcome text, promised_on date, note text, request_id uuid)
CREATE OR REPLACE FUNCTION public.record_seat_call(lead_id uuid, kind text, outcome text, promised_on date, note text, request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        staff uuid := public.current_staff_id();
        clean_note text := nullif(btrim(record_seat_call.note), '');
        child public.leads;
        lost public.lost_seats;
        made public.seat_calls;
        dated boolean := record_seat_call.outcome in ('pays_by_date', 'whole_fee_by_date');
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('follow_ups.record') or staff is null then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(record_seat_call.lead_id);
        if record_seat_call.lead_id is null or record_seat_call.request_id is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'call')::text;
        end if;
        if record_seat_call.kind is null or record_seat_call.kind not in ('orange', 'lost') then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'kind')::text;
        end if;
        if record_seat_call.outcome is null
           or (record_seat_call.kind = 'orange' and record_seat_call.outcome not in ('pays_by_date', 'no_date'))
           or (record_seat_call.kind = 'lost'
               and record_seat_call.outcome not in ('whole_fee_by_date', 'pays_by_date', 'refund', 'leaves')) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'outcome')::text;
        end if;
        -- Whether the day is still to come is checked after a retry is
        -- answered: a retried save hands back its call even once its day has
        -- passed.
        if (dated and record_seat_call.promised_on is null)
           or (not dated and record_seat_call.promised_on is not null) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'promised_on')::text;
        end if;
        if char_length(clean_note) > 500 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'note')::text;
        end if;

        -- Rows a key check touches come before the seat lock, as
        -- request_stream: the child's (its year read from the locked row) and
        -- the staff member's.
        select * into child from public.leads l where l.id = record_seat_call.lead_id for key share;
        if not found then
            raise exception 'not_found';
        end if;
        perform 1 from public.staff_members s where s.id = staff for key share;

        -- A claim on the same seat and this call take turns.
        perform public.seat_lock();

        select * into made from public.seat_calls c where c.request_id = record_seat_call.request_id;
        if found then
            -- The same request with anything else in it is another call.
            if made.lead_id <> record_seat_call.lead_id
               or made.kind <> record_seat_call.kind
               or made.outcome <> record_seat_call.outcome
               or made.promised_on is distinct from record_seat_call.promised_on
               or made.note is distinct from clean_note then
                raise exception 'conflict';
            end if;
            return to_jsonb(made);
        end if;

        if dated and (record_seat_call.promised_on < public.tanzania_today()
                      or record_seat_call.promised_on > public.tanzania_today() + 365) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'promised_on')::text;
        end if;

        -- Read again after the wait.
        select * into child from public.leads l where l.id = record_seat_call.lead_id;
        perform public.assert_lead_open(child.id);

        if record_seat_call.kind = 'orange' then
            if not exists (select 1 from public.orange_seats(child.enrollment_year, child.id)) then
                raise exception 'seat_gone';
            end if;
        else
            select * into lost from public.lost_seats s where s.lead_id = child.id and s.cleared_at is null;
            if not found then
                raise exception 'seat_gone';
            end if;
            if record_seat_call.outcome = 'leaves' and not child.current_student then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'outcome')::text;
            end if;
        end if;

        insert into public.seat_calls (
            lead_id, enrollment_year, kind, outcome, promised_on, note, lost_seat_id, called_by, recorded_at, request_id
        ) values (
            child.id, child.enrollment_year, record_seat_call.kind, record_seat_call.outcome,
            record_seat_call.promised_on, clean_note, lost.id, staff, clock_timestamp(), record_seat_call.request_id
        )
        returning * into made;
        return to_jsonb(made);
    end;
    $function$
;

-- public.record_sibling_proof_ask(request_id uuid, channel text, template_id text)
CREATE OR REPLACE FUNCTION public.record_sibling_proof_ask(request_id uuid, channel text, template_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    request public.discount_requests;
    staff uuid;
    saved public.sibling_proof_asks;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('leads.view')
       or not (public.has_permission('leads.edit') or public.has_permission('discounts.approve')) then
        raise exception 'forbidden';
    end if;
    staff := public.current_staff_id();
    if staff is null then
        raise exception 'forbidden';
    end if;
    if record_sibling_proof_ask.channel is null or record_sibling_proof_ask.channel not in ('whatsapp', 'sms') then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'channel')::text;
    end if;
    if record_sibling_proof_ask.template_id is distinct from record_sibling_proof_ask.channel || '_sibling_proof_v1' then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'template_id')::text;
    end if;

    select * into request from public.discount_requests r where r.id = record_sibling_proof_ask.request_id for key share;
    if not found then
        raise exception 'not_found';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(request.lead_id);
    if request.state <> 'pending' then
        raise exception 'decided';
    end if;
    if request.kind <> 'sibling' then
        raise exception 'wrong_kind';
    end if;

    insert into public.sibling_proof_asks (request_id, channel, template_id, asked_by)
    values (request.id, record_sibling_proof_ask.channel, record_sibling_proof_ask.template_id, staff)
    returning * into saved;

    return jsonb_build_object(
        'asked_at', saved.asked_at,
        'asked_by', (select s.full_name from public.staff_members s where s.id = staff)
    );
end;
$function$;

-- public.record_visit(lead_id uuid, visited_on date)
CREATE OR REPLACE FUNCTION public.record_visit(lead_id uuid, visited_on date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    lead public.leads;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('visits.record') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(record_visit.lead_id);

    -- Locked, so two staff recording the same arrival at once record it once:
    -- whoever comes second finds the lead Visited.
    select * into lead from public.leads l where l.id = record_visit.lead_id for update;
    if not found then
        raise exception 'not_found';
    end if;
    if lead.status <> 'Applied' then
        raise exception 'not_applied';
    end if;
    -- An Applied lead can still carry an Inactive or Archived mark.
    perform public.assert_lead_open(lead.id);
    -- Never later than today in Tanzania, as at a walk-in.
    if visited_on is null or visited_on > public.tanzania_today() then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'visit_date')::text;
    end if;

    update public.leads l set status = 'Visited', visit_date = visited_on where l.id = lead.id;
end;
$function$
;

-- public.register_for_interview(lead_id uuid)
CREATE OR REPLACE FUNCTION public.register_for_interview(lead_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(register_for_interview.lead_id);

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
    $function$
;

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

-- public.reject_reopening_request(request_id uuid, reason text)
CREATE OR REPLACE FUNCTION public.reject_reopening_request(request_id uuid, reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    request public.reopening_requests;
    why text := btrim(coalesce(reject_reopening_request.reason, ''));
    staff_id uuid;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('reopenings.approve') then
        raise exception 'not_permitted';
    end if;
    if why = '' or char_length(why) > 1000 then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'reason')::text;
    end if;

    select * into request from public.reopening_requests r where r.id = reject_reopening_request.request_id for update;
    if not found then
        raise exception 'not_found';
    end if;

    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(request.lead_id);
    select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

    if request.state <> 'pending' then
        -- The same rejection again, as a retried click sends: already done.
        if request.state = 'rejected' and request.decided_by = staff_id and request.rejection_reason = why then
            return;
        end if;
        raise exception 'not_pending';
    end if;

    update public.reopening_requests r
    set state = 'rejected',
        decided_by = staff_id,
        decided_at = now(),
        rejection_reason = why
    where r.id = request.id;
end;
$function$
;

-- public.release_result(interview_id uuid, channel text)
CREATE OR REPLACE FUNCTION public.release_result(interview_id uuid, channel text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    target public.interviews;
    current_id uuid;
    offered record;
    used text;
    lead_row public.leads;
    contact public.guardian_contacts;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('results.send') then
        raise exception 'forbidden';
    end if;

    select * into target from public.interviews i where i.id = release_result.interview_id;
    if not found then
        raise exception 'not-found';
    end if;

    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(target.lead);
    -- Held to the end, so the lead, and below its contact, read here are the
    -- ones the release is recorded and the message built from.
    select * into lead_row from public.leads l where l.id = target.lead for share;
    perform public.assert_lead_open(target.lead);

    select i.id into current_id
    from public.interviews i
    where i.lead = target.lead
    order by i.registered_at desc, i.serial_number desc
    limit 1;
    if current_id is distinct from target.id then
        raise exception 'not_current';
    end if;

    -- Read again under the lock, so the result and fee are as they stand now.
    select * into target from public.interviews i where i.id = target.id for share;
    if target.result is null then
        raise exception 'no_result';
    end if;
    if target.fee_status <> 'Paid' then
        raise exception 'not_paid';
    end if;

    select * into contact from public.guardian_contacts c where c.id = lead_row.guardian_contact_id for share;
    select * into offered from public.result_release_channel(target.lead);
    if release_result.channel = 'whatsapp' then
        if offered.channel is distinct from 'whatsapp' then
            raise exception 'no_whatsapp_number';
        end if;
        used := offered.number_used;
    elsif release_result.channel = 'sms' then
        used := 'direct';
    else
        raise exception 'invalid_channel';
    end if;

    if release_result.channel = 'whatsapp'
       and not public.result_message_fits(contact.full_name, lead_row.student_name) then
        raise exception 'too_long';
    end if;

    perform public.record_action('result_released', target.lead, jsonb_build_object(
        'interview_id', target.id,
        'serial_number', target.serial_number,
        'channel', release_result.channel,
        'number_used', used,
        'result', target.result,
        'score', target.score,
        'template_id', release_result.channel || '_' || lower(target.result::text)
            || case when target.result = 'Failed' then '_v2' else '_v1' end
    ));

    return jsonb_build_object(
        'channel', release_result.channel,
        -- The number the message goes to, for the wa.me link or the SMS.
        'phone', case when used = 'whatsapp' then contact.whatsapp else contact.phone end,
        'result', target.result,
        'score', target.score,
        'parent_name', contact.full_name,
        'student_name', lead_row.student_name,
        'admission_number', lead_row.admission_number,
        'class_name', lead_row.class_name,
        'enrollment_year', lead_row.enrollment_year
    );
end;
$function$
;

-- public.remind_discount_manager(request_id uuid)
CREATE OR REPLACE FUNCTION public.remind_discount_manager(request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    request public.discount_requests;
    staff uuid;
    saved public.discount_reminders;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('leads.view')
       or not public.has_permission('leads.edit') then
        raise exception 'forbidden';
    end if;
    staff := public.current_staff_id();
    if staff is null then
        raise exception 'forbidden';
    end if;

    select * into request from public.discount_requests r where r.id = remind_discount_manager.request_id for key share;
    if not found then
        raise exception 'not_found';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(request.lead_id);
    if request.state <> 'pending' then
        raise exception 'decided';
    end if;
    if request.kind not in ('staff_child', 'qualified_orphan') then
        raise exception 'wrong_kind';
    end if;

    insert into public.discount_reminders (request_id, reminded_by, reminded_on)
    values (request.id, staff, public.tanzania_today())
    on conflict on constraint discount_reminders_once_a_day do nothing
    returning * into saved;
    if saved.id is null then
        raise exception 'already_reminded';
    end if;

    return jsonb_build_object(
        'reminded_at', saved.reminded_at,
        'reminded_by', (select s.full_name from public.staff_members s where s.id = staff)
    );
end;
$function$;

-- public.remove_current_student(lead_id uuid)
CREATE OR REPLACE FUNCTION public.remove_current_student(lead_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    target public.leads;
    staff_id uuid;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('current_students.manage')
       or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(remove_current_student.lead_id);

    -- The Family lock before the row, as decline_lead takes them.
    perform public.lock_lead_family(remove_current_student.lead_id);
    select * into target from public.leads l where l.id = remove_current_student.lead_id for update;
    if not found or not target.current_student then
        raise exception 'not_found';
    end if;
    perform public.assert_lead_open(target.id);
    if public.lead_holds_money(target.id) then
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
$function$
;

-- public.request_discount(lead_id uuid, kind text, note text, request_id uuid)
CREATE OR REPLACE FUNCTION public.request_discount(lead_id uuid, kind text, note text, request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        chosen public.discount_kind;
        written text := btrim(coalesce(request_discount.note, ''));
        staff_id uuid;
        new_id uuid;
        earlier public.discount_requests;
        pending public.discount_requests;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(request_discount.lead_id);
        if request_discount.request_id is null then
            raise exception 'request_missing';
        end if;

        begin
            chosen := request_discount.kind::public.discount_kind;
        exception when invalid_text_representation then
            chosen := null;
        end;
        if chosen is null or chosen = 'sibling' then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'kind')::text;
        end if;
        if written = '' or char_length(written) > 1000 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'note')::text;
        end if;

        perform 1 from public.leads l where l.id = request_discount.lead_id for share;
        if not found then
            raise exception 'not_found';
        end if;

        select * into earlier from public.discount_requests r where r.request_id = request_discount.request_id;
        if found then
            if earlier.lead_id <> request_discount.lead_id or earlier.kind <> chosen or earlier.note <> written then
                raise exception 'request_reused';
            end if;
            return earlier.id;
        end if;

        perform public.assert_lead_open(request_discount.lead_id);

        if exists (
            select 1 from public.discount_requests r
            where r.lead_id = request_discount.lead_id and r.kind = chosen and r.state = 'granted'
        ) then
            raise exception 'already_granted';
        end if;

        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        for attempt in 1..3 loop
            begin
                insert into public.discount_requests (lead_id, kind, note, requested_by, request_id)
                values (request_discount.lead_id, chosen, written, staff_id, request_discount.request_id)
                returning id into new_id;
                return new_id;
            exception when unique_violation then
                select * into earlier from public.discount_requests r where r.request_id = request_discount.request_id;
                if found then
                    if earlier.lead_id <> request_discount.lead_id or earlier.kind <> chosen or earlier.note <> written then
                        raise exception 'request_reused';
                    end if;
                    return earlier.id;
                end if;
                select * into pending from public.discount_requests r
                where r.lead_id = request_discount.lead_id and r.state = 'pending' and r.kind <> 'sibling';
                if found then
                    raise exception 'already_pending' using detail = jsonb_build_object(
                        'requested_by', (select s.full_name from public.staff_members s where s.id = pending.requested_by),
                        'requested_at', pending.requested_at
                    )::text;
                end if;
                if exists (
                    select 1 from public.discount_requests r
                    where r.lead_id = request_discount.lead_id and r.kind = chosen and r.state = 'granted'
                ) then
                    raise exception 'already_granted';
                end if;
            end;
        end loop;

        raise exception 'busy';
    end;
    $function$
;

-- public.request_sibling_discount(lead_id uuid, note text, request_id uuid, sibling_of_lead_id uuid)
CREATE OR REPLACE FUNCTION public.request_sibling_discount(lead_id uuid, note text, request_id uuid, sibling_of_lead_id uuid DEFAULT NULL::uuid)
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
        -- The sibling too, when one is named.
        perform public.require_lead_access(l.id) from public.leads l where l.id = request_sibling_discount.sibling_of_lead_id;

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

-- public.request_stream(lead_id uuid, schedule_year integer, class lead_class, need stream_takes)
CREATE OR REPLACE FUNCTION public.request_stream(lead_id uuid, schedule_year integer, class lead_class, need stream_takes)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        staff uuid := public.current_staff_id();
        child public.leads;
        want_year integer := request_stream.schedule_year;
        want_class public.lead_class := request_stream.class;
        want_need public.stream_takes := request_stream.need;
        made public.stream_requests;
        has_streams boolean;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view')
           or (request_stream.lead_id is not null and not public.has_permission('leads.view')) then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        if request_stream.lead_id is not null then
            perform public.require_lead_access(request_stream.lead_id);
        end if;
        if public.seat_mode() <> 'named' then
            raise exception 'seat_mode_legacy';
        end if;

        -- Rows a key check touches come before the seat lock: the child's,
        -- the year's, the staff member's.
        if request_stream.lead_id is not null then
            select * into child from public.leads l where l.id = request_stream.lead_id for key share;
            if not found then
                raise exception 'not_found';
            end if;
            want_year := child.enrollment_year;
            want_class := child.class_name;
            want_need := case child.gender when 'Boy' then 'Boys'::public.stream_takes
                                           when 'Girl' then 'Girls'::public.stream_takes end;
        elsif want_year is null or want_class is null or want_need is not distinct from 'Mixed' then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'request')::text;
        end if;
        perform 1 from public.fee_schedules f where f.enrollment_year = want_year for key share;
        if not found then
            raise exception 'no_schedule';
        end if;
        perform 1 from public.staff_members s where s.id = staff for key share;

        perform public.seat_lock();

        select exists (
            select 1 from public.streams s where s.enrollment_year = want_year and s.class_name = want_class
        ) into has_streams;
        if not has_streams
           or (child.id is not null and (
               child.status = 'Declined'
               or exists (select 1 from public.seat_placements p where p.lead_id = child.id and p.stream_id is not null)
               or public.stream_fit(want_year, want_class, child.gender, false, child.id) is not null
           ))
           or (child.id is null and public.stream_fit(
               want_year, want_class,
               case want_need when 'Boys' then 'Boy'::public.student_gender when 'Girls' then 'Girl'::public.student_gender end,
               want_need is null, null
           ) is not null) then
            raise exception 'not_full';
        end if;

        select * into made from public.stream_requests r
        where r.enrollment_year = want_year and r.class_name = want_class
          and r.need is not distinct from want_need and r.lead_id is not distinct from child.id
          and r.resolved_at is null;
        if not found then
            insert into public.stream_requests (enrollment_year, class_name, need, lead_id, requested_by)
            values (want_year, want_class, want_need, child.id, staff)
            returning * into made;
        end if;

        return jsonb_build_object(
            'id', made.id, 'enrollment_year', made.enrollment_year, 'class_name', made.class_name,
            'need', made.need, 'lead_id', made.lead_id, 'requested_at', made.requested_at
        );
    end;
    $function$
;

-- public.result_release_state(lead_id uuid)
CREATE OR REPLACE FUNCTION public.result_release_state(lead_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    lead_row public.leads;
    contact public.guardian_contacts;
    current_row public.interviews;
    offered record;
    blocked text;
    owed integer;
    changed boolean;
    can_send boolean := public.has_permission('results.send');
begin
    if not public.has_permission('leads.view') then
        raise exception 'forbidden';
    end if;
    select * into lead_row from public.leads l where l.id = result_release_state.lead_id;
    if not found then
        raise exception 'not-found';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(result_release_state.lead_id);

    select * into current_row
    from public.interviews i
    where i.lead = lead_row.id
    order by i.registered_at desc, i.serial_number desc
    limit 1;

    if current_row.id is null then
        blocked := 'no_interview';
    elsif lead_row.status = 'Declined' or lead_row.closure is not null then
        blocked := 'lead_closed';
    elsif current_row.result is null then
        blocked := 'no_result';
    elsif current_row.fee_status <> 'Paid' then
        blocked := 'not_paid';
        select e.amount into owed from public.expected_interview_amount(lead_row.id) e;
    end if;

    if blocked is not null or not can_send then
        return jsonb_build_object(
            'interview_id', current_row.id,
            'blocked', blocked,
            'amount_owed', owed,
            'can_send', can_send
        );
    end if;

    select * into contact from public.guardian_contacts c where c.id = lead_row.guardian_contact_id;
    select * into offered from public.result_release_channel(lead_row.id);
    select s.changed_since_sent into changed from public.interview_release_status(array[current_row.id]) s;

    return jsonb_build_object(
        'interview_id', current_row.id,
        'blocked', null,
        'amount_owed', null,
        'can_send', true,
        'channel', offered.channel,
        'number_used', offered.number_used,
        'whatsapp_phone', case when offered.channel = 'whatsapp' then offered.phone end,
        'whatsapp_fits', public.result_message_fits(contact.full_name, lead_row.student_name),
        'direct_phone', contact.phone,
        'result', current_row.result,
        'score', current_row.score,
        'changed_since_sent', coalesce(changed, false),
        'parent_name', contact.full_name,
        'student_name', lead_row.student_name,
        'admission_number', lead_row.admission_number,
        'class_name', lead_row.class_name,
        'enrollment_year', lead_row.enrollment_year
    );
end;
$function$
;

-- public.result_releases(interview_id uuid)
CREATE OR REPLACE FUNCTION public.result_releases(interview_id uuid)
 RETURNS TABLE(id bigint, released_at timestamp with time zone, channel text, number_used text, result text, score numeric, template_id text, released_by text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    interview_lead uuid;
begin
    if not public.has_permission('audit.view') then
        raise exception 'forbidden';
    end if;

    select i.lead into interview_lead from public.interviews i where i.id = result_releases.interview_id;
    if not found then
        raise exception 'not-found';
    end if;

    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(interview_lead);
    return query
    select a.id, a.created_at, a.new_values ->> 'channel', a.new_values ->> 'number_used',
           a.new_values ->> 'result', (a.new_values ->> 'score')::numeric, a.new_values ->> 'template_id',
           s.full_name
    from public.audit_log a
    left join public.staff_members s on s.id = a.actor_staff_id
    where a.lead_id = interview_lead
      and a.scope = 'lead'
      and a.action = 'result_released'
      and a.new_values ->> 'interview_id' = result_releases.interview_id::text
    order by a.created_at desc, a.id desc;
end;
$function$
;

-- public.schedule_follow_up(lead_id uuid, due_on date, note text)
CREATE OR REPLACE FUNCTION public.schedule_follow_up(lead_id uuid, due_on date, note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        plan_note text := nullif(btrim(coalesce(schedule_follow_up.note, '')), '');
        new_id uuid;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('follow_ups.record') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(schedule_follow_up.lead_id);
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
    $function$
;

-- public.send_group_invitation(lead_id uuid, method text, link_year integer, link_seen text, template_version text)
CREATE OR REPLACE FUNCTION public.send_group_invitation(lead_id uuid, method text, link_year integer, link_seen text, template_version text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(send_group_invitation.lead_id);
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
    $function$
;

-- public.set_interview_fee_status(interview_id uuid, fee_status text)
CREATE OR REPLACE FUNCTION public.set_interview_fee_status(interview_id uuid, fee_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    target public.interviews;
    lead_code text;
    held uuid;
    holder uuid;
    expected record;
    new_amount integer;
    discounted boolean := false;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('interview_payments.record') then
        raise exception 'not_permitted';
    end if;

    select * into target from public.interviews i where i.id = set_interview_fee_status.interview_id;
    if not found then
        raise exception 'not_found';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(target.lead);
    -- The lead is held before the interview, in the order the other interview
    -- writes take them, so it can't be closed between the check and the
    -- change. Holding it also keeps its code from changing.
    select l.referral_code into lead_code from public.leads l where l.id = target.lead for share;
    perform public.assert_lead_open(target.lead);
    -- Locked, so two clicks at once change the fee once: the second finds the
    -- status already set.
    select * into target from public.interviews i where i.id = target.id for update;

    if set_interview_fee_status.fee_status is null
       or set_interview_fee_status.fee_status not in ('Paid', 'Not Paid') then
        raise exception 'invalid_status';
    end if;
    if target.fee_status::text = set_interview_fee_status.fee_status then
        raise exception 'no_change';
    end if;

    -- The code's current record, or while there is none the retired record
    -- Recreate would start from, as before.
    loop
        select c.id into holder from public.agent_for_code(lead_code) c;
        if holder is null then
            select r.id into holder from public.retired_agent_for_code(lead_code) r;
        end if;
        exit when holder is not distinct from held;
        perform 1 from public.marketing_agents a where a.id = holder for share;
        held := holder;
    end loop;
    -- A Promo code being created with this code has no row to hold yet, so
    -- wait on the code's lock, which its insert trigger holds exclusively
    -- until it commits. Then the code's row, then the standard amount: their
    -- writers hold them for update while they count.
    if lead_code is not null then
        perform pg_advisory_xact_lock_shared(hashtextextended('discount-code:' || lead_code, 0));
    end if;
    perform 1 from public.promo_codes p where p.code = lead_code for share;
    perform 1 from public.interview_discount_setting s where s.singleton for share;

    if set_interview_fee_status.fee_status = 'Paid' then
        select e.amount, e.discount_applied into expected from public.expected_interview_amount(target.lead) e;
        new_amount := expected.amount;
        discounted := expected.discount_applied;
    end if;

    update public.interviews i
    set fee_status = set_interview_fee_status.fee_status::public.interview_fee_status,
        locked_amount = new_amount,
        locked_discount_applied = case when new_amount is null then null else discounted end
    where i.id = target.id;

    return jsonb_build_object(
        'interview_id', target.id,
        'fee_status', set_interview_fee_status.fee_status,
        'locked_amount', new_amount,
        'discount_applied', discounted
    );
end;
$function$
;

-- public.set_lead_referral_code(lead_id uuid, code text)
CREATE OR REPLACE FUNCTION public.set_lead_referral_code(lead_id uuid, code text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        current_code text;
        new_code text;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
            raise exception 'not_permitted';
        end if;
        -- School split (ADR 0011): a lead in a class the caller may not see.
        perform public.require_lead_access(set_lead_referral_code.lead_id);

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
    $function$
;

-- public.set_pre_form_one(lead_id uuid, ticked boolean)
CREATE OR REPLACE FUNCTION public.set_pre_form_one(lead_id uuid, ticked boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    lead_class public.lead_class;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(set_pre_form_one.lead_id);
    if set_pre_form_one.ticked is null then
        raise exception 'invalid';
    end if;

    -- Locked, so a class correction or a Pre-Form One payment on the same
    -- lead takes its turn.
    select l.class_name into lead_class from public.leads l where l.id = set_pre_form_one.lead_id for update;
    if not found then
        raise exception 'not_found';
    end if;
    perform public.assert_lead_open(set_pre_form_one.lead_id);

    if set_pre_form_one.ticked and lead_class <> 'FORM 1' then
        raise exception 'not_form_one';
    end if;

    if coalesce((
        select p.pre_form_one from public.lead_fee_profiles p where p.lead_id = set_pre_form_one.lead_id
    ), false) = set_pre_form_one.ticked then
        return;
    end if;

    insert into public.lead_fee_profiles as p (lead_id, pre_form_one)
    values (set_pre_form_one.lead_id, set_pre_form_one.ticked)
    on conflict on constraint lead_fee_profiles_lead_id_key do update
    set pre_form_one = excluded.pre_form_one;
end;
$function$
;

-- public.set_prior_sibling(lead_id uuid, sibling_name text, sibling_class text)
CREATE OR REPLACE FUNCTION public.set_prior_sibling(lead_id uuid, sibling_name text, sibling_class text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    clearing boolean := set_prior_sibling.sibling_name is null and set_prior_sibling.sibling_class is null;
    clean_name text := nullif(btrim(coalesce(set_prior_sibling.sibling_name, '')), '');
    chosen_class public.lead_class;
    profile public.lead_fee_profiles;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(set_prior_sibling.lead_id);

    if not clearing then
        if clean_name is null or char_length(clean_name) > 200 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'name')::text;
        end if;
        begin
            chosen_class := set_prior_sibling.sibling_class::public.lead_class;
        exception when invalid_text_representation then
            chosen_class := null;
        end;
        if chosen_class is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'class')::text;
        end if;
    end if;

    perform public.lock_lead_family(set_prior_sibling.lead_id);
    perform 1 from public.leads l where l.id = set_prior_sibling.lead_id for update;
    if not found then
        raise exception 'not_found';
    end if;
    perform public.assert_lead_open(set_prior_sibling.lead_id);

    select * into profile from public.lead_fee_profiles p where p.lead_id = set_prior_sibling.lead_id;
    if (coalesce(profile.prior_sibling, false), profile.prior_sibling_name, profile.prior_sibling_class)
       is not distinct from (not clearing, clean_name, chosen_class) then
        return;
    end if;

    insert into public.lead_fee_profiles as p (lead_id, prior_sibling, prior_sibling_name, prior_sibling_class)
    values (set_prior_sibling.lead_id, not clearing, clean_name, chosen_class)
    on conflict on constraint lead_fee_profiles_lead_id_key do update
    set prior_sibling = excluded.prior_sibling,
        prior_sibling_name = excluded.prior_sibling_name,
        prior_sibling_class = excluded.prior_sibling_class;

    perform public.recompute_lead_fee(set_prior_sibling.lead_id, 'prior_sibling');
end;
$function$
;

-- public.sibling_full_payer_tie(lead_id uuid)
CREATE OR REPLACE FUNCTION public.sibling_full_payer_tie(lead_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(sibling_full_payer_tie.lead_id);
    return public.sibling_full_payer_tie_of(sibling_full_payer_tie.lead_id);
end;
$function$
;

-- public.sibling_full_payer_tie_of(lead_id uuid)
-- sibling_full_payer_tie's answer without its permission and school checks,
-- for preview_sibling_grant, whose full payer may be in another school.
-- Not callable by staff.
CREATE OR REPLACE FUNCTION public.sibling_full_payer_tie_of(lead_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    own_group uuid;
    payer uuid;
    mine integer;
    best integer;
begin
    if not public.has_permission('payments.view') then
        return null;
    end if;

    own_group := public.lead_sibling_group(sibling_full_payer_tie_of.lead_id);
    if own_group is null then
        return null;
    end if;
    select g.full_payer_lead_id into payer from public.sibling_groups g where g.id = own_group;
    if payer is distinct from sibling_full_payer_tie_of.lead_id then
        return null;
    end if;

    select f.band_fee into mine from public.lead_fee_amounts(sibling_full_payer_tie_of.lead_id) f;
    -- The members explain_sibling_group's highest_fee compares against.
    select max(fee.band_fee) into best
    from public.sibling_group_members o
    join public.leads s on s.id = o.lead_id
    left join public.lead_sibling_results rs on rs.lead_id = s.id
    cross join lateral public.lead_fee_amounts(s.id) fee
    where o.group_id = own_group and o.lead_id <> sibling_full_payer_tie_of.lead_id
      and (o.legacy or public.sibling_basis_counts(o.basis))
      and s.status not in ('Enrolled', 'Declined') and s.closure is null
      and coalesce(rs.source::text, 'auto') <> 'manual'
      and rs.locked_result is null
      and not exists (
          select 1 from public.discount_requests d
          where d.lead_id = s.id and d.state = 'granted' and d.kind in ('staff_child', 'qualified_orphan')
      );

    return mine is not null and best is not null and mine = best;
end;
$function$
;

revoke execute on function public.sibling_full_payer_tie_of(uuid) from public, anon, authenticated;

-- public.sibling_list_tags(lead_ids uuid[])
CREATE OR REPLACE FUNCTION public.sibling_list_tags(lead_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    answer jsonb := '{}'::jsonb;
    wanted uuid;
    explained jsonb;
    member jsonb;
    visible uuid[];
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    if cardinality(sibling_list_tags.lead_ids) > 100 then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'lead_ids')::text;
    end if;

    -- School split (ADR 0011): students the caller may not see are left out.
    visible := array(
        select l.id from public.leads l
        where l.id = any (sibling_list_tags.lead_ids) and l.class_name = any ((select public.staff_classes())::public.lead_class[])
        order by array_position(sibling_list_tags.lead_ids, l.id)
    );

    foreach wanted in array visible loop
        -- Already answered by an earlier member's group.
        continue when answer ? wanted::text;
        continue when public.lead_sibling_group(wanted) is null
            and not exists (select 1 from public.lead_fee_profiles p where p.lead_id = wanted and p.prior_sibling);

        explained := public.explain_sibling_group(wanted);
        for member in select * from jsonb_array_elements(explained -> 'members') loop
            if (member ->> 'lead_id')::uuid = any (visible) then
                answer := answer || jsonb_build_object(
                    member ->> 'lead_id',
                    member || jsonb_build_object('grants_paused', explained -> 'grants_paused')
                );
            end if;
        end loop;
    end loop;

    return answer;
end;
$function$;

-- public.sibling_proof_draft(request_id uuid)
CREATE OR REPLACE FUNCTION public.sibling_proof_draft(request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    request public.discount_requests;
    lead_row public.leads;
    route record;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('leads.view')
       or not (public.has_permission('leads.edit') or public.has_permission('discounts.approve')) then
        raise exception 'forbidden';
    end if;

    select * into request from public.discount_requests r where r.id = sibling_proof_draft.request_id;
    if not found then
        raise exception 'not_found';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(request.lead_id);
    if request.state <> 'pending' then
        raise exception 'decided';
    end if;
    if request.kind <> 'sibling' then
        raise exception 'wrong_kind';
    end if;

    select * into lead_row from public.leads l where l.id = request.lead_id;
    select * into route from public.result_release_channel(lead_row.id);

    return jsonb_build_object(
        'lead_id', lead_row.id,
        'student_name', lead_row.student_name,
        'class_name', lead_row.class_name,
        'admission_number', lead_row.admission_number,
        'sibling_name', (select s.student_name from public.leads s where s.id = request.sibling_of_lead_id),
        'parent_name', (select g.full_name from public.guardian_contacts g where g.id = lead_row.guardian_contact_id),
        'relationship', lead_row.custodian_relationship,
        'channel', route.channel,
        'phone', route.phone,
        'sms_phone', (select c.phone from public.guardian_contacts c where c.id = lead_row.guardian_contact_id)
    );
end;
$function$;

-- public.update_guardian_contact_for_lead(lead_id uuid, contact_id uuid, changes jsonb, expected_lead_ids uuid[])
CREATE OR REPLACE FUNCTION public.update_guardian_contact_for_lead(lead_id uuid, contact_id uuid, changes jsonb, expected_lead_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    target public.leads;
    current_phone text;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
        raise exception 'not_permitted';
    end if;
    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(update_guardian_contact_for_lead.lead_id);

    -- The Family, then its children (#298), then the source lead, then the
    -- contact. A concurrent closure either wins before these locks, or waits
    -- until the contact correction commits. Reassignment cannot change the
    -- contact between this check and the write either.
    perform public.lock_families(array[update_guardian_contact_for_lead.contact_id]);
    perform 1 from public.leads l
    where l.guardian_contact_id = update_guardian_contact_for_lead.contact_id
    order by l.id
    for update;
    select * into target from public.leads l
    where l.id = update_guardian_contact_for_lead.lead_id for share;
    if not found then
        raise exception 'not_found';
    end if;
    perform public.assert_lead_open(target.id);
    if target.guardian_contact_id is distinct from contact_id then
        raise exception 'children_changed';
    end if;

    select c.phone into current_phone from public.guardian_contacts c
    where c.id = contact_id for update;
    if not found then
        raise exception 'not_found';
    end if;
    -- A single-field Apply must not report success when normalization would
    -- clear the submitted WhatsApp number. Check after any phone edit that
    -- held this contact, while keeping the contact locked through the write.
    if changes ? 'whatsapp' and not (changes ? 'phone')
       and public.normalize_phone(coalesce(changes ->> 'whatsapp', '')) = current_phone then
        raise exception 'phone_first';
    end if;

    -- The relationship it carries is this child's (#312).
    return public.update_guardian_contact(contact_id, changes, expected_lead_ids, update_guardian_contact_for_lead.lead_id);
end;
$function$
;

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
        ) then
            raise exception 'closed';
        end if;
        if expected_lead_ids is not null and exists (
            (select l.id from public.leads l where l.guardian_contact_id = contact.id
             except select unnest(expected_lead_ids))
            union all
            (select unnest(expected_lead_ids)
             except select l.id from public.leads l where l.guardian_contact_id = contact.id)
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
    $function$
;

-- public.withdraw_current_student_import(batch_id uuid)
CREATE OR REPLACE FUNCTION public.withdraw_current_student_import(batch_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    staff_id uuid;
    students uuid[];
    batch_contacts uuid[] := '{}';
    waiting_contacts uuid[] := '{}';
    fresh_batch uuid[];
    fresh_waiting uuid[];
    emptied uuid;
    first_waiting uuid;
    withdrawn_ids uuid[] := '{}';
    target public.leads;
    withdrawn integer := 0;
    kept integer := 0;
    earlier_override text;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('current_students.manage')
       or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

    perform pg_advisory_xact_lock(hashtextextended('current-student-import', 0));
    if not exists (
        select 1 from public.import_batches b
        where b.id = withdraw_current_student_import.batch_id and b.kind = 'current_students'
    ) then
        raise exception 'not_found';
    end if;

    select coalesce(array_agg(l.id order by l.id), '{}') into students
    from public.leads l
    where l.import_batch_id = withdraw_current_student_import.batch_id
      and l.current_student and not l.current_student_withdrawn;
    if cardinality(students) = 0 then
        raise exception 'nothing_to_withdraw';
    end if;

    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(s.id) from unnest(students) as s (id);
    
    -- The parents the file gave them, and the contacts waiting on one of
    -- those to be confirmed as their Family. Every Family lock first,
    -- sorted; then the parents' numbers, so a parent's form that arrives
    -- meanwhile waits and then finds the contact empty. A form saved before
    -- the numbers were locked may wait on a parent too, its Family not
    -- locked: read again under the numbers, and if so give every lock back
    -- and take them again with it (Greptile on #585, as lock_registration
    -- does for a Family that moved).
    loop
        select coalesce(array_agg(distinct l.guardian_contact_id), '{}') into fresh_batch
        from public.leads l
        where l.id = any (students) and l.guardian_contact_id is not null;
        batch_contacts := array(select distinct c from unnest(batch_contacts || fresh_batch) c order by 1);
        select coalesce(array_agg(g.id), '{}') into fresh_waiting
        from public.guardian_contacts g
        where g.pending_family_match_id = any (batch_contacts);
        waiting_contacts := array(select distinct c from unnest(waiting_contacts || fresh_waiting) c order by 1);
        begin
            perform public.lock_registration(waiting_contacts, students);
            perform public.lock_lead_phones(array(
                select p from public.guardian_contacts g, unnest(array[g.phone, g.whatsapp]) p
                where g.id = any (batch_contacts) and p is not null
            ));
            select coalesce(array_agg(g.id), '{}') into fresh_waiting
            from public.guardian_contacts g
            where g.pending_family_match_id = any (batch_contacts);
            select coalesce(array_agg(distinct l.guardian_contact_id), '{}') into fresh_batch
            from public.leads l
            where l.id = any (students) and l.guardian_contact_id is not null;
            if fresh_waiting <@ waiting_contacts and fresh_batch <@ batch_contacts then
                exit;
            end if;
            raise exception using errcode = 'P0113', message = 'family_moved';
        exception when sqlstate 'P0113' then
            waiting_contacts := array(select distinct c from unnest(waiting_contacts || fresh_waiting) c order by 1);
            batch_contacts := array(select distinct c from unnest(batch_contacts || fresh_batch) c order by 1);
        end;
    end loop;

    -- Then their pending reopening requests, before the rows, as an
    -- approval takes them; then the rows in id order; then the contacts, as
    -- confirm_family_match takes them.
    perform 1 from public.reopening_requests r
    where r.lead_id = any (students) and r.state = 'pending'
    order by r.id
    for update;
    perform 1 from public.leads l where l.id = any (students) order by l.id for update;
    perform 1 from public.guardian_contacts g
    where g.id = any (batch_contacts || waiting_contacts)
    order by g.id
    for update;

    perform set_config('app.current_student_path', 'withdraw', true);
    for target in
        select l.* from public.leads l where l.id = any (students) order by l.id
    loop
        if public.lead_holds_money(target.id) then
            kept := kept + 1;
            continue;
        end if;
        if target.status = 'Declined' then
            -- Removed earlier: the row is closed, and only stops counting.
            earlier_override := coalesce(current_setting('app.lead_lifecycle_override', true), '');
            perform public.set_lead_lifecycle_override('close');
            update public.leads l
            set current_student_withdrawn = true,
                guardian_contact_id = null,
                custodian_relationship = null,
                custodian_relationship_description = null
            where l.id = target.id;
            perform set_config('app.lead_lifecycle_override', earlier_override, true);
        else
            update public.leads l
            set status = 'Declined',
                declined_reason = 'Other',
                declined_explanation = 'Import withdrawn',
                declined_at = now(),
                declined_by = staff_id,
                status_before_decline = target.status,
                current_student_withdrawn = true,
                guardian_contact_id = null,
                custodian_relationship = null,
                custodian_relationship_description = null
            where l.id = target.id;
        end if;
        withdrawn_ids := withdrawn_ids || target.id;
        withdrawn := withdrawn + 1;
    end loop;
    perform set_config('app.current_student_path', '', true);

    -- A reopening asked for them can no longer be approved: it is closed here, with the reason.
    update public.reopening_requests r
    set state = 'rejected', decided_by = staff_id, decided_at = now(), rejection_reason = 'Import withdrawn'
    where r.lead_id = any (withdrawn_ids) and r.state = 'pending';

    -- A parent's contact left with no child: whoever waited on it becomes
    -- a Family of their own.
    for emptied in
        select c from unnest(batch_contacts) c
        where not exists (select 1 from public.leads l where l.guardian_contact_id = c)
        order by c
    loop
        select g.id into first_waiting
        from public.guardian_contacts g
        where g.pending_family_match_id = emptied
          and exists (select 1 from public.leads l where l.guardian_contact_id = g.id)
        order by g.created_at, g.id
        limit 1;
        if first_waiting is not null then
            update public.guardian_contacts g set pending_family_match_id = null where g.id = first_waiting;
            -- A child of that family may be closed (declined, archived): the
            -- mark is cleared on it too, as on a removed student above.
            earlier_override := coalesce(current_setting('app.lead_lifecycle_override', true), '');
            perform public.set_lead_lifecycle_override('close');
            update public.leads l
            set returning_family_joined = false
            where l.guardian_contact_id = first_waiting and l.returning_family_joined;
            perform set_config('app.lead_lifecycle_override', earlier_override, true);
        end if;
        update public.guardian_contacts g
        set pending_family_match_id = first_waiting
        where g.pending_family_match_id = emptied;
    end loop;

    -- The desks they held are free before the answer, as confirm counts them.
    perform public.flush_seat_queue();

    return jsonb_build_object('withdrawn', withdrawn, 'kept', kept);
end;
$function$;

-- public.withdraw_reopening_request(request_id uuid)
CREATE OR REPLACE FUNCTION public.withdraw_reopening_request(request_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    request public.reopening_requests;
    staff_id uuid;
begin
    if auth.role() is distinct from 'authenticated'
       or not (public.has_permission('leads.create') or public.has_permission('leads.edit')) then
        raise exception 'not_permitted';
    end if;

    -- Locked, so a withdrawal and a decision at the same moment don't both
    -- take the request out of Pending.
    select * into request from public.reopening_requests r where r.id = withdraw_reopening_request.request_id for update;
    if not found then
        raise exception 'not_found';
    end if;

    -- School split (ADR 0011): a lead in a class the caller may not see.
    perform public.require_lead_access(request.lead_id);
    select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();
    if request.requested_by is distinct from staff_id then
        raise exception 'not_requester';
    end if;
    if request.state <> 'pending' then
        raise exception 'not_pending';
    end if;

    update public.reopening_requests r
    set state = 'withdrawn',
        decided_by = staff_id,
        decided_at = now()
    where r.id = request.id;
end;
$function$
;
