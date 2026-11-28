-- Invented data for the demo sites (docs/agents/hosted-services.md, "Demo
-- sites"). Not a migration and not a seed: it never runs on production, on a
-- local database or in CI. Run it only on the demo Supabase project, as one
-- query, from that project's SQL editor.
--
-- What it makes, every person and number invented (+255 700 000 6xx):
--   - the roles Admissions Manager, Admissions Staff and Accountant from
--     their templates (lib/role-templates.ts), and one staff record each;
--   - Fee schedules, Academic-year starts and one Mixed stream per class for
--     2026 and 2027;
--   - one Approved Marketing Agent from the agent import, with three names,
--     a Discount code, no mobile and no email, and agent access and
--     self-confirm switched on;
--   - 32 students on that agent's code, each taken through the same database
--     functions the app calls (Admission form, visit, interview, interview
--     fee, result, School-fee payments, decline), so statuses, Enrolled,
--     seats and history come out by the real rules:
--       2026:  6 Enrolled, 2 Declined
--       2027:  2 Enrolled, 1 Declined (Did not pass interview),
--             10 Applied 15 to 40 days ago with no visit,
--             11 Interviewed and Passed 8 to 30 days ago, interview fee
--                Paid, no School-fee payment.
--
-- Every step is stamped with the day it would have happened, not today.
--
-- Run it again whenever the agent's reminders have grown stale: it makes
-- nothing twice, and moves the 10 Applied and 11 Interviewed students' dates
-- so they are 15 to 40 and 8 to 30 days ago again. A student anyone has
-- touched since (a visit, an interview registration, a follow-up, an edit, a
-- request, a payment, a decline, a closure mark) is left alone, and a family
-- contact another child now shares is never moved.
--
-- Three guards keep it off any other database:
--   1. the database must carry the demo marker, a comment set once on the
--      demo project's database (a comment changes no table):
--        comment on database postgres is 'demo-site:<demo project ref>';
--   2. the marker must name the project ref written below;
--   3. every staff member other than the Super Admin must have an address on
--      the demo domain: a database with real staff in it is not the demo.
--
-- It needs the staff logins to exist: the Super Admin's first, then the three
-- demo staff's. Until they do it makes what it can, says what is missing and
-- stops without an error. Run it when nobody is using the demo: it treats
-- every time written while it runs, up to that moment, as its own.
--
-- The last result lists what it did and what the agent's students look like.

-- The signed-in person, as the API would hand it to the database.
create or replace function pg_temp.demo_as(who uuid, as_role text default 'authenticated')
returns void
language plpgsql
as $f$
begin
    perform set_config(
        'request.jwt.claims',
        jsonb_strip_nulls(jsonb_build_object('sub', who, 'role', as_role))::text,
        true
    );
    perform set_config('request.jwt.claim.sub', coalesce(who::text, ''), true);
    perform set_config('request.jwt.claim.role', as_role, true);
end;
$f$;

-- A moment on a day, in Tanzania.
create or replace function pg_temp.demo_at(day date, at_time time, later interval default '0')
returns timestamptz
language sql
as $f$
    select ((day + at_time) at time zone 'Africa/Dar_es_Salaam') + later;
$f$;

-- Stamps what this run just wrote with the moment it would have happened.
-- The functions stamp their rows with now() (the run's start) or the clock
-- (later), so a value between the run's start and this moment is one this
-- run wrote. A later value is someone's deadline (a confirmation number's
-- expiry, say) and is left alone. Triggers are off while it runs: the audit
-- log refuses changes, and closed records refuse updates.
create or replace function pg_temp.demo_stamp(run_start timestamptz, happened timestamptz)
returns void
language plpgsql
as $f$
declare
    col record;
    until_now timestamptz;
begin
    -- Seats are given at commit; give them now, so their rows are stamped too.
    perform public.flush_seat_queue();
    until_now := clock_timestamp();
    set local session_replication_role = replica;
    for col in
        select c.table_name, c.column_name
        from information_schema.columns c
        join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
        where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
          and c.data_type = 'timestamp with time zone' and c.is_generated = 'NEVER'
    loop
        execute format('update public.%1$I set %2$I = $2 + (%2$I - $1) where %2$I >= $1 and %2$I <= $3',
                       col.table_name, col.column_name)
        using run_start, happened, until_now;
    end loop;
    set local session_replication_role = origin;
end;
$f$;

-- The tables whose rows belong to one student: the student's own, and every
-- table with a `lead_id` or `lead` column pointing at it. A column naming
-- some other student (a sibling, a full payer) does not make a row theirs.
create or replace function pg_temp.demo_lead_tables()
returns table (table_name text, key_column text)
language sql
as $f$
    select 'leads', 'id'
    union all
    select cl.relname::text, a.attname::text
    from pg_constraint c
    join pg_class cl on cl.oid = c.conrelid
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.leads'::regclass and cardinality(c.conkey) = 1
      and cl.relnamespace = 'public'::regnamespace and c.conrelid <> 'public.leads'::regclass
      and a.attname in ('lead_id', 'lead');
$f$;

-- The latest time any of a student's rows holds. Anything staff, the family
-- or the system does to a student after the script's last step leaves a
-- later time somewhere: an audit entry at the least. A correction to the
-- parent's details writes only an audit entry on the family contact, which
-- names no student, so the contact's audit entries are read as well.
create or replace function pg_temp.demo_last_touch(student uuid)
returns timestamptz
language plpgsql
as $f$
declare
    target record;
    columns text;
    found timestamptz;
    latest timestamptz;
begin
    for target in select * from pg_temp.demo_lead_tables() loop
        select string_agg(format('max(%I)', c.column_name), ', ')
        into columns
        from information_schema.columns c
        where c.table_schema = 'public' and c.table_name = target.table_name
          and c.data_type = 'timestamp with time zone' and c.is_generated = 'NEVER';
        if columns is not null then
            execute format('select greatest(%s) from public.%I where %I = $1', columns, target.table_name, target.key_column)
            into found
            using student;
            latest := greatest(latest, found);
        end if;
    end loop;

    select max(a.created_at) into found
    from public.leads l
    join public.audit_log a on a.table_name = 'guardian_contacts' and a.row_id = l.guardian_contact_id
    where l.id = student;
    return greatest(latest, found);
end;
$f$;

-- Moves every date and time a student's records hold by whole days: every
-- row that belongs to the student and, when no other child shares the
-- family contact, the contact and the form that made this student.
create or replace function pg_temp.demo_shift_lead(student uuid, days integer)
returns void
language plpgsql
as $f$
declare
    target record;
    sets text;
begin
    if days = 0 then
        return;
    end if;
    set local session_replication_role = replica;
    for target in
        select t.table_name, t.key_column, student as key, ''::text as and_only
        from pg_temp.demo_lead_tables() t
        union all
        select 'guardian_contacts', 'id', l.guardian_contact_id, ''
        from public.leads l
        where l.id = student
          and not exists (
              select 1 from public.leads o where o.guardian_contact_id = l.guardian_contact_id and o.id <> l.id
          )
        union all
        select 'admission_submissions', 'contact_id', l.guardian_contact_id,
            format(' and outcomes -> ''0'' ->> ''lead_id'' = %L', student::text)
        from public.leads l
        where l.id = student
          and not exists (
              select 1 from public.leads o where o.guardian_contact_id = l.guardian_contact_id and o.id <> l.id
          )
        union all
        -- The contact's own audit entries, which name no student.
        select 'audit_log', 'row_id', l.guardian_contact_id, ' and table_name = ''guardian_contacts'''
        from public.leads l
        where l.id = student
          and not exists (
              select 1 from public.leads o where o.guardian_contact_id = l.guardian_contact_id and o.id <> l.id
          )
    loop
        select string_agg(
            format('%1$I = %1$I + %2$s', c.column_name,
                   case when c.data_type = 'date' then days::text else format('interval ''%s days''', days) end),
            ', ')
        into sets
        from information_schema.columns c
        where c.table_schema = 'public' and c.table_name = target.table_name
          and c.data_type in ('timestamp with time zone', 'date') and c.is_generated = 'NEVER';
        if sets is not null then
            execute format('update public.%I set %s where %I = $1%s', target.table_name, sets, target.key_column, target.and_only)
            using target.key;
        end if;
    end loop;
    set local session_replication_role = origin;
end;
$f$;

create temp table demo_report (line_number serial, line text) on commit drop;

do $demo$
declare
    -- The demo Supabase project. Guard 2 compares the database's marker with it.
    demo_ref constant text := 'biyqegkbqjpvyrxkhvpb';

    staff_domain constant text := 'demo.alrahmahcomplex.or.tz';
    manager_email constant text := 'manager@' || staff_domain;
    admissions_email constant text := 'admissions@' || staff_domain;
    accountant_email constant text := 'accountant@' || staff_domain;

    agent_code constant text := 'ZHM-214';
    agent_name constant text := 'Zuberi Hamadi Mwinyimkuu';

    run_start constant timestamptz := now();
    today constant date := public.tanzania_today();
    marker text;

    super_user uuid;
    manager_user uuid;
    admissions_user uuid;
    accountant_user uuid;
    missing text[] := '{}';
    made_roles integer := 0;
    made_staff integer := 0;
    made_students integer := 0;
    moved_students integer := 0;
    left_alone integer := 0;
    -- Whether the block just run wrote anything, so only then is it stamped.
    wrote boolean;
    interview_count integer;
    waiting_interview public.interviews;

    role_spec record;
    the_role uuid;
    staff_spec record;
    year_spec record;
    each_class public.lead_class;
    import_rows jsonb;
    verdict jsonb;
    answer jsonb;

    s record;
    family_phone text;
    form_key uuid;
    new_lead uuid;
    lead_row public.leads;
    the_interview uuid;
    fee_due integer;
    part integer;
    part_amount integer;
    paid_so_far integer;
    wanted date;
    anchor date;
begin
    ---------------------------------------------------------------------------
    -- Guards
    ---------------------------------------------------------------------------
    select shobj_description(d.oid, 'pg_database') into marker
    from pg_database d
    where d.datname = current_database();
    if marker is null or marker not like 'demo-site:%' then
        raise exception 'not_the_demo_database'
            using detail = 'This database carries no demo marker. The demo data is never made anywhere else.';
    end if;
    if marker <> 'demo-site:' || demo_ref then
        raise exception 'not_the_demo_database'
            using detail = format('The marker says %s; this script is for demo-site:%s.', marker, demo_ref);
    end if;
    -- A database with real staff in it is not the demo, whatever its marker says.
    if exists (
        select 1 from public.staff_members m
        where m.role_id <> public.super_admin_role_id()
          and m.email not like '%@' || staff_domain
    ) then
        raise exception 'not_the_demo_database'
            using detail = 'A staff member here has an address outside the demo domain.';
    end if;

    ---------------------------------------------------------------------------
    -- Who acts
    ---------------------------------------------------------------------------
    select m.user_id into super_user
    from public.staff_members m
    where m.role_id = public.super_admin_role_id() and m.active;
    if super_user is null then
        insert into demo_report (line) values
            ('STOPPED: the Super Admin has no login yet. Create it (Authentication > Users, the email on the Super Admin''s staff record), then run this again.');
        return;
    end if;

    ---------------------------------------------------------------------------
    -- Roles and staff records, as the Super Admin on Staff and roles
    ---------------------------------------------------------------------------
    perform pg_temp.demo_as(super_user);

    -- lib/role-templates.ts: Admissions Staff first, so the Manager's template
    -- finds the role it manages.
    wrote := false;
    for role_spec in
        select * from (values
            (1, 'Admissions Staff', array[
                'follow_ups.record', 'group_links.manage', 'interviews.record', 'leads.close', 'leads.create',
                'leads.decline', 'leads.edit', 'leads.view', 'payments.view', 'results.send', 'visits.record'],
                null::text),
            (2, 'Admissions Manager', array[
                'follow_ups.record', 'group_links.manage', 'interviews.record', 'leads.close', 'leads.create',
                'leads.decline', 'leads.edit', 'leads.view', 'payments.view', 'results.send', 'visits.record',
                'academic_years.manage', 'agents.approve', 'discount_codes.manage', 'discounts.approve',
                'leads.export', 'leads.import', 'lifecycle.intervene', 'reopenings.approve', 'reports.view'],
                'Admissions Staff'),
            (3, 'Accountant', array[
                'interview_payments.record', 'leads.view', 'payments.record', 'payments.view', 'reports.view'],
                null::text)
        ) as r(place, role_name, role_permissions, manages_role)
        order by r.place
    loop
        if not exists (select 1 from public.roles r where lower(r.name) = lower(role_spec.role_name)) then
            perform public.create_role(
                role_spec.role_name,
                role_spec.role_permissions,
                coalesce((select array_agg(r.id) from public.roles r where lower(r.name) = lower(role_spec.manages_role)), '{}'::uuid[]),
                '{}'::uuid[]
            );
            made_roles := made_roles + 1;
            wrote := true;
        end if;
    end loop;

    for staff_spec in
        select * from (values
            ('Mwanahawa Salumu Kibwana', manager_email, 'Admissions Manager'),
            ('Latifa Mussa Chande', admissions_email, 'Admissions Staff'),
            ('Yusufu Athumani Mbwana', accountant_email, 'Accountant')
        ) as p(staff_name, staff_email, role_name)
    loop
        if not exists (select 1 from public.staff_members m where lower(m.email) = staff_spec.staff_email) then
            select r.id into the_role from public.roles r where lower(r.name) = lower(staff_spec.role_name);
            perform public.invite_staff_member(staff_spec.staff_name, staff_spec.staff_email, the_role);
            made_staff := made_staff + 1;
            wrote := true;
        end if;
    end loop;
    if wrote then
        perform pg_temp.demo_stamp(run_start, timestamptz '2025-08-11 09:30+03');
    end if;

    select m.user_id into manager_user from public.staff_members m where lower(m.email) = manager_email and m.active;
    select m.user_id into admissions_user from public.staff_members m where lower(m.email) = admissions_email and m.active;
    select m.user_id into accountant_user from public.staff_members m where lower(m.email) = accountant_email and m.active;
    if manager_user is null then missing := missing || manager_email; end if;
    if admissions_user is null then missing := missing || admissions_email; end if;
    if accountant_user is null then missing := missing || accountant_email; end if;
    if cardinality(missing) > 0 then
        insert into demo_report (line) values (format(
            'STOPPED after making %s roles and %s staff records. These staff have no login yet: %s. Create each (Authentication > Users, the same email), then run this again.',
            made_roles, made_staff, array_to_string(missing, ', ')));
        return;
    end if;

    ---------------------------------------------------------------------------
    -- Fee schedules, Academic-year starts and streams
    ---------------------------------------------------------------------------
    for year_spec in
        select * from (values
            (2026, timestamptz '2025-08-18 10:00+03', date '2026-01-12',
                '{"bands": {"nursery": {"day_fee": 1000000, "boarding_fee": 2800000},
                            "primary_lower": {"day_fee": 1900000, "boarding_fee": 2800000},
                            "primary_upper": {"day_fee": 2000000, "boarding_fee": 3100000},
                            "secondary": {"day_fee": 2600000, "boarding_fee": 4000000}},
                  "first_share": 40, "second_share": 40, "third_share": 20,
                  "first_due": "2025-11-01", "second_due": "2026-04-01", "third_due": "2026-06-01",
                  "minimum_deposit": 300000, "pre_form_one_day_fee": 400000, "pre_form_one_boarding_fee": 550000}'::jsonb),
            (2027, timestamptz '2026-08-17 10:00+03', date '2027-01-11',
                '{"bands": {"nursery": {"day_fee": 1100000, "boarding_fee": 3000000},
                            "primary_lower": {"day_fee": 2000000, "boarding_fee": 3000000},
                            "primary_upper": {"day_fee": 2100000, "boarding_fee": 3300000},
                            "secondary": {"day_fee": 2800000, "boarding_fee": 4300000}},
                  "first_share": 40, "second_share": 40, "third_share": 20,
                  "first_due": "2026-11-01", "second_due": "2027-04-01", "third_due": "2027-06-01",
                  "minimum_deposit": 300000, "pre_form_one_day_fee": 450000, "pre_form_one_boarding_fee": 580000}'::jsonb)
        ) as y(school_year, set_up_at, year_start, amounts)
        order by y.school_year
    loop
        wrote := false;
        if not exists (select 1 from public.fee_schedules f where f.enrollment_year = year_spec.school_year) then
            wrote := true;
            perform pg_temp.demo_as(accountant_user);
            perform public.save_fee_schedule(year_spec.school_year, year_spec.amounts);
            perform pg_temp.demo_as(manager_user);
            perform public.set_academic_year(year_spec.school_year, jsonb_build_object(
                'academic_year_start', year_spec.year_start, 'academic_year_start_was', null));
        end if;
        perform pg_temp.demo_as(manager_user);
        foreach each_class in array enum_range(null::public.lead_class) loop
            if not exists (
                select 1 from public.streams st
                where st.enrollment_year = year_spec.school_year and st.class_name = each_class
            ) then
                perform public.open_stream(year_spec.school_year, each_class, 'A', 'Mixed', 35, gen_random_uuid());
                wrote := true;
            end if;
        end loop;
        if wrote then
            perform pg_temp.demo_stamp(run_start, year_spec.set_up_at);
        end if;
    end loop;

    ---------------------------------------------------------------------------
    -- The agent: access on, self-confirm on, one Approved record from the import
    ---------------------------------------------------------------------------
    wrote := false;
    perform pg_temp.demo_as(manager_user);
    if not (select a.enabled from public.agent_access() a) then
        perform public.set_agent_access(true);
        wrote := true;
    end if;
    if not coalesce((select st.self_confirm_enabled from public.agent_access_settings st), false) then
        perform public.set_agent_self_confirm(true);
        wrote := true;
    end if;

    if not exists (select 1 from public.agent_for_code(agent_code)) then
        import_rows := jsonb_build_array(jsonb_build_object(
            'sheet_row', 2, 'code', agent_code, 'full_name', agent_name, 'phone', null, 'whatsapp', null, 'email', null));
        verdict := public.check_agent_import(import_rows) -> 0 -> 'verdict';
        if verdict ->> 'verdict' <> 'create' then
            raise exception 'demo_agent_not_importable' using detail = verdict::text;
        end if;
        answer := public.confirm_agent_import(
            'Mawakala 2026.xlsx', 1,
            jsonb_build_array((import_rows -> 0) || jsonb_build_object('expected', verdict)));
        if answer ->> 'outcome' <> 'imported' then
            raise exception 'demo_agent_not_imported' using detail = answer::text;
        end if;
        wrote := true;
    end if;
    if wrote then
        perform pg_temp.demo_stamp(run_start, timestamptz '2025-09-01 11:15+03');
    end if;

    ---------------------------------------------------------------------------
    -- The students
    ---------------------------------------------------------------------------
    -- plan: enrolled | declined_visited | declined_passed | declined_failed | applied | interviewed
    -- The numbers are days before today: applied, visited (0 = came first on
    -- interview day), interviewed, paid in full, declined. `instalments` pays
    -- a deposit and three instalments 12 days apart instead of one Full
    -- payment, the last on the `paid` day. For `applied` the applied day, and
    -- for `interviewed` the interview day, is what a later run restores.
    for s in
        select * from (values
            -- 2026: 6 Enrolled
            ( 1, 2026, 'enrolled',         'Amani',    'Boy',  'Juma',      'Khamis',   'Mwakyusa',  'Rehema',    'Saidi',    'Mwakyusa',  'Mother',   'STD 1',  'Day',      430, 415, 400, 352,   0, false, 78.5),
            ( 2, 2026, 'enrolled',         'Neema',    'Girl', 'Omari',     'Ally',     'Kilonzo',   'Omari',     'Ally',     'Kilonzo',   'Father',   'KG 2',   'Day',      425,   0, 398, 345,   0, true,  84.0),
            ( 3, 2026, 'enrolled',         'Baraka',   'Boy',  'Shabani',   'Hamza',    'Mrisho',    'Shabani',   'Hamza',    'Mrisho',    'Father',   'STD 4',  'Boarding', 418, 410, 396, 340,   0, false, 71.0),
            ( 4, 2026, 'enrolled',         'Zawadi',   'Girl', 'Hassani',   'Mwinyi',   'Nyirenda',  'Mwanaidi',  'Kassimu',  'Nyirenda',  'Mother',   'FORM 1', 'Boarding', 410,   0, 390, 331,   0, false, 88.5),
            ( 5, 2026, 'enrolled',         'Idrisa',   'Boy',  'Rashidi',   'Sudi',     'Shauri',    'Rashidi',   'Sudi',     'Shauri',    'Father',   'STD 6',  'Day',      402, 395, 384, 318,   0, true,  66.5),
            ( 6, 2026, 'enrolled',         'Salma',    'Girl', 'Selemani',  'Mohamedi', 'Mfaume',    'Zainabu',   'Issa',     'Mfaume',    'Mother',   'STD 2',  'Day',      396,   0, 379, 322,   0, false, 92.0),
            -- 2026: 2 Declined
            ( 7, 2026, 'declined_visited', 'Hamisi',   'Boy',  'Abdallah',  'Khamis',   'Kombo',     'Abdallah',  'Khamis',   'Kombo',     'Father',   'STD 3',  'Day',      421, 409,   0,   0, 371, false, null),
            ( 8, 2026, 'declined_passed',  'Tumaini',  'Girl', 'Athumani',  'Ally',     'Makame',    'Subira',    'Hamza',    'Makame',    'Guardian', 'FORM 2', 'Boarding', 407, 399, 388,   0, 301, false, 69.0),
            -- 2027: 2 Enrolled
            ( 9, 2027, 'enrolled',         'Imani',    'Girl', 'Mussa',     'Saidi',    'Mnyampala', 'Mussa',     'Saidi',    'Mnyampala', 'Father',   'STD 1',  'Day',       82,  70,  58,  41,   0, false, 81.5),
            (10, 2027, 'enrolled',         'Faraja',   'Boy',  'Ramadhani', 'Mwinyi',   'Lugendo',   'Khadija',   'Sudi',     'Lugendo',   'Mother',   'FORM 1', 'Boarding',  76,   0,  55,  12,   0, true,  74.0),
            -- 2027: 1 Declined, Did not pass interview
            (11, 2027, 'declined_failed',  'Juma',     'Boy',  'Salumu',    'Kassimu',  'Kihiyo',    'Salumu',    'Kassimu',  'Kihiyo',    'Father',   'STD 5',  'Day',       64,  52,  46,   0,  40, false, 31.5),
            -- 2027: 10 Applied 15 to 40 days ago, no visit
            (12, 2027, 'applied',          'Upendo',   'Girl', 'Yusufu',    'Hamza',    'Mbwana',    'Halima',    'Ally',     'Mbwana',    'Mother',   'KG 1',   'Day',       15,   0,   0,   0,   0, false, null),
            (13, 2027, 'applied',          'Furaha',   'Girl', 'Issa',      'Mohamedi', 'Chande',    'Issa',      'Mohamedi', 'Chande',    'Father',   'STD 2',  'Day',       17,   0,   0,   0,   0, false, null),
            (14, 2027, 'applied',          'Omari',    'Boy',  'Juma',      'Sudi',     'Mtoro',     'Tatu',      'Khamis',   'Mtoro',     'Mother',   'STD 3',  'Boarding',  19,   0,   0,   0,   0, false, null),
            (15, 2027, 'applied',          'Rehema',   'Girl', 'Bakari',    'Saidi',    'Kisoma',    'Bakari',    'Saidi',    'Kisoma',    'Father',   'STD 7',  'Day',       22,   0,   0,   0,   0, false, null),
            (16, 2027, 'applied',          'Bakari',   'Boy',  'Hamisi',    'Ally',     'Ngwale',    'Asha',      'Mwinyi',   'Ngwale',    'Mother',   'FORM 1', 'Boarding',  24,   0,   0,   0,   0, false, null),
            (17, 2027, 'applied',          'Mariamu',  'Girl', 'Omari',     'Kassimu',  'Mwakyusa',  'Omari',     'Kassimu',  'Mwakyusa',  'Father',   'KG 2',   'Day',       27,   0,   0,   0,   0, false, null),
            (18, 2027, 'applied',          'Rashidi',  'Boy',  'Shabani',   'Mohamedi', 'Kilonzo',   'Saida',     'Hamza',    'Kilonzo',   'Mother',   'STD 4',  'Day',       30,   0,   0,   0,   0, false, null),
            (19, 2027, 'applied',          'Latifa',   'Girl', 'Hassani',   'Khamis',   'Mrisho',    'Hassani',   'Khamis',   'Mrisho',    'Father',   'STD 1',  'Day',       33,   0,   0,   0,   0, false, null),
            (20, 2027, 'applied',          'Abdallah', 'Boy',  'Rashidi',   'Ally',     'Nyirenda',  'Mwanaidi',  'Sudi',     'Nyirenda',  'Guardian', 'FORM 2', 'Boarding',  36,   0,   0,   0,   0, false, null),
            (21, 2027, 'applied',          'Nuru',     'Girl', 'Selemani',  'Saidi',    'Shauri',    'Selemani',  'Saidi',    'Shauri',    'Father',   'STD 6',  'Day',       40,   0,   0,   0,   0, false, null),
            -- 2027: 11 Interviewed and Passed 8 to 30 days ago, interview fee Paid, no School-fee payment
            (22, 2027, 'interviewed',      'Zainabu',  'Girl', 'Abdallah',  'Hamza',    'Mfaume',    'Abdallah',  'Hamza',    'Mfaume',    'Father',   'STD 1',  'Day',       21,  14,   8,   0,   0, false, 77.0),
            (23, 2027, 'interviewed',      'Selemani', 'Boy',  'Athumani',  'Mwinyi',   'Kombo',     'Rehema',    'Kassimu',  'Kombo',     'Mother',   'STD 2',  'Day',       24,   0,   9,   0,   0, false, 83.5),
            (24, 2027, 'interviewed',      'Khadija',  'Girl', 'Mussa',     'Mohamedi', 'Makame',    'Mussa',     'Mohamedi', 'Makame',    'Father',   'KG 2',   'Day',       27,  18,  11,   0,   0, false, 90.0),
            (25, 2027, 'interviewed',      'Hassani',  'Boy',  'Ramadhani', 'Khamis',   'Mnyampala', 'Zawadi',    'Ally',     'Mnyampala', 'Mother',   'STD 5',  'Boarding',  30,   0,  13,   0,   0, false, 68.5),
            (26, 2027, 'interviewed',      'Subira',   'Girl', 'Salumu',    'Sudi',     'Lugendo',   'Salumu',    'Sudi',     'Lugendo',   'Father',   'FORM 1', 'Boarding',  33,  22,  15,   0,   0, false, 72.0),
            (27, 2027, 'interviewed',      'Shabani',  'Boy',  'Yusufu',    'Saidi',    'Kihiyo',    'Neema',     'Hamza',    'Kihiyo',    'Mother',   'STD 3',  'Day',       35,   0,  17,   0,   0, false, 86.5),
            (28, 2027, 'interviewed',      'Asha',     'Girl', 'Issa',      'Ally',     'Mbwana',    'Issa',      'Ally',     'Mbwana',    'Father',   'STD 4',  'Day',       38,  27,  20,   0,   0, false, 79.5),
            (29, 2027, 'interviewed',      'Saida',    'Girl', 'Juma',      'Kassimu',  'Chande',    'Juma',      'Kassimu',  'Chande',    'Father',   'FORM 1', 'Day',       40,   0,  22,   0,   0, false, 64.0),
            (30, 2027, 'interviewed',      'Athumani', 'Boy',  'Bakari',    'Mwinyi',   'Mtoro',     'Halima',    'Mohamedi', 'Mtoro',     'Mother',   'STD 6',  'Boarding',  44,  31,  25,   0,   0, false, 75.0),
            (31, 2027, 'interviewed',      'Mwanaidi', 'Girl', 'Hamisi',    'Khamis',   'Kisoma',    'Hamisi',    'Khamis',   'Kisoma',    'Father',   'STD 7',  'Day',       47,   0,  28,   0,   0, false, 93.5),
            (32, 2027, 'interviewed',      'Issa',     'Boy',  'Omari',     'Sudi',     'Ngwale',    'Tatu',      'Saidi',    'Ngwale',    'Guardian', 'KG 1',   'Day',       49,  36,  30,   0,   0, false, 70.5)
        ) as v(n, school_year, plan, first_name, gender, father_first, father_middle, father_last,
               parent_first, parent_middle, parent_last, relationship, school_class, boarding,
               applied_ago, visited_ago, interviewed_ago, paid_ago, declined_ago, instalments, score)
        order by v.n
    loop
        family_phone := '+2557000006' || lpad(s.n::text, 2, '0');

        -- Each student's Admission form carries a key of its own, the same on
        -- every run, and the form's record names the student it made. So a
        -- student is found again whatever staff have since changed: a name,
        -- a class, the family's number.
        form_key := md5('al-rahmah-demo-student-' || s.n)::uuid;

        select l.* into lead_row
        from public.admission_submissions a
        join public.leads l on l.id = (a.outcomes -> '0' ->> 'lead_id')::uuid
        where a.submission_key = form_key;

        if found then
            -- A later run: put the two waiting groups' dates back. Only a
            -- student still exactly as this script left them is moved: the
            -- same status, the same interview, and nothing of theirs written
            -- after the script's last step (a registration, a follow-up, an
            -- edit, a request: each leaves a later time, an audit entry at
            -- the least). Anyone else is left alone.
            if s.plan = 'applied' then
                anchor := (lead_row.created_at at time zone 'Africa/Dar_es_Salaam')::date;
                if lead_row.status = 'Applied' and lead_row.closure is null and lead_row.visit_date is null
                   and not exists (select 1 from public.interviews i where i.lead = lead_row.id)
                   and pg_temp.demo_last_touch(lead_row.id) < pg_temp.demo_at(anchor + 1, time '00:00') then
                    wanted := today - s.applied_ago;
                    if anchor <> wanted then
                        perform pg_temp.demo_shift_lead(lead_row.id, wanted - anchor);
                        moved_students := moved_students + 1;
                    end if;
                else
                    left_alone := left_alone + 1;
                end if;
            elsif s.plan = 'interviewed' then
                select count(*) into interview_count from public.interviews i where i.lead = lead_row.id;
                select i.* into waiting_interview
                from public.interviews i
                where i.lead = lead_row.id
                order by i.registered_at desc, i.serial_number desc
                limit 1;
                anchor := waiting_interview.interview_date;
                if lead_row.status = 'Interviewed' and lead_row.closure is null
                   and interview_count = 1 and anchor is not null
                   and waiting_interview.result = 'Passed' and waiting_interview.fee_status = 'Paid'
                   and not exists (select 1 from public.school_fee_payments p where p.lead_id = lead_row.id)
                   and pg_temp.demo_last_touch(lead_row.id) < pg_temp.demo_at(anchor + 1, time '00:00') then
                    wanted := today - s.interviewed_ago;
                    if anchor <> wanted then
                        perform pg_temp.demo_shift_lead(lead_row.id, wanted - anchor);
                        moved_students := moved_students + 1;
                    end if;
                else
                    left_alone := left_alone + 1;
                end if;
            end if;
            continue;
        end if;

        -- The family sends the Admission form with the agent's code.
        perform pg_temp.demo_as(null, 'service_role');
        answer := public.submit_admission_form_child(
            form_key,
            encode(sha256(convert_to('demo-student-' || s.n, 'utf8')), 'hex'),
            1, 0,
            jsonb_build_object(
                'first_name', s.parent_first, 'middle_name', s.parent_middle, 'last_name', s.parent_last,
                'relationship', s.relationship, 'relationship_description', null,
                'phone', family_phone, 'whatsapp', null),
            jsonb_build_object(
                'first_name', s.first_name, 'father_first', s.father_first, 'father_middle', s.father_middle,
                'father_last', s.father_last, 'class_name', s.school_class, 'enrollment_year', s.school_year,
                'day_or_boarding', s.boarding, 'gender', s.gender, 'discount_code', agent_code)
        );
        if answer ->> 'result' <> 'created' or (answer ->> 'replayed')::boolean then
            raise exception 'demo_student_not_created' using detail = format('student %s: %s', s.n, answer);
        end if;
        new_lead := (answer ->> 'lead_id')::uuid;
        perform public.apply_form_discount_code(new_lead, agent_code, 'form_v2');
        -- The form named itself as the actor for this transaction; staff act next.
        perform set_config('audit.actor_kind', '', true);
        perform set_config('audit.actor_staff_id', '', true);
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.applied_ago, time '10:20', s.n * interval '7 minutes'));
        made_students := made_students + 1;

        if s.plan = 'applied' then
            continue;
        end if;

        -- A visit of its own, for the families who came before interview day.
        if s.visited_ago > 0 then
            perform pg_temp.demo_as(admissions_user);
            perform public.record_visit(new_lead, today - s.visited_ago);
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.visited_ago, time '09:10', s.n * interval '5 minutes'));
        end if;

        if s.plan = 'declined_visited' then
            perform pg_temp.demo_as(admissions_user);
            perform public.decline_lead(new_lead, 'Enrolled elsewhere', null);
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.declined_ago, time '14:05'));
            continue;
        end if;

        -- Interview day: registered, the interview fee marked Paid, the result
        -- recorded and sent to the family.
        perform pg_temp.demo_as(admissions_user);
        answer := public.register_for_interview(new_lead);
        the_interview := (answer ->> 'interview_id')::uuid;
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.interviewed_ago, time '08:40', s.n * interval '3 minutes'));

        perform pg_temp.demo_as(accountant_user);
        perform public.set_interview_fee_status(the_interview, 'Paid');
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.interviewed_ago, time '09:05', s.n * interval '3 minutes'));

        perform pg_temp.demo_as(admissions_user);
        perform public.record_interview_result(
            the_interview, today - s.interviewed_ago,
            case when s.plan = 'declined_failed' then 'Failed' else 'Passed' end, s.score);
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.interviewed_ago, time '13:30', s.n * interval '3 minutes'));

        perform public.release_result(the_interview, 'sms');
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.interviewed_ago, time '15:10', s.n * interval '3 minutes'));

        if s.plan = 'interviewed' then
            continue;
        end if;

        if s.plan = 'declined_failed' then
            perform public.decline_lead(new_lead, 'Did not pass interview', null);
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.declined_ago, time '11:45'));
            continue;
        end if;

        if s.plan = 'declined_passed' then
            perform public.decline_lead(new_lead, 'Fees or cost', null);
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.declined_ago, time '10:30'));
            continue;
        end if;

        -- Enrolled: the School fee paid in full, at once or as a deposit and
        -- three instalments.
        perform pg_temp.demo_as(accountant_user);
        select p.school_fee into fee_due from public.lead_seat_priority(new_lead) p;
        if fee_due is null or fee_due <= 0 then
            raise exception 'demo_student_has_no_fee' using detail = format('student %s', s.n);
        end if;
        if not s.instalments then
            perform public.record_school_fee_payment(new_lead, 'full_payment', fee_due, today - s.paid_ago, gen_random_uuid());
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.paid_ago, time '10:15', s.n * interval '4 minutes'));
        else
            paid_so_far := 0;
            for part in 1..4 loop
                part_amount := case part
                    when 1 then 300000
                    when 2 then round(fee_due * 0.4)::integer - 300000
                    when 3 then round(fee_due * 0.4)::integer
                    else fee_due - paid_so_far
                end;
                perform public.record_school_fee_payment(
                    new_lead,
                    (array['initial_deposit', 'first_instalment', 'second_instalment', 'third_instalment'])[part],
                    part_amount,
                    today - s.paid_ago - (4 - part) * 12,
                    gen_random_uuid());
                paid_so_far := paid_so_far + part_amount;
                perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.paid_ago - (4 - part) * 12, time '11:20', s.n * interval '4 minutes'));
            end loop;
        end if;

        select l.* into lead_row from public.leads l where l.id = new_lead;
        if lead_row.status <> 'Enrolled' then
            raise exception 'demo_student_not_enrolled'
                using detail = format('student %s is %s after paying %s', s.n, lead_row.status, fee_due);
        end if;
    end loop;

    insert into demo_report (line) values (format(
        'DONE: made %s roles, %s staff records and %s students; moved %s students'' dates; left %s alone because someone has worked on them since.',
        made_roles, made_staff, made_students, moved_students, left_alone));
end;
$demo$;

-- What it did, then what the agent's students look like now.
select r.line
from (
    select 0 as part, d.line_number::bigint as place, d.line from demo_report d
    union all
    select 1, row_number() over (order by c.enrollment_year, c.status),
        format('%s %s: %s%s', c.enrollment_year, c.status, c.students,
            case
                when c.status = 'Applied' then format(', applied %s to %s days ago', c.applied_least, c.applied_most)
                when c.status = 'Interviewed' then format(', interviewed %s to %s days ago', c.interviewed_least, c.interviewed_most)
                else ''
            end)
    from (
        select l.enrollment_year, l.status, count(*) as students,
            min(public.tanzania_today() - (l.created_at at time zone 'Africa/Dar_es_Salaam')::date) as applied_least,
            max(public.tanzania_today() - (l.created_at at time zone 'Africa/Dar_es_Salaam')::date) as applied_most,
            min(public.tanzania_today() - i.interview_date) as interviewed_least,
            max(public.tanzania_today() - i.interview_date) as interviewed_most
        from public.leads l
        left join lateral (
            select x.interview_date from public.interviews x where x.lead = l.id order by x.registered_at desc, x.serial_number desc limit 1
        ) i on true
        where l.referral_code = 'ZHM-214'
        group by l.enrollment_year, l.status
    ) c
) r
order by r.part, r.place;
