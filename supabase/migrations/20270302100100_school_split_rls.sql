-- School split, part 2a (#616, spec #614, ADR 0011): row-level security by
-- school, and the per-lead guard later parts call.
--
-- A signed-in staff member reads a student's row only when what decided it
-- before still allows it (leads.view, or payments.view for payment data)
-- and the student's class is one of public.staff_classes(). Every role holds
-- both schools until part 7 lets the owner clear one, so nobody sees
-- anything different yet.
--
--   1. leads: the class must be one the caller may see.
--   2. Every table holding a student's rows (a foreign key to leads, direct
--      or through another table): the row's lead must be one the caller can
--      read, through leads' own policy. Staff who see both schools skip the
--      look-up. A contact is readable when one of its children is; a sibling
--      group when one of its members is.
--   3. require_lead_access(lead_id): not_found for a missing lead, no_access
--      (detail: the lead's school) for a lead in a class the caller may not
--      see. The secret key and the database's own jobs see every class.
--      Parts 2b and 2c call it.
--
-- Payment tables keep their payments.view check, and the look-up through
-- leads also needs leads.view. Until part 7 every role holds both schools and
-- skips the look-up; part 7 makes leads.view every staff member's default
-- (spec #614, owner answer A), so a role with payments.view and one school
-- reads that school's payments.
--
-- Every rule reads staff_classes() and staff_sees_all() once per statement
-- (an initplan), never per row.

-- ---------------------------------------------------------------------------
-- 1. leads.
-- ---------------------------------------------------------------------------

alter policy "Staff who may view leads read leads" on public.leads
    using (
        (select public.has_permission('leads.view'))
        and class_name = any ((select public.staff_classes())::public.lead_class[])
    );

-- ---------------------------------------------------------------------------
-- 2. Tables holding a student's rows. applicant_assignees already reads
--    through leads and stays as it is.
-- ---------------------------------------------------------------------------

alter policy "Staff who may view leads read interviews" on public.interviews
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = interviews.lead))
    );

alter policy "Staff who may view leads read follow-ups" on public.follow_ups
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = follow_ups.lead_id))
    );

alter policy "Staff who may view leads read follow-up records" on public.follow_up_records
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = follow_up_records.lead_id))
    );

alter policy "Staff who may view leads read lead fee profiles" on public.lead_fee_profiles
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = lead_fee_profiles.lead_id))
    );

alter policy "Staff who may view leads read Sibling results" on public.lead_sibling_results
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = lead_sibling_results.lead_id))
    );

-- The child the request is for. sibling_of_lead_id names a brother or
-- sister, who may be in the other school; part 3 decides what a family
-- read shows of them.
alter policy "Staff who may view leads read discount requests" on public.discount_requests
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = discount_requests.lead_id))
    );

alter policy "Staff who may view leads read re-applications" on public.re_applications
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = re_applications.lead_id))
    );

alter policy "Staff who may view leads read reopening requests" on public.reopening_requests
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = reopening_requests.lead_id))
    );

alter policy "Staff who may view leads read seat calls" on public.seat_calls
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = seat_calls.lead_id))
    );

-- The child who lost the seat. The child who took it sat in the same class.
alter policy "Staff who may view leads or payments read lost seats" on public.lost_seats
    using (
        ((select public.has_permission('leads.view')) or (select public.has_permission('payments.view')))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = lost_seats.lead_id))
    );

alter policy "Staff who may view leads read sibling group members" on public.sibling_group_members
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = sibling_group_members.lead_id))
    );

-- A group is readable when one of its members is.
alter policy "Staff who may view leads read sibling groups" on public.sibling_groups
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (
                 select 1
                 from public.sibling_group_members m
                 join public.leads l on l.id = m.lead_id
                 where m.group_id = sibling_groups.id
             ))
    );

alter policy "Staff who view leads read group invitations" on public.whatsapp_group_invitations
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = whatsapp_group_invitations.lead_id))
    );

-- The Activity log's steps (#431, #432, #433): a reminder and a proof ask
-- belong to a discount request's child, an announcement to its own.
alter policy "Staff who may view leads read discount reminders" on public.discount_reminders
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (
                 select 1
                 from public.discount_requests r
                 join public.leads l on l.id = r.lead_id
                 where r.id = discount_reminders.request_id
             ))
    );

alter policy "Staff who may view leads read sibling proof asks" on public.sibling_proof_asks
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (
                 select 1
                 from public.discount_requests r
                 join public.leads l on l.id = r.lead_id
                 where r.id = sibling_proof_asks.request_id
             ))
    );

alter policy "Staff who may view leads and payments read fee announcements" on public.fee_announcements
    using (
        (select public.has_permission('leads.view')) and (select public.has_permission('payments.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = fee_announcements.lead_id))
    );

-- A contact is readable when one of its children is.
alter policy "Staff who may view leads read contacts" on public.guardian_contacts
    using (
        (select public.has_permission('leads.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.guardian_contact_id = guardian_contacts.id))
    );

alter policy "Staff who may view payments read school-fee payments" on public.school_fee_payments
    using (
        (select public.has_permission('payments.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = school_fee_payments.lead_id))
    );

alter policy "Staff who may view payments read payment adjustments" on public.payment_adjustments
    using (
        (select public.has_permission('payments.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = payment_adjustments.lead_id))
    );

alter policy "Staff who may view payments read refunds" on public.school_fee_refunds
    using (
        (select public.has_permission('payments.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = school_fee_refunds.lead_id))
    );

alter policy "Staff who may view payments read seat placements" on public.seat_placements
    using (
        (select public.has_permission('payments.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = seat_placements.lead_id))
    );

alter policy "Staff who may view payments read Sibling fee edits" on public.sibling_fee_edits
    using (
        (select public.has_permission('payments.view'))
        and ((select public.staff_sees_all())
             or exists (select 1 from public.leads l where l.id = sibling_fee_edits.lead_id))
    );

-- A request for a stream with no child named is about a class, like the
-- streams themselves, and stays readable.
alter policy "Staff who may view payments read stream requests" on public.stream_requests
    using (
        (select public.has_permission('payments.view'))
        and ((select public.staff_sees_all())
             or stream_requests.lead_id is null
             or exists (select 1 from public.leads l where l.id = stream_requests.lead_id))
    );

-- ---------------------------------------------------------------------------
-- 3. The per-lead guard. Granted to no signed-in role: the security definer
--    functions that act on one lead call it as their owner, and it reads the
--    caller from the session like staff_classes() does.
-- ---------------------------------------------------------------------------

create function public.require_lead_access(lead_id uuid)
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
    if lead_class is not null and not (lead_class = any (public.staff_classes())) then
        raise exception 'no_access'
            using detail = jsonb_build_object('school', public.school_of_class(lead_class))::text;
    end if;
end;
$$;

revoke execute on function public.require_lead_access(uuid) from public, anon, authenticated;

comment on function public.require_lead_access(uuid) is
    'School split (ADR 0011): not_found for a missing lead, no_access with the school in detail for a lead the caller may not see.';
