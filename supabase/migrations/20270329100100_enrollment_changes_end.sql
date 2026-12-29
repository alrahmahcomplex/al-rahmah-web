-- Import on the Enrollments page (#828): a file can change the Class or Day
-- or boarding of hundreds of students, and each change that would end an
-- enrolment must show red without one request per student.
--
--   * enrollment_changes_end(changes): enrollment_change_ends (#827) for up
--     to 100 students in one call, with the same checks for each.
--
-- No table changes. Every statement is a create or replace, a revoke, a
-- grant or a comment, so a run stopped part way through is finished by
-- running the file again.
--
-- Rollback: drop the function.

-- `changes` is [{lead_id, class_name, day_or_boarding}], and the answer has
-- one entry for each, in the order sent: the cells to refuse, or null for a
-- student who is gone or in a school the caller may not see, which look the
-- same. Never an amount.
--
-- Each student is judged in a block of its own that is always rolled back.
-- That gives back the Family lock and the row lock enrollment_change_ends
-- took, so this holds one Family at a time, however many students are asked
-- about: a payment waits for one student at the most, and two calls never
-- wait for each other in a circle.
create or replace function public.enrollment_changes_end(changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    change jsonb;
    at integer;
    ends text[];
    answers jsonb[];
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.edit') then
        raise exception 'not_permitted';
    end if;
    if jsonb_typeof(enrollment_changes_end.changes) is distinct from 'array'
       or jsonb_array_length(enrollment_changes_end.changes) not between 1 and 100 then
        raise exception 'invalid';
    end if;
    answers := array_fill('null'::jsonb, array[jsonb_array_length(enrollment_changes_end.changes)]);

    for change, at in
        select c, n from jsonb_array_elements(enrollment_changes_end.changes) with ordinality as sent (c, n)
        order by c ->> 'lead_id', n
    loop
        begin
            -- Checks the permission and the school again, before and under the lock.
            ends := public.enrollment_change_ends((change ->> 'lead_id')::uuid, change ->> 'class_name', change ->> 'day_or_boarding');
            raise exception 'judged' using errcode = 'U0797';
        exception
            when sqlstate 'U0797' then
                answers[at] := to_jsonb(ends);
            when raise_exception then
                if sqlerrm not in ('no_access', 'not_found') then
                    raise;
                end if;
        end;
    end loop;
    return to_jsonb(answers);
end;
$$;

revoke execute on function public.enrollment_changes_end(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.enrollment_changes_end(jsonb) to authenticated;
comment on function public.enrollment_changes_end(jsonb) is
    'Which of many students'' unsaved Class and Day or boarding would end the enrolment (#828): enrollment_change_ends for each, holding one Family''s lock at a time. Needs leads.edit; never an amount.';
