# 11. Student data is scoped by school

Date: 2026-12-02

## Status

Proposed. Parts 1 to 7 of #614 build it; this record is finished in part 7, when the feature is switched on.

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

On day one every role that viewed applicants or school-fee payments gets both schools, so nothing changes until the owner clears one. Until part 7 shows the boxes on Staff and roles, a trigger (`imply_role_schools`) gives both schools to any role that gains `leads.view` or `payments.view` without one, so roles made from templates, seeds, tests or the Roles page keep seeing what they see today. Part 7 drops that trigger.

## Consequences

- Every new function or table that reads student data must apply the school rule. Part 2 adds a canary test that calls every function signed-in staff may call, as a primary-only staff member, and fails if a secondary-school student appears.
- A class change into the other school hides the student from the old school's staff at once.
- A table that holds a student's rows is read through `leads`' own policy (`exists (select 1 from leads ...)`), skipped for staff who see both schools. That look-up needs `leads.view`, so a role holding `payments.view` and one school reads that school's payments once `leads.view` is every staff member's default (owner answer A on #614, part 7).
- The canary in `tests/integration/api-surface.test.ts` also requires every function about one lead to refuse a lead the caller may not see with `no_access` (`require_lead_access`). Its two lists of exceptions (`CANARY_SHOWN`, `CANARY_NOT_REFUSED`) give a category and reason for each function, and the test fails on an entry that no longer needs one.
