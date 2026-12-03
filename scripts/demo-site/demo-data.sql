-- Invented data for the demo sites (docs/agents/hosted-services.md, "Demo
-- sites"). Not a migration and not a seed: it never runs on production, on a
-- local database or in CI. Run it only on the demo Supabase project, as one
-- query, from that project's SQL editor.
--
-- Run order: run the whole file, then run it again until the first line of
-- its result begins with DONE. Each run works for about 40 seconds (the SQL
-- editor gives up on a long query) and keeps what it made; the next run
-- carries on from there. A run that ends in an error keeps nothing of its
-- own, so running it again is always safe.
--
-- What it makes, every person and number invented (+255 700 000 6xx for the
-- agents' families, +255 700 01x xxx for the rest of the school):
--   - the roles Admissions Manager, Admissions Staff and Accountant from
--     their templates (lib/role-templates.ts), and one staff record each;
--   - Fee schedules and Academic-year starts for 2026 and 2027;
--   - two Approved Marketing Agents from the agent import, each with three
--     names, a Discount code, no mobile and no email, and agent access and
--     self-confirm switched on: ZHM-214 ZUBERI HAMADI MWINYIMKUU and AAC-000
--     ADAM AL-RAHMAH COMPLEX;
--   - 32 students on each agent's code, each taken through the same database
--     functions the app calls (Admission form, visit, interview, interview
--     fee, result, School-fee payments, decline), so statuses, Enrolled,
--     seats and history come out by the real rules. For each agent:
--       2026:  6 Enrolled, 2 Declined
--       2027:  2 Enrolled, 1 Declined (Did not pass interview),
--             10 Applied 15 to 40 days ago with no visit,
--             11 Interviewed and Passed 8 to 30 days ago, interview fee
--                Paid, no School-fee payment;
--     so each agent shows 21 reminders;
--   - a full school in 2026: 877 Enrolled students placed in streams, the
--     agents' 12 among them. The other 865 come through the same functions,
--     applied between June and December 2025 and paid by May 2026;
--   - 48 more 2027 students on no code, waiting at each step staff practise
--     in a demo, so each step can be shown again and again before a reset
--     (demo-reset.sql): 8 Visited with no interview yet; 10 registered for
--     an interview yesterday with the interview fee not paid; 10 registered
--     yesterday with the fee Paid and no result; 12 interviewed 1 to 3 days
--     ago with the result recorded and not sent (10 Passed, 2 Failed), for
--     Send results; 8 Passed with only the 300,000 deposit of the School fee
--     paid. Their families' numbers are +255 700 02x xxx;
--   - the Promo code AS-135, 20,000 off the interview fee, so a parent who
--     brings it pays 30,000 instead of 50,000. Left as it is when it exists.
--
-- The 2026 streams (places: 40 a primary stream, 45 a secondary one), and
-- the children placed in each:
--   DAY CARE A Mixed 30, KG 1 A Mixed 36, KG 2 A Mixed 38, STD 1 A Mixed 40,
--   STD 2 A Mixed 40, STD 3 A Mixed 39, STD 4 A Mixed 40, STD 5 A Mixed 37,
--   STD 6 A Mixed 40, STD 7 A Boys 28 and A Girls 27,
--   FORM 1 A Boys 45, B Boys 45, A Girls 44 and B Girls 42,
--   FORM 2 A Girls 45, B Girls 43 and A Boys 45,
--   FORM 3 A Boys 41 and A Girls 44, FORM 4 A Boys 43 and A Girls 45.
-- They are shaped through open_stream, change_stream and delete_stream, as
-- the Seats screen does. While the school is being filled each stream holds
-- exactly the places it is to fill, so the placement rule (the first stream
-- in order that takes the child and has a free seat) puts each child where
-- the plan says; once every student is made, each stream gets its 40 or 45
-- places. No stream ever holds more children than places.
--
-- 2027 is left with as few streams as the rules allow, for the bring-up
-- demo: every empty 2027 stream is deleted, and a class's only stream left
-- (one holding a placed child) loses its label, so streams brought up from
-- 2026 keep theirs.
--
-- Every step is stamped with the day it would have happened, not today.
--
-- Run it again whenever the agents' reminders have grown stale: it makes
-- nothing twice, and moves the Applied and Interviewed agent students' dates
-- so they are 15 to 40 and 8 to 30 days ago again. A student anyone has
-- touched since (a visit, an interview registration, a follow-up, an edit, a
-- request, a payment, a decline, a closure mark) is left alone, and a family
-- contact another child now shares is never moved.
--
-- Once only, it removes the sign-in someone made on ZUBERI's code, with the
-- function behind the Agents screen's Remove this sign-in, as the demo
-- Manager, without closing email self-confirm. It never removes a sign-in
-- made after a removal.
--
-- Three guards keep it off any other database:
--   1. the database must carry the demo marker, a comment set once on the
--      demo project's database (a comment changes no table):
--        comment on database postgres is 'demo-site:<demo project ref>';
--   2. the marker must name the project ref written below;
--   3. every staff member other than the Super Admin must have an address on
--      the demo domain, or have been added after the demo Manager: a
--      database with real staff in it is not the demo, but staff the owner
--      adds on the demo to train them are (lead, 2026-12-03). A database
--      without the demo Manager accepts no outside address at all.
--
-- It needs the staff logins to exist: the Super Admin's first, then the three
-- demo staff's. Until they do it makes what it can, says what is missing and
-- stops without an error. Run it when nobody is using the demo: it treats
-- every time written while it runs, up to that moment, as its own.
--
-- The last result lists what it did, the 2026 and 2027 streams, and what the
-- agents' students look like.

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
-- run wrote. A value more than a minute later is someone's deadline (a
-- confirmation number's expiry, ten minutes or more) and is left alone.
-- Triggers are off while it runs: the audit log refuses changes, and closed
-- records refuse updates.
--
-- The window reaches a second before the run's start and a minute past the
-- clock, because the database's clock can step back a few milliseconds (seen
-- on Docker under Windows). Read exactly, a row written just before a step
-- back holds a time after the clock reading, missed the stamp, and kept
-- today: an interview registered then had today as its registration day, so
-- recording its result for an earlier day failed with
-- date_before_registration.
--
-- Only tables this run has written to since the last stamp can hold such a
-- value, so only those are read: the database counts each table's inserted
-- and updated rows in this transaction (pg_stat_xact_user_tables), and
-- demo_written keeps the counts as the last stamp left them. A table the
-- counts miss would keep the run's time; demo_check_stamped refuses the run
-- if any does.
create or replace function pg_temp.demo_stamp(run_start timestamptz, happened timestamptz)
returns void
language plpgsql
as $f$
declare
    tab record;
    stamp_sql text;
    until_now timestamptz;
begin
    -- Seats are given at commit; give them now, so their rows are stamped too.
    perform public.flush_seat_queue();
    until_now := clock_timestamp() + interval '1 minute';
    set local session_replication_role = replica;
    for tab in
        select s.relid, s.relname
        from pg_stat_xact_user_tables s
        left join demo_written w on w.relid = s.relid
        where s.schemaname = 'public'
          and s.n_tup_ins + s.n_tup_upd > coalesce(w.writes, 0)
    loop
        -- Each table's time columns, read once and kept for the run.
        if not exists (select 1 from demo_time_columns t where t.relid = tab.relid) then
            insert into demo_time_columns (relid, sets, hits)
            select tab.relid,
                string_agg(format('%1$I = case when %1$I >= $4 and %1$I <= $3 then $2 + (%1$I - $1) else %1$I end', c.column_name), ', '),
                string_agg(format('(%1$I >= $4 and %1$I <= $3)', c.column_name), ' or ')
            from information_schema.columns c
            where c.table_schema = 'public' and c.table_name = tab.relname
              and c.data_type = 'timestamp with time zone' and c.is_generated = 'NEVER';
        end if;
        select format('update public.%I set %s where %s', tab.relname, t.sets, t.hits) into stamp_sql
        from demo_time_columns t
        where t.relid = tab.relid and t.sets is not null;
        if stamp_sql is not null then
            execute stamp_sql using run_start, happened, until_now, run_start - interval '1 second';
        end if;
        stamp_sql := null;
    end loop;
    set local session_replication_role = origin;
    -- The counts as this stamp leaves them, its own updates included.
    insert into demo_written (relid, writes)
    select s.relid, s.n_tup_ins + s.n_tup_upd
    from pg_stat_xact_user_tables s
    where s.schemaname = 'public'
    on conflict (relid) do update set writes = excluded.writes;
end;
$f$;

-- Refuses the run when any time this run wrote is still the run's own: a
-- write the stamps missed. Read across every table, once, at the end.
create or replace function pg_temp.demo_check_stamped(run_start timestamptz)
returns void
language plpgsql
as $f$
declare
    col record;
    missed boolean;
    -- The same window as demo_stamp's.
    until_now timestamptz := clock_timestamp() + interval '1 minute';
begin
    for col in
        select c.table_name, c.column_name
        from information_schema.columns c
        join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
        where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
          and c.data_type = 'timestamp with time zone' and c.is_generated = 'NEVER'
    loop
        execute format('select exists (select 1 from public.%1$I where %2$I >= $1 and %2$I <= $2)', col.table_name, col.column_name)
        into missed
        using run_start - interval '1 second', until_now;
        if missed then
            raise exception 'demo_time_not_stamped'
                using detail = format('%s.%s still holds a time from this run. Nothing was kept.', col.table_name, col.column_name);
        end if;
    end loop;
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

-- Brings the 2026 streams to the plan in demo_streams: each planned stream
-- found by its label and who it takes, or made from a stream the plan has
-- no use for (change_stream), or opened (open_stream); a stream the plan
-- has no use for and nobody sits in is deleted (delete_stream). `final_places`:
-- every planned stream gets its 40 or 45 places; otherwise exactly the
-- children it is to hold. Never below the children placed in it. True when
-- it changed anything.
create or replace function pg_temp.demo_shape_2026(final_places boolean)
returns boolean
language plpgsql
as $f$
declare
    want record;
    have public.streams;
    places integer;
    placed integer;
    changed boolean := false;
begin
    for want in select * from demo_streams w order by w.place loop
        places := case when final_places then want.final_seats else want.children end;
        select st.* into have
        from public.streams st
        where st.enrollment_year = 2026 and st.class_name = want.class_name
          and coalesce(st.label, '') = want.label and st.takes = want.takes;
        if not found then
            select st.* into have
            from public.streams st
            where st.enrollment_year = 2026 and st.class_name = want.class_name
              and not exists (
                  select 1 from demo_streams w
                  where w.class_name = st.class_name and w.label = coalesce(st.label, '') and w.takes = st.takes
              )
            order by st.position
            limit 1;
            if found then
                -- Never below the children who stay: those it still takes.
                select count(*) into placed
                from public.seat_placements p
                join public.leads l on l.id = p.lead_id
                where p.stream_id = have.id
                  and (want.takes = 'Mixed' or l.gender::text = case want.takes when 'Boys' then 'Boy' else 'Girl' end);
                perform public.change_stream(have.id, want.label, greatest(places, placed), want.takes);
            else
                perform public.open_stream(2026, want.class_name, want.label, want.takes, places, gen_random_uuid());
            end if;
            changed := true;
        else
            select count(*) into placed from public.seat_placements p where p.stream_id = have.id;
            if have.seats <> greatest(places, placed) then
                perform public.change_stream(have.id, have.label, greatest(places, placed), have.takes);
                changed := true;
            end if;
        end if;
    end loop;

    for have in
        select st.* from public.streams st
        where st.enrollment_year = 2026
          and not exists (
              select 1 from demo_streams w
              where w.class_name = st.class_name and w.label = coalesce(st.label, '') and w.takes = st.takes
          )
          and not exists (select 1 from public.seat_placements p where p.stream_id = st.id)
        order by st.class_name, st.position desc
    loop
        perform public.delete_stream(have.id);
        changed := true;
    end loop;
    return changed;
end;
$f$;

create temp table demo_report (line_number serial, line text) on commit drop;
create temp table demo_written (relid oid primary key, writes bigint not null) on commit drop;
create temp table demo_time_columns (relid oid primary key, sets text, hits text) on commit drop;

do $demo$
declare
    -- The demo Supabase project. Guard 2 compares the database's marker with it.
    demo_ref constant text := 'biyqegkbqjpvyrxkhvpb';

    staff_domain constant text := 'demo.alrahmahcomplex.or.tz';
    manager_email constant text := 'manager@' || staff_domain;
    admissions_email constant text := 'admissions@' || staff_domain;
    accountant_email constant text := 'accountant@' || staff_domain;

    zuberi_code constant text := 'ZHM-214';
    -- How long a run makes the school's students before it stops for the
    -- next run, well inside the SQL editor's patience.
    time_budget constant interval := interval '40 seconds';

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
    made_agents integer := 0;
    made_students integer := 0;
    made_school integer := 0;
    made_waiting integer := 0;
    made_promo boolean := false;
    school_size integer;
    school_left integer;
    moved_students integer := 0;
    left_alone integer := 0;
    removed_sign_in text;
    deleted_2027 integer := 0;
    unlabelled_2027 integer := 0;
    made_new_agents integer := 0;
    made_codes integer := 0;
    made_season integer := 0;
    made_assigned integer := 0;
    season_left integer;
    -- Whether the block just run wrote anything, so only then is it stamped.
    wrote boolean;
    interview_count integer;
    waiting_interview public.interviews;

    role_spec record;
    the_role uuid;
    staff_spec record;
    year_spec record;
    agent_spec record;
    each_class public.lead_class;
    import_rows jsonb;
    verdict jsonb;
    answer jsonb;
    zuberi_id uuid;
    zuberi_login uuid;
    a_stream public.streams;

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
    admissions_staff uuid;
    manager_staff uuid;
    promo_spec record;
    verdicts jsonb;
    the_request uuid;
    the_follow_up uuid;
    assignee_staff uuid;
    the_day date;
    expected_status text;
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
    -- A database with real staff in it is not the demo, whatever its marker
    -- says. Staff added on the demo after its Manager are people the owner
    -- trains there.
    if exists (
        select 1 from public.staff_members m
        where m.role_id <> public.super_admin_role_id()
          and m.email not like '%@' || staff_domain
          and not exists (
              select 1 from public.staff_members d
              where lower(d.email) = manager_email and d.created_at < m.created_at
          )
    ) then
        raise exception 'not_the_demo_database'
            using detail = 'A staff member here has an address outside the demo domain.';
    end if;

    ---------------------------------------------------------------------------
    -- The plan, checked against itself before anything is written
    ---------------------------------------------------------------------------
    -- The 2026 streams in the order the Seats screen shows them: who each
    -- takes, how many children it is to hold, and its places.
    create temp table demo_streams on commit drop as
    select v.place, v.class_name::public.lead_class as class_name, v.label, v.takes::public.stream_takes as takes,
           v.children, case when v.class_name like 'FORM %' then 45 else 40 end as final_seats
    from (values
        ( 1, 'DAY CARE', 'A', 'Mixed', 30),
        ( 2, 'KG 1',     'A', 'Mixed', 36),
        ( 3, 'KG 2',     'A', 'Mixed', 38),
        ( 4, 'STD 1',    'A', 'Mixed', 40),
        ( 5, 'STD 2',    'A', 'Mixed', 40),
        ( 6, 'STD 3',    'A', 'Mixed', 39),
        ( 7, 'STD 4',    'A', 'Mixed', 40),
        ( 8, 'STD 5',    'A', 'Mixed', 37),
        ( 9, 'STD 6',    'A', 'Mixed', 40),
        (10, 'STD 7',    'A', 'Boys',  28),
        (11, 'STD 7',    'A', 'Girls', 27),
        (12, 'FORM 1',   'A', 'Boys',  45),
        (13, 'FORM 1',   'B', 'Boys',  45),
        (14, 'FORM 1',   'A', 'Girls', 44),
        (15, 'FORM 1',   'B', 'Girls', 42),
        (16, 'FORM 2',   'A', 'Girls', 45),
        (17, 'FORM 2',   'B', 'Girls', 43),
        (18, 'FORM 2',   'A', 'Boys',  45),
        (19, 'FORM 3',   'A', 'Boys',  41),
        (20, 'FORM 3',   'A', 'Girls', 44),
        (21, 'FORM 4',   'A', 'Boys',  43),
        (22, 'FORM 4',   'A', 'Girls', 45)
    ) as v(place, class_name, label, takes, children);

    -- The agents' students. plan: enrolled | declined_visited |
    -- declined_passed | declined_failed | applied | interviewed. The numbers
    -- are days before today: applied, visited (0 = came first on interview
    -- day), interviewed, paid in full, declined. `instalments` pays a deposit
    -- and three instalments 12 days apart instead of one Full payment, the
    -- last on the `paid` day. For `applied` the applied day, and for
    -- `interviewed` the interview day, is what a later run restores.
    create temp table demo_agent_students on commit drop as
    select * from (values
        -- ZHM-214, 2026: 6 Enrolled
        ( 1, 2026, 'enrolled',         'ZHM-214', 'AMANI',    'Boy',  'JUMA',      'KHAMIS',   'MWAKYUSA',  'REHEMA',    'SAIDI',    'MWAKYUSA',  'Mother',   'STD 1',  'Day',      430, 415, 400, 352,   0, false, 78.5),
        ( 2, 2026, 'enrolled',         'ZHM-214', 'NEEMA',    'Girl', 'OMARI',     'ALLY',     'KILONZO',   'OMARI',     'ALLY',     'KILONZO',   'Father',   'KG 2',   'Day',      425,   0, 398, 345,   0, true,  84.0),
        ( 3, 2026, 'enrolled',         'ZHM-214', 'BARAKA',   'Boy',  'SHABANI',   'HAMZA',    'MRISHO',    'SHABANI',   'HAMZA',    'MRISHO',    'Father',   'STD 4',  'Boarding', 418, 410, 396, 340,   0, false, 71.0),
        ( 4, 2026, 'enrolled',         'ZHM-214', 'ZAWADI',   'Girl', 'HASSANI',   'MWINYI',   'NYIRENDA',  'MWANAIDI',  'KASSIMU',  'NYIRENDA',  'Mother',   'FORM 1', 'Boarding', 410,   0, 390, 331,   0, false, 88.5),
        ( 5, 2026, 'enrolled',         'ZHM-214', 'IDRISA',   'Boy',  'RASHIDI',   'SUDI',     'SHAURI',    'RASHIDI',   'SUDI',     'SHAURI',    'Father',   'STD 6',  'Day',      402, 395, 384, 318,   0, true,  66.5),
        ( 6, 2026, 'enrolled',         'ZHM-214', 'SALMA',    'Girl', 'SELEMANI',  'MOHAMEDI', 'MFAUME',    'ZAINABU',   'ISSA',     'MFAUME',    'Mother',   'STD 2',  'Day',      396,   0, 379, 322,   0, false, 92.0),
        -- ZHM-214, 2026: 2 Declined
        ( 7, 2026, 'declined_visited', 'ZHM-214', 'HAMISI',   'Boy',  'ABDALLAH',  'KHAMIS',   'KOMBO',     'ABDALLAH',  'KHAMIS',   'KOMBO',     'Father',   'STD 3',  'Day',      421, 409,   0,   0, 371, false, null),
        ( 8, 2026, 'declined_passed',  'ZHM-214', 'TUMAINI',  'Girl', 'ATHUMANI',  'ALLY',     'MAKAME',    'SUBIRA',    'HAMZA',    'MAKAME',    'Guardian', 'FORM 2', 'Boarding', 407, 399, 388,   0, 301, false, 69.0),
        -- ZHM-214, 2027: 2 Enrolled
        ( 9, 2027, 'enrolled',         'ZHM-214', 'IMANI',    'Girl', 'MUSSA',     'SAIDI',    'MNYAMPALA', 'MUSSA',     'SAIDI',    'MNYAMPALA', 'Father',   'STD 1',  'Day',       82,  70,  58,  41,   0, false, 81.5),
        (10, 2027, 'enrolled',         'ZHM-214', 'FARAJA',   'Boy',  'RAMADHANI', 'MWINYI',   'LUGENDO',   'KHADIJA',   'SUDI',     'LUGENDO',   'Mother',   'FORM 1', 'Boarding',  76,   0,  55,  12,   0, true,  74.0),
        -- ZHM-214, 2027: 1 Declined, Did not pass interview
        (11, 2027, 'declined_failed',  'ZHM-214', 'JUMA',     'Boy',  'SALUMU',    'KASSIMU',  'KIHIYO',    'SALUMU',    'KASSIMU',  'KIHIYO',    'Father',   'STD 5',  'Day',       64,  52,  46,   0,  40, false, 31.5),
        -- ZHM-214, 2027: 10 Applied 15 to 40 days ago, no visit
        (12, 2027, 'applied',          'ZHM-214', 'UPENDO',   'Girl', 'YUSUFU',    'HAMZA',    'MBWANA',    'HALIMA',    'ALLY',     'MBWANA',    'Mother',   'KG 1',   'Day',       15,   0,   0,   0,   0, false, null),
        (13, 2027, 'applied',          'ZHM-214', 'FURAHA',   'Girl', 'ISSA',      'MOHAMEDI', 'CHANDE',    'ISSA',      'MOHAMEDI', 'CHANDE',    'Father',   'STD 2',  'Day',       17,   0,   0,   0,   0, false, null),
        (14, 2027, 'applied',          'ZHM-214', 'OMARI',    'Boy',  'JUMA',      'SUDI',     'MTORO',     'TATU',      'KHAMIS',   'MTORO',     'Mother',   'STD 3',  'Boarding',  19,   0,   0,   0,   0, false, null),
        (15, 2027, 'applied',          'ZHM-214', 'REHEMA',   'Girl', 'BAKARI',    'SAIDI',    'KISOMA',    'BAKARI',    'SAIDI',    'KISOMA',    'Father',   'STD 7',  'Day',       22,   0,   0,   0,   0, false, null),
        (16, 2027, 'applied',          'ZHM-214', 'BAKARI',   'Boy',  'HAMISI',    'ALLY',     'NGWALE',    'ASHA',      'MWINYI',   'NGWALE',    'Mother',   'FORM 1', 'Boarding',  24,   0,   0,   0,   0, false, null),
        (17, 2027, 'applied',          'ZHM-214', 'MARIAMU',  'Girl', 'OMARI',     'KASSIMU',  'MWAKYUSA',  'OMARI',     'KASSIMU',  'MWAKYUSA',  'Father',   'KG 2',   'Day',       27,   0,   0,   0,   0, false, null),
        (18, 2027, 'applied',          'ZHM-214', 'RASHIDI',  'Boy',  'SHABANI',   'MOHAMEDI', 'KILONZO',   'SAIDA',     'HAMZA',    'KILONZO',   'Mother',   'STD 4',  'Day',       30,   0,   0,   0,   0, false, null),
        (19, 2027, 'applied',          'ZHM-214', 'LATIFA',   'Girl', 'HASSANI',   'KHAMIS',   'MRISHO',    'HASSANI',   'KHAMIS',   'MRISHO',    'Father',   'STD 1',  'Day',       33,   0,   0,   0,   0, false, null),
        (20, 2027, 'applied',          'ZHM-214', 'ABDALLAH', 'Boy',  'RASHIDI',   'ALLY',     'NYIRENDA',  'MWANAIDI',  'SUDI',     'NYIRENDA',  'Guardian', 'FORM 2', 'Boarding',  36,   0,   0,   0,   0, false, null),
        (21, 2027, 'applied',          'ZHM-214', 'NURU',     'Girl', 'SELEMANI',  'SAIDI',    'SHAURI',    'SELEMANI',  'SAIDI',    'SHAURI',    'Father',   'STD 6',  'Day',       40,   0,   0,   0,   0, false, null),
        -- ZHM-214, 2027: 11 Interviewed and Passed 8 to 30 days ago, interview fee Paid, no School-fee payment
        (22, 2027, 'interviewed',      'ZHM-214', 'ZAINABU',  'Girl', 'ABDALLAH',  'HAMZA',    'MFAUME',    'ABDALLAH',  'HAMZA',    'MFAUME',    'Father',   'STD 1',  'Day',       21,  14,   8,   0,   0, false, 77.0),
        (23, 2027, 'interviewed',      'ZHM-214', 'SELEMANI', 'Boy',  'ATHUMANI',  'MWINYI',   'KOMBO',     'REHEMA',    'KASSIMU',  'KOMBO',     'Mother',   'STD 2',  'Day',       24,   0,   9,   0,   0, false, 83.5),
        (24, 2027, 'interviewed',      'ZHM-214', 'KHADIJA',  'Girl', 'MUSSA',     'MOHAMEDI', 'MAKAME',    'MUSSA',     'MOHAMEDI', 'MAKAME',    'Father',   'KG 2',   'Day',       27,  18,  11,   0,   0, false, 90.0),
        (25, 2027, 'interviewed',      'ZHM-214', 'HASSANI',  'Boy',  'RAMADHANI', 'KHAMIS',   'MNYAMPALA', 'ZAWADI',    'ALLY',     'MNYAMPALA', 'Mother',   'STD 5',  'Boarding',  30,   0,  13,   0,   0, false, 68.5),
        (26, 2027, 'interviewed',      'ZHM-214', 'SUBIRA',   'Girl', 'SALUMU',    'SUDI',     'LUGENDO',   'SALUMU',    'SUDI',     'LUGENDO',   'Father',   'FORM 1', 'Boarding',  33,  22,  15,   0,   0, false, 72.0),
        (27, 2027, 'interviewed',      'ZHM-214', 'SHABANI',  'Boy',  'YUSUFU',    'SAIDI',    'KIHIYO',    'NEEMA',     'HAMZA',    'KIHIYO',    'Mother',   'STD 3',  'Day',       35,   0,  17,   0,   0, false, 86.5),
        (28, 2027, 'interviewed',      'ZHM-214', 'ASHA',     'Girl', 'ISSA',      'ALLY',     'MBWANA',    'ISSA',      'ALLY',     'MBWANA',    'Father',   'STD 4',  'Day',       38,  27,  20,   0,   0, false, 79.5),
        (29, 2027, 'interviewed',      'ZHM-214', 'SAIDA',    'Girl', 'JUMA',      'KASSIMU',  'CHANDE',    'JUMA',      'KASSIMU',  'CHANDE',    'Father',   'FORM 1', 'Day',       40,   0,  22,   0,   0, false, 64.0),
        (30, 2027, 'interviewed',      'ZHM-214', 'ATHUMANI', 'Boy',  'BAKARI',    'MWINYI',   'MTORO',     'HALIMA',    'MOHAMEDI', 'MTORO',     'Mother',   'STD 6',  'Boarding',  44,  31,  25,   0,   0, false, 75.0),
        (31, 2027, 'interviewed',      'ZHM-214', 'MWANAIDI', 'Girl', 'HAMISI',    'KHAMIS',   'KISOMA',    'HAMISI',    'KHAMIS',   'KISOMA',    'Father',   'STD 7',  'Day',       47,   0,  28,   0,   0, false, 93.5),
        (32, 2027, 'interviewed',      'ZHM-214', 'ISSA',     'Boy',  'OMARI',     'SUDI',     'NGWALE',    'TATU',      'SAIDI',    'NGWALE',    'Guardian', 'KG 1',   'Day',       49,  36,  30,   0,   0, false, 70.5),
        -- AAC-000, 2026: 6 Enrolled
        (33, 2026, 'enrolled',         'AAC-000', 'HUSSEINI', 'Boy',  'JABIRI',    'RAJABU',   'MSUYA',     'JABIRI',    'RAJABU',   'MSUYA',     'Father',   'KG 1',   'Day',      440, 428, 412, 360,   0, false, 80.0),
        (34, 2026, 'enrolled',         'AAC-000', 'AMINA',    'Girl', 'NASSORO',   'HEMEDI',   'KIMARO',    'FATUMA',    'SHAFII',   'KIMARO',    'Mother',   'STD 3',  'Day',      436,   0, 409, 356,   0, true,  87.5),
        (35, 2026, 'enrolled',         'AAC-000', 'IBRAHIMU', 'Boy',  'MAULIDI',   'TWAHA',    'MASSAWE',   'MAULIDI',   'TWAHA',    'MASSAWE',   'Father',   'STD 5',  'Boarding', 431, 420, 405, 349,   0, false, 73.0),
        (36, 2026, 'enrolled',         'AAC-000', 'HIDAYA',   'Girl', 'KHALFANI',  'MASOUD',   'LYIMO',     'ZUHURA',    'HABIBU',   'LYIMO',     'Mother',   'STD 7',  'Day',      427,   0, 401, 344,   0, false, 85.0),
        (37, 2026, 'enrolled',         'AAC-000', 'YAHYA',    'Boy',  'OTHMANI',   'FADHILI',  'MREMA',     'OTHMANI',   'FADHILI',  'MREMA',     'Father',   'FORM 2', 'Boarding', 422, 414, 397, 340,   0, true,  76.5),
        (38, 2026, 'enrolled',         'AAC-000', 'RUKIA',    'Girl', 'ISMAILI',   'ZAKARIA',  'TEMBA',     'HAWA',      'YAHYA',    'TEMBA',     'Mother',   'FORM 3', 'Boarding', 418,   0, 393, 336,   0, false, 90.5),
        -- AAC-000, 2026: 2 Declined
        (39, 2026, 'declined_visited', 'AAC-000', 'ZAKARIA',  'Boy',  'SHAFII',    'NASSORO',  'MOSHA',     'SHAFII',    'NASSORO',  'MOSHA',     'Father',   'STD 2',  'Day',      424, 411,   0,   0, 368, false, null),
        (40, 2026, 'declined_passed',  'AAC-000', 'SHARIFA',  'Girl', 'HEMEDI',    'JABIRI',   'MALISA',    'AISHA',     'RAJABU',   'MALISA',    'Mother',   'FORM 4', 'Boarding', 409, 398, 385,   0, 296, false, 71.5),
        -- AAC-000, 2027: 2 Enrolled, paid in November 2026
        (41, 2027, 'enrolled',         'AAC-000', 'MUNIRA',   'Girl', 'HABIBU',    'KHALFANI', 'KWEKA',     'HABIBU',    'KHALFANI', 'KWEKA',     'Father',   'STD 1',  'Day',       74,  63,  50,  18,   0, false, 82.5),
        (42, 2027, 'enrolled',         'AAC-000', 'NASSORO',  'Boy',  'RAJABU',    'MAULIDI',  'SWAI',      'SALAMA',    'OTHMANI',  'SWAI',      'Mother',   'FORM 1', 'Boarding',  69,   0,  47,  11,   0, false, 78.0),
        -- AAC-000, 2027: 1 Declined, Did not pass interview
        (43, 2027, 'declined_failed',  'AAC-000', 'TWAHA',    'Boy',  'MASOUD',    'ISMAILI',  'NGONYANI',  'MASOUD',    'ISMAILI',  'NGONYANI',  'Father',   'STD 4',  'Day',       66,  54,  45,   0,  39, false, 34.0),
        -- AAC-000, 2027: 10 Applied 15 to 40 days ago, no visit
        (44, 2027, 'applied',          'AAC-000', 'ZAITUNI',  'Girl', 'FADHILI',   'HUSSEINI', 'KAPINGA',   'FADHILI',   'HUSSEINI', 'KAPINGA',   'Father',   'KG 1',   'Day',       16,   0,   0,   0,   0, false, null),
        (45, 2027, 'applied',          'AAC-000', 'RAJABU',   'Boy',  'TWAHA',     'IBRAHIMU', 'MAPUNDA',   'MWAJUMA',   'SHAFII',   'MAPUNDA',   'Mother',   'STD 1',  'Day',       18,   0,   0,   0,   0, false, null),
        (46, 2027, 'applied',          'AAC-000', 'JAMILA',   'Girl', 'ZAKARIA',   'OTHMANI',  'KOMBA',     'ZAKARIA',   'OTHMANI',  'KOMBA',     'Father',   'STD 2',  'Day',       15,   0,   0,   0,   0, false, null),
        (47, 2027, 'applied',          'AAC-000', 'HABIBU',   'Boy',  'NASSORO',   'JABIRI',   'MBUNDA',    'NASSORO',   'JABIRI',   'MBUNDA',    'Father',   'STD 5',  'Boarding',  21,   0,   0,   0,   0, false, null),
        (48, 2027, 'applied',          'AAC-000', 'SABRA',    'Girl', 'HEMEDI',    'MASOUD',   'NJOVU',     'ASIA',      'HABIBU',   'NJOVU',     'Mother',   'FORM 1', 'Boarding',  25,   0,   0,   0,   0, false, null),
        (49, 2027, 'applied',          'AAC-000', 'ISMAILI',  'Boy',  'KHALFANI',  'YAHYA',    'MAGANGA',   'KHALFANI',  'YAHYA',    'MAGANGA',   'Father',   'KG 2',   'Day',       28,   0,   0,   0,   0, false, null),
        (50, 2027, 'applied',          'AAC-000', 'WARDA',    'Girl', 'MAULIDI',   'RAJABU',   'KAMBI',     'MAULIDI',   'RAJABU',   'KAMBI',     'Father',   'STD 3',  'Day',       31,   0,   0,   0,   0, false, null),
        (51, 2027, 'applied',          'AAC-000', 'FADHILI',  'Boy',  'SHAFII',    'TWAHA',    'NDUMBARO',  'MWANASHA',  'ISMAILI',  'NDUMBARO',  'Guardian', 'FORM 2', 'Boarding',  34,   0,   0,   0,   0, false, null),
        (52, 2027, 'applied',          'AAC-000', 'ASIA',     'Girl', 'OTHMANI',   'ZAKARIA',  'MAHENGE',   'OTHMANI',   'ZAKARIA',  'MAHENGE',   'Father',   'STD 6',  'Day',       37,   0,   0,   0,   0, false, null),
        (53, 2027, 'applied',          'AAC-000', 'KHALFANI', 'Boy',  'RAJABU',    'HEMEDI',   'HAJI',      'NASRA',     'MASOUD',   'HAJI',      'Mother',   'STD 7',  'Day',       40,   0,   0,   0,   0, false, null),
        -- AAC-000, 2027: 11 Interviewed and Passed 8 to 30 days ago, interview fee Paid, no School-fee payment
        (54, 2027, 'interviewed',      'AAC-000', 'AISHA',    'Girl', 'JABIRI',    'NASSORO',  'VUAI',      'JABIRI',    'NASSORO',  'VUAI',      'Father',   'STD 1',  'Day',       22,  15,   8,   0,   0, false, 79.0),
        (55, 2027, 'interviewed',      'AAC-000', 'MASOUD',   'Boy',  'HABIBU',    'FADHILI',  'AMEIR',     'SALAMA',    'KHALFANI', 'AMEIR',     'Mother',   'STD 2',  'Day',       25,   0,  10,   0,   0, false, 84.5),
        (56, 2027, 'interviewed',      'AAC-000', 'SALAMA',   'Girl', 'ISMAILI',   'MAULIDI',  'JUMBE',     'ISMAILI',   'MAULIDI',  'JUMBE',     'Father',   'KG 2',   'Day',       28,  19,  12,   0,   0, false, 88.0),
        (57, 2027, 'interviewed',      'AAC-000', 'OTHMANI',  'Boy',  'TWAHA',     'RAJABU',   'MSUYA',     'HAWA',      'NASSORO',  'MSUYA',     'Mother',   'STD 5',  'Boarding',  31,   0,  14,   0,   0, false, 69.5),
        (58, 2027, 'interviewed',      'AAC-000', 'NASRA',    'Girl', 'FADHILI',   'SHAFII',   'KIMARO',    'FADHILI',   'SHAFII',   'KIMARO',    'Father',   'FORM 1', 'Boarding',  34,  23,  16,   0,   0, false, 73.5),
        (59, 2027, 'interviewed',      'AAC-000', 'HEMEDI',   'Boy',  'ZAKARIA',   'MASOUD',   'MASSAWE',   'RUKIA',     'HEMEDI',   'MASSAWE',   'Mother',   'STD 3',  'Day',       36,   0,  18,   0,   0, false, 87.0),
        (60, 2027, 'interviewed',      'AAC-000', 'HUSNA',    'Girl', 'YAHYA',     'JABIRI',   'LYIMO',     'YAHYA',     'JABIRI',   'LYIMO',     'Father',   'STD 4',  'Day',       39,  28,  21,   0,   0, false, 80.5),
        (61, 2027, 'interviewed',      'AAC-000', 'JABIRI',   'Boy',  'KHALFANI',  'OTHMANI',  'MREMA',     'KHALFANI',  'OTHMANI',  'MREMA',     'Father',   'FORM 1', 'Day',       41,   0,  23,   0,   0, false, 66.0),
        (62, 2027, 'interviewed',      'AAC-000', 'BAHATI',   'Girl', 'MAULIDI',   'HABIBU',   'TEMBA',     'ZUHURA',    'TWAHA',    'TEMBA',     'Mother',   'STD 6',  'Boarding',  45,  32,  26,   0,   0, false, 76.0),
        (63, 2027, 'interviewed',      'AAC-000', 'ZAKARIA',  'Boy',  'RAJABU',    'ISMAILI',  'MOSHA',     'RAJABU',    'ISMAILI',  'MOSHA',     'Father',   'STD 7',  'Day',       48,   0,  28,   0,   0, false, 91.5),
        (64, 2027, 'interviewed',      'AAC-000', 'TABU',     'Girl', 'NASSORO',   'YAHYA',    'MALISA',    'FATUMA',    'MASOUD',   'MALISA',    'Guardian', 'KG 1',   'Day',       50,  37,  30,   0,   0, false, 72.5)
    ) as v(n, school_year, plan, agent_code, first_name, gender, father_first, father_middle, father_last,
           parent_first, parent_middle, parent_last, relationship, school_class, boarding,
           applied_ago, visited_ago, interviewed_ago, paid_ago, declined_ago, instalments, score);

    -- The rest of the 2026 school: how many boys and girls each class takes
    -- besides the agents' Enrolled students, with invented names and dates.
    -- Student n gets the Admission form key md5('al-rahmah-demo-student-' || n),
    -- as the agents' students do; n runs from 101.
    create temp table demo_school on commit drop as
    with spec (place, class_name, boys, girls, boarding_every) as (values
        ( 1, 'DAY CARE', 16, 14, 0),
        ( 2, 'KG 1',     16, 19, 0),
        ( 3, 'KG 2',     20, 17, 0),
        ( 4, 'STD 1',    20, 19, 5),
        ( 5, 'STD 2',    19, 20, 5),
        ( 6, 'STD 3',    18, 20, 5),
        ( 7, 'STD 4',    21, 18, 5),
        ( 8, 'STD 5',    16, 20, 3),
        ( 9, 'STD 6',    19, 20, 3),
        (10, 'STD 7',    28, 26, 3),
        (11, 'FORM 1',   90, 85, 2),
        (12, 'FORM 2',   44, 88, 2),
        (13, 'FORM 3',   41, 43, 2),
        (14, 'FORM 4',   43, 45, 2)
    ),
    seats as (
        select (row_number() over (order by sp.place, g.gender, k))::integer as i, sp.class_name, g.gender, sp.boarding_every
        from spec sp
        cross join lateral (values ('Boy', sp.boys), ('Girl', sp.girls)) as g(gender, how_many)
        cross join generate_series(1, g.how_many) as k
    ),
    names as (
        select
            array['AMANI','BARAKA','IDRISA','HAMISI','JUMA','OMARI','BAKARI','RASHIDI','ABDALLAH','SELEMANI',
                  'HASSANI','SHABANI','ATHUMANI','ISSA','MUSSA','YUSUFU','SAIDI','KHAMIS','ALLY','HAMZA',
                  'SUDI','KASSIMU','MOHAMEDI','RAMADHANI','SALUMU','MWINYI','FARAJA','JABIRI','MAULIDI','HUSSEINI',
                  'ISMAILI','IBRAHIMU','SULEIMANI','MAHMOUDI','NASSORO','RAJABU','SHAFII','HEMEDI','KHALFANI','MASOUD',
                  'FADHILI','HABIBU','TWAHA','YAHYA','ZAKARIA','OTHMANI','HAMADI','SHEHE','MBARAKA','AMIRI'] as boys,
            array['NEEMA','ZAWADI','SALMA','TUMAINI','IMANI','UPENDO','FURAHA','REHEMA','MARIAMU','LATIFA',
                  'NURU','ZAINABU','KHADIJA','SUBIRA','ASHA','SAIDA','MWANAIDI','HALIMA','TATU','SAUDA',
                  'AMINA','FATUMA','MWAJUMA','HADIJA','ZUHURA','RUKIA','SHARIFA','HAWA','MWANAHAWA','ZAITUNI',
                  'JAMILA','HIDAYA','MWANASHA','SABRA','ASIA','RAHMA','AISHA','SALAMA','NASRA','MUNIRA',
                  'WARDA','SHUFAA','MWAMINI','ZAMDA','TABU','AZIZA','BAHATI','HUSNA','KURWA','DOTO'] as girls,
            array['MWAKYUSA','KILONZO','MRISHO','NYIRENDA','SHAURI','MFAUME','KOMBO','MAKAME','MNYAMPALA','LUGENDO',
                  'KIHIYO','MBWANA','CHANDE','MTORO','KISOMA','NGWALE','KIBWANA','MZEE','MSUYA','MASSAWE',
                  'KIMARO','MUSHI','LYIMO','MREMA','SWAI','TEMBA','MOSHA','MALISA','KWEKA','HAJI',
                  'VUAI','AMEIR','JUMBE','MAGANGA','NDUMBARO','KAMBI','MAPUNDA','KAPINGA','NGONYANI','KOMBA',
                  'MBUNDA','MAHENGE','NJOVU','MKWAWA','LUKUMAY'] as families
    ),
    dated as (
        select st.*, x.*,
            date '2025-06-02' + (st.i * 37) % 200 as applied_on
        from seats st
        cross join names x
    )
    select
        100 + d.i as n,
        d.i,
        d.class_name::public.lead_class as class_name,
        d.gender,
        case when d.boarding_every > 0 and d.i % d.boarding_every = 0 then 'Boarding' else 'Day' end as boarding,
        case when d.gender = 'Boy' then d.boys[1 + (d.i * 7) % 50] else d.girls[1 + (d.i * 7) % 50] end as first_name,
        d.boys[1 + (d.i * 11 + 5) % 50] as father_first,
        d.boys[1 + (d.i * 17 + 2) % 50] as father_middle,
        d.families[1 + (d.i * 13 + 1) % 45] as father_last,
        case when d.i % 23 = 0 then 'Guardian' when d.i % 5 in (3, 4) then 'Mother' else 'Father' end as relationship,
        d.girls[1 + (d.i * 19 + 3) % 50] as mother_first,
        d.boys[1 + (d.i * 23 + 7) % 50] as mother_middle,
        d.families[1 + (d.i * 29 + 11) % 45] as mother_last,
        d.applied_on,
        case when d.i % 4 = 0 then d.applied_on + 2 + d.i % 5 end as visited_on,
        d.applied_on + 8 + d.i % 17 as interviewed_on,
        -- One Full payment, or a deposit and three instalments (every third).
        d.i % 3 = 0 as instalments,
        d.applied_on + 8 + d.i % 17 + 5 + (d.i * 11) % 30 as first_paid_on,
        52 + (d.i * 7) % 44 + case when d.i % 2 = 0 then 0.5 else 0 end as score
    from dated d;

    -- Each class holds as many children as its streams are to, and each
    -- Boys or Girls stream's class has the boys or girls to fill it.
    if exists (
        select 1
        from (select w.class_name,
                     sum(w.children) as planned,
                     sum(w.children) filter (where w.takes = 'Boys') as planned_boys,
                     sum(w.children) filter (where w.takes = 'Girls') as planned_girls,
                     bool_or(w.takes = 'Mixed') as mixed
              from demo_streams w group by w.class_name) p
        full join (select c.class_name, count(*) as children,
                          count(*) filter (where c.gender = 'Boy') as boys,
                          count(*) filter (where c.gender = 'Girl') as girls
                   from (select x.class_name, x.gender from demo_school x
                         union all
                         select a.school_class::public.lead_class, a.gender from demo_agent_students a
                         where a.school_year = 2026 and a.plan = 'enrolled') c
                   group by c.class_name) k on k.class_name = p.class_name
        where p.planned is distinct from k.children
           or (not p.mixed and (p.planned_boys is distinct from k.boys or p.planned_girls is distinct from k.girls))
    ) then
        raise exception 'demo_plan_mismatch'
            using detail = 'The 2026 streams and the students planned for them do not add up.';
    end if;
    select count(*) into school_size from demo_school;

    -- The 2027 students waiting at each step staff practise, on no code.
    -- plan: visited | registered | fee_paid | result_unsent | deposit. The
    -- numbers are days before today: applied, visited, registered for the
    -- interview (and interviewed, once a result is recorded), paid the
    -- deposit. First names come from the 2026 school, and the fathers' family
    -- names from a list the 2026 school and the agents' students never use,
    -- so the form never takes one for a 2026 child. Student n gets the form key
    -- md5('al-rahmah-demo-student-' || n); n runs from 2001.
    create temp table demo_waiting on commit drop as
    with spec (place, plan, how_many) as (values
        (1, 'visited', 8),
        (2, 'registered', 10),
        (3, 'fee_paid', 10),
        (4, 'result_unsent', 12),
        (5, 'deposit', 8)
    ),
    planned as (
        select (row_number() over (order by sp.place, k))::integer as i, sp.plan, k
        from spec sp
        cross join generate_series(1, sp.how_many) as k
    ),
    shaped as (
        select p.*,
            case when p.i % 2 = 0 then 'Girl' else 'Boy' end as gender,
            (array['KG 1', 'KG 2', 'STD 1', 'STD 2', 'STD 3', 'STD 4', 'STD 5', 'STD 6', 'STD 7',
                   'FORM 1', 'FORM 2', 'DAY CARE', 'FORM 3'])[1 + (p.i * 5) % 13] as class_name
        from planned p
    )
    select
        2000 + sh.i as n,
        sh.i,
        sh.plan,
        sh.class_name::public.lead_class as class_name,
        sh.gender,
        case when sh.i % 4 = 0 and sh.class_name not in ('DAY CARE', 'KG 1', 'KG 2') then 'Boarding' else 'Day' end as boarding,
        own.first_name,
        father.father_first,
        father.father_middle,
        (array['MTEMVU', 'KAWAWA', 'SOKOINE', 'NYALUSI', 'MWAMBENE', 'KIPOKOLA',
               'MAKONDA', 'LUHENDE', 'MWAKALINGA', 'SANGA', 'MBILINYI', 'MWASUMBI'])[1 + (sh.i * 5) % 12] as father_last,
        case when sh.i % 3 = 0 then 'Mother' else 'Father' end as relationship,
        mother.mother_first,
        mother.mother_middle,
        mother.mother_last,
        case sh.plan
            when 'visited' then 6 + 2 * sh.k
            when 'registered' then 4 + 2 * sh.k
            when 'fee_paid' then 5 + 2 * sh.k
            when 'result_unsent' then 10 + 2 * sh.k
            else 25 + 2 * sh.k
        end as applied_ago,
        case when sh.plan = 'visited' then 1 + sh.k end as visited_ago,
        case sh.plan
            when 'registered' then 1
            when 'fee_paid' then 1
            when 'result_unsent' then 1 + sh.k % 3
            when 'deposit' then 12 + sh.k
        end as interviewed_ago,
        case when sh.plan = 'deposit' then 3 + sh.k end as paid_ago,
        case when sh.plan = 'result_unsent' and sh.k in (4, 9) then 'Failed' else 'Passed' end as result,
        case when sh.plan = 'result_unsent' and sh.k in (4, 9) then 31.5 + sh.k else 58 + (sh.i * 7) % 38 + 0.5 end as score
    from shaped sh
    cross join lateral (
        select x.first_name from demo_school x where x.gender = sh.gender order by x.n offset (sh.i * 37) % 400 limit 1
    ) own
    cross join lateral (
        select x.father_first, x.father_middle from demo_school x order by x.n offset (sh.i * 53 + 11) % 800 limit 1
    ) father
    cross join lateral (
        select x.mother_first, x.mother_middle, x.mother_last from demo_school x order by x.n offset (sh.i * 71 + 5) % 800 limit 1
    ) mother;

    -- No waiting student shares a child's and father's names with another
    -- planned student.
    if exists (
        select 1
        from (select w.first_name, w.father_first, w.father_last, true as waiting from demo_waiting w
              union all
              select x.first_name, x.father_first, x.father_last, false from demo_school x
              union all
              select a.first_name, a.father_first, a.father_last, false from demo_agent_students a) every_child
        group by every_child.first_name, every_child.father_first, every_child.father_last
        having count(*) > 1 and bool_or(every_child.waiting)
    ) then
        raise exception 'demo_plan_mismatch'
            using detail = 'A waiting 2027 student has the same names as another planned student.';
    end if;

    -- The 2027 admission season (owner, 2026-12-03): 456 applicants for 2027
    -- in all, these 360 with the agents' 48 and the 48 waiting above, in
    -- every state the app shows, each state with enough students to show its
    -- action again and again before a reset.
    --
    -- 25 more Approved agents from an import in May 2026, each with three
    -- names, no mobile and no email, and how many of the season's students
    -- come on their code.
    create temp table demo_new_agents on commit drop as
    select v.place, v.code, v.full_name, v.students
    from (values
        ( 1, 'HSM-301', 'HALIMA SAIDI MKWIZU',          14),
        ( 2, 'AJK-302', 'ABDULRAHMAN JUMA KIGODA',      12),
        ( 3, 'MON-303', 'MWANAISHA OMARI NGELEJA',      10),
        ( 4, 'SHM-304', 'SAIDI HAMISI MASANJA',          9),
        ( 5, 'ZAM-305', 'ZAINABU ALLY MWINUKA',          8),
        ( 6, 'RSS-306', 'RAMADHANI SELEMANI SIMBEYE',    7),
        ( 7, 'FMK-307', 'FATUMA MUSSA KITWANA',          7),
        ( 8, 'YBM-308', 'YUSUFU BAKARI MWAKIPESILE',     6),
        ( 9, 'ARB-309', 'AMINA RASHIDI BUSHIRI',         6),
        (10, 'HIM-310', 'HAMZA ISSA MSEKWA',             5),
        (11, 'RAK-311', 'REHEMA ATHUMANI KISENGE',       5),
        (12, 'MKM-312', 'MOHAMEDI KHAMIS MBEGU',         4),
        (13, 'SHN-313', 'SAUDA HASSANI NYONI',           4),
        (14, 'BSM-314', 'BAKARI SHABANI MWAKALUKWA',     4),
        (15, 'AYS-315', 'ASHA YAHYA SEMBEJA',            3),
        (16, 'OSK-316', 'OMARI SUDI KIONDO',             3),
        (17, 'MJM-317', 'MARIAMU JABIRI MAKOYE',         3),
        (18, 'IRM-318', 'ISSA RAJABU MWAKIBETE',         2),
        (19, 'THL-319', 'TATU HEMEDI LUBAVA',            2),
        (20, 'SMN-320', 'SELEMANI MAULIDI NGAILO',       2),
        (21, 'HNM-321', 'HADIJA NASSORO MSHANA',         2),
        (22, 'JFK-322', 'JUMA FADHILI KIBONDE',          1),
        (23, 'NHM-323', 'NEEMA HABIBU MWAKYOMA',         1),
        (24, 'KTC-324', 'KHAMIS TWAHA CHAULA',           1),
        (25, 'SOM-325', 'SALMA OTHMANI MAPALALA',        1)
    ) as v(place, code, full_name, students);

    -- Four more Promo codes, each made by the Manager on its day. AS-135
    -- (above) dates from 1 October 2026. A code takes nothing off an
    -- application sent before it was made (#471), so a student gets only a
    -- code older than their application.
    create temp table demo_promo_codes on commit drop as
    select v.place, v.code, v.code_name, v.amount, v.made_on
    from (values
        (1, 'KARIBU27', 'Karibu 2027',      15000, date '2026-06-01'),
        (2, 'SABASABA', 'Saba Saba stand',  25000, date '2026-07-01'),
        (3, 'WAZAZI',   'Parents'' evening', 10000, date '2026-09-01'),
        (4, 'RAFIKI',   'Bring a friend',   15000, date '2026-10-15')
    ) as v(place, code, code_name, amount, made_on);

    -- The season's students. plan names the state each ends in; walk_ins of
    -- them came to the front desk with no form (the New student form), the
    -- rest sent the Admission form with an agent's code, a Promo code or
    -- none. Every number below is days before today; nothing happens today,
    -- and each step comes after the one before. `shift` builds a student that
    -- many days later and then moves all their dates back (demo_shift_lead),
    -- for a follow-up that is overdue: a follow-up can only be planned for
    -- today or later. Student n gets the form key
    -- md5('al-rahmah-demo-student-' || n); n runs from 3001. The family's
    -- number is +255 700 03x xxx.
    create temp table demo_season on commit drop as
    with spec (place, plan, how_many, walk_ins) as (values
        ( 1, 'applied',                80,  0),
        ( 2, 'visited',                35, 16),
        ( 3, 'registered',             15,  4),
        ( 4, 'fee_paid',               15,  4),
        ( 5, 'result_fee_unpaid',       6,  0),
        ( 6, 'result_unsent',          24,  4),
        ( 7, 'corrected',               6,  0),
        ( 8, 'conditional',             8,  1),
        ( 9, 'agreement_signed',        6,  0),
        (10, 'passed',                 40,  6),
        (11, 'failed',                  6,  1),
        (12, 'failed_follow_up',        6,  0),
        (13, 'follow_up_today',         6,  0),
        (14, 'follow_up_overdue',       6,  0),
        (15, 'deposit',                12,  2),
        (16, 'first_instalment',       10,  1),
        (17, 'enrolled',                8,  1),
        (18, 'declined_elsewhere',      5,  2),
        (19, 'declined_changed_plans',  5,  2),
        (20, 'declined_fees',           5,  0),
        (21, 'declined_payment',        5,  0),
        (22, 'declined_no_seat',        5,  0),
        (23, 'declined_failed',         5,  0),
        (24, 'declined_unreachable',    5,  0),
        (25, 'declined_school',         5,  1),
        (26, 'declined_other',          5,  0),
        (27, 'reopening_pending',       6,  0),
        (28, 'inactive',                5,  1),
        (29, 'archived',                5,  0),
        (30, 'reopened',                5,  0),
        (31, 'reopened_retake',         5,  0)
    ),
    planned as (
        select (row_number() over (order by sp.place, k))::integer as i, sp.plan, k, k <= sp.walk_ins as walk_in
        from spec sp
        cross join generate_series(1, sp.how_many) as k
    ),
    -- How far each got before a decline, a mark or a reopening, and its result.
    shaped as (
        select p.*,
            case
                when p.plan in ('applied', 'archived') and (p.plan = 'applied' or p.k <= 3) then 'applied'
                when p.plan in ('follow_up_today', 'follow_up_overdue') then
                    case when p.k <= 2 then 'applied' when p.k <= 4 then 'visited' else 'released' end
                when p.plan = 'declined_elsewhere' then case when p.k in (3, 4) then 'applied' else 'visited' end
                when p.plan = 'declined_changed_plans' then
                    case when p.k = 3 then 'applied' when p.k = 5 then 'released' else 'visited' end
                when p.plan in ('declined_unreachable', 'declined_other') then
                    case when p.k <= case p.plan when 'declined_other' then 2 else 3 end then 'applied' else 'visited' end
                when p.plan = 'reopening_pending' then case when p.k <= 3 then 'visited' else 'released' end
                when p.plan = 'inactive' then case when p.k in (2, 3) then 'applied' else 'visited' end
                when p.plan = 'reopened' then case when p.k <= 3 then 'visited' else 'applied' end
                when p.plan in ('visited', 'archived') then 'visited'
                when p.plan in ('registered', 'fee_paid') then p.plan
                when p.plan = 'result_fee_unpaid' then 'result_unpaid'
                when p.plan = 'result_unsent' then 'result'
                when p.plan in ('deposit', 'declined_payment') or (p.plan = 'declined_no_seat' and p.k = 3) then 'deposit'
                when p.plan = 'first_instalment' then 'first'
                when p.plan = 'enrolled' then 'enrolled'
                else 'released'
            end as base,
            case
                when p.plan = 'result_fee_unpaid' then case when p.k % 3 = 0 then 'Failed' else 'Passed' end
                when p.plan = 'result_unsent' then case when p.k <= 10 then 'Passed' when p.k <= 18 then 'Conditional' else 'Failed' end
                when p.plan = 'corrected' then case when p.k in (2, 5) then 'Conditional' else 'Passed' end
                when p.plan in ('conditional', 'agreement_signed', 'declined_school') then 'Conditional'
                when p.plan in ('failed', 'failed_follow_up', 'declined_failed') then 'Failed'
                when p.plan = 'reopened_retake' then case when p.k <= 3 then 'Failed' else 'Passed' end
                else 'Passed'
            end as outcome,
            -- The interview day.
            case p.plan
                when 'registered' then 1 + p.k % 3
                when 'fee_paid' then 1 + p.k % 3
                when 'result_fee_unpaid' then 2 + p.k
                when 'result_unsent' then 1 + p.k % 6
                when 'corrected' then 6 + 2 * p.k
                when 'conditional' then 3 + 3 * p.k
                when 'agreement_signed' then 10 + 4 * p.k
                when 'passed' then 5 + (p.k * 11) % 95
                when 'failed' then 4 + (p.k * 4) % 26
                when 'failed_follow_up' then 5 + (p.k * 3) % 25
                when 'follow_up_today' then 5 + p.k
                when 'follow_up_overdue' then 12 + p.k
                when 'deposit' then 20 + (p.k * 7) % 60
                when 'first_instalment' then 30 + (p.k * 7) % 60
                when 'enrolled' then 60 + (p.k * 5) % 40
                when 'declined_changed_plans' then 25
                when 'declined_fees' then 20 + 6 * p.k
                when 'declined_payment' then 60 + 5 * p.k
                when 'declined_no_seat' then 30 + 5 * p.k
                when 'declined_failed' then 15 + 5 * p.k
                when 'declined_school' then 20 + 5 * p.k
                when 'reopening_pending' then 25 + 4 * p.k
                when 'reopened_retake' then 30 + 6 * p.k
            end as interview_day
        from planned p
    ),
    -- Applied and visited days, for those who stopped before an interview.
    early as (
        select sh.*,
            case
                when sh.base not in ('applied', 'visited') then null
                when sh.walk_in then null
                when sh.plan = 'applied' then case when sh.k <= 62 then 1 + (sh.k * 29) % 62 else 63 + (sh.k * 17) % 58 end
                when sh.plan = 'visited' then 5 + (sh.k * 7) % 55
                when sh.plan = 'follow_up_today' then case when sh.k <= 2 then 5 + 3 * sh.k else 8 + 2 * sh.k end
                when sh.plan = 'follow_up_overdue' then case when sh.k <= 2 then 12 + 3 * sh.k else 15 + 2 * sh.k end
                when sh.plan = 'declined_elsewhere' then case when sh.k <= 4 then 20 + 4 * sh.k else 30 end
                when sh.plan = 'declined_changed_plans' then case when sh.k = 3 then 40 else 35 end
                when sh.plan = 'declined_unreachable' then case when sh.k <= 3 then 30 + 5 * sh.k else 40 + 3 * sh.k end
                when sh.plan = 'declined_other' then case when sh.k <= 2 then 25 + 10 * sh.k else 42 + sh.k end
                when sh.plan = 'reopening_pending' then 30 + 4 * sh.k
                when sh.plan = 'inactive' then case when sh.k <= 3 then 50 + 10 * sh.k else 60 + 5 * sh.k end
                when sh.plan = 'archived' then case when sh.k <= 3 then 70 + 8 * sh.k else 90 + 5 * sh.k end
                when sh.plan = 'reopened' then case when sh.k <= 3 then 40 + 5 * sh.k else 40 + 6 * sh.k end
            end as early_applied,
            case
                when sh.base <> 'visited' then null
                when sh.plan = 'visited' then
                    case when sh.walk_in then 1 + (sh.k * 5) % 40
                         else 1 + (sh.k * 3) % (4 + (sh.k * 7) % 55) end
                when sh.plan = 'follow_up_today' then 3 + sh.k
                when sh.plan = 'follow_up_overdue' then 9 + sh.k
                when sh.plan = 'declined_elsewhere' then case when sh.walk_in then 10 + 5 * sh.k else 25 end
                when sh.plan = 'declined_changed_plans' then case when sh.walk_in then 15 + 4 * sh.k else 30 end
                when sh.plan = 'declined_unreachable' then 30 + sh.k
                when sh.plan = 'declined_other' then 36 + sh.k
                when sh.plan = 'reopening_pending' then 22 + 3 * sh.k
                when sh.plan = 'inactive' then case when sh.walk_in then 51 else 55 + 5 * sh.k end
                when sh.plan = 'archived' then 84 + 5 * sh.k
                when sh.plan = 'reopened' then 32 + 4 * sh.k
            end as early_visited
        from shaped sh
    ),
    dated as (
        select e.*,
            coalesce(e.early_applied,
                case when e.interview_day is not null and not e.walk_in then e.interview_day + 5 + (e.i * 7) % 26 end) as applied_ago,
            -- A visit of its own: the walk-in's first day, or a visit before
            -- any interview. Everyone else visits on interview morning.
            coalesce(e.early_visited,
                case when e.interview_day is not null and e.walk_in then e.interview_day + e.i % 4 end) as visited_ago,
            -- The result sent: the afternoon of the interview, or the next day.
            case when e.base in ('released', 'deposit', 'first', 'enrolled') then
                e.interview_day - case when e.plan in ('conditional', 'passed') and e.k % 2 = 0 then 1 else 0 end
            end as released_ago
        from early e
    )
    select
        3000 + d.i as n,
        d.i,
        d.k,
        d.plan,
        d.base,
        d.walk_in,
        d.applied_ago,
        d.visited_ago,
        case when d.base not in ('applied', 'visited') then d.interview_day end as interview_ago,
        d.base not in ('applied', 'visited', 'registered', 'result_unpaid') as fee_paid,
        case when d.base in ('result_unpaid', 'result', 'released', 'deposit', 'first', 'enrolled') then d.outcome end as result,
        case d.outcome
            when 'Passed' then 60.5 + (d.i * 7) % 36
            when 'Conditional' then 45.0 + (d.i * 3) % 14
            else 22.5 + (d.i * 5) % 20
        end as score,
        d.released_ago,
        -- A result changed after it was sent: two Conditional become Passed,
        -- one Passed becomes Conditional, the rest only change the score.
        case when d.plan = 'corrected' then 1 + d.k % 3 end as corrected_ago,
        case when d.plan = 'corrected' then
            case d.k when 2 then 'Passed' when 5 then 'Passed' when 3 then 'Conditional' else 'Passed' end
        end as corrected_result,
        case when d.plan = 'corrected' then
            case d.k when 2 then 61.5 when 5 then 63.0 when 3 then 57.0 else 60.5 + (d.i * 7) % 36 + case when d.k % 2 = 0 then -4.5 else 3.0 end end
        end as corrected_score,
        case when d.plan = 'agreement_signed' then d.interview_day - 2 - d.k % 4 end as signed_ago,
        -- School-fee payments: an Initial deposit, a first instalment that
        -- reaches 40%, or the whole fee at once or in four parts.
        case
            when d.plan = 'deposit' then 2 + (d.k * 5) % (d.interview_day - 6)
            when d.plan = 'first_instalment' then 10 + (d.k * 3) % (d.interview_day - 15)
            when d.plan = 'enrolled' and d.k % 2 = 0 then d.interview_day - 10
            when d.plan = 'declined_payment' then d.interview_day - 8
            when d.plan = 'declined_no_seat' and d.k = 3 then d.interview_day - 10
        end as deposit_ago,
        case when d.plan = 'deposit' and d.k % 4 = 0 then 350000 else 300000 end as deposit_amount,
        case
            when d.plan = 'first_instalment' then
                (10 + (d.k * 3) % (d.interview_day - 15)) - 2 - (d.k * 5) % ((10 + (d.k * 3) % (d.interview_day - 15)) - 3)
            when d.plan = 'enrolled' and d.k % 2 = 0 then d.interview_day - 30
        end as first_ago,
        case when d.plan = 'enrolled' and d.k % 2 = 0 then d.interview_day - 50 end as second_ago,
        case when d.plan = 'enrolled' and d.k % 2 = 0 then d.interview_day - 55 end as third_ago,
        case when d.plan = 'enrolled' and d.k % 2 = 1 then 5 + (d.k * 11) % 50 end as full_ago,
        -- Declines, with the reason staff choose.
        case d.plan
            when 'declined_elsewhere' then 'Enrolled elsewhere'
            when 'declined_changed_plans' then 'Family changed plans'
            when 'declined_fees' then 'Fees or cost'
            when 'declined_payment' then 'Fee payment not completed'
            when 'declined_no_seat' then 'No seat available'
            when 'declined_failed' then 'Did not pass interview'
            when 'declined_unreachable' then 'Unreachable after follow-up'
            when 'declined_school' then 'School decision'
            when 'declined_other' then 'Other'
            when 'reopening_pending' then case when d.k <= 3 then 'Family changed plans' else 'Fees or cost' end
            when 'reopened' then 'Family changed plans'
            when 'reopened_retake' then case when d.k <= 3 then 'Did not pass interview' else 'Fees or cost' end
        end as decline_reason,
        case when d.plan = 'declined_other' then
            (array['The family moved to Mwanza.', 'The child will repeat a year at the current school.',
                   'The parent asked to apply again next year.', 'The child won a place at a government school near home.',
                   'The parents want the child at the same school as an older brother.'])[d.k]
        end as decline_note,
        case d.plan
            when 'declined_elsewhere' then case when d.walk_in then d.visited_ago - 3 - d.k when d.k <= 4 then d.applied_ago - 7 else 12 end
            when 'declined_changed_plans' then case when d.walk_in then d.visited_ago - 6 when d.k = 3 then 20 when d.k = 4 then 14 else 9 end
            when 'declined_fees' then d.released_ago - 5 - d.k
            when 'declined_payment' then 3 + d.k
            when 'declined_no_seat' then 5 + d.k
            when 'declined_failed' then d.released_ago - 4
            when 'declined_school' then d.released_ago - 8
            when 'declined_other' then case when d.k <= 2 then d.applied_ago - 9 else 33 - d.k end
            -- Two days after the follow-up it ends was due.
            when 'declined_unreachable' then 3 + 2 * d.k
            when 'reopening_pending' then case when d.k <= 3 then d.visited_ago - 8 else d.released_ago - 7 end
            when 'reopened' then case when d.k <= 3 then d.visited_ago - 10 else d.applied_ago - 15 end
            when 'reopened_retake' then d.released_ago - 5
        end as declined_ago,
        -- Reopening: asked for, then approved by the Manager.
        case d.plan
            when 'reopening_pending' then case when d.k <= 3 then 1 + d.k else d.k - 2 end
            when 'reopened' then case when d.k <= 3 then d.visited_ago - 14 else d.applied_ago - 20 end
            when 'reopened_retake' then d.released_ago - 11
        end as reopen_asked_ago,
        case d.plan
            when 'reopened' then case when d.k <= 3 then d.visited_ago - 16 else d.applied_ago - 23 end
            when 'reopened_retake' then d.released_ago - 14
        end as reopen_approved_ago,
        -- Inactive and Archived marks.
        case d.plan when 'inactive' then 'Inactive' when 'archived' then 'Archived' end as closure_mark,
        case
            when d.plan = 'inactive' then case when d.k % 2 = 1 then 'No longer pursuing admission' else 'Family requested closure' end
            when d.plan = 'archived' then case d.k when 1 then 'Duplicate record' when 4 then 'Duplicate record'
                                                   when 2 then 'Record created in error' else 'Family requested closure' end
        end as closure_reason,
        case d.plan
            when 'inactive' then case when d.walk_in then 20 when d.k <= 3 then d.applied_ago - 20 else d.visited_ago - 25 end
            when 'archived' then case when d.k <= 3 then d.applied_ago - 30 else d.visited_ago - 30 end
        end as closure_ago,
        -- Follow-ups: the day one is planned for, in days from today (0 is
        -- today), and the day it was planned.
        case
            when d.plan = 'failed_follow_up' then 3 + 2 * d.k
            when d.plan in ('follow_up_today', 'follow_up_overdue', 'declined_unreachable') then 0
            when d.plan = 'reopened_retake' then 4 + 2 * d.k
            when d.plan = 'applied' and d.k in (5, 20, 40, 70) then 2 + d.k % 9
            when d.plan = 'visited' and d.k in (3, 12, 25) then 3 + d.k % 7
            when d.plan = 'passed' and d.k in (10, 30) then 5 + d.k % 5
        end as follow_up_in,
        case
            when d.plan = 'failed_follow_up' then d.released_ago
            when d.plan = 'follow_up_today' then 2
            when d.plan = 'follow_up_overdue' then 1 + d.k + 2
            when d.plan = 'declined_unreachable' then coalesce(d.visited_ago, d.applied_ago) - 2
            when d.plan = 'reopened_retake' then d.released_ago - 14
            when d.plan = 'applied' then d.applied_ago
            when d.plan = 'visited' then d.visited_ago
            when d.plan = 'passed' then d.released_ago
        end as follow_up_set_ago,
        case
            when d.plan = 'follow_up_overdue' then 1 + d.k
            when d.plan = 'declined_unreachable' then 5 + 2 * d.k
            else 0
        end as shift,
        -- A form sent again for a child on file, for Re-applications.
        case when (d.plan = 'applied' and d.k in (7, 33, 61, 80)) or (d.plan = 'visited' and d.k in (9, 21))
            then greatest(1, coalesce(d.visited_ago, d.applied_ago) / 2) end as reapplied_ago,
        -- A Staff child or Qualified orphan discount asked for, waiting for the Manager.
        case
            when d.plan = 'passed' and d.k in (4, 14, 24) then 'staff_child'
            when d.plan = 'passed' and d.k in (9, 19, 29) then 'qualified_orphan'
        end as discount_kind,
        -- Some open applicants are assigned to the Admissions staff member or the Manager.
        case
            when d.plan in ('enrolled', 'inactive', 'archived', 'reopening_pending') or d.plan like 'declined%' then null
            when d.i % 4 = 0 then 'admissions'
            when d.i % 9 = 0 then 'manager'
        end as assignee,
        (array['KG 1', 'STD 1', 'FORM 1', 'KG 2', 'STD 1', 'FORM 1', 'DAY CARE', 'STD 2', 'FORM 1', 'KG 1',
               'STD 3', 'STD 1', 'FORM 2', 'STD 4', 'KG 2', 'STD 5', 'FORM 1', 'STD 6', 'FORM 3', 'STD 7'])[1 + (d.i * 7) % 20] as class_name,
        case when d.i % 2 = 0 then 'Girl' else 'Boy' end as gender,
        case when d.i % 11 = 0 then 'Guardian' when d.i % 3 = 0 then 'Mother' else 'Father' end as relationship,
        '+25570003' || lpad(d.i::text, 4, '0') as family_phone
    from dated d;

    -- The day each Promo code counts from: its own, once it exists.
    create temp table demo_code_days on commit drop as
    select c.code, coalesce(
               (select (p.created_at at time zone 'Africa/Dar_es_Salaam')::date from public.promo_codes p where p.code = c.code),
               c.made_on) as made_on
    from (select p.code, p.made_on from demo_promo_codes p
          union all select 'AS-135', date '2026-10-01') c;

    -- Names, a boarding choice and where each one came from.
    create temp table demo_season_people on commit drop as
    with names as (
        select
            array['AMANI','BARAKA','IDRISA','HAMISI','JUMA','OMARI','BAKARI','RASHIDI','ABDALLAH','SELEMANI',
                  'HASSANI','SHABANI','ATHUMANI','ISSA','MUSSA','YUSUFU','SAIDI','KHAMIS','ALLY','HAMZA',
                  'SUDI','KASSIMU','MOHAMEDI','RAMADHANI','SALUMU','MWINYI','FARAJA','JABIRI','MAULIDI','HUSSEINI',
                  'ISMAILI','IBRAHIMU','SULEIMANI','MAHMOUDI','NASSORO','RAJABU','SHAFII','HEMEDI','KHALFANI','MASOUD',
                  'FADHILI','HABIBU','TWAHA','YAHYA','ZAKARIA','OTHMANI','HAMADI','SHEHE','MBARAKA','AMIRI'] as boys,
            array['NEEMA','ZAWADI','SALMA','TUMAINI','IMANI','UPENDO','FURAHA','REHEMA','MARIAMU','LATIFA',
                  'NURU','ZAINABU','KHADIJA','SUBIRA','ASHA','SAIDA','MWANAIDI','HALIMA','TATU','SAUDA',
                  'AMINA','FATUMA','MWAJUMA','HADIJA','ZUHURA','RUKIA','SHARIFA','HAWA','MWANAHAWA','ZAITUNI',
                  'JAMILA','HIDAYA','MWANASHA','SABRA','ASIA','RAHMA','AISHA','SALAMA','NASRA','MUNIRA',
                  'WARDA','SHUFAA','MWAMINI','ZAMDA','TABU','AZIZA','BAHATI','HUSNA','KURWA','DOTO'] as girls,
            -- Family names no other planned student has.
            array['MWAIPOPO','KIWELU','MALLYA','MINJA','SHIRIMA','NGOWI','URASSA','KISANGA','MWAKASEGE','MAHUNDI',
                  'LUSINDE','MWANGA','KILEO','MSANGI','MBWAMBO','NKYA','TARIMO','LYAMUYA','MLAY','KIMBE',
                  'MHAGAMA','NJAU','MWAKAJE','KASEMBE','MPONDA','CHAMBO','NDOSI','MATERU','KIMARIO','RINGO',
                  'MASHAURI','MWASHA','KAHABUKA','MKUDE','LIGALE','MAHIGI','MWAMBUNGU','KAPAMA','SEMBUCHE','MTUI'] as families
    ),
    -- Of those who sent the form, as many on an agent's code, a Promo code
    -- or none as the owner's split asks, spread evenly through the states.
    by_form as (
        select q.i, row_number() over (order by q.i)::integer as r
        from demo_season q
        where not q.walk_in
    ),
    agent_or_not as (
        select f.i, f.r, (f.r * 122) / 314 > ((f.r - 1) * 122) / 314 as agent
        from by_form f
    ),
    promo_or_form as (
        select a.i, row_number() over (order by a.i)::integer as r2
        from agent_or_not a
        where not a.agent
    ),
    -- Each agent's share of the 122, through a fixed shuffle.
    agent_slots as (
        select g.code, generate_series(
                   coalesce(sum(g.students) over (order by g.place rows between unbounded preceding and 1 preceding), 0) + 1,
                   sum(g.students) over (order by g.place)) as slot
        from demo_new_agents g
    ),
    agent_rows as (
        select a.i, 1 + ((row_number() over (order by a.i))::integer * 37) % 122 as slot
        from agent_or_not a
        where a.agent
    )
    select
        q.i,
        case
            when q.walk_in then 'walk_in'
            when ar.i is not null then 'agent'
            when (pf.r2 * 150) / 192 > ((pf.r2 - 1) * 150) / 192 then 'promo'
            else 'form'
        end as source,
        case
            when ar.i is not null then sl.code
            when (pf.r2 * 150) / 192 > ((pf.r2 - 1) * 150) / 192 then (
                -- A code made before the application day, picked in turn. A
                -- code already there counts from the day it holds, which a
                -- nightly reset has moved on since it was made.
                select c.code
                from demo_code_days c
                where c.made_on < today - q.applied_ago
                order by c.made_on, c.code
                offset (q.i * 7) % (select count(*) from demo_code_days m where m.made_on < today - q.applied_ago)
                limit 1)
        end as code,
        case when q.gender = 'Boy' then x.boys[1 + (q.i * 7) % 50] else x.girls[1 + (q.i * 7) % 50] end as first_name,
        x.boys[1 + (q.i * 11 + q.i / 40 * 3) % 50] as father_first,
        x.boys[1 + (q.i * 13 + 7) % 50] as father_middle,
        x.families[1 + (q.i * 7) % 40] as father_last,
        x.girls[1 + (q.i * 19 + 3) % 50] as mother_first,
        x.boys[1 + (q.i * 23 + 7) % 50] as mother_middle,
        x.families[1 + (q.i * 29 + 11) % 40] as mother_last,
        case when q.class_name not in ('DAY CARE', 'KG 1', 'KG 2') and q.i % 4 = 0 then 'Boarding' else 'Day' end as boarding
    from demo_season q
    cross join names x
    left join agent_rows ar on ar.i = q.i
    left join agent_slots sl on sl.slot = ar.slot
    left join promo_or_form pf on pf.i = q.i;

    -- The plan checked against itself: the counts the owner asked for, every
    -- step after the one before it and none today, a code for every student
    -- who brought one, and no names shared with another planned student.
    if (select count(*) from demo_season) <> 360
       or (select count(*) from demo_season_people where source = 'agent') <> 122
       or (select count(*) from demo_season_people where source = 'promo') <> 150
       or (select count(*) from demo_season_people where source = 'walk_in') <> 46
       or exists (select 1 from demo_season_people p where p.source in ('agent', 'promo') and p.code is null)
       or exists (select 1 from demo_season q where q.walk_in and q.applied_ago is not null)
       or exists (select 1 from demo_season q where not q.walk_in and q.applied_ago is null)
       or exists (
           select 1 from demo_season q
           -- Built `shift` days later, every step still before today; the
           -- unreachable family's decline comes after the move back.
           where least(q.applied_ago, q.visited_ago, q.interview_ago, q.released_ago, q.corrected_ago, q.signed_ago,
                       q.deposit_ago, q.first_ago, q.second_ago, q.third_ago, q.full_ago,
                       case when q.plan <> 'declined_unreachable' then q.declined_ago end,
                       q.reopen_asked_ago, q.reopen_approved_ago, q.closure_ago, q.follow_up_set_ago) - q.shift < 1
              or q.declined_ago < 1
              -- Everything after the application, the visit after it, the
              -- interview after the visit.
              or q.visited_ago >= q.applied_ago
              or q.interview_ago > coalesce(q.visited_ago, q.applied_ago)
              or (not q.walk_in and q.interview_ago >= coalesce(q.visited_ago, q.applied_ago))
              or q.released_ago > q.interview_ago
              or q.corrected_ago >= q.released_ago or q.signed_ago >= q.released_ago
              or q.deposit_ago >= coalesce(q.released_ago, q.interview_ago)
              or q.first_ago >= q.deposit_ago or q.second_ago >= q.first_ago or q.third_ago >= q.second_ago
              or q.full_ago >= q.released_ago
              or q.declined_ago >= coalesce(q.deposit_ago, q.released_ago, q.visited_ago, q.applied_ago)
              or q.reopen_asked_ago >= q.declined_ago or q.reopen_approved_ago >= q.reopen_asked_ago
              or q.closure_ago >= coalesce(q.visited_ago, q.applied_ago)
              or q.follow_up_set_ago > coalesce(q.reopen_approved_ago, q.released_ago, q.visited_ago, q.applied_ago)
              or q.reapplied_ago >= coalesce(q.visited_ago, q.applied_ago)
              -- Payments only once the 2027 Fee schedule was made.
              or greatest(q.deposit_ago, q.full_ago) > today - date '2026-08-18'
       )
    then
        raise exception 'demo_plan_mismatch'
            using detail = 'The 2027 season does not add up, or a step comes before the one it follows.';
    end if;
    if exists (
        select 1
        from (select p.first_name, p.father_first, p.father_last, true as season from demo_season_people p
              union all
              select w.first_name, w.father_first, w.father_last, false from demo_waiting w
              union all
              select x.first_name, x.father_first, x.father_last, false from demo_school x
              union all
              select a.first_name, a.father_first, a.father_last, false from demo_agent_students a) every_child
        group by every_child.first_name, every_child.father_first, every_child.father_last
        having count(*) > 1 and bool_or(every_child.season)
    ) then
        raise exception 'demo_plan_mismatch'
            using detail = 'A 2027 season student has the same names as another planned student.';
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
                'leads.decline', 'leads.edit', 'leads.view', 'payments.view', 'results.send', 'visits.record',
                'school.primary', 'school.secondary'],
                null::text),
            (2, 'Admissions Manager', array[
                'follow_ups.record', 'group_links.manage', 'interviews.record', 'leads.close', 'leads.create',
                'leads.decline', 'leads.edit', 'leads.view', 'payments.view', 'results.send', 'visits.record',
                'academic_years.manage', 'agents.approve', 'discount_codes.manage', 'discounts.approve',
                'leads.export', 'leads.import', 'lifecycle.intervene', 'reopenings.approve', 'reports.view',
                'school.primary', 'school.secondary'],
                'Admissions Staff'),
            (3, 'Accountant', array[
                'interview_payments.record', 'leads.view', 'payments.record', 'payments.view', 'reports.view',
                'school.primary', 'school.secondary'],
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
            ('MWANAHAWA SALUMU KIBWANA', manager_email, 'Admissions Manager'),
            ('LATIFA MUSSA CHANDE', admissions_email, 'Admissions Staff'),
            ('YUSUFU ATHUMANI MBWANA', accountant_email, 'Accountant')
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
    -- Fee schedules, Academic-year starts and the first 2026 streams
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
        -- One Mixed stream per class to begin 2026 with, as the school had;
        -- shaped into the plan below. 2027 gets none.
        if year_spec.school_year = 2026 then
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
        end if;
        if wrote then
            perform pg_temp.demo_stamp(run_start, year_spec.set_up_at);
        end if;
    end loop;

    ---------------------------------------------------------------------------
    -- The agents: access on, self-confirm on, one Approved record each from
    -- the import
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

    for agent_spec in
        select * from (values
            (1, 'ZHM-214', 'ZUBERI HAMADI MWINYIMKUU'),
            (2, 'AAC-000', 'ADAM AL-RAHMAH COMPLEX')
        ) as g(place, code, full_name)
        order by g.place
    loop
        if not exists (select 1 from public.agent_for_code(agent_spec.code)) then
            import_rows := jsonb_build_array(jsonb_build_object(
                'sheet_row', 2, 'code', agent_spec.code, 'full_name', agent_spec.full_name,
                'phone', null, 'whatsapp', null, 'email', null));
            verdict := public.check_agent_import(import_rows) -> 0 -> 'verdict';
            if verdict ->> 'verdict' <> 'create' then
                raise exception 'demo_agent_not_importable' using detail = format('%s: %s', agent_spec.code, verdict);
            end if;
            answer := public.confirm_agent_import(
                'Mawakala 2026.xlsx', 1,
                jsonb_build_array((import_rows -> 0) || jsonb_build_object('expected', verdict)));
            if answer ->> 'outcome' <> 'imported' then
                raise exception 'demo_agent_not_imported' using detail = format('%s: %s', agent_spec.code, answer);
            end if;
            made_agents := made_agents + 1;
            wrote := true;
        end if;
    end loop;
    if wrote then
        perform pg_temp.demo_stamp(run_start, timestamptz '2025-09-01 11:15+03');
    end if;

    -- ZUBERI's sign-in, removed once, as the Manager would on the Agents
    -- screen, so the mobile it used is free for another sign-up. Email
    -- self-confirm stays open, so the code can be claimed again in a demo.
    -- A sign-in made after any removal is left alone.
    select m.id into zuberi_id from public.agent_for_code(zuberi_code) m;
    if not exists (select 1 from public.agent_sign_in_removals r where r.agent_id = zuberi_id) then
        select si.login into zuberi_login from public.agent_sign_in(zuberi_id) si;
        if zuberi_login is not null then
            answer := public.remove_agent_sign_in(zuberi_id, false, zuberi_login);
            removed_sign_in := answer ->> 'signed_in_with';
            -- Stamped as an hour before this run: it is today's work, and
            -- well outside the window a later stamp reads.
            perform pg_temp.demo_stamp(run_start, run_start - interval '1 hour');
        end if;
    end if;

    ---------------------------------------------------------------------------
    -- The Promo code AS-135, as a Manager makes it on Promo codes: 20,000 off
    -- the 50,000 interview fee. One that exists is left as it is.
    ---------------------------------------------------------------------------
    wrote := false;
    if not exists (select 1 from public.promo_codes p where p.code = 'AS-135') then
        perform pg_temp.demo_as(manager_user);
        perform public.create_promo_code('AS-135 parents', 'AS-135', 20000, null, null);
        made_promo := true;
        wrote := true;
    end if;
    if wrote then
        perform pg_temp.demo_stamp(run_start, timestamptz '2026-10-01 10:00+03');
    end if;

    ---------------------------------------------------------------------------
    -- The 2027 season's agents, from one import in May 2026, and four more
    -- Promo codes, each made on its day
    ---------------------------------------------------------------------------
    wrote := false;
    perform pg_temp.demo_as(manager_user);
    select jsonb_agg(jsonb_build_object(
               'sheet_row', 1 + g.place, 'code', g.code, 'full_name', g.full_name,
               'phone', null, 'whatsapp', null, 'email', null) order by g.place)
    into import_rows
    from demo_new_agents g
    where not exists (select 1 from public.agent_for_code(g.code));
    if import_rows is not null then
        verdicts := public.check_agent_import(import_rows);
        if exists (
            select 1 from jsonb_array_elements(verdicts) v where v -> 'verdict' ->> 'verdict' <> 'create'
        ) then
            raise exception 'demo_agent_not_importable' using detail = verdicts::text;
        end if;
        answer := public.confirm_agent_import(
            'Mawakala 2027.xlsx', jsonb_array_length(import_rows),
            (select jsonb_agg((import_rows -> (x.at - 1)::integer) || jsonb_build_object('expected', verdicts -> (x.at - 1)::integer -> 'verdict')
                              order by x.at)
             from generate_series(1, jsonb_array_length(import_rows)) as x(at)));
        if answer ->> 'outcome' <> 'imported' then
            raise exception 'demo_agent_not_imported' using detail = answer::text;
        end if;
        made_new_agents := jsonb_array_length(import_rows);
        wrote := true;
    end if;
    if wrote then
        perform pg_temp.demo_stamp(run_start, timestamptz '2026-05-25 10:40+03');
    end if;

    for promo_spec in select * from demo_promo_codes c order by c.place loop
        if not exists (select 1 from public.promo_codes p where p.code = promo_spec.code) then
            perform public.create_promo_code(promo_spec.code_name, promo_spec.code, promo_spec.amount, null, null);
            made_codes := made_codes + 1;
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(promo_spec.made_on, time '09:20'));
        end if;
    end loop;

    ---------------------------------------------------------------------------
    -- The agents' students
    ---------------------------------------------------------------------------
    for s in select * from demo_agent_students v order by v.n loop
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
                'day_or_boarding', s.boarding, 'gender', s.gender, 'discount_code', s.agent_code)
        );
        if answer ->> 'result' <> 'created' or (answer ->> 'replayed')::boolean then
            raise exception 'demo_student_not_created' using detail = format('student %s: %s', s.n, answer);
        end if;
        new_lead := (answer ->> 'lead_id')::uuid;
        perform public.apply_form_discount_code(new_lead, s.agent_code, 'form_v2');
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

    ---------------------------------------------------------------------------
    -- The 2027 students waiting at each step, through the same functions
    ---------------------------------------------------------------------------
    for s in select * from demo_waiting w order by w.n loop
        form_key := md5('al-rahmah-demo-student-' || s.n)::uuid;
        if exists (select 1 from public.admission_submissions a where a.submission_key = form_key) then
            continue;
        end if;
        family_phone := '+25570002' || lpad(s.i::text, 4, '0');

        perform pg_temp.demo_as(null, 'service_role');
        answer := public.submit_admission_form_child(
            form_key,
            encode(sha256(convert_to('demo-student-' || s.n, 'utf8')), 'hex'),
            1, 0,
            case s.relationship
                when 'Father' then jsonb_build_object(
                    'first_name', s.father_first, 'middle_name', s.father_middle, 'last_name', s.father_last,
                    'relationship', 'Father', 'relationship_description', null, 'phone', family_phone, 'whatsapp', null)
                else jsonb_build_object(
                    'first_name', s.mother_first, 'middle_name', s.mother_middle, 'last_name', s.mother_last,
                    'relationship', s.relationship, 'relationship_description', null, 'phone', family_phone, 'whatsapp', null)
            end,
            jsonb_build_object(
                'first_name', s.first_name, 'father_first', s.father_first, 'father_middle', s.father_middle,
                'father_last', s.father_last, 'class_name', s.class_name, 'enrollment_year', 2027,
                'day_or_boarding', s.boarding, 'gender', s.gender, 'discount_code', null)
        );
        if answer ->> 'result' <> 'created' or (answer ->> 'replayed')::boolean then
            raise exception 'demo_student_not_created' using detail = format('student %s: %s', s.n, answer);
        end if;
        new_lead := (answer ->> 'lead_id')::uuid;
        perform set_config('audit.actor_kind', '', true);
        perform set_config('audit.actor_staff_id', '', true);
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.applied_ago, time '09:30', s.i * interval '9 minutes'));
        made_waiting := made_waiting + 1;

        if s.plan = 'visited' then
            perform pg_temp.demo_as(admissions_user);
            perform public.record_visit(new_lead, today - s.visited_ago);
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.visited_ago, time '10:10', s.i * interval '6 minutes'));
            continue;
        end if;

        -- Interview morning: the family arrives (the visit) and is
        -- registered; the fee paid at the desk for all but the `registered`
        -- ones.
        perform pg_temp.demo_as(admissions_user);
        perform public.record_visit(new_lead, today - s.interviewed_ago);
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.interviewed_ago, time '08:10', s.i * interval '3 minutes'));
        answer := public.register_for_interview(new_lead);
        the_interview := (answer ->> 'interview_id')::uuid;
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.interviewed_ago, time '08:30', s.i * interval '3 minutes'));
        if s.plan = 'registered' then
            continue;
        end if;

        perform pg_temp.demo_as(accountant_user);
        perform public.set_interview_fee_status(the_interview, 'Paid');
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.interviewed_ago, time '09:00', s.i * interval '3 minutes'));
        if s.plan = 'fee_paid' then
            continue;
        end if;

        perform pg_temp.demo_as(admissions_user);
        perform public.record_interview_result(the_interview, today - s.interviewed_ago, s.result, s.score);
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.interviewed_ago, time '13:30', s.i * interval '3 minutes'));
        if s.plan = 'result_unsent' then
            continue;
        end if;

        -- deposit: the result sent, then the School fee's deposit paid.
        perform public.release_result(the_interview, 'sms');
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.interviewed_ago, time '15:10', s.i * interval '3 minutes'));
        perform pg_temp.demo_as(accountant_user);
        perform public.record_school_fee_payment(new_lead, 'initial_deposit', 300000, today - s.paid_ago, gen_random_uuid());
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.paid_ago, time '10:45', s.i * interval '4 minutes'));
    end loop;

    ---------------------------------------------------------------------------
    -- The 2027 season, through the same functions staff and families use
    ---------------------------------------------------------------------------
    -- Each student in one go, step by step, each step stamped with its day.
    -- `b` days ago below is the day a step is built on: the planned day, or,
    -- for a student whose follow-up is to be overdue, `shift` days later, the
    -- whole student then moved back by `shift` days.
    select m.id into admissions_staff from public.staff_members m where m.user_id = admissions_user;
    select m.id into manager_staff from public.staff_members m where m.user_id = manager_user;
    for s in
        select x.*, p.source, p.code, p.first_name, p.father_first, p.father_middle, p.father_last,
               p.mother_first, p.mother_middle, p.mother_last, p.boarding
        from demo_season x
        join demo_season_people p on p.i = x.i
        order by x.n
    loop
        form_key := md5('al-rahmah-demo-student-' || s.n)::uuid;
        -- Made on an earlier run: its form, or, for a walk-in, its family's number.
        if exists (select 1 from public.admission_submissions a where a.submission_key = form_key)
           or (s.walk_in and exists (
               select 1 from public.guardian_contacts g where g.phone = public.normalize_phone(s.family_phone))) then
            continue;
        end if;
        if clock_timestamp() - run_start > time_budget then
            exit;
        end if;

        if s.walk_in then
            -- At the front desk with no form: the New student form, the visit
            -- recorded with it.
            the_day := today - (s.visited_ago - s.shift);
            perform pg_temp.demo_as(admissions_user);
            answer := public.register_students(
                the_day,
                jsonb_build_array(case s.relationship
                    when 'Father' then jsonb_build_object(
                        'first_name', s.father_first, 'middle_name', s.father_middle, 'last_name', s.father_last,
                        'phone', s.family_phone, 'whatsapp', null)
                    else jsonb_build_object(
                        'first_name', s.mother_first, 'middle_name', s.mother_middle, 'last_name', s.mother_last,
                        'phone', s.family_phone, 'whatsapp', null)
                end),
                jsonb_build_array(jsonb_build_object(
                    'first_name', s.first_name, 'father_first', s.father_first, 'father_middle', s.father_middle,
                    'father_last', s.father_last, 'class_name', s.class_name, 'enrollment_year', 2027,
                    'day_or_boarding', s.boarding, 'gender', s.gender,
                    'custodian', case s.relationship
                        when 'Father' then jsonb_build_object('person', 1, 'father', true)
                        else jsonb_build_object('person', 1, 'relationship', s.relationship, 'relationship_description', null)
                    end,
                    'brought_by', null,
                    'previous_school', case
                        when s.class_name in ('DAY CARE', 'KG 1', 'KG 2', 'STD 1') then null
                        when s.i % 5 = 0 then jsonb_build_object('not_known', true)
                        when s.class_name like 'FORM%' then jsonb_build_object(
                            'name', (array['MWANGAZA SECONDARY SCHOOL', 'TUMAINI JEMA SECONDARY SCHOOL'])[1 + s.i % 2],
                            'type', (array['public', 'private'])[1 + s.i % 2], 'region', 'Dar es Salaam')
                        else jsonb_build_object(
                            'name', (array['AMANI KUU PRIMARY SCHOOL', 'NURU NJEMA PRIMARY SCHOOL', 'MWANGAZA PRIMARY SCHOOL'])[1 + s.i % 3],
                            'type', (array['public', 'private', 'public'])[1 + s.i % 3],
                            'region', (array['Dar es Salaam', 'Pwani', 'Dar es Salaam'])[1 + s.i % 3])
                    end,
                    'not_a_sibling', true)));
            if answer ->> 'result' <> 'created' then
                raise exception 'demo_student_not_created' using detail = format('student %s: %s', s.n, answer);
            end if;
            new_lead := (answer -> 'students' -> 0 ->> 'lead_id')::uuid;
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(the_day, time '07:50', (s.i % 10) * interval '3 minutes'));
        else
            -- The Admission form, with an agent's code, a Promo code or none.
            perform pg_temp.demo_as(null, 'service_role');
            answer := public.submit_admission_form_child(
                form_key,
                encode(sha256(convert_to('demo-student-' || s.n, 'utf8')), 'hex'),
                1, 0,
                case s.relationship
                    when 'Father' then jsonb_build_object(
                        'first_name', s.father_first, 'middle_name', s.father_middle, 'last_name', s.father_last,
                        'relationship', 'Father', 'relationship_description', null, 'phone', s.family_phone, 'whatsapp', null)
                    else jsonb_build_object(
                        'first_name', s.mother_first, 'middle_name', s.mother_middle, 'last_name', s.mother_last,
                        'relationship', s.relationship, 'relationship_description', null, 'phone', s.family_phone, 'whatsapp', null)
                end,
                jsonb_build_object(
                    'first_name', s.first_name, 'father_first', s.father_first, 'father_middle', s.father_middle,
                    'father_last', s.father_last, 'class_name', s.class_name, 'enrollment_year', 2027,
                    'day_or_boarding', s.boarding, 'gender', s.gender, 'discount_code', s.code)
            );
            if answer ->> 'result' <> 'created' or (answer ->> 'replayed')::boolean then
                raise exception 'demo_student_not_created' using detail = format('student %s: %s', s.n, answer);
            end if;
            new_lead := (answer ->> 'lead_id')::uuid;
            if s.code is not null then
                perform public.apply_form_discount_code(new_lead, s.code, 'form_v2');
            end if;
            perform set_config('audit.actor_kind', '', true);
            perform set_config('audit.actor_staff_id', '', true);
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - (s.applied_ago - s.shift), time '08:10', ((s.i * 13) % 480) * interval '1 minute'));
            -- A Promo code takes its amount off: the form came after the code.
            if s.source = 'promo' and not exists (
                select 1 from public.lead_interview_discount(new_lead) d where d.amount_off > 0 and not d.sent_before_code
            ) then
                raise exception 'demo_promo_takes_nothing_off' using detail = format('student %s, code %s', s.n, s.code);
            end if;

            -- A visit of its own, before any interview.
            if s.visited_ago is not null then
                the_day := today - (s.visited_ago - s.shift);
                perform pg_temp.demo_as(admissions_user);
                perform public.record_visit(new_lead, the_day);
                perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(the_day, time '09:00', (s.i % 30) * interval '8 minutes'));
            end if;
        end if;

        -- Interview day: the visit, if this is the family's first time on
        -- campus; registered; the fee paid at the desk; the result recorded
        -- in the afternoon and sent the same day or the next morning.
        if s.interview_ago is not null then
            the_day := today - (s.interview_ago - s.shift);
            perform pg_temp.demo_as(admissions_user);
            if s.visited_ago is null then
                perform public.record_visit(new_lead, the_day);
                perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(the_day, time '08:00', (s.i % 10) * interval '1 minute'));
            end if;
            answer := public.register_for_interview(new_lead);
            the_interview := (answer ->> 'interview_id')::uuid;
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(the_day, time '08:20', (s.i % 30) * interval '3 minutes'));
            if s.fee_paid then
                perform pg_temp.demo_as(accountant_user);
                perform public.set_interview_fee_status(the_interview, 'Paid');
                perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(the_day, time '09:50', (s.i % 30) * interval '2 minutes'));
            end if;
            if s.result is not null then
                perform pg_temp.demo_as(admissions_user);
                perform public.record_interview_result(the_interview, the_day, s.result, s.score);
                perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(the_day, time '13:20', (s.i % 30) * interval '4 minutes'));
            end if;
            if s.released_ago is not null then
                perform public.release_result(the_interview, 'sms');
                perform pg_temp.demo_stamp(run_start, case when s.released_ago = s.interview_ago
                    then pg_temp.demo_at(the_day, time '15:30', (s.i % 20) * interval '3 minutes')
                    else pg_temp.demo_at(today - (s.released_ago - s.shift), time '09:30', (s.i % 20) * interval '3 minutes')
                end);
            end if;
            -- A result changed after it was sent: to be sent again.
            if s.corrected_ago is not null then
                perform public.record_interview_result(the_interview, the_day, s.corrected_result, s.corrected_score);
                perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - (s.corrected_ago - s.shift), time '11:00', (s.i % 10) * interval '5 minutes'));
            end if;
            -- The Conditional agreement, signed and marked by the Super Admin.
            if s.signed_ago is not null then
                perform pg_temp.demo_as(super_user);
                perform public.mark_agreement_signed(the_interview);
                perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - (s.signed_ago - s.shift), time '10:15', (s.i % 10) * interval '5 minutes'));
            end if;
        end if;

        -- School-fee payments: a deposit, a first instalment, the rest, or
        -- the whole fee at once.
        if s.deposit_ago is not null or s.full_ago is not null then
            perform pg_temp.demo_as(accountant_user);
            select p.school_fee into fee_due from public.lead_seat_priority(new_lead) p;
            if fee_due is null or fee_due <= 0 then
                raise exception 'demo_student_has_no_fee' using detail = format('student %s', s.n);
            end if;
            if s.full_ago is not null then
                the_day := today - (s.full_ago - s.shift);
                perform public.record_school_fee_payment(new_lead, 'full_payment', fee_due, the_day, gen_random_uuid());
                perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(the_day, time '10:00', (s.i % 40) * interval '5 minutes'));
            else
                paid_so_far := 0;
                for part in 1..4 loop
                    wanted := today - (case part when 1 then s.deposit_ago when 2 then s.first_ago
                                                 when 3 then s.second_ago else s.third_ago end - s.shift);
                    exit when wanted is null;
                    part_amount := case part
                        when 1 then s.deposit_amount
                        when 2 then round(fee_due * 0.4)::integer - s.deposit_amount
                        when 3 then round(fee_due * 0.4)::integer
                        else fee_due - paid_so_far
                    end;
                    perform public.record_school_fee_payment(
                        new_lead,
                        (array['initial_deposit', 'first_instalment', 'second_instalment', 'third_instalment'])[part],
                        part_amount, wanted, gen_random_uuid());
                    paid_so_far := paid_so_far + part_amount;
                    perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(wanted, time '10:00', (s.i % 40) * interval '5 minutes'));
                end loop;
            end if;
        end if;

        -- A Staff child or Qualified orphan discount asked for, waiting for
        -- the Manager.
        if s.discount_kind is not null then
            perform pg_temp.demo_as(admissions_user);
            perform public.request_discount(
                new_lead, s.discount_kind,
                case s.discount_kind
                    when 'staff_child' then 'The mother teaches STD 3 here.'
                    else 'The father died in 2024; the family brought the death certificate.'
                end,
                md5('al-rahmah-demo-discount-' || s.n)::uuid);
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - (s.released_ago - 1 - s.shift), time '14:10'));
        end if;

        -- Declined, with the reason staff choose. No seat available is the
        -- Manager's to choose.
        if s.declined_ago is not null and s.plan <> 'declined_unreachable' then
            perform pg_temp.demo_as(case when s.decline_reason = 'No seat available' then manager_user else admissions_user end);
            perform public.decline_lead(new_lead, s.decline_reason, s.decline_note);
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - (s.declined_ago - s.shift), time '11:40', (s.i % 10) * interval '5 minutes'));
        end if;

        -- A Reopening request, and for some the Manager's approval.
        if s.reopen_asked_ago is not null then
            perform pg_temp.demo_as(admissions_user);
            the_request := public.raise_reopening_request(new_lead,
                case when s.decline_reason = 'Did not pass interview'
                    then 'The family asks for the interview again; the child has had extra lessons.'
                    else 'The parent called back: the family wants the place after all.' end,
                'lead');
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - (s.reopen_asked_ago - s.shift), time '12:10'));
            if s.reopen_approved_ago is not null then
                perform pg_temp.demo_as(manager_user);
                perform public.approve_reopening_request(the_request,
                    case when s.plan = 'reopened_retake' then false end);
                perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - (s.reopen_approved_ago - s.shift), time '09:40'));
            end if;
        end if;

        -- Inactive or Archived.
        if s.closure_mark is not null then
            perform pg_temp.demo_as(admissions_user);
            perform public.mark_lead(new_lead, s.closure_mark, s.closure_reason, null);
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - (s.closure_ago - s.shift), time '16:00'));
        end if;

        -- A follow-up planned, for today, a later day, or (moved back below)
        -- a day gone by.
        if s.follow_up_in is not null then
            perform pg_temp.demo_as(admissions_user);
            the_follow_up := public.schedule_follow_up(new_lead, today + s.follow_up_in,
                case when s.plan = 'reopened_retake' then 'Ask when the child can sit the interview again.' end);
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - (s.follow_up_set_ago - s.shift), time '16:30'));
        end if;

        -- Re-applications: the family sends the form again for a child on file.
        if s.reapplied_ago is not null then
            perform pg_temp.demo_as(null, 'service_role');
            perform public.record_re_application(new_lead, md5('al-rahmah-demo-reapply-' || s.n)::uuid, jsonb_build_object(
                'contact', jsonb_build_object(
                    'full_name', case s.relationship
                        when 'Father' then concat_ws(' ', s.father_first, s.father_middle, s.father_last)
                        else concat_ws(' ', s.mother_first, s.mother_middle, s.mother_last) end,
                    'relationship', s.relationship, 'phone', s.family_phone,
                    -- A WhatsApp number this time, for staff to Apply.
                    'whatsapp', '+25570004' || lpad(s.i::text, 4, '0')),
                'student', jsonb_build_object(
                    'full_name', concat_ws(' ', s.first_name, s.father_first, s.father_last),
                    'father_full_name', concat_ws(' ', s.father_first, s.father_middle, s.father_last),
                    'class_name', s.class_name, 'enrollment_year', 2027,
                    'day_or_boarding', s.boarding, 'gender', s.gender, 'discount_code', s.code),
                'matched_by', 'phone'));
            perform set_config('audit.actor_kind', '', true);
            perform set_config('audit.actor_staff_id', '', true);
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - (s.reapplied_ago - s.shift), time '19:20', (s.i % 20) * interval '3 minutes'));
        end if;

        -- Some open applicants have someone assigned, by the Super Admin.
        if s.assignee is not null then
            assignee_staff := case s.assignee when 'admissions' then admissions_staff else manager_staff end;
            perform pg_temp.demo_as(super_user);
            if exists (
                select 1 from public.assignable_staff() a
                where a.id = assignee_staff and s.class_name::public.lead_class = any (a.classes)
            ) then
                perform public.assign_applicant(new_lead, assignee_staff);
                made_assigned := made_assigned + 1;
                perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(
                    today - (coalesce(s.applied_ago, s.visited_ago) - s.shift), time '18:30'));
            end if;
        end if;

        -- The overdue ones: every date moved back.
        if s.shift > 0 then
            perform pg_temp.demo_shift_lead(new_lead, -s.shift);
        end if;

        -- Unreachable: the follow-up, overdue, recorded as the last try, and
        -- the family declined with it.
        if s.plan = 'declined_unreachable' then
            perform pg_temp.demo_as(admissions_user);
            perform public.record_follow_up(
                new_lead, the_follow_up, 'Called three times and sent an SMS; no answer.', 'Phone call',
                admissions_staff, pg_temp.demo_at(today - s.declined_ago, time '10:20', (s.i % 10) * interval '4 minutes'),
                'lead_declined', null, null, 'Unreachable after follow-up', null);
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(today - s.declined_ago, time '10:20', (s.i % 10) * interval '4 minutes'));
        end if;

        -- Each ends where its plan says.
        select l.* into lead_row from public.leads l where l.id = new_lead;
        expected_status := case
            when s.plan = 'enrolled' then 'Enrolled'
            when s.plan like 'declined%' or s.plan = 'reopening_pending' then 'Declined'
            when s.base = 'applied' then 'Applied'
            when s.base in ('visited', 'registered', 'fee_paid') then 'Visited'
            else 'Interviewed'
        end;
        if lead_row.status::text <> expected_status or (lead_row.closure is null) <> (s.closure_mark is null) then
            raise exception 'demo_student_not_as_planned'
                using detail = format('student %s (%s) is %s %s', s.n, s.plan, lead_row.status, coalesce(lead_row.closure::text, ''));
        end if;
        made_season := made_season + 1;
    end loop;
    select count(*) into season_left
    from demo_season x
    where not exists (
        select 1 from public.admission_submissions a
        where a.submission_key = md5('al-rahmah-demo-student-' || x.n)::uuid
    )
      and not (x.walk_in and exists (
          select 1 from public.guardian_contacts g where g.phone = public.normalize_phone(x.family_phone)));

    ---------------------------------------------------------------------------
    -- 2027: as few streams as the rules allow, for the bring-up demo
    ---------------------------------------------------------------------------
    -- Every empty stream goes. A class's only stream left holds a placed
    -- child; it loses its label, so a stream brought up from 2026 keeps its
    -- own (an unlabelled stream clashes with no letter).
    perform pg_temp.demo_as(manager_user);
    wrote := false;
    for a_stream in
        select st.* from public.streams st
        where st.enrollment_year = 2027
          and not exists (select 1 from public.seat_placements p where p.stream_id = st.id)
        order by st.class_name, st.position desc
    loop
        perform public.delete_stream(a_stream.id);
        deleted_2027 := deleted_2027 + 1;
        wrote := true;
    end loop;
    for a_stream in
        select st.* from public.streams st
        where st.enrollment_year = 2027 and st.label is not null
          and not exists (
              select 1 from public.streams o
              where o.enrollment_year = st.enrollment_year and o.class_name = st.class_name and o.id <> st.id
          )
    loop
        perform public.change_stream(a_stream.id, null, a_stream.seats, a_stream.takes);
        unlabelled_2027 := unlabelled_2027 + 1;
        wrote := true;
    end loop;
    if wrote then
        perform pg_temp.demo_stamp(run_start, timestamptz '2026-08-17 10:30+03');
    end if;

    ---------------------------------------------------------------------------
    -- The 2026 streams, shaped for the school
    ---------------------------------------------------------------------------
    select count(*) into school_left
    from demo_school c
    where not exists (
        select 1 from public.admission_submissions a
        where a.submission_key = md5('al-rahmah-demo-student-' || c.n)::uuid
    );
    perform pg_temp.demo_as(manager_user);
    if pg_temp.demo_shape_2026(school_left = 0) then
        perform pg_temp.demo_stamp(run_start, timestamptz '2026-01-05 09:00+03');
    end if;

    ---------------------------------------------------------------------------
    -- The rest of the 2026 school, Enrolled through the Admission form,
    -- interview and School-fee payments
    ---------------------------------------------------------------------------
    for s in select * from demo_school c order by c.n loop
        form_key := md5('al-rahmah-demo-student-' || s.n)::uuid;
        if exists (select 1 from public.admission_submissions a where a.submission_key = form_key) then
            continue;
        end if;
        if clock_timestamp() - run_start > time_budget then
            exit;
        end if;
        family_phone := '+25570001' || lpad(s.n::text, 4, '0');

        perform pg_temp.demo_as(null, 'service_role');
        answer := public.submit_admission_form_child(
            form_key,
            encode(sha256(convert_to('demo-student-' || s.n, 'utf8')), 'hex'),
            1, 0,
            case s.relationship
                when 'Father' then jsonb_build_object(
                    'first_name', s.father_first, 'middle_name', s.father_middle, 'last_name', s.father_last,
                    'relationship', 'Father', 'relationship_description', null, 'phone', family_phone, 'whatsapp', null)
                else jsonb_build_object(
                    'first_name', s.mother_first, 'middle_name', s.mother_middle, 'last_name', s.mother_last,
                    'relationship', s.relationship, 'relationship_description', null, 'phone', family_phone, 'whatsapp', null)
            end,
            jsonb_build_object(
                'first_name', s.first_name, 'father_first', s.father_first, 'father_middle', s.father_middle,
                'father_last', s.father_last, 'class_name', s.class_name, 'enrollment_year', 2026,
                'day_or_boarding', s.boarding, 'gender', s.gender, 'discount_code', null)
        );
        if answer ->> 'result' <> 'created' or (answer ->> 'replayed')::boolean then
            raise exception 'demo_student_not_created' using detail = format('student %s: %s', s.n, answer);
        end if;
        new_lead := (answer ->> 'lead_id')::uuid;
        perform set_config('audit.actor_kind', '', true);
        perform set_config('audit.actor_staff_id', '', true);
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(s.applied_on, time '08:15', (s.i * 7 % 540) * interval '1 minute'));

        if s.visited_on is not null then
            perform pg_temp.demo_as(admissions_user);
            perform public.record_visit(new_lead, s.visited_on);
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(s.visited_on, time '09:10', (s.i % 30) * interval '10 minutes'));
        end if;

        -- Interview morning: registered and the interview fee paid; the
        -- result recorded and sent in the afternoon.
        perform pg_temp.demo_as(admissions_user);
        answer := public.register_for_interview(new_lead);
        the_interview := (answer ->> 'interview_id')::uuid;
        perform pg_temp.demo_as(accountant_user);
        perform public.set_interview_fee_status(the_interview, 'Paid');
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(s.interviewed_on, time '08:40', (s.i % 60) * interval '3 minutes'));

        perform pg_temp.demo_as(admissions_user);
        perform public.record_interview_result(the_interview, s.interviewed_on, 'Passed', s.score);
        perform public.release_result(the_interview, 'sms');
        perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(s.interviewed_on, time '14:00', (s.i % 30) * interval '3 minutes'));

        perform pg_temp.demo_as(accountant_user);
        select p.school_fee into fee_due from public.lead_seat_priority(new_lead) p;
        if fee_due is null or fee_due <= 0 then
            raise exception 'demo_student_has_no_fee' using detail = format('student %s', s.n);
        end if;
        if not s.instalments then
            perform public.record_school_fee_payment(new_lead, 'full_payment', fee_due, s.first_paid_on, gen_random_uuid());
            perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(s.first_paid_on, time '10:15', (s.i % 40) * interval '5 minutes'));
        else
            paid_so_far := 0;
            for part in 1..4 loop
                part_amount := case part
                    when 1 then 300000
                    when 2 then round(fee_due * 0.4)::integer - 300000
                    when 3 then round(fee_due * 0.4)::integer
                    else fee_due - paid_so_far
                end;
                wanted := s.first_paid_on + (array[0, 25, 60, 90])[part];
                perform public.record_school_fee_payment(
                    new_lead,
                    (array['initial_deposit', 'first_instalment', 'second_instalment', 'third_instalment'])[part],
                    part_amount, wanted, gen_random_uuid());
                paid_so_far := paid_so_far + part_amount;
                perform pg_temp.demo_stamp(run_start, pg_temp.demo_at(wanted, time '11:20', (s.i % 40) * interval '5 minutes'));
            end loop;
        end if;

        select l.* into lead_row from public.leads l where l.id = new_lead;
        if lead_row.status <> 'Enrolled' then
            raise exception 'demo_student_not_enrolled'
                using detail = format('student %s is %s after paying %s', s.n, lead_row.status, fee_due);
        end if;
        made_school := made_school + 1;
        school_left := school_left - 1;
    end loop;

    -- Every student made: each stream gets its 40 or 45 places.
    if school_left = 0 then
        perform pg_temp.demo_as(manager_user);
        if pg_temp.demo_shape_2026(true) then
            perform pg_temp.demo_stamp(run_start, timestamptz '2026-01-05 09:30+03');
        end if;
    end if;

    insert into demo_report (line) values (format(
        '%s: made %s roles, %s staff records, %s agents, %s agent students, %s of the 2027 season''s %s (%s still to make) and %s of the school''s %s other students (%s still to make); moved %s students'' dates; left %s alone because someone has worked on them since.',
        case when school_left = 0 and season_left = 0 then 'DONE' else 'NOT FINISHED, run it again' end,
        made_roles, made_staff, made_agents + made_new_agents, made_students,
        made_season, (select count(*) from demo_season), season_left,
        made_school, school_size, school_left,
        moved_students, left_alone));
    if made_codes > 0 then
        insert into demo_report (line) values (format('Made %s Promo codes for the 2027 season.', made_codes));
    end if;
    if made_season > 0 then
        insert into demo_report (line) values (format('Assigned %s of them to a staff member.', made_assigned));
    end if;
    if made_waiting > 0 or made_promo then
        insert into demo_report (line) values (format(
            'Made %s of the 48 waiting 2027 students%s.', made_waiting,
            case when made_promo then ' and the Promo code AS-135' else '' end));
    end if;
    if removed_sign_in is not null then
        insert into demo_report (line) values (format('Removed the sign-in on ZHM-214 (%s).', removed_sign_in));
    end if;
    if deleted_2027 > 0 or unlabelled_2027 > 0 then
        insert into demo_report (line) values (format(
            '2027: deleted %s empty streams; took the label off %s streams that hold a placed child.', deleted_2027, unlabelled_2027));
    end if;
end;
$demo$;

-- Nothing this run wrote may keep the run's own time.
do $check$
begin
    perform pg_temp.demo_check_stamped(now());
end;
$check$;

-- What it did, then the streams, then what the agents' students look like.
select r.line
from (
    select 0 as part, d.line_number::bigint as place, d.line from demo_report d
    union all
    select 1, row_number() over (order by st.enrollment_year, st.class_name, st.position),
        format('%s %s%s (%s): %s placed of %s seats',
            st.enrollment_year, st.class_name, coalesce(' ' || st.label, ''), st.takes,
            (select count(*) from public.seat_placements p where p.stream_id = st.id), st.seats)
    from public.streams st
    where st.enrollment_year in (2026, 2027)
    union all
    select 2, row_number() over (order by w.waiting_year, w.waiting_class),
        format('%s %s: %s waiting for a stream', w.waiting_year, w.waiting_class, count(*))
    from public.seat_placements w
    where w.waiting_year in (2026, 2027)
    group by w.waiting_year, w.waiting_class
    union all
    select 3, row_number() over (order by c.referral_code, c.enrollment_year, c.status),
        format('%s %s %s: %s%s', c.referral_code, c.enrollment_year, c.status, c.students,
            case
                when c.status = 'Applied' then format(', applied %s to %s days ago', c.applied_least, c.applied_most)
                when c.status = 'Interviewed' then format(', interviewed %s to %s days ago', c.interviewed_least, c.interviewed_most)
                else ''
            end)
    from (
        select l.referral_code, l.enrollment_year, l.status, count(*) as students,
            min(public.tanzania_today() - (l.created_at at time zone 'Africa/Dar_es_Salaam')::date) as applied_least,
            max(public.tanzania_today() - (l.created_at at time zone 'Africa/Dar_es_Salaam')::date) as applied_most,
            min(public.tanzania_today() - i.interview_date) as interviewed_least,
            max(public.tanzania_today() - i.interview_date) as interviewed_most
        from public.leads l
        left join lateral (
            select x.interview_date from public.interviews x where x.lead = l.id order by x.registered_at desc, x.serial_number desc limit 1
        ) i on true
        where l.referral_code in ('ZHM-214', 'AAC-000')
        group by l.referral_code, l.enrollment_year, l.status
    ) c
    union all
    -- The agents app's reminder rule (agent_students): this admission year's
    -- students 14 days at Applied or Visited, or 7 after a Passed and Paid
    -- interview.
    select 4, row_number() over (order by g.code),
        format('%s reminders: %s', g.code, (
            select count(*)
            from public.leads l
            left join lateral (
                select x.interview_date, x.result, x.fee_status from public.interviews x
                where x.lead = l.id order by x.registered_at desc, x.id desc limit 1
            ) i on true
            where l.referral_code = g.code and l.closure is null
              and l.enrollment_year = date_part('year', public.tanzania_today())::integer
                  + case when date_part('month', public.tanzania_today()) >= 6 then 1 else 0 end
              and (
                  (l.status::text = 'Applied' and public.tanzania_today() - (l.created_at at time zone 'Africa/Dar_es_Salaam')::date >= 14)
                  or (l.status::text = 'Visited' and public.tanzania_today() - l.visit_date >= 14)
                  or (l.status::text = 'Interviewed' and i.fee_status = 'Paid' and i.result = 'Passed'
                      and public.tanzania_today() - i.interview_date >= 7)
              )
        ))
    from (values ('ZHM-214'), ('AAC-000')) as g(code)
    union all
    -- The 2027 students on no code, by the step each waits at.
    select 5, row_number() over (order by w.step),
        format('2027 on no code, %s: %s', w.step, count(*))
    from (
        select case
                when l.status::text = 'Enrolled' then 'Enrolled'
                when i.id is null then l.status::text || ', no interview'
                when i.result is null and i.fee_status <> 'Paid' then 'registered, interview fee not paid'
                when i.result is null then 'registered, fee Paid, no result'
                when not exists (select 1 from public.audit_log a
                                 where a.lead_id = l.id and a.action = 'result_released') then i.result::text || ', result not sent'
                when exists (select 1 from public.school_fee_payments p where p.lead_id = l.id) then i.result::text || ', School fee part-paid'
                else i.result::text || ', result sent'
            end as step
        from public.leads l
        left join lateral (
            select x.id, x.result, x.fee_status from public.interviews x
            where x.lead = l.id order by x.registered_at desc, x.id desc limit 1
        ) i on true
        where l.enrollment_year = 2027 and l.referral_code is null
    ) w
    group by w.step
    union all
    select 6, row_number() over (order by p.created_at), format('Promo code %s: %s off, %s', p.code, p.amount, p.state)
    from public.promo_codes p
    union all
    -- Every 2027 applicant, by where they came from, as the Home chart
    -- counts them.
    select 7, row_number() over (order by w.source), format('2027 from %s: %s', w.source, count(*))
    from (
        select case
                when l.referral_code is not null
                     and exists (select 1 from public.promo_codes p where p.code = l.referral_code) then 'a Promo code'
                when l.referral_code is not null then 'an agent''s code'
                when exists (select 1 from public.audit_log a
                             where a.table_name = 'leads' and a.row_id = l.id and a.action = 'insert'
                               and a.actor_kind = 'public_form') then 'the Admission form, no code'
                else 'a walk-in'
            end as source
        from public.leads l
        where l.enrollment_year = 2027 and not l.current_student
    ) w
    group by w.source
    union all
    -- And by the state each is in.
    select 8, row_number() over (order by w.state), format('2027 %s: %s', w.state, count(*))
    from (
        select case
                when l.closure is not null then l.closure::text || ' (' || l.status::text || ')'
                when l.status::text = 'Enrolled' then 'Enrolled'
                when l.status::text = 'Declined' then 'Declined, ' || l.declined_reason::text
                    || case when exists (select 1 from public.reopening_requests r where r.lead_id = l.id and r.state = 'pending')
                            then ', Reopening request waiting' else '' end
                else l.status::text
                    || case when exists (select 1 from public.reopening_requests r where r.lead_id = l.id and r.state = 'approved')
                            then ', reopened' else '' end
                    || case
                        when i.id is null then ''
                        when i.result is null and i.fee_status <> 'Paid' then ', registered, interview fee not paid'
                        when i.result is null then ', interview fee paid, no result'
                        when i.fee_status <> 'Paid' then ', ' || i.result::text || ', interview fee not paid'
                        when rel.released_at is null then ', ' || i.result::text || ', result not sent'
                        when rel.result is distinct from i.result::text or rel.score is distinct from i.score
                            then ', ' || i.result::text || ', changed since it was sent'
                        when exists (select 1 from public.school_fee_payments p where p.lead_id = l.id)
                            then ', ' || i.result::text || ', School fee part-paid'
                        when i.result::text = 'Conditional' and i.agreement_signed_at is null
                            then ', Conditional, agreement not signed'
                        else ', ' || i.result::text || ', result sent'
                      end
                    || case
                        when (public.open_follow_up(l.id)).due_on < public.tanzania_today() then ', follow-up overdue'
                        when (public.open_follow_up(l.id)).due_on = public.tanzania_today() then ', follow-up today'
                        when (public.open_follow_up(l.id)).due_on is not null then ', follow-up planned'
                        when exists (select 1 from public.reopening_requests r where r.lead_id = l.id and r.state = 'approved')
                            then ', no follow-up date'
                        else ''
                      end
                    || case when exists (select 1 from public.discount_requests d where d.lead_id = l.id and d.state = 'pending')
                            then ', discount asked' else '' end
                    || case when l.returning_family_reapplied then ', sent the form again' else '' end
            end as state
        from public.leads l
        left join lateral (
            select x.id, x.result, x.score, x.fee_status, x.agreement_signed_at from public.interviews x
            where x.lead = l.id order by x.registered_at desc, x.serial_number desc limit 1
        ) i on true
        left join lateral (
            select a.created_at as released_at, a.new_values ->> 'result' as result, (a.new_values ->> 'score')::numeric as score
            from public.audit_log a
            where a.lead_id = l.id and a.action = 'result_released' and a.scope = 'lead'
              and a.new_values ->> 'interview_id' = i.id::text
            order by a.created_at desc, a.id desc
            limit 1
        ) rel on true
        where l.enrollment_year = 2027 and not l.current_student
    ) w
    group by w.state
) r
order by r.part, r.place;
