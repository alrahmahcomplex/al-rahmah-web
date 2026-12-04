-- Family page from a student's record (#514, prototype v2): the page lists
-- every child on the student's custodian, then the custodian's children in a
-- school the caller can't see, by name and class (family_hidden_children).
--
-- family_hidden_children also returns the children of contacts the Admission
-- form matched to this custodian and staff have not confirmed yet
-- (pending_family_match_id), because lead_family's Family card lists them.
-- They are not on this custodian, so the Family page must leave them out.
-- Each row now says which kind it is: `unconfirmed` is true for a child of
-- a matched contact and false for a child on the custodian itself.
--
-- Same signature, same rows, same caller check: only the new key. The
-- api-surface canary entries stay as they are.

create or replace function public.family_hidden_children(family_contact_id uuid)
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
               'hidden', true,
               'unconfirmed', g.id <> family_hidden_children.family_contact_id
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
