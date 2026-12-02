-- Follow-ups' Lost seats show what the family paid (#590, slice C3). The
-- owner approved "Paid TZS 150,000" on a lost row (prototype Seat Map
-- Build 2, v3); the lead's decision 11 keeps money from readers without
-- payments.view (lead, 2026-12-01).
--
-- seat_call_queue: each lost row also carries `total_paid`, the net Total
-- paid (lead_fee_crossings), for a reader with payments.view, and null for
-- anyone else. `paid` (net Total paid above zero) stays for everyone, so
-- the list still offers "Wants the money back" only when there is money to
-- give back. Each orange row also carries `first_due`, its year's first
-- instalment due date in the Fee schedule, for the list's caption ("did
-- not pay by 30 Nov 2026"): staff with leads.view alone cannot read the
-- Fee schedule, and a due date is not money.
--
-- Rollback: a new migration putting back seat_call_queue as
-- 20270219100100 made it.

-- seat_call_queue, as 20270219100100 made it, with `first_due` on orange
-- rows and `total_paid` on lost rows.
create or replace function public.seat_call_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
    orange jsonb;
    lost jsonb;
    sees_money boolean := public.has_permission('payments.view');
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;

    with class_room as (
        select s.enrollment_year, s.class_name,
               bool_or(s.takes in ('Boys', 'Mixed') and s.free > 0) as boys_free,
               bool_or(s.takes in ('Girls', 'Mixed') and s.free > 0) as girls_free
        from (
            select e.enrollment_year, e.class_name, e.takes,
                   public.stream_capacity(e.seats) - (select count(*) from public.seat_placements p where p.stream_id = e.id) as free
            from public.streams e
        ) s
        group by s.enrollment_year, s.class_name
    ),
    listed as (
        select o.*, l.admission_number, l.student_name, l.enrollment_year, l.class_name,
               s.label as stream_label, s.takes as stream_takes,
               g.full_name as parent_name, g.phone as parent_phone,
               k.note, k.recorded_at as called_at, k.called_by, m.full_name as called_by_name,
               fs.first_due
        from (select distinct x.enrollment_year from public.streams x) y
        cross join lateral public.orange_seats(y.enrollment_year, null) o
        join public.leads l on l.id = o.lead_id
        join public.streams s on s.id = o.stream_id
        join class_room r on r.enrollment_year = s.enrollment_year and r.class_name = s.class_name
        join public.fee_schedules fs on fs.enrollment_year = s.enrollment_year
        left join public.guardian_contacts g on g.id = l.guardian_contact_id
        left join public.seat_calls k on k.id = o.call_id
        left join public.staff_members m on m.id = k.called_by
        where o.state <> 'protected'
          and l.closure is null
          and case s.takes
                  when 'Boys' then not r.boys_free
                  when 'Girls' then not r.girls_free
                  else not (r.boys_free and r.girls_free)
              end
    )
    select coalesce(jsonb_agg(jsonb_build_object(
               'lead_id', x.lead_id, 'admission_number', x.admission_number, 'student_name', x.student_name,
               'enrollment_year', x.enrollment_year, 'class_name', x.class_name,
               'stream_id', x.stream_id, 'stream_label', x.stream_label, 'stream_takes', x.stream_takes,
               'state', x.state, 'can_go_since', x.can_go_since, 'first_due', x.first_due,
               'parent_name', x.parent_name, 'parent_phone', x.parent_phone,
               'call', case when x.call_id is null then null else jsonb_build_object(
                   'id', x.call_id, 'outcome', x.outcome, 'promised_on', x.promised_on, 'note', x.note,
                   'called_at', x.called_at, 'called_by', x.called_by, 'called_by_name', x.called_by_name
               ) end
           ) order by case x.state when 'not_called' then 0 when 'can_go' then 1 else 2 end,
                      x.can_go_since, x.promised_on, x.enrollment_year, x.class_name, x.admission_number), '[]'::jsonb)
    into orange
    from listed x;

    select coalesce(jsonb_agg(jsonb_build_object(
               'lost_seat_id', x.id, 'lead_id', x.lead_id, 'admission_number', l.admission_number,
               'student_name', l.student_name, 'current_student', l.current_student,
               'enrollment_year', x.enrollment_year, 'class_name', x.class_name,
               'stream_id', x.stream_id, 'stream_label', x.stream_label, 'stream_takes', x.stream_takes,
               'lost_at', x.lost_at, 'rule', x.rule,
               'paid', coalesce(f.total_paid > 0, false),
               'total_paid', case when sees_money then coalesce(f.total_paid, 0) end,
               'parent_name', g.full_name, 'parent_phone', g.phone,
               'call', case when k.id is null then null else jsonb_build_object(
                   'id', k.id, 'outcome', k.outcome, 'promised_on', k.promised_on, 'note', k.note,
                   'called_at', k.recorded_at, 'called_by', k.called_by, 'called_by_name', m.full_name
               ) end
           ) order by x.lost_at, l.admission_number), '[]'::jsonb)
    into lost
    from public.lost_seats x
    join public.leads l on l.id = x.lead_id
    left join lateral (select c.total_paid from public.lead_fee_crossings(x.lead_id) c) f on true
    left join public.guardian_contacts g on g.id = l.guardian_contact_id
    left join lateral (
        select c.* from public.seat_calls c
        where c.lost_seat_id = x.id
        order by c.recorded_at desc, c.id desc
        limit 1
    ) k on true
    left join public.staff_members m on m.id = k.called_by
    where x.cleared_at is null
      and l.status <> 'Declined'
      and l.closure is null;

    return jsonb_build_object(
        'orange', orange,
        'lost', lost,
        'waiting_calls',
            (select count(*) from jsonb_array_elements(orange) e where e -> 'call' = 'null'::jsonb)
            + (select count(*) from jsonb_array_elements(lost) e where e -> 'call' = 'null'::jsonb)
    );
end;
$fn$;
revoke execute on function public.seat_call_queue() from public, anon, authenticated, service_role;
grant execute on function public.seat_call_queue() to authenticated;
