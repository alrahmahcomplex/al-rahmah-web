-- When the details a Re-application compares last changed (owner,
-- 2026-12-02, prototype XscvDpZzbCKhQWiPZ8W8oD v2). The Re-application
-- screen shows it over the application's column, beside when the family's
-- form arrived, so staff see which of the two is older.
--
-- lead_details_last_changed(lead_id), under leads.view: the latest audit row
-- that wrote one of the compared fields, on the lead itself or on the
-- parent/guardian contact it holds now. The lead's own fields are its
-- student name, father's full name, class, year, day or boarding, Referral
-- code, which contact it holds and the custodian's relationship and its
-- description (on the lead since 20270118100100); the contact's are the
-- name, phone and WhatsApp. A status change, a
-- seat or a payment is not a change to these details. With no such row it
-- answers when the lead was made. Read as lead_status_since reads the
-- status, which the Super Admin's history is not needed for.
--
-- Nothing else changes. Rollback: drop the function.

create function public.lead_details_last_changed(lead_id uuid)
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
revoke execute on function public.lead_details_last_changed(uuid) from public, anon;
grant execute on function public.lead_details_last_changed(uuid) to authenticated;
