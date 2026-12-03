# 11. Student data is scoped by school

Date: 2026-12-02

## Status

Accepted. Parts 1 to 7 of #614 built it; part 7 (#622) switched it on.

## Context

Al-Rahmah Complex runs two schools on one app. The primary school is DAY CARE, KG 1, KG 2 and STD 1 to STD 7; the secondary school is FORM 1 to FORM 4. Until now, any staff role that could view applicants saw every student of both schools. The owner wants a primary-school secretary unable to see secondary-school students anywhere, and the database must enforce it, as it enforces every other permission (ADR 3).

## Decision

- Two permissions decide which school's students a role sees: `school.primary` ("Access primary school data") and `school.secondary` ("Access secondary school data"). They are permissions, not role names, because production roles are the owner's own. The Super Admin sees both.
- `school_of_class(lead_class)` derives a class's school from `fee_band_of`: the secondary fee band is the secondary school, every other band the primary school. There is one class list.
- `staff_classes()` returns the classes the signed-in staff member may see. Every school rule, in row-level security and in `security definer` functions, goes through it, called as `(select public.staff_classes())` so it runs once per statement. Replacing its body with "every class" switches the split off without touching anything else.
- `staff_sees_all()` lets a policy skip the per-row look-up for staff who see both schools.
- Management is a tree: a role has at most one managing role, and no role manages itself through others. Triggers on `role_managed_roles` refuse new writes that break this (`already_managed`, `management_cycle`). They check new writes only, so the migration cannot fail on old rows.

Parts 2 to 7 add the scoping itself (RLS on `leads` and every table that holds a student, a scoped relation for list and count functions, `require_lead_access` with a new `no_access` code), redaction of an other-school sibling to name and class, access requests, and the Staff and roles section.

## Rollout

Part 1 gave both schools to every role that viewed applicants or school-fee payments, so nothing changed until the owner cleared one. Until part 7 showed the boxes on Staff and roles, a trigger (`imply_role_schools`) gave both schools to any role that gained `leads.view` or `payments.view` without one.

Part 7 (`20270307100100_school_split_on.sql`) dropped that trigger, so a role's schools are only what its boxes say. It also put `leads.view` on every role, with a trigger (`imply_leads_view`) that keeps it there (owner answer A on #614). Every production role already held `leads.view` and both schools, so no role's access changed that day.

## Consequences

- Every new function or table that reads student data must apply the school rule. Part 2 adds a canary test that calls every function signed-in staff may call, as a primary-only staff member, and fails if a secondary-school student appears.
- A class change into the other school hides the student from the old school's staff at once.
- A table that holds a student's rows is read through `leads`' own policy (`exists (select 1 from leads ...)`), skipped for staff who see both schools. That look-up needs `leads.view`, so a role holding `payments.view` and one school reads that school's payments: every role holds `leads.view` (owner answer A on #614, part 7).
- The canary in `tests/integration/api-surface.test.ts` also requires every function about one lead to refuse a lead the caller may not see with `no_access` (`require_lead_access`). Its two lists of exceptions (`CANARY_SHOWN`, `CANARY_NOT_REFUSED`) give a category and reason for each function, and the test fails on an entry that no longer needs one.
- Internal helpers are outside the rule: a `security definer` function with execute revoked from `anon`, `authenticated` and `service_role` (such as `flush_seat_queue`, `run_seat_retries` and `recompute_lead_fee`) works across both schools, because only triggers, pg_cron and functions that have already checked reach call it. The api-surface test's first check fails if an API role can execute a function missing from its list, so such a helper can't become callable unnoticed.

## Amendment, 2026-12-03: deleting needs reach

Delete records (ADR 12) deletes only what the caller can reach: each delete function calls `require_lead_access` for a student, so a primary-only role holding Delete records can't delete a secondary-school student. The registry (`record_delete_tables`) and the retired-code tables are internal and read by no API role.
