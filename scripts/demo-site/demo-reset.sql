-- The demo's reset (docs/agents/hosted-services.md, "Demo sites"): puts the
-- demo back to one starting point, every night at 03:00 Tanzania time and
-- whenever someone asks. Not a migration and not a seed: it never runs on
-- production, on a local database or in CI. Run it only on the demo Supabase
-- project, as one query, from that project's SQL editor. Running it again
-- replaces the functions and the nightly job and keeps the starting point.
--
-- Everything it makes lives in two schemas of its own, which the API does not
-- expose and no migration knows: demo_reset (the functions, the starting
-- point's details and a log of resets) and demo_reset_copy (the starting
-- point itself, a copy of the tables). The one exception is
-- public.demo_reset_now(), the staff menu's "Reset demo": the API reaches
-- only public, and it lets only staff whose role holds lifecycle.intervene
-- reset the demo.
--
-- What a reset does, in one transaction:
--   1. Puts every table in public back as the starting point held it, with
--      every date and time in it moved forward by the whole days since the
--      starting point was saved, so "15 days ago" stays 15 days ago and
--      today's interviews are today's. The school calendar is not moved: the
--      Academic-year starts, the Fee schedules' due dates and a Promo code's
--      last day.
--   2. Leaves staff alone (lead, 2026-12-03): staff members, roles, the
--      roles they manage, access requests, and every staff login. A person
--      the owner adds on the demo stays through every reset. So do the
--      lists only migrations write (permissions, audit scopes and kinds).
--   3. Removes every other login made since the starting point: an agent's
--      sign-up in a training session, say. Every login of the starting
--      point that isn't staff comes back exactly as it was, whether a demo
--      removed it or changed its password, phone or ban (ADAM's, after
--      Remove this sign-in). They are put back in place, so whoever is
--      signed in on one stays signed in.
--   4. Puts the counters back (agent code numbers, the audit log's ids), and
--      empties the Admission Numbers and codes retired by a delete, with the
--      discounts it kept: the deleted records come back, so their numbers
--      and codes must be free for them again.
--   5. Checks that every link between rows still holds, and keeps nothing
--      if one does not.
--   6. Runs the school's own nightly jobs again (enrol at the academic-year
--      start, seat retries), since they ran at 00:05 and 00:10 on the data
--      it replaced.
--
-- The app stores no files, so there is nothing in Storage to reset.
--
-- Two guards keep it off any other database: the database must carry the
-- demo marker (comment on database postgres is 'demo-site:<ref>'), and the
-- marker must name the demo project's ref below. Production has neither the
-- marker nor these functions.
--
-- Use, in the demo project's SQL editor:
--   select demo_reset.reset();                  -- reset now (or the
--                                               -- staff menu's Reset demo)
--   select demo_reset.start_over();             -- before building a new
--                                               -- starting point (below)
--   select demo_reset.save_starting_point();    -- after demo-data.sql's DONE
--   select * from demo_reset.runs order by id desc;
--
-- A new starting point: start_over() clears the students and everything
-- about them, and every agent but ZHM-214 and AAC-000 with their logins and
-- history; it keeps staff, roles, settings, Fee schedules and Promo codes. It
-- also forgets the old starting point, so the nightly job does nothing until
-- the new one is saved. Then run demo-data.sql until DONE, then
-- save_starting_point().

do $guard$
declare
    demo_ref constant text := 'biyqegkbqjpvyrxkhvpb';
    marker text;
begin
    select shobj_description(d.oid, 'pg_database') into marker
    from pg_database d
    where d.datname = current_database();
    if marker is distinct from 'demo-site:' || demo_ref then
        raise exception 'not_the_demo_database'
            using detail = 'This database does not carry the demo marker. The reset is never installed anywhere else.';
    end if;
end;
$guard$;

create schema if not exists demo_reset;
create schema if not exists demo_reset_copy;
revoke all on schema demo_reset, demo_reset_copy from public;
do $revoke$
declare
    who text;
begin
    foreach who in array array['anon', 'authenticated', 'service_role'] loop
        if exists (select 1 from pg_roles r where r.rolname = who) then
            execute format('revoke all on schema demo_reset, demo_reset_copy from %I', who);
        end if;
    end loop;
end;
$revoke$;

-- The starting point's details: one row while a starting point is saved.
create table if not exists demo_reset.starting_point (
    only_row boolean primary key default true check (only_row),
    saved_at timestamptz not null,
    -- The day in Tanzania it was saved; a reset moves dates by the days since.
    saved_on date not null,
    -- The newest migration then, for the record.
    migration text,
    tables text[] not null,
    sequences jsonb not null
);

-- Every reset, how it went.
create table if not exists demo_reset.runs (
    id bigint generated always as identity primary key,
    started_at timestamptz not null default clock_timestamp(),
    finished_at timestamptz,
    asked_by text not null,
    moved_days integer,
    rows_restored bigint,
    logins_removed integer,
    logins_restored integer,
    seconds numeric
);

-- The two guards, for every function below.
create or replace function demo_reset.guard()
returns void
language plpgsql
as $f$
declare
    demo_ref constant text := 'biyqegkbqjpvyrxkhvpb';
    marker text;
begin
    select shobj_description(d.oid, 'pg_database') into marker
    from pg_database d
    where d.datname = current_database();
    if marker is null or marker not like 'demo-site:%' then
        raise exception 'not_the_demo_database'
            using detail = 'This database carries no demo marker. The demo is never reset anywhere else.';
    end if;
    if marker <> 'demo-site:' || demo_ref then
        raise exception 'not_the_demo_database'
            using detail = format('The marker says %s; this reset is for demo-site:%s.', marker, demo_ref);
    end if;
end;
$f$;

-- The tables a reset never touches: staff and what only migrations write.
create or replace function demo_reset.kept_tables()
returns text[]
language sql
immutable
as $f$
    select array['staff_members', 'roles', 'role_managed_roles', 'access_requests',
                 'permissions', 'audit_scopes', 'audit_action_kinds', 'record_delete_tables'];
$f$;

-- The tables every reset empties and never puts back: the Admission Numbers
-- and codes a delete retired, and the discounts it kept (#645). Every record
-- comes back from the starting point, so none of them is deleted any more.
create or replace function demo_reset.emptied_tables()
returns text[]
language sql
immutable
as $f$
    select array['retired_codes', 'kept_code_discounts'];
$f$;

-- The school calendar: dates a reset does not move.
create or replace function demo_reset.calendar_columns()
returns text[]
language sql
immutable
as $f$
    select array['fee_schedules.academic_year_start', 'fee_schedules.first_due', 'fee_schedules.second_due',
                 'fee_schedules.third_due', 'promo_codes.ends_on'];
$f$;

-- The logins a reset keeps whatever happens: every staff member's, by link
-- or by address (an invited staff member's login before it is linked).
create or replace function demo_reset.is_staff_login(user_id uuid, email text)
returns boolean
language sql
stable
as $f$
    select exists (
        select 1 from public.staff_members s
        where s.user_id = $1 or (s.user_id is null and $2 is not null and lower(s.email) = lower($2))
    );
$f$;

-- Every foreign key in public, checked row by row: true when each holds.
-- Triggers are off while a reset writes, so the database checks none of
-- them itself; this does, before anything is kept.
create or replace function demo_reset.broken_links()
returns text[]
language plpgsql
as $f$
declare
    fk record;
    broken text[] := '{}';
    found_one boolean;
begin
    for fk in
        select c.conname, c.conrelid::regclass as child, c.confrelid::regclass as parent,
               string_agg(format('c.%I is not null', ca.attname), ' and ' order by k.ord) as present,
               string_agg(format('p.%I = c.%I', pa.attname, ca.attname), ' and ' order by k.ord) as matches
        from pg_constraint c
        cross join lateral unnest(c.conkey, c.confkey) with ordinality as k(child_col, parent_col, ord)
        join pg_attribute ca on ca.attrelid = c.conrelid and ca.attnum = k.child_col
        join pg_attribute pa on pa.attrelid = c.confrelid and pa.attnum = k.parent_col
        where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        group by c.oid, c.conname, c.conrelid, c.confrelid
    loop
        execute format('select exists (select 1 from %s c where %s and not exists (select 1 from %s p where %s))',
                       fk.child, fk.present, fk.parent, fk.matches)
        into found_one;
        if found_one then
            broken := broken || format('%s.%s', fk.child, fk.conname);
        end if;
    end loop;
    return broken;
end;
$f$;

-- Saves the database as it is now as the starting point: a copy of every
-- table in public but the kept ones, the logins, and the counters.
create or replace function demo_reset.save_starting_point()
returns text
language plpgsql
as $f$
declare
    tab record;
    copied text[] := '{}';
    counters jsonb := '{}';
    seq record;
    last_value bigint;
    is_called boolean;
begin
    perform demo_reset.guard();
    -- Not while a reset runs: they share its lock.
    if not pg_try_advisory_xact_lock(hashtext('demo_reset.reset')) then
        raise exception 'reset_running' using detail = 'A reset is running already.';
    end if;
    if not exists (select 1 from public.leads) then
        raise exception 'nothing_to_save'
            using detail = 'There are no students. Run demo-data.sql until DONE first.';
    end if;

    -- One moment of the demo: no write lands while the tables are copied one
    -- by one, so a lead is never copied without its contact. Writes wait the
    -- second or two until the save commits.
    execute (
        select 'lock table ' || string_agg(format('public.%I', c.relname), ', ') || ' in share mode'
        from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
          and not (c.relname = any (demo_reset.kept_tables()))
    );

    drop schema demo_reset_copy cascade;
    create schema demo_reset_copy;
    revoke all on schema demo_reset_copy from public;

    for tab in
        select c.relname
        from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
          and not (c.relname = any (demo_reset.kept_tables()))
        order by c.relname
    loop
        execute format('create table demo_reset_copy.%I as table public.%I', tab.relname, tab.relname);
        copied := copied || tab.relname::text;
    end loop;

    -- Every login there is now. A reset puts each one that isn't a staff
    -- member's back as it was, and removes any other login that isn't.
    create table demo_reset_copy.auth_users as table auth.users;
    create table demo_reset_copy.auth_identities as table auth.identities;

    for seq in
        select c.relname from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
    loop
        execute format('select last_value, is_called from public.%I', seq.relname) into last_value, is_called;
        counters := counters || jsonb_build_object(seq.relname, jsonb_build_object('last_value', last_value, 'is_called', is_called));
    end loop;

    delete from demo_reset.starting_point;
    insert into demo_reset.starting_point (saved_at, saved_on, migration, tables, sequences)
    values (now(), public.tanzania_today(),
            (select max(m.version) from supabase_migrations.schema_migrations m),
            copied, counters);

    return format('Saved the starting point: %s tables, %s logins, on %s.',
                  cardinality(copied), (select count(*) from demo_reset_copy.auth_users), public.tanzania_today());
end;
$f$;

-- Puts the demo back to the starting point. `asked_by` names who asked:
-- 'nightly', or the person, for the log.
create or replace function demo_reset.reset(asked_by text default 'by hand')
returns jsonb
language plpgsql
as $f$
declare
    started timestamptz := clock_timestamp();
    point demo_reset.starting_point;
    days integer;
    restored text[];
    emptied text[];
    tab text;
    columns text;
    picks text;
    n bigint;
    restored_rows bigint := 0;
    removed_logins integer;
    restored_logins integer;
    seq record;
    broken text[];
    answer jsonb;
begin
    perform demo_reset.guard();
    -- One reset at a time: a second one while this runs is refused, not queued.
    if not pg_try_advisory_xact_lock(hashtext('demo_reset.reset')) then
        raise exception 'reset_running' using detail = 'A reset is running already.';
    end if;
    select * into point from demo_reset.starting_point;
    if not found then
        raise exception 'no_starting_point'
            using detail = 'No starting point is saved. Run demo-data.sql until DONE, then demo_reset.save_starting_point().';
    end if;
    days := greatest(public.tanzania_today() - point.saved_on, 0);

    -- The tables put back: those the starting point holds that still exist,
    -- but the ones every reset empties.
    select array_agg(t order by t) into restored
    from unnest(point.tables) as t
    where to_regclass(format('public.%I', t)) is not null
      and to_regclass(format('demo_reset_copy.%I', t)) is not null
      and not (t = any (demo_reset.emptied_tables()));

    -- A table made since the starting point that points at one put back is
    -- emptied with it (its rows pointed at rows that are gone). A kept table
    -- never is: if one would be, nothing happens.
    with recursive reach (rel) as (
        select format('public.%I', t)::regclass from unnest(restored) as t
        union
        select c.conrelid::regclass
        from pg_constraint c
        join reach r on c.confrelid = r.rel
        where c.contype = 'f' and c.connamespace = 'public'::regnamespace
    )
    select array_agg(c.relname::text order by c.relname) into emptied
    from reach r
    join pg_class c on c.oid = r.rel
    where not (c.relname = any (restored));
    select array_agg(t order by t) into emptied
    from (
        select unnest(coalesce(emptied, '{}')) as t
        union
        select e from unnest(demo_reset.emptied_tables()) as e
        where to_regclass(format('public.%I', e)) is not null
    ) both_lists;
    if emptied && demo_reset.kept_tables() then
        raise exception 'reset_would_empty_kept_table'
            using detail = format('These kept tables point at tables a reset puts back: %s', array_to_string(emptied, ', '));
    end if;

    -- Triggers off: the audit log and closed records refuse changes, and the
    -- tables refuse truncate.
    set local session_replication_role = replica;
    execute (
        select 'truncate table ' || string_agg(format('public.%I', t), ', ')
        from unnest(restored || coalesce(emptied, '{}')) as t
    );

    -- Logins. Staff logins are never touched. A login made since the
    -- starting point goes, with triggers on, so its identities and sessions
    -- go with it; nothing in public points at it now.
    set local session_replication_role = origin;
    delete from auth.users u
    where not exists (select 1 from demo_reset_copy.auth_users s where s.id = u.id)
      and not demo_reset.is_staff_login(u.id, u.email);
    get diagnostics removed_logins = row_count;

    -- The starting point's own logins are put back as the copy holds them,
    -- in place, so a password or phone changed in a demo is undone and
    -- whoever is signed in on one stays signed in (their sessions are kept).
    -- One removed since comes back from the copy.
    set local session_replication_role = replica;
    select string_agg(format('%I', c.column_name), ', ' order by c.ordinal_position),
           string_agg(format('%I', c.column_name), ', ' order by c.ordinal_position) filter (where c.column_name <> 'id')
    into columns, picks
    from information_schema.columns c
    where c.table_schema = 'auth' and c.table_name = 'users' and c.is_generated = 'NEVER'
      and exists (select 1 from information_schema.columns s
                  where s.table_schema = 'demo_reset_copy' and s.table_name = 'auth_users' and s.column_name = c.column_name);
    execute format('update auth.users u set (%s) = (select %s from demo_reset_copy.auth_users s where s.id = u.id) where exists (select 1 from demo_reset_copy.auth_users s where s.id = u.id) and not demo_reset.is_staff_login(u.id, u.email)',
                   picks, picks);
    execute format('insert into auth.users (%s) select %s from demo_reset_copy.auth_users s where not exists (select 1 from auth.users u where u.id = s.id)',
                   columns, columns);
    get diagnostics restored_logins = row_count;

    -- Their identities (a phone or an email to sign in with) as the copy
    -- holds them: any added since go, and the copy's come back.
    delete from auth.identities i
    using auth.users u
    where u.id = i.user_id
      and exists (select 1 from demo_reset_copy.auth_users s where s.id = u.id)
      and not demo_reset.is_staff_login(u.id, u.email);
    select string_agg(format('%I', c.column_name), ', ' order by c.ordinal_position),
           string_agg(format('s.%I', c.column_name), ', ' order by c.ordinal_position)
    into columns, picks
    from information_schema.columns c
    where c.table_schema = 'auth' and c.table_name = 'identities' and c.is_generated = 'NEVER'
      and exists (select 1 from information_schema.columns s
                  where s.table_schema = 'demo_reset_copy' and s.table_name = 'auth_identities' and s.column_name = c.column_name);
    execute format('insert into auth.identities (%s) select %s from demo_reset_copy.auth_identities s join auth.users u on u.id = s.user_id where not demo_reset.is_staff_login(u.id, u.email) and not exists (select 1 from auth.identities i where i.id = s.id)',
                   columns, picks);

    -- Every table back, its dates moved by whole days. Only the columns the
    -- table and its copy share: a column added since takes its default.
    foreach tab in array restored loop
        select string_agg(format('%I', c.column_name), ', ' order by c.ordinal_position),
               string_agg(
                   case
                       when (tab || '.' || c.column_name) = any (demo_reset.calendar_columns()) then format('%I', c.column_name)
                       when c.data_type = 'date' then format('%I + $1', c.column_name)
                       when c.data_type = 'timestamp with time zone' then format('%I + $2', c.column_name)
                       else format('%I', c.column_name)
                   end, ', ' order by c.ordinal_position)
        into columns, picks
        from information_schema.columns c
        where c.table_schema = 'public' and c.table_name = tab and c.is_generated = 'NEVER'
          and exists (select 1 from information_schema.columns s
                      where s.table_schema = 'demo_reset_copy' and s.table_name = tab and s.column_name = c.column_name);
        execute format('insert into public.%I (%s) overriding system value select %s from demo_reset_copy.%I',
                       tab, columns, picks, tab)
        using days, make_interval(days => days);
        get diagnostics n = row_count;
        restored_rows := restored_rows + n;
    end loop;

    for seq in select key, value from jsonb_each(point.sequences) loop
        if to_regclass(format('public.%I', seq.key)) is not null and seq.value ->> 'last_value' is not null then
            perform setval(format('public.%I', seq.key)::regclass, (seq.value ->> 'last_value')::bigint,
                           (seq.value ->> 'is_called')::boolean);
        end if;
    end loop;
    set local session_replication_role = origin;

    broken := demo_reset.broken_links();
    if cardinality(broken) > 0 then
        raise exception 'reset_broke_links'
            using detail = format('Nothing was kept. Rows point at rows that are not there: %s', array_to_string(broken, ', '));
    end if;

    -- The school's own nightly jobs ran at 00:05 and 00:10 on the data just
    -- replaced; run them again on the starting point, so from the first day
    -- of an academic year its paid students are Enrolled as on production.
    perform public.enrol_on_academic_year_start_daily();
    perform public.run_seat_retries();

    answer := jsonb_build_object(
        'moved_days', days, 'rows_restored', restored_rows, 'logins_removed', removed_logins,
        'logins_restored', restored_logins, 'emptied', coalesce(emptied, '{}'),
        'seconds', round(extract(epoch from clock_timestamp() - started)::numeric, 1));
    insert into demo_reset.runs (started_at, finished_at, asked_by, moved_days, rows_restored, logins_removed, logins_restored, seconds)
    values (started, clock_timestamp(), asked_by, days, restored_rows, removed_logins, restored_logins, (answer ->> 'seconds')::numeric);
    return answer;
end;
$f$;

-- Clears the demo for a new starting point: every student and everything
-- about them, every agent but the two demo agents with their history and
-- logins, and the family SMS log. Keeps staff, roles, settings, Fee
-- schedules, Promo codes, the two agents (ADAM's login included) and their
-- history. Forgets the saved starting point. demo-data.sql makes the rest.
create or replace function demo_reset.start_over()
returns text
language plpgsql
as $f$
declare
    -- Emptied: the students and everything about them.
    cleared constant text[] := array[
        'admission_submissions', 'applicant_assignees', 'discount_reminders', 'discount_requests',
        'fee_announcements', 'follow_up_records', 'follow_ups', 'guardian_contacts',
        'interview_serial_counters', 'interviews', 'lead_fee_profiles', 'lead_sibling_results', 'leads',
        'lost_seats', 'payment_adjustments', 're_applications', 'reopening_requests', 'school_fee_payments',
        'school_fee_refunds', 'seat_calls', 'seat_placements', 'seat_sync_queue', 'sibling_fee_edits',
        'sibling_group_members', 'sibling_groups', 'sibling_proof_asks', 'stream_requests', 'streams',
        'whatsapp_group_invitations', 'kept_code_discounts', 'retired_codes'];
    -- Agents' rows: kept for the two demo agents, the rest removed.
    agent_rows constant text[] := array[
        'agent_confirm_attempts', 'agent_confirm_misses', 'agent_confirm_numbers', 'agent_detached_logins',
        'agent_email_claims', 'agent_events', 'agent_sign_in_removals', 'agent_status_changes',
        'discount_amount_changes', 'marketing_agents', 'sms_sends', 'audit_log'];
    -- Kept as they are.
    kept constant text[] := array[
        'access_requests', 'agent_access_settings', 'agent_invite_batches', 'agent_link_requests',
        'audit_action_kinds', 'audit_scopes', 'class_seats', 'export_log', 'fee_announcements_start',
        'fee_band_amounts', 'fee_schedules', 'import_batches', 'interview_discount_setting', 'permissions',
        'promo_codes', 'record_delete_tables', 'role_managed_roles', 'roles', 'seat_settings',
        'sibling_rule_settings', 'sms_settings', 'staff_members', 'whatsapp_group_links'];
    demo_agents constant text[] := array['ZHM-214', 'AAC-000'];
    unclassified text[];
    gone uuid[];
    gone_changes uuid[];
    gone_attempts uuid[];
    t text;
    removed_logins integer;
    broken text[];
begin
    perform demo_reset.guard();
    -- Not while a reset runs: they share its lock.
    if not pg_try_advisory_xact_lock(hashtext('demo_reset.reset')) then
        raise exception 'reset_running' using detail = 'A reset is running already.';
    end if;

    -- Every table is on one list; a table made since stops it.
    select array_agg(c.relname::text order by c.relname) into unclassified
    from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      and not (c.relname = any (cleared || agent_rows || kept));
    if unclassified is not null then
        raise exception 'start_over_unclassified_table'
            using detail = format('Not on the cleared, agents or kept list: %s', array_to_string(unclassified, ', '));
    end if;

    select array_agg(m.id) into gone from public.marketing_agents m where not (m.code = any (demo_agents));
    gone := coalesce(gone, '{}');
    select array_agg(s.id) into gone_changes
    from public.agent_status_changes s
    where s.agent_id = any (gone) or s.old_agent_id = any (gone) or s.new_agent_id = any (gone);
    gone_changes := coalesce(gone_changes, '{}');
    select array_agg(a.id) into gone_attempts from public.agent_confirm_attempts a where a.agent_id = any (gone);
    gone_attempts := coalesce(gone_attempts, '{}');

    -- delete, not truncate: kept tables (the audit log, the agents) point at
    -- cleared ones, and truncate refuses that whatever the rows. The links
    -- are checked below once the agents' rows are gone too.
    set local session_replication_role = replica;
    foreach t in array cleared loop
        execute format('delete from public.%I', t);
    end loop;

    delete from public.agent_confirm_numbers r where r.attempt_id = any (gone_attempts);
    delete from public.agent_confirm_attempts r where r.id = any (gone_attempts);
    delete from public.agent_confirm_misses r where r.agent_id = any (gone);
    delete from public.agent_email_claims r where r.agent_id = any (gone);
    delete from public.agent_events r where r.agent_id = any (gone);
    delete from public.agent_sign_in_removals r where r.agent_id = any (gone);
    delete from public.agent_detached_logins r where r.status_change_id = any (gone_changes);
    delete from public.agent_status_changes r where r.id = any (gone_changes);
    delete from public.discount_amount_changes r where r.agent_id = any (gone);
    -- The family SMS log goes with the families; an agent's SMS with the agent.
    delete from public.sms_sends r
    where r.kind in ('admission_form', 'result') or r.agent_id = any (gone);
    -- History of what was cleared: entries about a student, or about a row of
    -- a cleared table or a removed agent.
    delete from public.audit_log a
    where a.lead_id is not null
       or a.table_name = any (cleared)
       or (a.table_name = 'marketing_agents' and a.row_id = any (gone))
       or (a.table_name = 'agent_status_changes' and a.row_id = any (gone_changes))
       or a.action in ('result_released', 'admission_sms_sent');
    delete from public.marketing_agents m where m.id = any (gone);

    -- Logins: every one but a staff member's and the two agents'.
    set local session_replication_role = origin;
    delete from auth.users u
    where not demo_reset.is_staff_login(u.id, u.email)
      and not exists (select 1 from public.marketing_agents m where m.user_id = u.id)
      and not exists (select 1 from public.agent_detached_logins d where d.user_id = u.id);
    get diagnostics removed_logins = row_count;

    broken := demo_reset.broken_links();
    if cardinality(broken) > 0 then
        raise exception 'start_over_broke_links'
            using detail = format('Nothing was kept. Rows point at rows that are not there: %s', array_to_string(broken, ', '));
    end if;

    delete from demo_reset.starting_point;
    drop schema demo_reset_copy cascade;
    create schema demo_reset_copy;
    revoke all on schema demo_reset_copy from public;

    return format('Cleared the students; removed %s agents and %s logins. Now run demo-data.sql until DONE, then select demo_reset.save_starting_point().',
                  cardinality(gone), removed_logins);
end;
$f$;

revoke all on all functions in schema demo_reset from public;
revoke all on all tables in schema demo_reset from public;

-- The staff menu's "Reset demo" (owner 2026-12-03): the one thing this
-- script makes in public, so the API can reach it, and only here on the
-- demo, never through a migration. Only a staff member whose role holds
-- lifecycle.intervene may press it (on the demo, the Manager; the Super
-- Admin holds every permission). The app checks the same.
create or replace function public.demo_reset_now()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $f$
declare
    who text;
begin
    perform demo_reset.guard();
    if not public.has_permission('lifecycle.intervene') then
        raise exception 'not_allowed' using errcode = '42501',
            detail = 'Only staff whose role holds lifecycle.intervene may reset the demo.';
    end if;
    select s.full_name into who from public.staff_members s where s.id = public.current_staff_id();
    return demo_reset.reset(coalesce(who, 'staff'));
end;
$f$;

revoke all on function public.demo_reset_now() from public;
do $grant$
begin
    if exists (select 1 from pg_roles r where r.rolname = 'anon') then
        revoke all on function public.demo_reset_now() from anon;
    end if;
    if exists (select 1 from pg_roles r where r.rolname = 'service_role') then
        revoke all on function public.demo_reset_now() from service_role;
    end if;
    if exists (select 1 from pg_roles r where r.rolname = 'authenticated') then
        grant execute on function public.demo_reset_now() to authenticated;
    end if;
end;
$grant$;

-- Every night at 03:00 in Tanzania (00:00 UTC; Tanzania keeps UTC+3 all
-- year). A reset runs the school's own nightly jobs again itself. Until a
-- starting point is saved the job stops on no_starting_point and changes
-- nothing.
do $schedule$
begin
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'demo-reset';
    perform cron.schedule('demo-reset', '0 0 * * *', $job$select demo_reset.reset('nightly')$job$);
end;
$schedule$;

select format('Installed. Starting point: %s. Nightly job: %s.',
              coalesce((select format('saved %s', p.saved_on) from demo_reset.starting_point p), 'none saved yet'),
              (select j.schedule || ' UTC' from cron.job j where j.jobname = 'demo-reset')) as result;
