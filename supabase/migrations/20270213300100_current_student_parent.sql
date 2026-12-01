-- A parent for a current student whose file named none (#581, slice B3:
-- "Add a parent" on the current student's page, prototype Class Seat Map v24).
--
-- add_current_student_parent(lead_id, full_name, phone), under leads.edit,
-- gives a current student with no custodian a new one, by the import's family
-- rule: a number that a Family on file already holds makes the new contact
-- wait on that Family (`pending_family_match_id`), so staff confirm or reject
-- the match on the record, as for an Admission form; any other number is a
-- contact of its own. The relationship stays empty: staff set it with the
-- parent form, as for a parent the file named.
--
-- Refusal codes: not_permitted, not_found (no such lead, or not a current
-- student), lead_closed, has_parent (a custodian is on file already: change
-- it instead), invalid (field full_name or phone).
--
-- Locks, in the order every fee change takes them: the Family locks the lead
-- reaches through its Sibling group (lock_lead_family), the lead row, then
-- the new contact. Setting the contact recomputes the fee (the trigger
-- recompute_lead_fee_on_lead_change), and a Sibling group the student is in
-- learns the new contact (refresh_sibling_group_contacts).
--
-- One block: any failure leaves the database as it was. Nothing existing
-- changes. Rollback: drop function public.add_current_student_parent(uuid, text, text).

do $migration$
begin
    create function public.add_current_student_parent(lead_id uuid, full_name text, phone text)
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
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
    $fn$;
    revoke execute on function public.add_current_student_parent(uuid, text, text) from public, anon, authenticated, service_role;
    grant execute on function public.add_current_student_parent(uuid, text, text) to authenticated;
end;
$migration$;
