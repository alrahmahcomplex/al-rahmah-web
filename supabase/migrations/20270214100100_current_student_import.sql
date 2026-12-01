-- Current students: the import (#581, slice B1b; B1a is 20270212100100,
-- which made the record, the Occupied seat and the guards). Decision
-- record: ADR 0009.
--
-- No screen calls any of this yet (slice B2), so nothing staff see changes.
--
-- 1. import_batches takes the kind `current_students`; staff with
--    leads.view read those batches, and import_batch_importers names who
--    ran one.
-- 2. Reading a file: class_after (one class up; FORM 4 leaves),
--    check_current_student_year (the Current admission year or later, with
--    a Fee schedule), current_student_import_rows (each row cleaned, with
--    the field that refuses it) and current_student_import_verdicts
--    (refused, leaves, present, create).
-- 3. check_current_student_import(year, rows): the verdicts and a forecast
--    of desks by class; saves nothing.
--    confirm_current_student_import(year, file_name, row_count, rows): all
--    or nothing, one import at a time, the verdicts read again under the
--    lock, the seats synced before it counts them.
--    withdraw_current_student_import(batch): declines every student of an
--    import who has not paid; their rows stop counting as on file, they
--    leave the parents the file gave them, and a family that waited on such
--    a parent becomes a Family of its own.
--    current_student_import_numbers(batch): the new Admission Numbers.
--    All four need current_students.manage and leads.view.
-- 4. raise_reopening_request refuses a withdrawn import's student.
--    free_seats_after_waiting gains a form that asks as a current
--    student: stream_fit uses it for a current student asking about their
--    own seat, and the import's check for the students it would create.
--    A withdrawal closes the pending reopening requests of its students.
--
-- Who a row is: the year, the class and the stream label in the file
-- (capitals aside) and the name. B1a's unique index
-- leads_current_student_identity_key holds it.
--
-- Refusal codes: not_permitted, invalid (year, rows, sheet_row, file_name,
-- row_count), no_schedule, nothing_to_import, not_found,
-- nothing_to_withdraw, unavailable.
--
-- One block: any failure leaves the database as it was. It changes no
-- column of any table: one check constraint and one policy on
-- import_batches are replaced, and the rest is functions.
--
-- Rollback: a new migration putting import_batch_importers,
-- raise_reopening_request and free_seats_after_waiting back as
-- 20261204130500, 20261019800300 and 20270212100100 made them, dropping
-- the functions added here, then (only while no batch of the kind exists)
-- putting the kind check and the policy back to ('agents', 'students').

do $migration$
begin
    perform public.set_audit_actor('system');

    -- -----------------------------------------------------------------------
    -- 1. The batch kind, and who reads it.
    -- -----------------------------------------------------------------------

    alter table public.import_batches drop constraint import_batches_kind_check;
    alter table public.import_batches add constraint import_batches_kind_check
        check (kind in ('agents', 'students', 'current_students'));

    -- The kind list stays, so a future kind is not readable by default.
    drop policy "Staff who may view leads read imports" on public.import_batches;
    create policy "Staff who may view leads read imports"
        on public.import_batches for select
        to authenticated
        using (kind in ('agents', 'students', 'current_students') and (select public.has_permission('leads.view')));

    -- -----------------------------------------------------------------------
    -- 2. Reading a file's rows.
    -- -----------------------------------------------------------------------

    -- The class a student of `class` is in the year after: one up, KG 2 to
    -- STD 1 and STD 7 to FORM 1 included (owner, 2026-11-30). Null for FORM 4,
    -- which leaves the school.
    create function public.class_after(class public.lead_class)
    returns public.lead_class
    language sql
    immutable
    set search_path = ''
    as $fn$
        select (enum_range(null::public.lead_class))[array_position(enum_range(null::public.lead_class), class_after.class) + 1];
    $fn$;
    revoke execute on function public.class_after(public.lead_class) from public, anon, authenticated, service_role;

    -- The year an import may fill: the Current admission year or a later one,
    -- with a Fee schedule. Raises `invalid` (year) or `no_schedule`.
    create function public.check_current_student_year(schedule_year integer)
    returns void
    language plpgsql
    stable
    set search_path = ''
    as $fn$
    declare
        today date := public.tanzania_today();
        -- The school's current admission year (lib/school-calendar.ts, currentAdmissionYear).
        current_year integer := date_part('year', today)::integer + case when date_part('month', today) >= 6 then 1 else 0 end;
    begin
        if schedule_year is null or schedule_year < current_year then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'year')::text;
        end if;
        if not exists (select 1 from public.fee_schedules s where s.enrollment_year = schedule_year) then
            raise exception 'no_schedule';
        end if;
    end;
    $fn$;
    revoke execute on function public.check_current_student_year(integer) from public, anon, authenticated, service_role;

    -- A file's rows, cleaned, each with the field that refuses it, if any.
    -- A row: sheet_row, class, stream, first_name, middle_name, last_name,
    -- gender, day_or_boarding, parent_name, parent_phone, as text from the
    -- file. The class is the student's class now; `class_name` is the class
    -- they move up to, null for FORM 4. Names are stored in capitals. An empty
    -- Day or boarding is Day. A parent is a name with a phone number, or
    -- neither. Two rows with the same class, stream and name are both refused
    -- (`duplicate`): they would be one student.
    create function public.current_student_import_rows(rows jsonb)
    returns table (
        sheet_row integer,
        from_class public.lead_class,
        class_name public.lead_class,
        label text,
        student_name text,
        name_key text,
        gender public.student_gender,
        day_or_boarding public.day_or_boarding,
        parent_name text,
        parent_phone text,
        refused_field text
    )
    language plpgsql
    stable
    set search_path = ''
    as $fn$
    #variable_conflict use_column
    begin
        if jsonb_typeof(current_student_import_rows.rows) is distinct from 'array'
           or jsonb_array_length(current_student_import_rows.rows) > 1000 then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'rows')::text;
        end if;
        if exists (
            select 1 from jsonb_array_elements(current_student_import_rows.rows) r
            where jsonb_typeof(r) is distinct from 'object'
               or jsonb_typeof(r -> 'sheet_row') is distinct from 'number'
               or (r ->> 'sheet_row') !~ '^[0-9]{1,7}$'
               or (r ->> 'sheet_row')::integer < 2
        ) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'sheet_row')::text;
        end if;
        if exists (
            select 1 from jsonb_array_elements(current_student_import_rows.rows) r group by r ->> 'sheet_row' having count(*) > 1
        ) then
            raise exception 'invalid' using detail = jsonb_build_object('field', 'sheet_row')::text;
        end if;

        return query
        with read as (
            select (r ->> 'sheet_row')::integer as sheet_row,
                   upper(public.clean_name_part(r ->> 'class')) as class_text,
                   public.clean_name_part(r ->> 'stream') as label,
                   r ->> 'first_name' as first_raw,
                   r ->> 'middle_name' as middle_raw,
                   r ->> 'last_name' as last_raw,
                   lower(coalesce(public.clean_name_part(r ->> 'gender'), '')) as gender_text,
                   lower(coalesce(public.clean_name_part(r ->> 'day_or_boarding'), '')) as boarding_text,
                   upper(public.clean_name_part(r ->> 'parent_name')) as parent_name,
                   public.clean_name_part(r ->> 'parent_phone') as phone_raw
            from jsonb_array_elements(current_student_import_rows.rows) r
        ),
        named as (
            select x.*,
                   (select e.enumlabel::public.lead_class from pg_catalog.pg_enum e
                    where e.enumtypid = 'public.lead_class'::regtype and e.enumlabel = x.class_text) as from_class,
                   public.name_part(x.first_raw) as first_part,
                   public.name_part(x.middle_raw) as middle_part,
                   public.name_part(x.last_raw) as last_part,
                   public.normalize_phone(x.phone_raw) as phone
            from read x
        ),
        checked as (
            select n.*,
                   concat_ws(' ', n.first_part, n.middle_part, n.last_part) as full_name,
                   case
                       when n.from_class is null then 'class'
                       -- FORM 4 leaves: nothing else in the row is read.
                       when n.from_class = 'FORM 4' then null
                       when char_length(n.label) > 20 then 'stream'
                       when n.first_part is null then 'first_name'
                       when n.middle_part is null and public.clean_name_part(n.middle_raw) is not null then 'middle_name'
                       when n.last_part is null then 'last_name'
                       when char_length(concat_ws(' ', n.first_part, n.middle_part, n.last_part)) > 200 then 'first_name'
                       when n.gender_text not in ('boy', 'girl') then 'gender'
                       when n.boarding_text not in ('', 'day', 'boarding') then 'day_or_boarding'
                       when n.parent_name is null and n.phone_raw is not null then 'parent_name'
                       when n.parent_name is not null and (n.parent_name !~ '[[:alpha:]]' or char_length(n.parent_name) > 100) then 'parent_name'
                       when n.parent_name is not null and n.phone is null then 'parent_phone'
                   end as problem
            from named n
        ),
        keyed as (
            select c.*,
                   public.normalize_student_name(c.full_name) as name_key,
                   count(*) filter (where c.problem is null and c.from_class <> 'FORM 4')
                       over (partition by c.from_class, lower(coalesce(c.label, '')), public.normalize_student_name(c.full_name)) as same
            from checked c
        )
        select k.sheet_row,
               k.from_class,
               public.class_after(k.from_class),
               k.label,
               k.full_name,
               k.name_key,
               case k.gender_text when 'boy' then 'Boy'::public.student_gender when 'girl' then 'Girl'::public.student_gender end,
               case k.boarding_text when 'boarding' then 'Boarding'::public.day_or_boarding else 'Day'::public.day_or_boarding end,
               k.parent_name,
               k.phone,
               case
                   when k.problem is not null then k.problem
                   when k.from_class <> 'FORM 4' and k.same > 1 then 'duplicate'
               end
        from keyed k
        order by k.sheet_row;
    end;
    $fn$;
    revoke execute on function public.current_student_import_rows(jsonb) from public, anon, authenticated, service_role;

    -- What the import would do with each row in `schedule_year`, beside the
    -- row as read (one read of the file serves the check and the import):
    --   refused   the field that refuses it;
    --   leaves    FORM 4: nothing is created;
    --   present   a current student with this year, class and stream in the
    --             file, and name is on file already, a removed one included.
    --             The rows of a withdrawn import do not count;
    --   create    a new current student in `class_name`, with the Family the
    --             parent's number matches (as the applicants' import matches
    --             one: a contact with children, a settled one first, then the
    --             oldest), and `family_row` when an earlier row of the file
    --             names the same parent.
    create function public.current_student_import_verdicts(schedule_year integer, rows jsonb)
    returns table (
        sheet_row integer,
        verdict jsonb,
        from_class public.lead_class,
        class_name public.lead_class,
        label text,
        student_name text,
        name_key text,
        gender public.student_gender,
        day_or_boarding public.day_or_boarding,
        parent_name text,
        parent_phone text
    )
    language sql
    stable
    security definer
    set search_path = ''
    as $fn$
        with r as materialized (
            select * from public.current_student_import_rows(current_student_import_verdicts.rows)
        ),
        present as (
            select r.sheet_row, l.id, l.admission_number, l.status
            from r
            cross join lateral (
                select l.id, l.admission_number, l.status::text as status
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
                  and exists (select 1 from public.leads l where l.guardian_contact_id = g.id)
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
        left join present p on p.sheet_row = r.sheet_row
        left join creating c on c.sheet_row = r.sheet_row
        left join family f on f.sheet_row = c.family_row
        order by r.sheet_row;
    $fn$;
    revoke execute on function public.current_student_import_verdicts(integer, jsonb) from public, anon, authenticated, service_role;

    -- -----------------------------------------------------------------------
    -- 3. Check, confirm, withdraw and the numbers list.
    -- -----------------------------------------------------------------------

    -- check_current_student_import(year, rows): what a file would do, and
    -- saves nothing. Each row's verdict, and for each class the students move
    -- up to, how many would get a desk and how many would wait. The desks are
    -- a forecast, in the file's order after the current students already waiting: the
    -- real placement follows the Admission Numbers drawn on confirm, and seats
    -- can change before then. Verdicts are what confirm holds the file to.
    -- The file is read once: a full file of 1,000 rows must fit the API's
    -- statement timeout.
    create function public.check_current_student_import(schedule_year integer, rows jsonb)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
    declare
        plan jsonb;
        classes jsonb := '[]'::jsonb;
        each_class public.lead_class;
        free_seats jsonb;
        item record;
        target uuid;
        students integer;
        seated integer;
    begin
        if auth.role() is distinct from 'authenticated'
           or not public.has_permission('current_students.manage')
           or not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;
        perform public.check_current_student_year(schedule_year);

        select coalesce(jsonb_agg(jsonb_build_object(
                   'sheet_row', v.sheet_row, 'verdict', v.verdict,
                   'class_name', v.class_name, 'gender', v.gender, 'label', v.label
               ) order by v.sheet_row), '[]'::jsonb)
        into plan
        from public.current_student_import_verdicts(schedule_year, check_current_student_import.rows) v;

        for each_class in
            select distinct (p.value ->> 'class_name')::public.lead_class
            from jsonb_array_elements(plan) p
            where p.value -> 'verdict' ->> 'verdict' = 'create'
            order by 1
        loop
            -- As for a current student: the sync seats the new ones before any new student, one already waiting included.
            free_seats := public.free_seats_after_waiting(schedule_year, each_class, null, true);
            students := 0;
            seated := 0;
            for item in
                select (p.value ->> 'gender')::public.student_gender as gender, p.value ->> 'label' as label
                from jsonb_array_elements(plan) p
                where p.value -> 'verdict' ->> 'verdict' = 'create'
                  and (p.value ->> 'class_name')::public.lead_class = each_class
                order by (p.value ->> 'sheet_row')::integer
            loop
                students := students + 1;
                if free_seats is null then
                    continue;
                end if;
                -- The sync's order (reconcile_class_seats): the stream with the old label, then the first.
                select s.id into target
                from public.streams s
                where s.enrollment_year = schedule_year and s.class_name = each_class
                  and public.stream_takes_child(s.takes, item.gender)
                  and (free_seats ->> s.id::text)::integer > 0
                order by coalesce(lower(s.label) = lower(item.label), false) desc, s.position
                limit 1;
                if target is not null then
                    seated := seated + 1;
                    free_seats := jsonb_set(free_seats, array[target::text], to_jsonb((free_seats ->> target::text)::integer - 1));
                end if;
            end loop;
            classes := classes || jsonb_build_object(
                'class_name', each_class,
                'students', students,
                -- A class with no streams has no desks to give: nobody is placed and nobody waits.
                'has_streams', free_seats is not null,
                'seated', seated,
                'waiting', case when free_seats is null then 0 else students - seated end
            );
        end loop;

        return jsonb_build_object(
            'enrollment_year', schedule_year,
            'rows', coalesce((
                select jsonb_agg(jsonb_build_object('sheet_row', p.value -> 'sheet_row', 'verdict', p.value -> 'verdict')
                                 order by (p.value ->> 'sheet_row')::integer)
                from jsonb_array_elements(plan) p
            ), '[]'::jsonb),
            'classes', classes
        );
    end;
    $fn$;
    revoke execute on function public.check_current_student_import(integer, jsonb) from public, anon, authenticated, service_role;
    grant execute on function public.check_current_student_import(integer, jsonb) to authenticated;

    -- confirm_current_student_import(year, file_name, row_count, rows): all or
    -- nothing. Each row carries the verdict the head saw (`expected`). One
    -- import at a time; then every parent number in the file, the keys
    -- create_lead takes, so a family registered at the desk with one of them
    -- finishes first. The verdicts are read again: if any differs, nothing is
    -- written and those rows come back (`changed`). Otherwise every `create`
    -- row becomes a current student with a new Admission Number, their seats
    -- are synced here, and the answer counts the desks they really got. The
    -- file is read once.
    create function public.confirm_current_student_import(schedule_year integer, file_name text, row_count integer, rows jsonb)
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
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
              and exists (select 1 from public.leads l where l.guardian_contact_id = g.id)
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
    $fn$;
    revoke execute on function public.confirm_current_student_import(integer, text, integer, jsonb) from public, anon, authenticated, service_role;
    grant execute on function public.confirm_current_student_import(integer, text, integer, jsonb) to authenticated;

    -- withdraw_current_student_import(batch): the whole import was a mistake
    -- (the wrong file, the wrong year). Every student of it with no school-fee
    -- payment that counts is Declined ("Import withdrawn") and no longer counts
    -- as on file, so a corrected file imports them again; one removed earlier
    -- stops counting too. A student who has paid stays, and is counted as
    -- kept. A withdrawn student is never reopened, and is taken off the
    -- parent the file gave them: a contact left with no child is no Family,
    -- so the corrected file's parents match nothing the mistake left behind.
    -- A contact that waited on such a contact to be confirmed as its Family
    -- (a parent's form came in with the same number) is settled as its own
    -- Family, as reject_family_match does, the oldest first; any others then
    -- wait on that one.
    create function public.withdraw_current_student_import(batch_id uuid)
    returns jsonb
    language plpgsql
    security definer
    set search_path = ''
    as $fn$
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
            if exists (select 1 from public.effective_school_fee_payments(target.id)) then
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
    $fn$;
    revoke execute on function public.withdraw_current_student_import(uuid) from public, anon, authenticated, service_role;
    grant execute on function public.withdraw_current_student_import(uuid) to authenticated;

    -- current_student_import_numbers(batch): the list the school gives the
    -- parents. Each student of the import with the class and stream in the
    -- file, the class they moved up to, their stream there (null while they
    -- wait or the class has none) and their new Admission Number.
    create function public.current_student_import_numbers(batch_id uuid)
    returns jsonb
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $fn$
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
        ), '[]'::jsonb);
    end;
    $fn$;
    revoke execute on function public.current_student_import_numbers(uuid) from public, anon, authenticated, service_role;
    grant execute on function public.current_student_import_numbers(uuid) to authenticated;

    -- -----------------------------------------------------------------------
    -- 4. Existing functions.
    -- -----------------------------------------------------------------------

    -- import_batch_importers, as 20261204130500 made it: an import of current students names its importer too.
    create or replace function public.import_batch_importers(batch_ids uuid[])
    returns table (batch_id uuid, importer_name text)
    language plpgsql
    stable
    security definer
    set search_path = ''
    as $$
    begin
        if not public.has_permission('leads.view') then
            raise exception 'not_permitted';
        end if;

        return query
        select b.id, s.full_name
        from public.import_batches b
        join public.staff_members s on s.id = b.imported_by
        where b.id = any (import_batch_importers.batch_ids)
          and b.kind in ('agents', 'students', 'current_students');
    end;
    $$;

    -- raise_reopening_request, as 20261019800300 made it: a withdrawn import's student is never reopened: a corrected file
    -- puts them on file again.
    create or replace function public.raise_reopening_request(lead_id uuid, reason text, source text)
    returns uuid
    language plpgsql
    security definer
    set search_path = ''
    as $$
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
    $$;

    -- free_seats_after_waiting, as 20270212100100 made it: it takes a
    -- fourth argument, `asker_current`: the seats are wanted for current
    -- students. Then only the other current students take their turn first:
    -- the sync serves a current student before every new student, one already
    -- waiting included, so a new student must not use up the desk in the
    -- forecast (Greptile on #584 and #585). The import's check asks this way
    -- for the students it would create.
    create function public.free_seats_after_waiting(
        schedule_year integer, class public.lead_class, leaving_out uuid, asker_current boolean
    )
    returns jsonb
    language plpgsql
    stable
    set search_path = ''
    as $fn$
    declare
        free_seats jsonb;
        holder record;
        target uuid;
    begin
        select jsonb_object_agg(s.id::text, s.seats - (
                   select count(*) from public.seat_placements p where p.stream_id = s.id
               ))
        into free_seats
        from public.streams s
        where s.enrollment_year = schedule_year and s.class_name = class;
        if free_seats is null then
            return null;
        end if;

        -- The sync's order (reconcile_class_seats, step 3): current students,
        -- then the children already waiting, then the rest. A request's retry
        -- is no turn.
        for holder in
            select h.lead_id, h.gender, hl.moved_up_from_label as label
            from public.class_seat_holders(schedule_year, class) h
            join public.leads hl on hl.id = h.lead_id
            left join public.seat_placements p on p.lead_id = h.lead_id
            where p.stream_id is null and h.lead_id is distinct from leaving_out
              and (not asker_current or hl.current_student)
            order by hl.current_student desc, coalesce(
                exists (
                    select 1 from public.seat_sync_queue q
                    where q.retry and not q.for_request
                      and q.lead_id = h.lead_id and q.retry_year = schedule_year and q.retry_class = class
                )
                or (p.waiting_year = schedule_year and p.waiting_class = class),
                false
            ) desc,
            h.place
        loop
            select s.id into target
            from public.streams s
            where s.enrollment_year = schedule_year and s.class_name = class
              and public.stream_takes_child(s.takes, holder.gender)
              and (free_seats ->> s.id::text)::integer > 0
            order by coalesce(lower(s.label) = lower(holder.label), false) desc, s.position
            limit 1;
            if target is not null then
                free_seats := jsonb_set(free_seats, array[target::text], to_jsonb((free_seats ->> target::text)::integer - 1));
            end if;
        end loop;
        return free_seats;
    end;
    $fn$;

    revoke execute on function public.free_seats_after_waiting(integer, public.lead_class, uuid, boolean)
        from public, anon, authenticated, service_role;

    -- The three-argument form, as 20270212100100 made it for stream_fit: it
    -- now asks the form above, as a current student when the child asking is
    -- one.
    create or replace function public.free_seats_after_waiting(schedule_year integer, class public.lead_class, leaving_out uuid)
    returns jsonb
    language sql
    stable
    set search_path = ''
    as $fn$
        select public.free_seats_after_waiting(
            free_seats_after_waiting.schedule_year,
            free_seats_after_waiting.class,
            free_seats_after_waiting.leaving_out,
            coalesce(
                (select l.current_student from public.leads l where l.id = free_seats_after_waiting.leaving_out),
                false
            )
        );
    $fn$;

    perform set_config('audit.actor_kind', '', true);
end;
$migration$;
