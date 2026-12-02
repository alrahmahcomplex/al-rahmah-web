-- School split, part 2c (#616, spec #614, ADR 0011): lists, counts, search
-- and lookups read only students in a class the caller may see.
--
-- Each function below is its latest definition with a filter added and
-- nothing else changed. The filter reads the caller's classes once per
-- statement, `l.class_name = any ((select public.staff_classes())::public.lead_class[])`, so the
-- split's off switch (staff_classes() answering every class) turns it off.
--
--   * Lists and counts leave out students in other classes: Home's charts
--     and years, the bell and the pending queues, check-in, exports, the
--     seat-call queue, the year's streams and seat figures, sibling counts,
--     group-invitation families, the agent and Promo code student counts.
--   * Fee-change previews list only the families the caller may see. A
--     change itself still changes every student's fee, and its history
--     counts them all; the count it answers with is the caller's.
--   * Lookups by name and phone (the front desk's duplicate check, student
--     and current-student import matches, a known family by phone) find only
--     students the caller may see. The Admission form, on the server's secret
--     key, still matches every student.
--   * An import of current students refuses a row whose class, in the file
--     or moved up to, the caller may not see, as a wrong class, matched or
--     not, so the import never tries to add a student it can't see again.
--   * A stream belongs to its class's school: opening, changing, deleting or
--     bringing up a stream, and its seats, refuse a class the caller may not
--     see with no_access, through the new require_class_access.
--   * Moving a current student into a class the caller may not see refuses
--     with no_access the same way.
--   * discount_amount_changes rows list every student a discount change
--     touched, in both schools (lead_ids, student_count). Only staff who see
--     every class read them; no screen does.

-- public.require_class_access(class_name lead_class)
-- require_lead_access's school check for a class: no_access with the class's
-- school when the caller may not see it. The secret key and the database's
-- own jobs act on any class. Not callable through the API.
create function public.require_class_access(class_name public.lead_class)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if auth.role() = 'service_role' or auth.role() is null then
        return;
    end if;
    if require_class_access.class_name is not null
       and not public.has_permission('school.' || public.school_of_class(require_class_access.class_name)) then
        if not (require_class_access.class_name = any (public.staff_classes())) then
            raise exception 'no_access'
                using detail = jsonb_build_object('school', public.school_of_class(require_class_access.class_name))::text;
        end if;
    end if;
end;
$$;

revoke execute on function public.require_class_access(public.lead_class) from public, anon, authenticated;

drop policy "Staff who may view leads read discount amount changes" on public.discount_amount_changes;
create policy "Staff who see every class read discount amount changes"
    on public.discount_amount_changes for select
    to authenticated
    using ((select public.has_permission('leads.view')) and (select public.staff_sees_all()));

-- public.agent_recreate_preview(agent_id uuid)
CREATE OR REPLACE FUNCTION public.agent_recreate_preview(agent_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    agent public.marketing_agents;
    students integer;
    families jsonb;
    sign_in_email text;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('agents.approve')
       or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;

    select * into agent from public.marketing_agents a where a.id = agent_recreate_preview.agent_id;
    if not found then
        raise exception 'not_found';
    end if;
    if not public.agent_recreatable(agent) then
        raise exception 'agent_retired';
    end if;

    if agent.user_id is not null and public.agent_joined(agent.user_id) then
        select lower(u.email) into sign_in_email from auth.users u where u.id = agent.user_id;
    end if;

    families := public.agent_status_fee_impact(agent.id, 'recreated');
    select count(*) into students from public.leads l where l.referral_code = agent.code and l.class_name = any ((select public.staff_classes())::public.lead_class[]);

    return jsonb_build_object(
        'agent', jsonb_build_object(
            'id', agent.id,
            'full_name', agent.full_name,
            'phone', agent.phone,
            'whatsapp', agent.whatsapp,
            'email', coalesce(sign_in_email, agent.email),
            'code', agent.code,
            'retired', agent.retired_at is not null
        ),
        'student_count', students,
        'families', families
    );
end;
$function$
;

-- public.agent_sign_up_notes(agent_ids uuid[])
CREATE OR REPLACE FUNCTION public.agent_sign_up_notes(agent_ids uuid[])
 RETURNS TABLE(agent_id uuid, typed_code text, holder jsonb, retired_holder boolean, lead_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    return query
        select
            a.id,
            a.typed_code,
            (select public.agent_ref(h) from public.agent_for_code(a.typed_code) h),
            not exists (select 1 from public.agent_for_code(a.typed_code)) and public.agent_code_issued(a.typed_code),
            (select count(*) from public.leads l where l.referral_code = a.typed_code and l.class_name = any ((select public.staff_classes())::public.lead_class[]))
        from public.marketing_agents a
        where a.id = any (agent_sign_up_notes.agent_ids) and a.typed_code is not null;
end;
$function$
;

-- public.agent_status_fee_impact(agent_id uuid, kind text)
CREATE OR REPLACE FUNCTION public.agent_status_fee_impact(agent_id uuid, kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    agent public.marketing_agents;
    full_fee integer := public.interview_fee(false);
    discounted integer;
    families jsonb;
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('agents.approve')
       or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;
    if agent_status_fee_impact.kind is null
       or agent_status_fee_impact.kind not in ('switched_off', 'switched_on', 'retired', 'recreated') then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'kind')::text;
    end if;

    select * into agent from public.marketing_agents a where a.id = agent_status_fee_impact.agent_id;
    if not found then
        raise exception 'not_found';
    end if;
    if agent.retired_at is not null
       and (agent_status_fee_impact.kind <> 'recreated' or not public.agent_recreatable(agent)) then
        raise exception 'agent_retired';
    end if;

    discounted := full_fee - public.agent_discount_amount(agent);
    -- Every listed fee moves between the two amounts: the discount goes on
    -- for switching on and recreating, and comes off otherwise.
    select coalesce(jsonb_agg(jsonb_build_object(
            'lead_id', l.id,
            'admission_number', l.admission_number,
            'student_name', l.student_name,
            'class_name', l.class_name::text,
            'contact_name', c.full_name,
            'contact_phone', c.phone,
            'fee_now', case when agent_status_fee_impact.kind in ('switched_on', 'recreated') then full_fee else discounted end,
            'fee_after', case when agent_status_fee_impact.kind in ('switched_on', 'recreated') then discounted else full_fee end
        ) order by l.student_name, l.admission_number, l.id), '[]'::jsonb)
    into families
    from public.agent_fee_change_leads(agent, agent_status_fee_impact.kind) changed (id)
    join public.leads l on l.id = changed.id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
    join public.guardian_contacts c on c.id = l.guardian_contact_id;

    return families;
end;
$function$
;

-- public.bring_up_streams(schedule_year integer, sources uuid[])
CREATE OR REPLACE FUNCTION public.bring_up_streams(schedule_year integer, sources uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        staff uuid := public.current_staff_id();
        source_id uuid;
        source public.streams;
        to_class public.lead_class;
        new_label text;
        made public.streams;
        out_list jsonb := '[]'::jsonb;
        classes public.lead_class[] := array[
            'DAY CARE', 'KG 1', 'KG 2', 'STD 1', 'STD 2', 'STD 3', 'STD 4', 'STD 5', 'STD 6', 'STD 7',
            'FORM 1', 'FORM 2', 'FORM 3', 'FORM 4'
        ]::public.lead_class[];
        touched public.lead_class[] := '{}';
        each_class public.lead_class;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('academic_years.manage') then
            raise exception 'not_permitted';
        end if;
        if public.seat_mode() <> 'named' then
            raise exception 'seat_mode_legacy';
        end if;
        if sources is null or cardinality(sources) = 0 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'sources')::text;
        end if;

        perform 1 from public.fee_schedules f where f.enrollment_year = schedule_year for key share;
        if not found then
            raise exception 'no_schedule';
        end if;
        perform 1 from public.staff_members s where s.id = staff for key share;

        -- School split (ADR 0011): every class it reads from or opens in.
        perform public.require_class_access(s.class_name) from public.streams s where s.id = any (sources);
        perform public.require_class_access(classes[array_position(classes, s.class_name) + 1])
        from public.streams s where s.id = any (sources) and s.class_name <> 'FORM 4';

        perform public.seat_lock();

        foreach source_id in array sources loop
            select * into source from public.streams s where s.id = source_id;
            if not found or source.enrollment_year <> schedule_year - 1 or source.class_name = 'FORM 4'
               or exists (select 1 from public.streams b where b.brought_up_from = source.id) then
                continue;
            end if;
            to_class := classes[array_position(classes, source.class_name) + 1];
            new_label := case
                when public.stream_label_taken(schedule_year, to_class, source.label, source.takes, null)
                    then public.next_stream_label(schedule_year, to_class, source.takes)
                else source.label
            end;

            insert into public.streams (enrollment_year, class_name, label, takes, seats, position, opened_by, brought_up_from)
            values (
                schedule_year, to_class, new_label, source.takes, 0,
                coalesce((select max(s.position) from public.streams s
                          where s.enrollment_year = schedule_year and s.class_name = to_class), 0) + 1,
                staff, source.id
            )
            returning * into made;
            out_list := out_list || public.stream_json(made);
            if not (to_class = any (touched)) then
                touched := touched || to_class;
            end if;
        end loop;

        -- A class that had no streams now has some with 0 seats: its
        -- holders wait until the places are typed.
        foreach each_class in array touched loop
            perform public.reconcile_class_seats(schedule_year, each_class, '{}'::jsonb, 'stream_opened', '{}'::text[]);
        end loop;
        return out_list;
    end;
    $function$
;

-- public.change_marketing_agent_status(agent_id uuid, kind text, reason text)
CREATE OR REPLACE FUNCTION public.change_marketing_agent_status(agent_id uuid, kind text, reason text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    change_id uuid;
    agent public.marketing_agents;
    fee_changes integer;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('agents.approve') then
        raise exception 'not_permitted';
    end if;
    if change_marketing_agent_status.kind is null
       or change_marketing_agent_status.kind not in ('switched_off', 'switched_on', 'retired') then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'kind')::text;
    end if;

    -- School split (ADR 0011): the students whose fee changes, as the change
    -- counts them under the same lock, in a class the caller may see.
    select * into agent from public.marketing_agents a where a.id = change_marketing_agent_status.agent_id for update;
    if found then
        select count(*)::integer into fee_changes
        from public.agent_fee_change_leads(agent, change_marketing_agent_status.kind) x (id)
        join public.leads l on l.id = x.id and l.class_name = any ((select public.staff_classes())::public.lead_class[]);
    end if;

    change_id := public.record_agent_status_change(
        change_marketing_agent_status.agent_id,
        change_marketing_agent_status.kind,
        change_marketing_agent_status.reason
    );

    return fee_changes;
end;
$function$
;

-- public.change_stream(stream_id uuid, label text, seats integer, takes stream_takes, open_takes stream_takes DEFAULT NULL::stream_takes, open_label text DEFAULT NULL::text, open_seats integer DEFAULT NULL::integer, open_request uuid DEFAULT NULL::uuid, raise_stream uuid DEFAULT NULL::uuid, raise_seats integer DEFAULT NULL::integer)
CREATE OR REPLACE FUNCTION public.change_stream(stream_id uuid, label text, seats integer, takes stream_takes, open_takes stream_takes DEFAULT NULL::stream_takes, open_label text DEFAULT NULL::text, open_seats integer DEFAULT NULL::integer, open_request uuid DEFAULT NULL::uuid, raise_stream uuid DEFAULT NULL::uuid, raise_seats integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        clean_label text := nullif(btrim(change_stream.label), '');
        clean_open text := nullif(btrim(change_stream.open_label), '');
        wants_open boolean := change_stream.open_takes is not null or change_stream.open_label is not null
                              or change_stream.open_seats is not null or change_stream.open_request is not null;
        current_stream public.streams;
        raised public.streams;
        opened public.streams;
        staff uuid := public.current_staff_id();
        staying integer;
        raised_placed integer;
        leaving uuid[];
        waited uuid[];
        leaver uuid;
        why text;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('academic_years.manage') then
            raise exception 'not_permitted';
        end if;
        if public.seat_mode() <> 'named' then
            raise exception 'seat_mode_legacy';
        end if;
        if stream_id is null then
            raise exception 'not_found';
        end if;
        if char_length(clean_label) > 20 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'label')::text;
        end if;
        if change_stream.seats is null or change_stream.seats < 0 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'seats')::text;
        end if;
        if change_stream.seats > 50 then
            raise exception 'too_many_seats' using detail = jsonb_build_object('field', 'seats')::text;
        end if;
        if change_stream.takes is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'takes')::text;
        end if;
        if wants_open then
            if change_stream.open_takes is null or change_stream.open_request is null then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'open')::text;
            end if;
            if char_length(clean_open) > 20 then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'open_label')::text;
            end if;
            if change_stream.open_seats is null or change_stream.open_seats < 1 then
                raise exception 'invalid' using detail = jsonb_build_object('field', 'open_seats')::text;
            end if;
            if change_stream.open_seats > 50 then
                raise exception 'too_many_seats' using detail = jsonb_build_object('field', 'open_seats')::text;
            end if;
        end if;
        if (change_stream.raise_stream is null) <> (change_stream.raise_seats is null)
           or change_stream.raise_seats < 0
           or (wants_open and change_stream.raise_stream is not null) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'raise_seats')::text;
        end if;
        if change_stream.raise_seats > 50 then
            raise exception 'too_many_seats' using detail = jsonb_build_object('field', 'raise_seats')::text;
        end if;

        select * into current_stream from public.streams s where s.id = change_stream.stream_id;
        if not found then
            raise exception 'not_found';
        end if;
        -- School split (ADR 0011): a class the caller may not see.
        perform public.require_class_access(current_stream.class_name);
        -- Rows a key check touches come before the seat lock, as edit_stream.
        perform 1 from public.fee_schedules f where f.enrollment_year = current_stream.enrollment_year for key share;
        perform 1 from public.staff_members s where s.id = staff for key share;

        perform public.seat_lock();

        -- Read again after the wait; a stream deleted meanwhile is gone.
        select * into current_stream from public.streams s where s.id = change_stream.stream_id;
        if not found then
            raise exception 'not_found';
        end if;

        -- A retry of a save that opened its stream: everything is done already.
        if wants_open and exists (select 1 from public.streams s where s.request_id = change_stream.open_request) then
            select * into opened from public.streams s where s.request_id = change_stream.open_request;
            return jsonb_build_object(
                'stream', public.stream_json(current_stream),
                'opened', public.stream_json(opened),
                'moved', '[]'::jsonb,
                'seated_from_waiting', 0
            );
        end if;

        if change_stream.raise_stream is not null then
            select * into raised from public.streams s
            where s.id = change_stream.raise_stream
              and s.id <> current_stream.id
              and s.enrollment_year = current_stream.enrollment_year
              and s.class_name = current_stream.class_name;
            if not found then
                raise exception 'not_found';
            end if;
            select count(*) into raised_placed from public.seat_placements p where p.stream_id = raised.id;
            if change_stream.raise_seats < least(raised_placed, raised.seats) then
                raise exception 'below_placed' using detail = jsonb_build_object(
                    'placed', raised_placed, 'least', least(raised_placed, raised.seats), 'stream', 'raise'
                )::text;
            end if;
        end if;

        -- The children placed here: who stays and who has to move.
        -- stream_takes_child is null for a child with no Boy or girl answer
        -- outside a Mixed stream: they move.
        select count(*) filter (where coalesce(public.stream_takes_child(change_stream.takes, l.gender), false)),
               coalesce(array_agg(p.lead_id order by p.lead_id)
                        filter (where not coalesce(public.stream_takes_child(change_stream.takes, l.gender), false)), '{}')
        into staying, leaving
        from public.seat_placements p
        join public.leads l on l.id = p.lead_id
        where p.stream_id = current_stream.id;
        if change_stream.seats < least(staying, current_stream.seats) then
            raise exception 'below_placed' using detail = jsonb_build_object(
                'placed', staying, 'least', least(staying, current_stream.seats)
            )::text;
        end if;

        if public.stream_label_taken(current_stream.enrollment_year, current_stream.class_name, clean_label,
                                     change_stream.takes, current_stream.id) then
            raise exception 'label_taken';
        end if;

        -- Children waiting for a seat in this class now, to count who takes one.
        select coalesce(array_agg(p.lead_id), '{}') into waited
        from public.seat_placements p
        where p.waiting_year = current_stream.enrollment_year and p.waiting_class = current_stream.class_name;

        why := case
            when change_stream.takes <> current_stream.takes then 'stream_takes'
            when wants_open then 'stream_opened'
            else 'seat_freed'
        end;

        update public.streams s
        set label = clean_label, seats = change_stream.seats, takes = change_stream.takes, updated_at = now()
        where s.id = current_stream.id
        returning * into current_stream;

        if wants_open then
            if public.stream_label_taken(current_stream.enrollment_year, current_stream.class_name, clean_open,
                                         change_stream.open_takes, null) then
                raise exception 'label_taken' using detail = jsonb_build_object('field', 'open_label')::text;
            end if;
            insert into public.streams (enrollment_year, class_name, label, takes, seats, position, opened_by, request_id)
            values (
                current_stream.enrollment_year, current_stream.class_name, clean_open, change_stream.open_takes, change_stream.open_seats,
                (select max(s.position) from public.streams s
                 where s.enrollment_year = current_stream.enrollment_year and s.class_name = current_stream.class_name) + 1,
                staff, change_stream.open_request
            )
            returning * into opened;
        end if;

        if raised.id is not null then
            update public.streams s
            set seats = change_stream.raise_seats, updated_at = now()
            where s.id = raised.id;
        end if;

        -- The children the stream no longer takes give their seat back first,
        -- so their history says why. A busy row is left to the sync, which
        -- releases it too and retries.
        foreach leaver in array leaving loop
            if not public.set_seat_placement(leaver, null, null, null, 'stream_takes') then
                perform public.queue_seat_retry(leaver, current_stream.enrollment_year, current_stream.class_name);
            end if;
        end loop;

        perform public.reconcile_class_seats(current_stream.enrollment_year, current_stream.class_name, '{}'::jsonb, why, '{}'::text[]);

        select * into current_stream from public.streams s where s.id = current_stream.id;
        if opened.id is not null then
            select * into opened from public.streams s where s.id = opened.id;
        end if;
        return jsonb_build_object(
            'stream', public.stream_json(current_stream),
            'opened', case when opened.id is null then null else public.stream_json(opened) end,
            'moved', coalesce((
                select jsonb_agg(jsonb_build_object('lead_id', m.lead_id, 'stream_id', p.stream_id) order by m.lead_id)
                from unnest(leaving) as m (lead_id)
                left join public.seat_placements p on p.lead_id = m.lead_id
            ), '[]'::jsonb),
            'seated_from_waiting', (
                select count(*)
                from unnest(waited) as w (lead_id)
                join public.seat_placements p on p.lead_id = w.lead_id
                where p.stream_id is not null
            )
        );
    end;
    $function$
;

-- public.check_in_waiting()
CREATE OR REPLACE FUNCTION public.check_in_waiting()
 RETURNS TABLE(lead_id uuid, admission_number text, student_name text, student_name_key text, class_name text, sent_at timestamp with time zone, sent_on date, form_position integer, family_waiting integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;

        return query
            with created as (
                select distinct on (x.lead_id) x.lead_id, x.submission_key, x.created_at, x.form_position
                from (
                    select (o.value ->> 'lead_id')::uuid as lead_id, s.submission_key, s.created_at, (o.key)::integer as form_position
                    from public.admission_submissions s
                    cross join lateral jsonb_each(s.outcomes) o
                    where o.value ->> 'result' = 'created'
                ) x
                order by x.lead_id, x.created_at
            ),
            waiting as (
                select c.submission_key, c.created_at, c.form_position, l.id, l.admission_number, l.student_name, l.student_name_key, l.class_name
                from created c
                join public.leads l on l.id = c.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
                where l.status = 'Applied' and l.closure is null and not l.current_student
            )
            select
                w.id,
                w.admission_number,
                w.student_name,
                w.student_name_key,
                w.class_name::text,
                w.created_at,
                (w.created_at at time zone 'Africa/Dar_es_Salaam')::date,
                w.form_position,
                (count(*) over (partition by w.submission_key))::integer
            from waiting w;
    end;
    $function$
;

-- public.confirm_current_student_import(schedule_year integer, file_name text, row_count integer, rows jsonb)
CREATE OR REPLACE FUNCTION public.confirm_current_student_import(schedule_year integer, file_name text, row_count integer, rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        staff_id uuid;
        batch_file text := btrim(coalesce(confirm_current_student_import.file_name, ''));
        one_phone text;
        phones text[];
        families uuid[];
        plan jsonb;
        changed jsonb;
        creates integer;
        batch uuid;
        item record;
        contacts jsonb := '{}';
        contact_id uuid;
        new_lead_id uuid;
        new_number text;
        attempt integer;
        broken text;
        made uuid[] := '{}';
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('current_students.manage')
           or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;
        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();
        if batch_file = '' or char_length(batch_file) > 255 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'file_name')::text;
        end if;
        if jsonb_typeof(confirm_current_student_import.rows) is distinct from 'array'
           or confirm_current_student_import.row_count is null
           or confirm_current_student_import.row_count
              not between greatest(jsonb_array_length(confirm_current_student_import.rows), 1) and 1000 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'row_count')::text;
        end if;
        perform public.check_current_student_year(schedule_year);

        perform pg_advisory_xact_lock(hashtextextended('current-student-import', 0));
        -- Every number in the file that reads as a phone, a refused row's
        -- included: a lock too many only waits a little.
        phones := array(
            select distinct public.normalize_phone(r.value ->> 'parent_phone')
            from jsonb_array_elements(confirm_current_student_import.rows) r
            where jsonb_typeof(r.value) = 'object' and public.normalize_phone(r.value ->> 'parent_phone') is not null
            order by 1
        );
        -- The Families those numbers can match, then the numbers: the order
        -- every other save takes them (update_guardian_contact holds a Family
        -- and its contact before the numbers), so the two never wait on each
        -- other. A new contact's match holds a key lock on the Family's contact.
        families := array(
            select distinct coalesce(g.pending_family_match_id, g.id)
            from public.guardian_contacts g
            where (g.phone = any (phones) or g.whatsapp = any (phones))
              and exists (select 1 from public.leads l where l.guardian_contact_id = g.id and l.class_name = any ((select public.staff_classes())::public.lead_class[]))
            order by 1
        );
        perform public.lock_families(families);
        perform 1 from public.guardian_contacts g where g.id = any (families) order by g.id for key share;
        foreach one_phone in array phones loop
            perform pg_advisory_xact_lock(hashtextextended('lead-phone:' || one_phone, 0));
        end loop;

        select coalesce(jsonb_agg(
                   to_jsonb(v) || jsonb_build_object('expected', e.value -> 'expected')
                   order by v.sheet_row), '[]'::jsonb)
        into plan
        from public.current_student_import_verdicts(schedule_year, confirm_current_student_import.rows) v
        join jsonb_array_elements(confirm_current_student_import.rows) e on e.value ->> 'sheet_row' = v.sheet_row::text;

        select coalesce(jsonb_agg(jsonb_build_object('sheet_row', p.value -> 'sheet_row', 'verdict', p.value -> 'verdict')
                   order by (p.value ->> 'sheet_row')::integer), '[]'::jsonb)
        into changed
        from jsonb_array_elements(plan) p
        where p.value -> 'verdict' is distinct from p.value -> 'expected'
           -- A Family found only after its lock was taken is a change too.
           or ((p.value -> 'verdict' -> 'family' ->> 'contact_id') is not null
               and not (p.value -> 'verdict' -> 'family' ->> 'contact_id')::uuid = any (families));
        if jsonb_array_length(changed) > 0 then
            return jsonb_build_object('outcome', 'changed', 'rows', changed);
        end if;

        select count(*) into creates
        from jsonb_array_elements(plan) p
        where p.value -> 'verdict' ->> 'verdict' = 'create';
        if creates = 0 then
            raise exception 'nothing_to_import';
        end if;

        insert into public.import_batches (kind, file_name, imported_by, row_count, created_count, updated_count, skipped_count)
        values ('current_students', batch_file, staff_id, confirm_current_student_import.row_count, creates, 0,
                confirm_current_student_import.row_count - creates)
        returning id into batch;

        perform set_config('app.current_student_path', 'import', true);
        for item in
            select x.*
            from jsonb_to_recordset(plan) as x (
                sheet_row integer, verdict jsonb, from_class public.lead_class, class_name public.lead_class, label text,
                student_name text, name_key text, gender public.student_gender, day_or_boarding public.day_or_boarding,
                parent_name text, parent_phone text
            )
            where x.verdict ->> 'verdict' = 'create'
            order by x.sheet_row
        loop
            -- One new contact for each parent number in the file, the first
            -- row's, waiting on staff when it matches a Family on file. The
            -- file gives no relationship: staff set it on the record.
            contact_id := null;
            if item.parent_phone is not null then
                contact_id := (contacts ->> item.parent_phone)::uuid;
                if contact_id is null then
                    insert into public.guardian_contacts (full_name, phone, whatsapp, origin, pending_family_match_id)
                    values (item.parent_name, item.parent_phone, null, 'front_desk', (item.verdict -> 'family' ->> 'contact_id')::uuid)
                    returning id into contact_id;
                    contacts := contacts || jsonb_build_object(item.parent_phone, contact_id);
                end if;
            end if;

            -- ADMSN- and five random digits, as create_lead draws them. Only
            -- a number already held draws again: any other unique rule broken
            -- is a fault and stops the import.
            for attempt in 1..20 loop
                new_number := 'ADMSN-' || lpad(floor(random() * 100000)::integer::text, 5, '0');
                begin
                    insert into public.leads (
                        admission_number, student_name, class_name, enrollment_year, day_or_boarding, gender,
                        status, guardian_contact_id, import_batch_id,
                        current_student, moved_up_from_class, moved_up_from_label, imported_name_key
                    ) values (
                        new_number, item.student_name, item.class_name, schedule_year, item.day_or_boarding, item.gender,
                        'Interviewed', contact_id, batch,
                        true, item.from_class, item.label, item.name_key
                    )
                    returning id into new_lead_id;
                    exit;
                exception when unique_violation then
                    get stacked diagnostics broken = constraint_name;
                    if broken is distinct from 'leads_admission_number_key' then
                        raise;
                    end if;
                    if attempt = 20 then
                        raise exception 'unavailable';
                    end if;
                end;
            end loop;
            made := made || new_lead_id;
            perform public.queue_seat_sync(new_lead_id, 'current_student');
        end loop;
        perform set_config('app.current_student_path', '', true);

        -- The seats now, under the seat lock, taken last: the commit's own
        -- sync then finds nothing left to do, and the counts below are real.
        perform public.flush_seat_queue();

        return jsonb_build_object(
            'outcome', 'imported',
            'batch_id', batch,
            'created', creates,
            'present', (select count(*) from jsonb_array_elements(plan) p where p.value -> 'verdict' ->> 'verdict' = 'present'),
            'leaves', (select count(*) from jsonb_array_elements(plan) p where p.value -> 'verdict' ->> 'verdict' = 'leaves'),
            'refused', (select count(*) from jsonb_array_elements(plan) p where p.value -> 'verdict' ->> 'verdict' = 'refused'),
            'seated', (select count(*) from public.seat_placements p where p.lead_id = any (made) and p.stream_id is not null),
            'waiting', (select count(*) from public.seat_placements p
                        where p.lead_id = any (made) and p.stream_id is null and p.waiting_class is not null)
        );
    end;
    $function$
;

-- public.create_lead(start_kind text, existing_contact_id uuid, new_contact jsonb, student_details jsonb, visited_on date DEFAULT NULL::date, also_check_phones text[] DEFAULT NULL::text[])
CREATE OR REPLACE FUNCTION public.create_lead(start_kind text, existing_contact_id uuid, new_contact jsonb, student_details jsonb, visited_on date DEFAULT NULL::date, also_check_phones text[] DEFAULT NULL::text[])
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
        -- School split (ADR 0011): staff match only students in a class they
        -- may see; the Admission form, on the server's secret key, matches all.
        seen_classes public.lead_class[] := case when auth.role() = 'authenticated'
            then public.staff_classes() else enum_range(null::public.lead_class) end;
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
          and l.class_name = any (seen_classes)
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
              and l.enrollment_year = student_year
              and l.class_name = any (seen_classes);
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
              and exists (select 1 from public.leads l where l.guardian_contact_id = g.id and l.class_name = any (seen_classes))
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
    $function$
;

-- public.current_student_import_numbers(batch_id uuid)
CREATE OR REPLACE FUNCTION public.current_student_import_numbers(batch_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('current_students.manage')
           or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;
        if not exists (
            select 1 from public.import_batches b
            where b.id = current_student_import_numbers.batch_id and b.kind = 'current_students'
        ) then
            raise exception 'not_found';
        end if;

        return coalesce((
            select jsonb_agg(jsonb_build_object(
                       'lead_id', l.id,
                       'from_class', l.moved_up_from_class,
                       'from_label', l.moved_up_from_label,
                       'class_name', l.class_name,
                       'stream_label', s.label,
                       'seated', p.stream_id is not null,
                       'student_name', l.student_name,
                       'admission_number', l.admission_number,
                       'status', l.status,
                       'withdrawn', l.current_student_withdrawn
                   ) order by l.moved_up_from_class, lower(coalesce(l.moved_up_from_label, '')), l.student_name, l.id)
            from public.leads l
            left join public.seat_placements p on p.lead_id = l.id
            left join public.streams s on s.id = p.stream_id
            where l.import_batch_id = current_student_import_numbers.batch_id and l.current_student
              and l.class_name = any ((select public.staff_classes())::public.lead_class[])
        ), '[]'::jsonb);
    end;
    $function$
;

-- public.current_student_import_verdicts(schedule_year integer, rows jsonb)
CREATE OR REPLACE FUNCTION public.current_student_import_verdicts(schedule_year integer, rows jsonb)
 RETURNS TABLE(sheet_row integer, verdict jsonb, from_class lead_class, class_name lead_class, label text, student_name text, name_key text, gender student_gender, day_or_boarding day_or_boarding, parent_name text, parent_phone text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
        with seen as (
            select (select public.staff_classes())::public.lead_class[] as classes
        ),
        r as materialized (
            -- A row whose class, in the file or moved up to, the caller may
            -- not see is refused as a wrong class, whether or not a student
            -- matches it: the answer tells nothing beyond the file.
            select f.sheet_row, f.from_class, f.class_name, f.label, f.student_name, f.name_key, f.gender, f.day_or_boarding,
                   f.parent_name, f.parent_phone,
                   coalesce(f.refused_field,
                       case when not f.from_class = any (seen.classes) or not f.class_name = any (seen.classes) then 'class' end)
                       as refused_field
            from public.current_student_import_rows(current_student_import_verdicts.rows) f
            cross join seen
        ),
        present as (
            select r.sheet_row, l.id, l.admission_number, l.status, l.class_name
            from r
            cross join lateral (
                select l.id, l.admission_number, l.status::text as status, l.class_name
                from public.leads l
                where r.refused_field is null and r.class_name is not null
                  and l.current_student and not l.current_student_withdrawn
                  and l.enrollment_year = current_student_import_verdicts.schedule_year
                  and l.moved_up_from_class = r.from_class
                  and lower(coalesce(l.moved_up_from_label, '')) = lower(coalesce(r.label, ''))
                  and l.imported_name_key = r.name_key
                limit 1
            ) l
        ),
        creating as (
            select r.*,
                   case when r.parent_phone is not null then min(r.sheet_row) over (partition by r.parent_phone) end as family_row
            from r
            where r.refused_field is null and r.class_name is not null
              and not exists (select 1 from present p where p.sheet_row = r.sheet_row)
        ),
        family as (
            select c.sheet_row, coalesce(m.pending_family_match_id, m.id) as contact_id
            from creating c
            cross join lateral (
                select g.id, g.pending_family_match_id
                from public.guardian_contacts g
                where (g.phone = c.parent_phone or g.whatsapp = c.parent_phone)
                  and exists (select 1 from public.leads l where l.guardian_contact_id = g.id and l.class_name = any ((select public.staff_classes())::public.lead_class[]))
                order by g.pending_family_match_id is not null, g.created_at, g.id
                limit 1
            ) m
            where c.sheet_row = c.family_row
        )
        select r.sheet_row,
            case
                when r.refused_field is not null
                    then jsonb_build_object('verdict', 'refused', 'field', r.refused_field)
                when r.class_name is null
                    then jsonb_build_object('verdict', 'leaves')
                -- The student on file was moved since into a class the caller
                -- may not see: refused like any other row in such a class,
                -- never created again (the one-student-per-row key).
                when p.sheet_row is not null and not p.class_name = any (seen.classes)
                    then jsonb_build_object('verdict', 'refused', 'field', 'class')
                when p.sheet_row is not null
                    then jsonb_build_object('verdict', 'present', 'lead',
                        jsonb_build_object('id', p.id, 'admission_number', p.admission_number, 'status', p.status))
                else jsonb_build_object(
                    'verdict', 'create',
                    'class_name', r.class_name,
                    'label', r.label,
                    'family_row', case when c.family_row <> c.sheet_row then c.family_row end,
                    'family', case when f.contact_id is not null then (
                        select jsonb_build_object('contact_id', g.id, 'full_name', g.full_name)
                        from public.guardian_contacts g where g.id = f.contact_id
                    ) end
                )
            end,
            r.from_class, r.class_name, r.label, r.student_name, r.name_key, r.gender, r.day_or_boarding,
            r.parent_name, r.parent_phone
        from r
        cross join seen
        left join present p on p.sheet_row = r.sheet_row
        left join creating c on c.sheet_row = r.sheet_row
        left join family f on f.sheet_row = c.family_row
        order by r.sheet_row;
    $function$
;

-- public.delete_stream(stream_id uuid)
CREATE OR REPLACE FUNCTION public.delete_stream(stream_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        gone public.streams;
        gone_json jsonb;
        placed integer;
        actor record;
        later record;
        child uuid;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('academic_years.manage') then
            raise exception 'not_permitted';
        end if;
        if public.seat_mode() <> 'named' then
            raise exception 'seat_mode_legacy';
        end if;

        select * into gone from public.streams s where s.id = delete_stream.stream_id;
        if not found then
            raise exception 'not_found';
        end if;
        -- School split (ADR 0011): a class the caller may not see.
        perform public.require_class_access(gone.class_name);
        -- Rows a key check touches come before the seat lock, as change_stream.
        perform 1 from public.fee_schedules f where f.enrollment_year = gone.enrollment_year for key share;
        perform 1 from public.staff_members s where s.id = public.current_staff_id() for key share;

        perform public.seat_lock();

        -- Read again after the wait.
        select * into gone from public.streams s where s.id = delete_stream.stream_id;
        if not found then
            raise exception 'not_found';
        end if;
        select count(*) into placed from public.seat_placements p where p.stream_id = gone.id;
        if placed > 0 then
            raise exception 'not_empty' using detail = jsonb_build_object('placed', placed)::text;
        end if;

        select * into actor from public.audit_actor();
        if actor.kind is null then
            raise exception 'no_audit_actor' using detail = 'streams';
        end if;

        -- Letting go of a request or a lost seat audits a row naming its
        -- child. A payment holds its child and then waits for the seat lock,
        -- and a family's recompute holds one sibling and waits for another,
        -- so this never waits for a child: a busy one refuses the delete, to
        -- try again.
        for child in
            select r.lead_id from public.stream_requests r
            where r.resolved_by_stream_id = gone.id and r.lead_id is not null
            union
            select ls.lead_id from public.lost_seats ls where ls.stream_id = gone.id
        loop
            perform 1 from public.leads l where l.id = child for key share skip locked;
            if not found then
                raise exception 'busy';
            end if;
        end loop;
        -- Nor for a lost seat a clearing holds: busy too.
        if (select count(*) from public.lost_seats ls where ls.stream_id = gone.id)
           <> (select count(*) from (
                   select ls.id from public.lost_seats ls where ls.stream_id = gone.id
                   for no key update skip locked
               ) held) then
            raise exception 'busy';
        end if;

        -- What points at it lets go first (each change audited).
        update public.stream_requests r set resolved_by_stream_id = null where r.resolved_by_stream_id = gone.id;
        update public.lost_seats ls set stream_id = null where ls.stream_id = gone.id;
        update public.streams s set brought_up_from = null, updated_at = now() where s.brought_up_from = gone.id;

        gone_json := public.stream_json(gone);
        insert into public.audit_log (table_name, row_id, lead_id, action, old_values, new_values, scope, actor_kind, actor_staff_id)
        values ('streams', gone.id, null, 'delete', to_jsonb(gone), null, 'payment', actor.kind, actor.staff_id);

        perform set_config('seats.deleting_stream', gone.id::text, true);
        delete from public.streams s where s.id = gone.id;
        perform set_config('seats.deleting_stream', '', true);

        -- Later streams move up, lowest first, so no two share a position.
        for later in
            select s.id from public.streams s
            where s.enrollment_year = gone.enrollment_year and s.class_name = gone.class_name and s.position > gone.position
            order by s.position
        loop
            update public.streams s set position = s.position - 1, updated_at = now() where s.id = later.id;
        end loop;

        -- Nobody sat in it, so nobody moves; a class left with no streams
        -- lets its waiting children go.
        perform public.reconcile_class_seats(gone.enrollment_year, gone.class_name, '{}'::jsonb, 'stream_deleted', '{}'::text[]);
        return gone_json;
    end;
    $function$
;

-- public.edit_stream(stream_id uuid, label text, seats integer)
CREATE OR REPLACE FUNCTION public.edit_stream(stream_id uuid, label text, seats integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        clean_label text := btrim(edit_stream.label);
        current_stream public.streams;
        placed integer;
        least_seats integer;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('academic_years.manage') then
            raise exception 'not_permitted';
        end if;
        if public.seat_mode() <> 'named' then
            raise exception 'seat_mode_legacy';
        end if;
        if clean_label is null or char_length(clean_label) not between 1 and 20 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'label')::text;
        end if;
        if seats is null or seats < 0 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'seats')::text;
        end if;
        if seats > 50 then
            raise exception 'too_many_seats' using detail = jsonb_build_object('field', 'seats')::text;
        end if;

        select * into current_stream from public.streams s where s.id = edit_stream.stream_id;
        if not found then
            raise exception 'not_found';
        end if;
        -- School split (ADR 0011): a class the caller may not see.
        perform public.require_class_access(current_stream.class_name);
        perform 1 from public.fee_schedules f where f.enrollment_year = current_stream.enrollment_year for key share;
        perform 1 from public.staff_members s where s.id = public.current_staff_id() for key share;

        perform public.seat_lock();

        -- Read again after the wait.
        select * into current_stream from public.streams s where s.id = edit_stream.stream_id;
        if not found then
            raise exception 'not_found';
        end if;
        select count(*) into placed from public.seat_placements p where p.stream_id = current_stream.id;
        least_seats := least(placed, current_stream.seats);
        if seats < least_seats then
            raise exception 'below_placed' using detail = jsonb_build_object('placed', placed, 'least', least_seats)::text;
        end if;
        if exists (
            select 1 from public.streams s
            where s.enrollment_year = current_stream.enrollment_year and s.class_name = current_stream.class_name
              and s.id <> current_stream.id
              and lower(s.label) = lower(clean_label)
              and public.stream_takes_range(s.takes) && public.stream_takes_range(current_stream.takes)
        ) then
            raise exception 'label_taken';
        end if;

        update public.streams s
        set label = clean_label, seats = edit_stream.seats, updated_at = now()
        where s.id = current_stream.id
        returning * into current_stream;

        perform public.reconcile_class_seats(current_stream.enrollment_year, current_stream.class_name, '{}'::jsonb, 'seat_freed', '{}'::text[]);
        return public.stream_json(current_stream);
    end;
    $function$
;

-- public.export_leads(filters jsonb, columns text[])
CREATE OR REPLACE FUNCTION public.export_leads(filters jsonb, columns text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        staff_id uuid;
        filter_set jsonb := coalesce(export_leads.filters, '{}'::jsonb);
        unknown text;
        tiers text[];
        query_text text;
        admission text;
        status_filter public.lead_status;
        closure_filter text;
        class_filter public.lead_class;
        year_filter integer;
        link_year integer;
        batch_filter uuid;
        listed uuid[];
        found_ids uuid[];
        found_count integer;
        answer jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;
        select s.id into staff_id from public.staff_members s where s.user_id = auth.uid();

        -- The columns: known, each once, every tier held.
        if export_leads.columns is null or cardinality(export_leads.columns) = 0 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'columns')::text;
        end if;
        select c into unknown from unnest(export_leads.columns) c where public.export_column_tier(c) is null limit 1;
        if found or exists (select 1 from unnest(export_leads.columns) c where c is null) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'columns', 'column', unknown)::text;
        end if;
        if (select count(distinct c) from unnest(export_leads.columns) c) <> cardinality(export_leads.columns) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'columns')::text;
        end if;
        tiers := array(select distinct public.export_column_tier(c) from unnest(export_leads.columns) c);
        if ('contact' = any (tiers) and not public.has_permission('leads.export'))
           or ('full' = any (tiers) and not public.is_super_admin()) then
            raise exception 'not_permitted';
        end if;

        -- The filters.
        if jsonb_typeof(filter_set) is distinct from 'object' then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'filters')::text;
        end if;
        begin
            query_text := nullif(btrim(coalesce(filter_set ->> 'query', '')), '');
            status_filter := (filter_set ->> 'status')::public.lead_status;
            closure_filter := coalesce(filter_set ->> 'closure', 'open');
            class_filter := (filter_set ->> 'class_name')::public.lead_class;
            year_filter := (filter_set ->> 'enrollment_year')::integer;
            link_year := (filter_set ->> 'earlier_link_year')::integer;
            batch_filter := (filter_set ->> 'import_batch_id')::uuid;
            -- The list as filtered now: exactly these applicants, in this order,
            -- and no other filter with them.
            if filter_set ? 'lead_ids' then
                if jsonb_typeof(filter_set -> 'lead_ids') is distinct from 'array'
                   or exists (select 1 from jsonb_object_keys(filter_set) k where k <> 'lead_ids') then
                    raise exception 'invalid';
                end if;
                listed := array(select e::uuid from jsonb_array_elements_text(filter_set -> 'lead_ids') e);
                if array_position(listed, null) is not null then
                    raise exception 'invalid';
                end if;
                closure_filter := 'all';
            end if;
        exception when others then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'filters')::text;
        end;
        if closure_filter not in ('open', 'all', 'Inactive', 'Archived') then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'filters')::text;
        end if;
        admission := case when query_text ~* '^(ADMSN-)?[0-9]{5}$'
            then 'ADMSN-' || substring(query_text from '([0-9]{5})$') end;

        -- The leads, in the screen's order.
        select coalesce(array_agg(l.id order by
                   case when listed is not null then array_position(listed, l.id) end,
                   case when query_text is not null and admission is null then l.closure is not null end,
                   case when query_text is not null and admission is null then l.student_name_key end,
                   case when query_text is null then l.created_at end desc,
                   l.id desc), '{}')
        into found_ids
        from public.leads l
        where not l.current_student
          and l.class_name = any ((select public.staff_classes())::public.lead_class[])
          and (admission is null or l.admission_number = admission)
          and (query_text is null or admission is not null
               or strpos(l.student_name_key, public.normalize_student_name(query_text)) > 0)
          and (query_text is not null or status_filter is null or l.status = status_filter)
          and (query_text is not null
               or closure_filter = 'all'
               or (closure_filter = 'open' and l.closure is null)
               or l.closure::text = closure_filter)
          and (query_text is not null or link_year is null
               or l.id in (select e.id from public.leads_with_earlier_group_link(link_year) e))
          and (class_filter is null or l.class_name = class_filter)
          and (year_filter is null or l.enrollment_year = year_filter)
          and (batch_filter is null or l.import_batch_id = batch_filter)
          and (listed is null or l.id = any (listed));

        found_count := cardinality(found_ids);
        if found_count > 5000 then
            raise exception 'too_many' using detail = jsonb_build_object('row_count', found_count)::text;
        end if;

        with picked as (
            select l.*, ordinal
            from unnest(found_ids) with ordinality as f (id, ordinal)
            join public.leads l on l.id = f.id
        ),
        values_by_lead as (
            select p.ordinal,
                jsonb_build_object(
                    'admission_number', p.admission_number,
                    'student_name', p.student_name,
                    'class_name', p.class_name::text,
                    'enrollment_year', p.enrollment_year,
                    'day_or_boarding', p.day_or_boarding::text,
                    'gender', p.gender::text,
                    'status', p.status::text,
                    'status_since', coalesce((
                        select max(a.created_at) from public.audit_log a
                        where a.table_name = 'leads' and a.row_id = p.id and a.new_values ? 'status'
                    ), p.created_at),
                    'visit_date', p.visit_date,
                    'discount_code', p.referral_code,
                    'discount_holder', (select d.holder_name from public.code_discount(p.referral_code) d),
                    'pre_form_one', coalesce((select f.pre_form_one from public.lead_fee_profiles f where f.lead_id = p.id), false),
                    'imported', p.import_batch_id is not null
                )
                || case when 'contact' = any (tiers) then (
                    select jsonb_build_object(
                        'guardian_name', g.full_name,
                        -- Each child's own relationship (#312).
                        'relationship', case
                            when p.custodian_relationship = 'Other' then p.custodian_relationship_description
                            else p.custodian_relationship::text
                        end,
                        'guardian_phone', g.phone,
                        'guardian_whatsapp', g.whatsapp
                    )
                    from public.guardian_contacts g where g.id = p.guardian_contact_id
                ) else '{}'::jsonb end
                || case when 'full' = any (tiers) then (
                    select jsonb_build_object(
                        'interview_fee_status', i.fee_status::text,
                        'interview_fee_amount', case
                            when i.id is null then null
                            when i.fee_status = 'Paid' then i.locked_amount
                            else public.interview_fee(false) - coalesce((select d.amount_off from public.lead_code_discount(p.referral_code, p.created_at, p.import_batch_id is not null) d), 0)
                        end,
                        'interview_result', i.result::text,
                        'interview_score', i.score,
                        'school_fee', fee.school_fee,
                        'school_fee_paid', (select c.total_paid from public.lead_fee_crossings(p.id) c),
                        'school_fee_discount', case when fee.discount is not null then fee.discount || ' ' || fee.discount_percent || '%' end,
                        'follow_up_notes', (
                            select string_agg(n.comment, ' | ' order by n.entered_at desc)
                            from (
                                select r.comment, r.entered_at from public.follow_up_records r
                                where r.lead_id = p.id and r.comment is not null
                                order by r.entered_at desc limit 5
                            ) n
                        ),
                        'declined_reason', p.declined_reason::text,
                        'declined_explanation', p.declined_explanation,
                        'closure', p.closure::text,
                        'history_count', (select count(*) from public.audit_log a where a.lead_id = p.id)
                    )
                    from (select 1) one
                    left join lateral (
                        select * from public.interviews iv where iv.lead = p.id
                        order by iv.registered_at desc, iv.serial_number desc limit 1
                    ) i on true
                    cross join lateral public.lead_fee_amounts(p.id) fee
                ) else '{}'::jsonb end as all_values
            from picked p
        )
        select coalesce(jsonb_agg((
                   select jsonb_object_agg(c, v.all_values -> c) from unnest(export_leads.columns) c
               ) order by v.ordinal), '[]'::jsonb)
        into answer
        from values_by_lead v;

        insert into public.export_log (exported_by, kind, columns, row_count, filters)
        values (staff_id, 'students', export_leads.columns, found_count,
                case when listed is null then filter_set else jsonb_build_object('lead_count', cardinality(listed)) end);

        return jsonb_build_object('rows', answer, 'row_count', found_count);
    end;
    $function$
;

-- public.fee_impact_families(lead_ids uuid[], fee_now integer, fee_after integer)
CREATE OR REPLACE FUNCTION public.fee_impact_families(lead_ids uuid[], fee_now integer, fee_after integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    select coalesce(jsonb_agg(jsonb_build_object(
            'lead_id', l.id,
            'admission_number', l.admission_number,
            'student_name', l.student_name,
            'class_name', l.class_name::text,
            'contact_name', c.full_name,
            'contact_phone', c.phone,
            'fee_now', fee_impact_families.fee_now,
            'fee_after', fee_impact_families.fee_after
        ) order by l.student_name, l.admission_number, l.id), '[]'::jsonb)
    from public.leads l
    join public.guardian_contacts c on c.id = l.guardian_contact_id
    where l.id = any (fee_impact_families.lead_ids)
      and l.class_name = any ((select public.staff_classes())::public.lead_class[])
      and fee_impact_families.fee_now is distinct from fee_impact_families.fee_after;
$function$
;

-- public.group_invitation_family_count(link_year integer)
CREATE OR REPLACE FUNCTION public.group_invitation_family_count(link_year integer)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
        raise exception 'forbidden';
    end if;

    return (
        select count(distinct l.guardian_contact_id)::integer
        from public.whatsapp_group_invitations i
        cross join lateral unnest(array[i.lead_id] || i.sibling_lead_ids) as x (id)
        join public.leads l on l.id = x.id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
        where i.enrollment_year = group_invitation_family_count.link_year
          and l.enrollment_year = group_invitation_family_count.link_year
    );
end;
$function$
;

-- public.home_admission_years()
CREATE OR REPLACE FUNCTION public.home_admission_years()
 RETURNS TABLE(year integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if not public.has_permission('leads.view') then
        raise exception 'forbidden';
    end if;

    return query
        select distinct l.enrollment_year
        from public.leads l
        where l.enrollment_year is not null
          and l.class_name = any ((select public.staff_classes())::public.lead_class[])
        order by l.enrollment_year desc;
end;
$function$
;

-- public.home_chart_counts(year integer)
CREATE OR REPLACE FUNCTION public.home_chart_counts(year integer)
 RETURNS TABLE(dimension text, bucket text, application_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    begin
        if not public.has_permission('leads.view') then
            raise exception 'forbidden';
        end if;
        if home_chart_counts.year is null then
            raise exception 'invalid';
        end if;

        return query
            with applications as (
                select
                    l.class_name,
                    l.status,
                    to_char(
                        case
                            when l.import_batch_id is not null and l.visit_date is not null then l.visit_date
                            else (l.created_at at time zone 'Africa/Dar_es_Salaam')::date
                        end,
                        'YYYY-MM') as applied_month,
                    case
                        when l.referral_code is not null
                             and exists (select 1 from public.promo_codes p where p.code = l.referral_code)
                            then 'promo_code'
                        when l.referral_code is not null
                            then 'agent_code'
                        when exists (
                            select 1 from public.audit_log a
                            where a.table_name = 'leads'
                              and a.row_id = l.id
                              and a.action = 'insert'
                              and a.actor_kind = 'public_form')
                            then 'admission_form'
                        else 'walk_in'
                    end as source
                from public.leads l
                where l.enrollment_year = home_chart_counts.year
                  and l.class_name = any ((select public.staff_classes())::public.lead_class[])
                  and not l.current_student
            )
            select 'month', a.applied_month, count(*) from applications a group by a.applied_month
            union all
            select 'class', a.class_name::text, count(*) from applications a group by a.class_name
            union all
            select 'status', a.status::text, count(*) from applications a group by a.status
            union all
            select 'source', a.source, count(*) from applications a group by a.source;
    end;
    $function$
;

-- public.interview_release_status(interview_ids uuid[])
CREATE OR REPLACE FUNCTION public.interview_release_status(interview_ids uuid[])
 RETURNS TABLE(interview_id uuid, is_current boolean, result interview_result, score numeric, last_released_at timestamp with time zone, changed_since_sent boolean, ready_to_send boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if not public.has_permission('leads.view') then
        raise exception 'forbidden';
    end if;

    return query
    select
        s.id,
        s.is_current,
        s.result,
        s.score,
        s.released_at,
        s.changed,
        s.is_current
            and s.lead_open
            and s.result is not null
            and s.fee_status = 'Paid'
            and (s.released_at is null or s.changed)
    from (
        select
            i.id,
            i.result,
            i.score,
            i.fee_status,
            cur.id = i.id as is_current,
            l.status <> 'Declined' and l.closure is null as lead_open,
            last.released_at,
            coalesce(
                last.released_at is not null
                and (last.result is distinct from i.result::text or last.score is distinct from i.score),
                false
            ) as changed
        from public.interviews i
        join public.leads l on l.id = i.lead and l.class_name = any ((select public.staff_classes())::public.lead_class[])
        cross join lateral (
            select c.id
            from public.interviews c
            where c.lead = i.lead
            order by c.registered_at desc, c.serial_number desc
            limit 1
        ) cur
        left join lateral (
            select a.created_at as released_at,
                   a.new_values ->> 'result' as result,
                   (a.new_values ->> 'score')::numeric as score
            from public.audit_log a
            where a.lead_id = i.lead
              and a.action = 'result_released'
              and a.scope = 'lead'
              and a.new_values ->> 'interview_id' = i.id::text
            order by a.created_at desc, a.id desc
            limit 1
        ) last on true
        where i.id = any(interview_release_status.interview_ids)
    ) s;
end;
$function$
;

-- public.lead_count(agent marketing_agents)
CREATE OR REPLACE FUNCTION public.lead_count(agent marketing_agents)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
        select count(*)
        from public.agent_for_code(agent.code) a
        join public.leads l on l.referral_code = a.code
        where a.id = agent.id
          and not l.current_student
          and l.class_name = any ((select public.staff_classes())::public.lead_class[])
          and public.has_permission('leads.view');
    $function$
;

-- public.lead_seat_priorities(lead_ids uuid[])
CREATE OR REPLACE FUNCTION public.lead_seat_priorities(lead_ids uuid[])
 RETURNS TABLE(lead_id uuid, priority seat_priority, reached_on date)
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
    if cardinality(lead_ids) > 200 then
        raise exception 'too_many';
    end if;

    return query
    select l.id, seat.priority, seat.reached_on
    from public.leads l
    cross join lateral public.lead_seat_priority(l.id) seat
    where l.id = any (lead_seat_priorities.lead_ids)
      and l.class_name = any ((select public.staff_classes())::public.lead_class[])
      and exists (select 1 from public.school_fee_payments p where p.lead_id = l.id)
      and seat.priority is not null;
end;
$function$
;

-- public.list_promo_codes()
CREATE OR REPLACE FUNCTION public.list_promo_codes()
 RETURNS TABLE(id uuid, code text, name text, note text, amount integer, ends_on date, state text, effective_state text, student_count integer, unpaid_count integer, created_at timestamp with time zone, updated_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;

    return query
    select p.id, p.code, p.name, p.note, p.amount, p.ends_on, p.state, public.effective_state(p),
           (select count(*)::integer from public.leads l where l.referral_code = p.code and l.class_name = any ((select public.staff_classes())::public.lead_class[])),
           (select count(*)::integer from public.leads l
            where l.id = any (public.unpaid_leads_for_codes(array[p.code])) and l.class_name = any ((select public.staff_classes())::public.lead_class[])),
           p.created_at, p.updated_at
    from public.promo_codes p
    order by public.effective_state(p) <> 'active', p.created_at desc, p.id;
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
        -- School split (ADR 0011): the class moved into must be the caller's
        -- too, so a move into the other school needs both schools.
        perform public.require_class_access(new_class);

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

-- public.open_stream(schedule_year integer, class lead_class, label text, takes stream_takes, seats integer, request_id uuid)
CREATE OR REPLACE FUNCTION public.open_stream(schedule_year integer, class lead_class, label text, takes stream_takes, seats integer, request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        clean_label text := nullif(btrim(open_stream.label), '');
        staff uuid := public.current_staff_id();
        made public.streams;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('academic_years.manage') then
            raise exception 'not_permitted';
        end if;
        if public.seat_mode() <> 'named' then
            raise exception 'seat_mode_legacy';
        end if;
        if class is null or takes is null or request_id is null then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'stream')::text;
        end if;
        -- School split (ADR 0011): a class the caller may not see.
        perform public.require_class_access(open_stream.class);
        if char_length(clean_label) > 20 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'label')::text;
        end if;
        if seats is null or seats < 1 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'seats')::text;
        end if;
        if seats > 50 then
            raise exception 'too_many_seats' using detail = jsonb_build_object('field', 'seats')::text;
        end if;

        -- Rows a key check touches come before the seat lock.
        perform 1 from public.fee_schedules f where f.enrollment_year = schedule_year for key share;
        if not found then
            raise exception 'no_schedule';
        end if;
        perform 1 from public.staff_members s where s.id = staff for key share;

        perform public.seat_lock();

        select * into made from public.streams s where s.request_id = open_stream.request_id;
        if found then
            return public.stream_json(made);
        end if;

        if public.stream_label_taken(schedule_year, class, clean_label, open_stream.takes, null) then
            raise exception 'label_taken';
        end if;

        insert into public.streams (enrollment_year, class_name, label, takes, seats, position, opened_by, request_id)
        values (
            schedule_year, class, clean_label, open_stream.takes, open_stream.seats,
            coalesce((select max(s.position) from public.streams s
                      where s.enrollment_year = schedule_year and s.class_name = class), 0) + 1,
            staff, open_stream.request_id
        )
        returning * into made;

        perform public.reconcile_class_seats(schedule_year, class, '{}'::jsonb, 'stream_opened', '{}'::text[]);
        return public.stream_json(made);
    end;
    $function$
;

-- public.pending_discount_requests()
CREATE OR REPLACE FUNCTION public.pending_discount_requests()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('discounts.approve') then
            raise exception 'not_permitted';
        end if;

        return coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', r.id,
                'lead_id', r.lead_id,
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'class_name', l.class_name,
                'enrollment_year', l.enrollment_year,
                'day_or_boarding', l.day_or_boarding,
                'lead_open', l.status <> 'Declined' and l.closure is null,
                'kind', r.kind,
                'note', r.note,
                'requested_at', r.requested_at,
                'requested_by', requester.full_name
            ) order by r.requested_at, r.id)
            from public.discount_requests r
            join public.leads l on l.id = r.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
            left join public.staff_members requester on requester.id = r.requested_by
            where r.state = 'pending' and r.kind <> 'sibling'
        ), '[]'::jsonb);
    end;
    $function$
;

-- public.pending_reopening_request_count()
CREATE OR REPLACE FUNCTION public.pending_reopening_request_count()
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('reopenings.approve')
       or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;

    return (select count(*)::integer from public.reopening_requests r
            join public.leads l on l.id = r.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
            where r.state = 'pending');
end;
$function$
;

-- public.pending_reopening_requests()
CREATE OR REPLACE FUNCTION public.pending_reopening_requests()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if auth.role() is distinct from 'authenticated'
       or not public.has_permission('reopenings.approve')
       or not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;

    return coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', r.id,
            'lead_id', r.lead_id,
            'admission_number', l.admission_number,
            'student_name', l.student_name,
            'status', l.status,
            'closure', l.closure,
            'source', r.source,
            'reason', r.reason,
            'requested_at', r.requested_at,
            'requested_by', requester.full_name
        ) order by r.requested_at, r.id)
        from public.reopening_requests r
        join public.leads l on l.id = r.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
        left join public.staff_members requester on requester.id = r.requested_by
        where r.state = 'pending'
    ), '[]'::jsonb);
end;
$function$
;

-- public.pending_sibling_requests()
CREATE OR REPLACE FUNCTION public.pending_sibling_requests()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('discounts.approve') then
            raise exception 'not_permitted';
        end if;
        return coalesce((
            select jsonb_agg(public.sibling_request_json(r) || jsonb_build_object(
                'admission_number', l.admission_number,
                'student_name', l.student_name,
                'father_full_name', l.father_full_name,
                'class_name', l.class_name,
                'enrollment_year', l.enrollment_year,
                'day_or_boarding', l.day_or_boarding,
                'status', l.status,
                'lead_open', l.status <> 'Declined' and l.closure is null
            ) order by r.requested_at, r.id)
            from public.discount_requests r
            join public.leads l on l.id = r.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
            where r.kind = 'sibling' and r.state = 'pending'
        ), '[]'::jsonb);
    end;
    $function$
;

-- public.re_application_reviewers(re_application_ids uuid[])
CREATE OR REPLACE FUNCTION public.re_application_reviewers(re_application_ids uuid[])
 RETURNS TABLE(re_application_id uuid, reviewer_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
    if not public.has_permission('leads.view') then
        raise exception 'not_permitted';
    end if;

    return query
    select r.id, s.full_name
    from public.re_applications r
    join public.staff_members s on s.id = r.reviewed_by
    where r.id = any (re_application_reviewers.re_application_ids)
      and (r.lead_id is null or exists (select 1 from public.leads l where l.id = r.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])));
end;
$function$
;

-- public.recreate_marketing_agent(agent_id uuid, full_name text, phone text, whatsapp text, email text, reason text)
CREATE OR REPLACE FUNCTION public.recreate_marketing_agent(agent_id uuid, full_name text, phone text, whatsapp text, email text, reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    draft record;
    manager uuid;
    old public.marketing_agents;
    login uuid;
    new_id uuid := gen_random_uuid();
    change_id uuid;
    made record;
    holder public.marketing_agents;
    students integer;
    fee_changes integer;
begin
    if auth.role() is distinct from 'authenticated' or not public.has_permission('agents.approve') then
        raise exception 'not_permitted';
    end if;
    if btrim(coalesce(recreate_marketing_agent.reason, '')) = ''
       or char_length(btrim(recreate_marketing_agent.reason)) > 500 then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'reason')::text;
    end if;
    select * into draft
    from public.agent_draft(
        recreate_marketing_agent.full_name, recreate_marketing_agent.phone, recreate_marketing_agent.whatsapp,
        recreate_marketing_agent.email, null
    );
    select s.id into manager from public.staff_members s where s.user_id = auth.uid();

    perform pg_advisory_xact_lock(hashtextextended('agent-phone:' || draft.agent_phone, 0));
    -- The email before the old record, as an import takes its emails before
    -- the agents it updates. create_agent_record takes it again below.
    if draft.agent_email is not null then
        perform public.lock_login_email(draft.agent_email);
    end if;

    select * into old from public.marketing_agents a where a.id = recreate_marketing_agent.agent_id for update;
    if not found then
        raise exception 'not_found';
    end if;
    if not public.agent_recreatable(old) then
        raise exception 'agent_retired';
    end if;
    login := old.user_id;
    -- School split (ADR 0011): the code's students and those whose fee
    -- changes, as the change counts them, in a class the caller may see.
    select count(*)::integer into students from public.leads l where l.referral_code = old.code and l.class_name = any ((select public.staff_classes())::public.lead_class[]);
    select count(*)::integer into fee_changes
    from public.agent_fee_change_leads(old, 'recreated') x (id)
    join public.leads l on l.id = x.id and l.class_name = any ((select public.staff_classes())::public.lead_class[]);

    -- Retires the old record and detaches its login before the new record
    -- takes the code, the phone and the login.
    change_id := public.record_agent_status_change(old.id, 'recreated', recreate_marketing_agent.reason, new_id);

    begin
        select * into made
        from public.create_agent_record(
            draft.agent_name, draft.agent_phone, draft.agent_whatsapp, draft.agent_email, old.code,
            'Approved', manager, new_id, login, true
        );
    exception when raise_exception then
        if sqlerrm = 'email_taken' then
            raise exception 'email_taken' using detail = public.email_in_use_detail(draft.agent_email, old.id);
        end if;
        raise;
    end;
    if not made.created then
        select * into holder from public.marketing_agents a where a.id = made.existing_agent;
        raise exception 'phone_taken' using detail = public.agent_ref(holder)::text;
    end if;

    return jsonb_build_object(
        'agent', jsonb_build_object('id', new_id, 'full_name', draft.agent_name, 'code', old.code),
        'student_count', students,
        'fee_change_count', fee_changes
    );
end;
$function$
;

-- public.seat_call_queue()
CREATE OR REPLACE FUNCTION public.seat_call_queue()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        orange jsonb;
        lost jsonb;
        sees_money boolean := public.has_permission('payments.view');
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;

        with listed as (
            select o.*, l.admission_number, l.student_name, l.enrollment_year, l.class_name,
                   s.label as stream_label, s.takes as stream_takes,
                   g.full_name as parent_name, g.phone as parent_phone,
                   k.note, k.recorded_at as called_at, k.called_by, m.full_name as called_by_name,
                   fs.first_due
            from (select distinct x.enrollment_year from public.streams x) y
            cross join lateral public.orange_seats(y.enrollment_year, null) o
            join public.leads l on l.id = o.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
            join public.streams s on s.id = o.stream_id
            join public.fee_schedules fs on fs.enrollment_year = s.enrollment_year
            left join public.guardian_contacts g on g.id = l.guardian_contact_id
            left join public.seat_calls k on k.id = o.call_id
            left join public.staff_members m on m.id = k.called_by
            where public.orange_seat_on_follow_ups(o.state, l.closure, o.stream_id)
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
        join public.leads l on l.id = x.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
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
    $function$
;

-- public.set_agent_interview_discount(agent_id uuid, amount integer, reason text)
CREATE OR REPLACE FUNCTION public.set_agent_interview_discount(agent_id uuid, amount integer, reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    staff_id uuid := public.require_discount_codes_manager();
    why text;
    agent public.marketing_agents;
    moved uuid[];
begin
    if set_agent_interview_discount.amount is not null then
        perform public.check_discount_amount(set_agent_interview_discount.amount);
    end if;
    why := public.discount_change_reason(set_agent_interview_discount.reason);

    -- The agent, then the standard amount it may fall back to: a payment
    -- takes them in the same order.
    select * into agent from public.marketing_agents a where a.id = set_agent_interview_discount.agent_id for update;
    if not found then
        raise exception 'not_found';
    end if;
    perform 1 from public.interview_discount_setting s where s.singleton for share;
    if agent.retired_at is not null then
        raise exception 'retired';
    end if;
    if agent.interview_discount is not distinct from set_agent_interview_discount.amount then
        raise exception 'no_change';
    end if;

    moved := public.agent_amount_change_leads(agent, set_agent_interview_discount.amount);

    update public.marketing_agents a
    set interview_discount = set_agent_interview_discount.amount
    where a.id = agent.id;

    insert into public.discount_amount_changes (kind, agent_id, old_value, new_value, reason, changed_by, student_count, lead_ids)
    values (
        'agent', agent.id, agent.interview_discount::text, set_agent_interview_discount.amount::text,
        why, staff_id, cardinality(moved), moved
    );

    return jsonb_build_object('fee_change_count', (select count(*)::integer from public.leads l where l.id = any (moved) and l.class_name = any ((select public.staff_classes())::public.lead_class[])));
end;
$function$
;

-- public.set_promo_code_state(id uuid, state text, reason text)
CREATE OR REPLACE FUNCTION public.set_promo_code_state(id uuid, state text, reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    staff_id uuid := public.require_discount_codes_manager();
    why text;
    promo public.promo_codes;
    moved uuid[] := '{}';
begin
    if set_promo_code_state.state is null or set_promo_code_state.state not in ('active', 'paused', 'ended') then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'state')::text;
    end if;
    why := public.discount_change_reason(set_promo_code_state.reason);

    select * into promo from public.promo_codes p where p.id = set_promo_code_state.id for update;
    if not found then
        raise exception 'not_found';
    end if;
    if promo.state = 'ended' then
        raise exception 'ended';
    end if;
    if promo.state = set_promo_code_state.state then
        raise exception 'no_change';
    end if;

    if public.promo_amount_off(promo.amount, promo.state, promo.ends_on)
       is distinct from public.promo_amount_off(promo.amount, set_promo_code_state.state, promo.ends_on) then
        moved := public.unpaid_promo_leads(promo);
    end if;

    update public.promo_codes p
    set state = set_promo_code_state.state, updated_at = now()
    where p.id = promo.id;

    insert into public.discount_amount_changes (kind, promo_code_id, old_value, new_value, reason, changed_by, student_count, lead_ids)
    values ('promo_state', promo.id, promo.state, set_promo_code_state.state, why, staff_id, cardinality(moved), moved);

    return jsonb_build_object('fee_change_count', (select count(*)::integer from public.leads l where l.id = any (moved) and l.class_name = any ((select public.staff_classes())::public.lead_class[])));
end;
$function$
;

-- public.set_standard_interview_discount(amount integer, reason text)
CREATE OR REPLACE FUNCTION public.set_standard_interview_discount(amount integer, reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    staff_id uuid := public.require_discount_codes_manager();
    why text;
    setting public.interview_discount_setting;
    moved uuid[];
begin
    perform public.check_discount_amount(set_standard_interview_discount.amount);
    why := public.discount_change_reason(set_standard_interview_discount.reason);

    -- Locked, so a payment waits for this change, and two changes take turns.
    select * into setting from public.interview_discount_setting s where s.singleton for update;
    if setting.amount = set_standard_interview_discount.amount then
        raise exception 'no_change';
    end if;

    moved := public.unpaid_leads_for_codes(public.standard_discount_codes());

    update public.interview_discount_setting s
    set amount = set_standard_interview_discount.amount, updated_at = now(), updated_by = staff_id
    where s.id = setting.id;

    insert into public.discount_amount_changes (kind, old_value, new_value, reason, changed_by, student_count, lead_ids)
    values ('standard', setting.amount::text, set_standard_interview_discount.amount::text, why, staff_id, cardinality(moved), moved);

    return jsonb_build_object('fee_change_count', (select count(*)::integer from public.leads l where l.id = any (moved) and l.class_name = any ((select public.staff_classes())::public.lead_class[])));
end;
$function$
;

-- public.sibling_fee_counts(year integer DEFAULT NULL::integer)
CREATE OR REPLACE FUNCTION public.sibling_fee_counts(year integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        edits jsonb;
        kept jsonb;
        no_full jsonb;
        needed jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
            raise exception 'not_permitted';
        end if;

        with made as (
            select e.id, e.lead_id, e.staff_id, e.value, e.reason, e.created_at
            from public.sibling_fee_edits e
            join public.leads l on l.id = e.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
            where sibling_fee_counts.year is null or l.enrollment_year = sibling_fee_counts.year
        )
        select jsonb_build_object(
                   'count', (select count(*) from made),
                   'by_reason', (
                       select jsonb_object_agg(x.reason::text, (select count(*) from made m where m.reason = x.reason))
                       from unnest(enum_range(null::public.sibling_fee_edit_reason)) x(reason)
                   ),
                   'by_staff', coalesce((
                       select jsonb_agg(jsonb_build_object('staff_id', b.staff_id, 'staff_name', b.full_name, 'count', b.n)
                                        order by b.n desc, b.full_name, b.staff_id)
                       from (
                           select m.staff_id, s.full_name, count(*)::integer as n
                           from made m join public.staff_members s on s.id = m.staff_id
                           group by m.staff_id, s.full_name
                       ) b
                   ), '[]'::jsonb),
                   'edits', coalesce((
                       select jsonb_agg(jsonb_build_object(
                                  'edit_id', m.id, 'lead_id', m.lead_id, 'staff_id', m.staff_id,
                                  'value', m.value, 'reason', m.reason, 'created_at', m.created_at
                              ) order by m.created_at desc, m.id)
                       from made m
                   ), '[]'::jsonb)
               )
        into edits;

        with holding as (
            select l.id
            from public.lead_sibling_results r
            join public.leads l on l.id = r.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
            where r.source = 'legacy' and r.result = 'ten'
              and l.status <> 'Declined' and l.closure is null
              and (sibling_fee_counts.year is null or l.enrollment_year = sibling_fee_counts.year)
        )
        select jsonb_build_object(
                   'count', (select count(*) from holding),
                   'lead_ids', coalesce((select jsonb_agg(id order by id) from holding), '[]'::jsonb)
               )
        into kept;

        with alone as (
            select l.id
            from public.lead_sibling_results r
            join public.leads l on l.id = r.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
            left join public.lead_fee_profiles p on p.lead_id = l.id
            cross join lateral public.lead_discount(l.id) d
            where l.status = 'Enrolled' and l.closure is null
              and r.result = 'ten' and r.locked_result = 'ten' and r.source <> 'manual'
              and not coalesce(p.prior_sibling, false)
              and d.discount = 'sibling'
              and cardinality(public.sibling_group_anchors(public.lead_sibling_group(l.id), l.id)) = 0
              and (sibling_fee_counts.year is null or l.enrollment_year = sibling_fee_counts.year)
        )
        select jsonb_build_object(
                   'count', (select count(*) from alone),
                   'lead_ids', coalesce((select jsonb_agg(id order by id) from alone), '[]'::jsonb)
               )
        into no_full;

        with waiting as (
            select d.id, d.lead_id, d.decided_at, l.status <> 'Declined' and l.closure is null as lead_open
            from public.discount_requests d
            join public.leads l on l.id = d.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
            where d.fee_edit = 'needed'
              and (sibling_fee_counts.year is null or l.enrollment_year = sibling_fee_counts.year)
        )
        select jsonb_build_object(
                   'count', (select count(*) from waiting),
                   'requests', coalesce((
                       select jsonb_agg(jsonb_build_object(
                                  'request_id', w.id, 'lead_id', w.lead_id, 'decided_at', w.decided_at, 'lead_open', w.lead_open
                              ) order by w.decided_at, w.id)
                       from waiting w
                   ), '[]'::jsonb)
               )
        into needed;

        return jsonb_build_object(
            'fee_edits', edits,
            'kept_ten', kept,
            'enrolled_ten_no_full', no_full,
            'fee_edit_needed', needed
        );
    end;
    $function$
;

-- public.sibling_lead_counts(year integer DEFAULT NULL::integer)
CREATE OR REPLACE FUNCTION public.sibling_lead_counts(year integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        typo jsonb;
        school jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;

        with confirmed as (
            select m.lead_id, m.group_id, who.actor_staff_id as staff_id, who.created_at as confirmed_at
            from public.sibling_group_members m
            join public.leads l on l.id = m.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
            left join lateral (
                select a.actor_staff_id, a.created_at
                from public.audit_log a
                where a.table_name = 'sibling_group_members'
                  and a.row_id = m.id
                  and a.new_values ->> 'basis' = 'typo_confirmed'
                order by a.created_at desc, a.id desc
                limit 1
            ) who on true
            where m.basis = 'typo_confirmed'
              and (sibling_lead_counts.year is null or l.enrollment_year = sibling_lead_counts.year)
        ),
        by_staff as (
            select c.staff_id, s.full_name, count(*)::integer as n
            from confirmed c
            left join public.staff_members s on s.id = c.staff_id
            group by c.staff_id, s.full_name
        )
        select jsonb_build_object(
                   'count', (select count(*) from confirmed),
                   'by_staff', coalesce((
                       select jsonb_agg(jsonb_build_object('staff_id', b.staff_id, 'staff_name', b.full_name, 'count', b.n)
                                        order by b.n desc, b.full_name nulls last, b.staff_id)
                       from by_staff b
                   ), '[]'::jsonb),
                   'members', coalesce((
                       select jsonb_agg(jsonb_build_object(
                                  'lead_id', c.lead_id, 'group_id', c.group_id,
                                  'staff_id', c.staff_id, 'confirmed_at', c.confirmed_at
                              ) order by c.confirmed_at desc nulls last, c.lead_id)
                       from confirmed c
                   ), '[]'::jsonb)
               )
        into typo;

        with asked as (
            select l.id, l.previous_school_not_known as not_known
            from public.leads l
            where public.previous_school_asked(l.class_name)
              and l.class_name = any ((select public.staff_classes())::public.lead_class[])
              and not l.current_student
              and l.status <> 'Declined' and l.closure is null
              and (l.previous_school_not_known
                   or public.previous_school_answer_missing(l.class_name, l.previous_school_name, l.previous_school_not_known))
              and (sibling_lead_counts.year is null or l.enrollment_year = sibling_lead_counts.year)
        )
        select jsonb_build_object(
                   'count', (select count(*) from asked),
                   'not_known', (select count(*) from asked where not_known),
                   'missing', (select count(*) from asked where not not_known),
                   'not_known_lead_ids', coalesce((select jsonb_agg(id order by id) from asked where not_known), '[]'::jsonb),
                   'missing_lead_ids', coalesce((select jsonb_agg(id order by id) from asked where not not_known), '[]'::jsonb)
               )
        into school;

        return jsonb_build_object('typo_confirmed', typo, 'previous_school', school);
    end;
    $function$
;

-- public.sibling_request_counts(year integer DEFAULT NULL::integer)
CREATE OR REPLACE FUNCTION public.sibling_request_counts(year integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('discounts.approve') then
            raise exception 'not_permitted';
        end if;

        return (
            with waiting as (
                select d.id, d.lead_id, d.requested_at,
                       public.tanzania_today() - (d.requested_at at time zone 'Africa/Dar_es_Salaam')::date as days,
                       l.status <> 'Declined' and l.closure is null as lead_open
                from public.discount_requests d
                join public.leads l on l.id = d.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
                where d.kind = 'sibling' and d.state = 'pending'
                  and (sibling_request_counts.year is null or l.enrollment_year = sibling_request_counts.year)
            )
            select jsonb_build_object('pending', jsonb_build_object(
                       'count', (select count(*) from waiting),
                       'oldest_requested_at', (select min(requested_at) from waiting),
                       'requests', coalesce((
                           select jsonb_agg(jsonb_build_object(
                                      'request_id', w.id, 'lead_id', w.lead_id, 'requested_at', w.requested_at,
                                      'days_waiting', w.days, 'lead_open', w.lead_open
                                  ) order by w.requested_at, w.id)
                           from waiting w
                       ), '[]'::jsonb)
                   ))
        );
    end;
    $function$
;

-- public.staff_bell_counts()
CREATE OR REPLACE FUNCTION public.staff_bell_counts()
 RETURNS TABLE(pending_discounts integer, pending_reopenings integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    is_signed_in boolean := auth.role() is not distinct from 'authenticated';
begin
    return query
    select
        case
            when is_signed_in and public.has_permission('discounts.approve') then
                (select count(*)::integer from public.discount_requests r
                 join public.leads l on l.id = r.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
                 where r.state = 'pending')
        end,
        case
            when is_signed_in and public.has_permission('reopenings.approve') and public.has_permission('leads.view') then
                (select count(*)::integer from public.reopening_requests q
                 join public.leads l on l.id = q.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
                 where q.state = 'pending')
        end;
end;
$function$
;

-- public.stream_seats(stream_id uuid)
CREATE OR REPLACE FUNCTION public.stream_seats(stream_id uuid)
 RETURNS TABLE(seat integer, lead_id uuid, admission_number text, student_name text, kind text, locked boolean, current_student boolean, booked_on date, paid bigint, school_fee integer, over boolean, call_state text, promised_on date, parent_name text, parent_phone text, on_follow_ups boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        names boolean;
        stream public.streams;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
            raise exception 'not_permitted';
        end if;
        select * into stream from public.streams s where s.id = stream_seats.stream_id;
        if not found then
            raise exception 'stream_not_found';
        end if;
        -- School split (ADR 0011): a class the caller may not see.
        perform public.require_class_access(stream.class_name);
        names := public.has_permission('leads.view');

        return query
        with placed as materialized (
            select l.id, l.admission_number, l.student_name, l.current_student, l.guardian_contact_id, l.closure,
                   coalesce(l.current_student, false) and not exists (
                       select 1 from public.lost_seats s
                       where s.lead_id = l.id
                         and s.enrollment_year = l.enrollment_year
                         and s.class_name = l.class_name
                   ) as as_current,
                   p.changed_at as placed_at,
                   exists (
                       select 1 from public.school_fee_payments f
                       where f.lead_id = l.id and f.payment_type <> 'pre_form_one_fee'
                   ) as has_paid
            from public.seat_placements p
            join public.leads l on l.id = p.lead_id
            where p.stream_id = stream_seats.stream_id
        ),
        crossed as (
            select x.id, x.admission_number, x.student_name, x.current_student, x.guardian_contact_id, x.closure,
                   x.as_current, x.placed_at,
                   coalesce(fc.school_fee, fa.school_fee) as school_fee,
                   coalesce(fc.total_paid, 0) as total_paid,
                   case when not fc.has_schedule or fc.payments = 0 then null
                        when fc.full_on is not null then 'Full'
                        when fc.first_on is not null then 'First instalment'
                        when fc.deposit_on is not null then 'Deposit'
                   end as priority,
                   least(fc.deposit_on, fc.first_on, fc.full_on) as booked_on,
                   (select min(e.recorded_at) from public.effective_school_fee_payments(x.id) e
                    where x.has_paid and e.payment_type <> 'pre_form_one_fee') as first_recorded
            from placed x
            left join lateral (
                select c.* from public.lead_fee_crossings(x.id) c where x.has_paid offset 0
            ) fc on true
            left join lateral (
                select a.school_fee from public.lead_fee_amounts(x.id) a where not x.has_paid offset 0
            ) fa on true
        ),
        listed as (
            select x.*,
                   (row_number() over (
                       order by x.as_current desc,
                                x.placed_at,
                                case when not x.as_current then x.booked_on end,
                                case when not x.as_current then x.first_recorded end nulls last,
                                x.admission_number
                   ))::integer as desk
            from crossed x
            where x.priority is not null or x.current_student
        )
        select x.desk,
               x.id,
               x.admission_number,
               case when names then x.student_name end,
               case when x.priority = 'Deposit' then 'booked' when x.priority is null then 'occupied' else 'taken' end,
               coalesce(x.priority = 'Full', false),
               x.current_student,
               x.booked_on,
               x.total_paid::bigint,
               x.school_fee,
               x.desk > public.stream_capacity(stream.seats),
               o.state,
               o.promised_on,
               case when names and x.priority is null then gc.full_name end,
               case when names and x.priority is null then gc.phone end,
               coalesce(public.orange_seat_on_follow_ups(o.state, x.closure, stream.id), false)
        from listed x
        left join public.guardian_contacts gc on gc.id = x.guardian_contact_id
        left join lateral (
            select g.state, g.promised_on
            from public.orange_seats(stream.enrollment_year, x.id) g
            where x.priority is null and g.stream_id = stream.id
            offset 0
        ) o on true
        order by 1;
    end;
    $function$
;

-- public.student_import_verdicts(rows jsonb)
CREATE OR REPLACE FUNCTION public.student_import_verdicts(rows jsonb)
 RETURNS TABLE(sheet_row integer, verdict jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    with r as (
        select * from public.student_import_rows(student_import_verdicts.rows)
    ),
    -- Each row's parent numbers, as student_import_rows compares them: its
    -- own phone and WhatsApp plus the WhatsApp of every row with the same
    -- phone (#284).
    numbers as (
        select k.sheet_row, array_agg(k.number) as numbers
        from (
            select r.sheet_row, r.phone as number from r where r.phone is not null
            union
            select r.sheet_row, r.whatsapp from r where r.whatsapp is not null
            union
            select r.sheet_row, o.whatsapp from r join r o on o.phone = r.phone where o.whatsapp is not null
        ) k
        group by k.sheet_row
    ),
    present as (
        select r.sheet_row, l.id, l.admission_number, l.status
        from r
        join numbers n on n.sheet_row = r.sheet_row
        cross join lateral (
            select l.id, l.admission_number, l.status::text as status
            from public.leads l
            join public.guardian_contacts g on g.id = l.guardian_contact_id
            where r.refused_field is null
              and l.student_name_key = r.name_key
              and l.class_name = any ((select public.staff_classes())::public.lead_class[])
              and (g.phone = any (n.numbers) or g.whatsapp = any (n.numbers))
            order by l.created_at, l.id
            limit 1
        ) l
    ),
    -- The rows that create a lead, and the first such row for each phone.
    creating as (
        select r.*, min(r.sheet_row) over (partition by r.phone) as family_row
        from r
        where r.refused_field is null
          and not exists (select 1 from present p where p.sheet_row = r.sheet_row)
    ),
    -- A known Family for the group's first row, as create_lead picks one: a
    -- contact with children, a settled one before one still waiting on staff,
    -- then the oldest; a contact still waiting points at its Family.
    family as (
        select c.sheet_row, coalesce(m.pending_family_match_id, m.id) as contact_id
        from creating c
        cross join lateral (
            select g.id, g.pending_family_match_id
            from public.guardian_contacts g
            where (g.phone in (c.phone, c.whatsapp) or g.whatsapp in (c.phone, c.whatsapp))
              and exists (select 1 from public.leads l where l.guardian_contact_id = g.id and l.class_name = any ((select public.staff_classes())::public.lead_class[]))
            order by g.pending_family_match_id is not null, g.created_at, g.id
            limit 1
        ) m
        where c.sheet_row = c.family_row
    )
    select r.sheet_row,
        case
            when r.refused_field is not null
                then jsonb_build_object('verdict', 'refused', 'field', r.refused_field)
            when p.sheet_row is not null
                then jsonb_build_object('verdict', 'present', 'lead',
                    jsonb_build_object('id', p.id, 'admission_number', p.admission_number, 'status', p.status))
            else jsonb_build_object(
                'verdict', case when f.contact_id is not null then 'joins_family' else 'create' end,
                'family_row', case when c.family_row <> c.sheet_row then c.family_row end,
                'family', case when f.contact_id is not null then (
                    select jsonb_build_object('contact_id', g.id, 'full_name', g.full_name)
                    from public.guardian_contacts g where g.id = f.contact_id
                ) end,
                'unknown_code', r.referral_code is not null
                    and not exists (select 1 from public.code_discount(r.referral_code))
            )
        end
    from r
    left join present p on p.sheet_row = r.sheet_row
    left join creating c on c.sheet_row = r.sheet_row
    left join family f on f.sheet_row = c.family_row
    order by r.sheet_row;
$function$
;

-- public.update_promo_code(id uuid, name text, amount integer, ends_on date, note text, reason text)
CREATE OR REPLACE FUNCTION public.update_promo_code(id uuid, name text, amount integer, ends_on date, note text, reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    staff_id uuid := public.require_discount_codes_manager();
    clean_name text := public.promo_code_name(update_promo_code.name);
    clean_note text := public.promo_code_note(update_promo_code.note);
    why text;
    promo public.promo_codes;
    moved uuid[] := '{}';
    fee_count integer;
begin
    perform public.check_discount_amount(update_promo_code.amount);

    select * into promo from public.promo_codes p where p.id = update_promo_code.id for update;
    if not found then
        raise exception 'not_found';
    end if;
    if promo.state = 'ended' then
        raise exception 'ended';
    end if;
    if update_promo_code.ends_on is distinct from promo.ends_on
       and update_promo_code.ends_on is not null
       and update_promo_code.ends_on < public.tanzania_today() then
        raise exception 'invalid' using detail = jsonb_build_object('field', 'ends_on')::text;
    end if;
    if (clean_name, clean_note, update_promo_code.amount, update_promo_code.ends_on)
       is not distinct from (promo.name, promo.note, promo.amount, promo.ends_on) then
        raise exception 'no_change';
    end if;
    if update_promo_code.amount is distinct from promo.amount or update_promo_code.ends_on is distinct from promo.ends_on then
        why := public.discount_change_reason(update_promo_code.reason);
    end if;

    if public.promo_amount_off(promo.amount, promo.state, promo.ends_on)
       is distinct from public.promo_amount_off(update_promo_code.amount, promo.state, update_promo_code.ends_on) then
        moved := public.unpaid_promo_leads(promo);
    end if;
    fee_count := (select count(*)::integer from public.leads l where l.id = any (moved) and l.class_name = any ((select public.staff_classes())::public.lead_class[]));

    update public.promo_codes p
    set name = clean_name, note = clean_note, amount = update_promo_code.amount,
        ends_on = update_promo_code.ends_on, updated_at = now()
    where p.id = promo.id;

    -- One history row per amount change, the fee count on the first.
    if update_promo_code.amount is distinct from promo.amount then
        insert into public.discount_amount_changes (kind, promo_code_id, old_value, new_value, reason, changed_by, student_count, lead_ids)
        values ('promo_amount', promo.id, promo.amount::text, update_promo_code.amount::text, why, staff_id, cardinality(moved), moved);
        moved := '{}';
    end if;
    if update_promo_code.ends_on is distinct from promo.ends_on then
        insert into public.discount_amount_changes (kind, promo_code_id, old_value, new_value, reason, changed_by, student_count, lead_ids)
        values ('promo_ends', promo.id, promo.ends_on::text, update_promo_code.ends_on::text, why, staff_id, cardinality(moved), moved);
    end if;

    return jsonb_build_object('fee_change_count', fee_count);
end;
$function$
;

-- public.year_seat_figures(schedule_year integer)
CREATE OR REPLACE FUNCTION public.year_seat_figures(schedule_year integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        out_classes jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
            raise exception 'not_permitted';
        end if;

        with holders as materialized (
            select h.lead_id, h.class_name, h.priority, p.stream_id
            from public.ranked_seat_holders(schedule_year, null) h
            left join public.seat_placements p on p.lead_id = h.lead_id
            where h.class_name = any ((select public.staff_classes())::public.lead_class[])
        ),
        by_stream as (
            select x.stream_id,
                   count(*) filter (where x.priority = 'Full') as full_count,
                   count(*) filter (where x.priority = 'First instalment') as first_count,
                   count(*) filter (where x.priority = 'Deposit') as deposit_count,
                   count(*) filter (where x.priority is null) as occupied_count
            from holders x
            where x.stream_id is not null
            group by x.stream_id
        ),
        by_class as (
            select x.class_name,
                   count(*) filter (where x.priority = 'Full') as full_count,
                   count(*) filter (where x.priority = 'First instalment') as first_count,
                   count(*) filter (where x.priority = 'Deposit') as deposit_count,
                   count(*) filter (where x.priority is null) as occupied_count,
                   count(*) filter (where x.stream_id is null) as waiting_count
            from holders x
            group by x.class_name
        ),
        counted as (
            select s.*, n.placed,
                   greatest(public.stream_capacity(s.seats) - n.placed, 0) as free,
                   greatest(n.placed - public.stream_capacity(s.seats), 0) as over
            from public.streams s
            cross join lateral (
                select count(*)::integer as placed from public.seat_placements p where p.stream_id = s.id
            ) n
            where s.enrollment_year = schedule_year
              and s.class_name = any ((select public.staff_classes())::public.lead_class[])
        ),
        stream_rows as (
            select s.class_name,
                   jsonb_agg(jsonb_build_object(
                       'id', s.id, 'label', s.label, 'takes', s.takes, 'seats', s.seats, 'position', s.position,
                       'full', coalesce(b.full_count, 0),
                       'first_instalment', coalesce(b.first_count, 0),
                       'deposit', coalesce(b.deposit_count, 0),
                       'occupied', coalesce(b.occupied_count, 0),
                       'free', s.free,
                       'over', s.over
                   ) order by s.position) as streams,
                   sum(s.over)::integer as over
            from counted s
            left join by_stream b on b.stream_id = s.id
            group by s.class_name
        ),
        classes as (
            select class_name from stream_rows
            union
            select class_name from holders
        )
        select coalesce(jsonb_agg(jsonb_build_object(
                   'class_name', c.class_name,
                   'streams', coalesce(r.streams, '[]'::jsonb),
                   'full', coalesce(k.full_count, 0),
                   'first_instalment', coalesce(k.first_count, 0),
                   'deposit', coalesce(k.deposit_count, 0),
                   'occupied', coalesce(k.occupied_count, 0),
                   'over', coalesce(r.over, 0),
                   'waiting', case when r.streams is null then 0 else coalesce(k.waiting_count, 0) end
               ) order by c.class_name), '[]'::jsonb)
        into out_classes
        from classes c
        left join stream_rows r on r.class_name = c.class_name
        left join by_class k on k.class_name = c.class_name;

        return jsonb_build_object('enrollment_year', schedule_year, 'classes', out_classes);
    end;
    $function$
;

-- public.year_stream_children(schedule_year integer)
CREATE OR REPLACE FUNCTION public.year_stream_children(schedule_year integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        out_children jsonb := '[]'::jsonb;
        each_class public.lead_class;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('academic_years.manage') then
            raise exception 'not_permitted';
        end if;

        for each_class in
            select distinct s.class_name from public.streams s
            where s.enrollment_year = schedule_year and s.class_name = any ((select public.staff_classes())::public.lead_class[])
            order by 1
        loop
            out_children := out_children || coalesce((
                select jsonb_agg(jsonb_build_object(
                           'lead_id', l.id,
                           'student_name', case when public.has_permission('leads.view') then l.student_name end,
                           'admission_number', l.admission_number, 'old_label', l.moved_up_from_label,
                           'current_student', l.current_student, 'gender', l.gender,
                           'class_name', s.class_name, 'stream_id', s.id, 'rank', h.place
                       ) order by h.place nulls last, l.id)
                from public.streams s
                join public.seat_placements p on p.stream_id = s.id
                join public.leads l on l.id = p.lead_id
                left join public.class_seat_holders(schedule_year, each_class) h on h.lead_id = l.id
                where s.enrollment_year = schedule_year and s.class_name = each_class
            ), '[]'::jsonb);
        end loop;
        return out_children;
    end;
    $function$
;

-- public.year_streams(schedule_year integer)
CREATE OR REPLACE FUNCTION public.year_streams(schedule_year integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
        sees_names boolean;
        out_classes jsonb;
    begin
        if auth.role() is distinct from 'authenticated' or not public.has_permission('payments.view') then
            raise exception 'not_permitted';
        end if;
        sees_names := public.has_permission('leads.view');

        with year_list as materialized (
            select s.id, s.label, s.takes, s.seats, s.position, s.brought_up_from, s.class_name,
                   coalesce(n.placed, 0) as placed, coalesce(n.boys, 0) as boys, coalesce(n.girls, 0) as girls
            from public.streams s
            left join (
                select p.stream_id,
                       count(*)::integer as placed,
                       count(*) filter (where l.gender = 'Boy') as boys,
                       count(*) filter (where l.gender = 'Girl') as girls
                from public.seat_placements p
                join public.streams ps on ps.id = p.stream_id
                join public.leads l on l.id = p.lead_id
                where ps.enrollment_year = year_streams.schedule_year
                group by p.stream_id
            ) n on n.stream_id = s.id
            where s.enrollment_year = year_streams.schedule_year
              and s.class_name = any ((select public.staff_classes())::public.lead_class[])
        ),
        -- The year's seat holders not in a stream, ranked within their class.
        waiting as materialized (
            select h.lead_id, h.class_name, h.gender, h.priority, h.reached_on, h.place,
                   l.admission_number, l.student_name, l.current_student, l.moved_up_from_label
            from public.ranked_seat_holders(year_streams.schedule_year, null) h
            join public.leads l on l.id = h.lead_id and l.class_name = any ((select public.staff_classes())::public.lead_class[])
            left join public.seat_placements p on p.lead_id = h.lead_id
            where p.stream_id is null
        ),
        -- free_seats_after_waiting only where a child waits and a stream has
        -- a free seat. With nobody waiting it would give each stream its
        -- places minus its children; with no free seat, waiting children
        -- take none, so nothing is free either way.
        class_list as materialized (
            select c.class_name,
                   case when exists (select 1 from waiting w where w.class_name = c.class_name)
                         and exists (
                             select 1 from year_list y
                             where y.class_name = c.class_name and public.stream_capacity(y.seats) - y.placed > 0
                         )
                        then public.free_seats_after_waiting(year_streams.schedule_year, c.class_name, null, false)
                   end as after_waiting
            from (select distinct y.class_name from year_list y) c
        ),
        free as (
            select y.class_name, y.takes,
                   case when c.after_waiting is null then public.stream_capacity(y.seats) - y.placed
                        else (c.after_waiting ->> y.id::text)::integer
                   end as free
            from year_list y
            join class_list c on c.class_name = y.class_name
        )
        select coalesce(jsonb_agg(jsonb_build_object(
                   'class_name', c.class_name,
                   'streams', (
                       select coalesce(jsonb_agg(jsonb_build_object(
                                  'id', y.id, 'label', y.label, 'takes', y.takes, 'seats', y.seats, 'position', y.position,
                                  'brought_up_from', y.brought_up_from,
                                  'placed', y.placed,
                                  'over', greatest(y.placed - public.stream_capacity(y.seats), 0),
                                  'boys', y.boys,
                                  'girls', y.girls
                              ) order by y.position), '[]'::jsonb)
                       from year_list y
                       where y.class_name = c.class_name
                   ),
                   'free_for_boy', exists (
                       select 1 from free f
                       where f.class_name = c.class_name and public.stream_takes_child(f.takes, 'Boy') and f.free > 0
                   ),
                   'free_for_girl', exists (
                       select 1 from free f
                       where f.class_name = c.class_name and public.stream_takes_child(f.takes, 'Girl') and f.free > 0
                   ),
                   'free_for_any', exists (
                       select 1 from free f where f.class_name = c.class_name and f.free > 0
                   ),
                   'waiting', (
                       select coalesce(jsonb_agg(jsonb_build_object(
                                  'lead_id', w.lead_id, 'admission_number', w.admission_number,
                                  'student_name', case when sees_names then w.student_name end,
                                  'gender', w.gender, 'priority', w.priority, 'reached_on', w.reached_on, 'rank', w.place,
                                  'current_student', w.current_student, 'old_label', w.moved_up_from_label,
                                  'lost', exists (
                                      select 1 from public.lost_seats ls
                                      where ls.lead_id = w.lead_id and ls.cleared_at is null
                                        and ls.enrollment_year = year_streams.schedule_year and ls.class_name = c.class_name
                                  )
                              ) order by w.place), '[]'::jsonb)
                       from waiting w
                       where w.class_name = c.class_name
                   )
               ) order by c.class_name), '[]'::jsonb)
        into out_classes
        from class_list c;

        return jsonb_build_object(
            'mode', public.seat_mode(),
            'enrollment_year', schedule_year,
            'classes', out_classes,
            'requests', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'id', r.id, 'class_name', r.class_name, 'need', r.need,
                    'lead_id', r.lead_id,
                    'student_name', case when sees_names then l.student_name end,
                    'requested_by_name', s.full_name, 'requested_by_role', ro.name,
                    'requested_at', r.requested_at, 'resolved_at', r.resolved_at,
                    'resolved_by_stream_id', r.resolved_by_stream_id
                ) order by r.resolved_at nulls first, r.requested_at)
                from public.stream_requests r
                join public.staff_members s on s.id = r.requested_by
                left join public.roles ro on ro.id = s.role_id
                left join public.leads l on l.id = r.lead_id
                where r.enrollment_year = schedule_year
                  and r.class_name = any ((select public.staff_classes())::public.lead_class[])
                  -- A request naming a student keeps the class it was made for;
                  -- the student may have moved since into the other school.
                  and (r.lead_id is null or l.class_name = any ((select public.staff_classes())::public.lead_class[]))
            ), '[]'::jsonb)
        );
    end;
    $function$
;
