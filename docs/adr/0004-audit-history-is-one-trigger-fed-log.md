# 4. Audit history is one trigger-fed log

Date: 2026-09-25

## Status

Accepted.

## Context

`CONTEXT.md` requires every edit to admissions data to keep the previous value, the new value, who made the change and when: student details, contacts, class, enrollment year, referral code, interviews, follow-ups, lifecycle status and payments. ADR 3 adds every change to a role, its permissions, or a staff member's role or active state. Records are never deleted.

Most writes come from Server Actions using the staff member's own session, so inside Postgres `auth.uid()` already names the actor. Two paths have no session: sending staff invites, which needs the secret key, and the workbook import. The public Admission form writes without any staff member at all.

## Decision

**One shared change log, `audit_log`, written by triggers.** Every audited table carries the same `after insert or update` trigger. Each row records the table, the changed row's id, the lead id when the row belongs to one lead, the action, the old and new values of only the fields that changed (as `jsonb`; the whole row on insert), the actor and the time. Records that never change after they are written (follow-ups, school-fee payments, adjustments, re-applications, reopen requests) stay ordinary rows and pass through the same trigger, so they appear in the same timeline.

**The actor.** The trigger reads `auth.uid()`. Writes made with the secret key go through a `security definer` function that takes the actor and sets it for that transaction. The log stores `actor_kind` (`staff`, `workbook_import`, `public_form`) and `actor_staff_id`, a foreign key to the staff member, filled only for `staff`. Names are looked up when the history is read, never copied, so a deactivated staff member still shows by name. The trigger refuses an audited write that has no actor.

**Nothing is deleted or rewritten.** Audited tables have no delete policy and a trigger that refuses `DELETE`, even from the secret key. `audit_log` refuses `UPDATE` and `DELETE` for everyone. A wrong audit row is corrected only by a reviewed migration.

**Action events.** Things staff do that change no row, such as sending an invite or releasing an interview result by WhatsApp or copied SMS text, are written to the same `audit_log` through one `security definer` function, `record_action(kind, lead_id, details)`. The kinds are a fixed list in migrations, starting with `invite_sent` and `result_released`. Each kind names the permission its action needs, such as administering staff for `invite_sent` and sending interview results for `result_released`. `record_action` refuses a caller who lacks that permission, and it takes the actor the same way the trigger does. It is not executable by `anon`. A secret-key call bypasses `has_permission`, so the one service that makes such a call (sending invites) checks the signed-in staff member's permission before sending the invite, and passes that staff member as the actor. Writes the database refuses are not audited: they are rolled back and changed nothing. They go to the server logs.

**Reading.** Each audited table is tagged with a scope (`lead`, `payment`, `staff_admin`). The `audit_log` read policy maps each scope to a `has_permission(...)` check, so a staff member reads the history of what they can read. There are no insert, update or delete policies; only the trigger function and `record_action` write. A lead's history screen calls one SQL function, `lead_history(lead_id)`, which returns the lead's rows plus the rows for the parent/guardian contacts linked to it, newest first. A contact shared by siblings is therefore logged once and shows on every sibling's history.

**In the app.** App code never writes row-change history. `lib/services/audit.ts` owns `getLeadHistory(leadId)` and `recordAction(kind, leadId, details)`, both returning the usual `Result`.

**Notices at sign-in.** ADR 3's "the affected Manager is told at their next sign-in" reads `audit_log`. A notice is an update to that staff member's row, made by someone else, that changed their role or their active state, and is newer than the `notices_seen_at` timestamp on their staff row. No other change to the row counts, including updates to `notices_seen_at` itself.

## Considered options

- **A history table per entity.** Typed columns, but a dozen tables to keep in step with their parents, and a lead's timeline becomes a union across all of them. Rejected.
- **Event sourcing**, deriving current state from append-only events. Too heavy for the team, and it works against PostgREST and RLS, which expect current-state tables. Rejected.
- **The app writes history from each Server Action.** Keeps logic in TypeScript, but any action that forgets to write leaves a silent gap, and secret-key or SQL-editor writes escape it. Rejected in favour of triggers.
- **Auditing refused writes.** A refusal rolls back its transaction, taking any audit row with it, and it changed nothing. Rejected.

## Consequences

Every migration that creates an audited table must attach the audit trigger, the delete-refusing trigger and a scope, in the same migration as its RLS policies.

Old and new values are `jsonb`, so a column rename leaves old entries under the old key. The history screen has to tolerate keys it no longer knows.

`audit_log` keeps copies of names and phone numbers indefinitely, including values later corrected. That follows from "records are never deleted" and is on the list for the Personal Data Protection Act 2022 compliance check planned before slice 6, which may add a retention or redaction rule.

Scope-to-permission mapping depends on the permission list, which is decided separately and may rename the scopes' checks without changing this design.

## Amendment, 2026-09-25: the permission names

The permission list in `CONTEXT.md` fixes the names this ADR described in words. The read scopes map as `lead` to `leads.view`, `payment` to `payments.view` and `staff_admin` to `staff.administer`. The action kinds need `staff.administer` for `invite_sent` and `results.send` for `result_released`. (Since #241 `staff.administer` is retired: `invite_sent` names no permission and is open to anyone who manages staff, and the read scopes are `audit.view` alone, per ADR 3's 2026-11-07 amendments.)

## Amendment, 2026-09-28: the `system` actor

`actor_kind` gains a fourth value, `system`, for writes that no person or product makes: a migration, and the SQL editor when bootstrapping the first staff member. ADR 3 says the Admissions Manager role changes only through a reviewed migration, and this ADR refuses an audited write with no actor, so those writes need one. They call `set_audit_actor('system')` first, in the same transaction. Linking a new account to its staff record, which the sign-up trigger on `auth.users` does, is also recorded as `system`.

The starting roles are seeded before the audit triggers are attached, so they have no insert rows. Every later change to them is audited.

## Amendment, 2026-09-29: audit rows take the time they are written

`audit_log.created_at` is `clock_timestamp()`, the moment the row is written, rather than the start of its transaction. A write to a record holds that record's row lock until it commits, so the audit rows about one record are timed in the order they commit. Sign-in notices rely on this. Dismissing notices sets `notices_seen_at` to the time of the newest notice the person was shown. With transaction-start times, a change that began before that notice but committed after the dismissal would be timed earlier and never shown.

## Amendment, 2026-11-05: agent sessions write nothing

Marketing Agents sign in as a separate principal (ADR 5). The trigger still reads the actor through `audit_actor`, which now finds the staff member through `current_principal()`. An agent session has no actor, even when the transaction sets one, so the trigger refuses any audited write it would make. No `agent` value is added to `actor_kind`. The agent access switch is audited in the `staff_admin` scope.

## Amendment, 2026-11-07: reading is the Super Admin's

The read scopes no longer decide who reads. Every audit read needs `audit.view`, which only the Super Admin holds (ADR 3, amendment of 2026-11-07); `lead_history()` refuses everyone else with `forbidden`. The scopes stay on each row for the Audit screen's area filter. Writing is unchanged.

## Amendment, 2026-11-06: one reviewed reset before launch

Owner decision 42 (2026-11-06) asked for a complete reset of the hosted database before real use: every row a person made goes, test leads, agents, staff members, every Supabase Auth login and every role included, and only what migrations create stays: the schema, permissions, the audit scope and action-kind lists, the agent access switch row, set off, and the three seeded roles, inserted fresh with the permissions the migrations give them. "Nothing is deleted or rewritten" gets its single exception in migration `20261130990100_hosted_test_data_reset.sql` (#197).

- It disables each cleared table's `refuse_delete`, the roles table's `refuse_delete` and the audit log's `refuse_audit_log_change`, by name inside its one transaction, deletes children before parents with plain `delete` statements and never `truncate`, and empties `audit_log` row by row along with the history of every other audited table. Every role goes the same way, after the staff members that referenced them, whatever name a Manager gave it; the three seeded roles are then inserted fresh, and the audit rows those inserts write go with the rest.
- Before commit it checks that every cleared table is empty, every kept table's count is unchanged, exactly the three seeded roles exist, as new rows with their expected permissions and unretired, `auth.users` and `auth.identities` are empty, every trigger in the exposed schemas is enabled again and the switch is off. Any failure raises and rolls everything back.
- It refuses to run while its cutoff still holds the sentinel checked in, and when any lead, agent or staff member is newer than the cutoff written into it at merge, so real data is never deleted silently. On a database with no leads, agents or staff members (fresh, local and CI, where seeds load after migrations) it does nothing, roles included.
- Its one surviving audit row is the hosted reset record: `action = 'hosted_reset'`, scope `staff_admin`, actor `system`, with the count cleared from each table and the roles removed. A rerun finds it and does nothing.

After it nobody can sign in. The owner bootstraps the first staff member as the hosted-services guide describes, and that Manager re-enters the academic year, fee schedules, streams and WhatsApp group links, and recreates any role the school needs beyond the three seeded ones. `tests/integration/refusal-triggers.test.ts` reads the catalog and fails when any audited table is missing a refusal trigger or has one disabled, so no later migration can leave one off.

## Amendment, 2026-12-03: records deleted through the delete functions

Owner decisions of 3 December 2026 (#644) let the Super Admin, and roles they give Delete records to, delete a student, a Marketing Agent, a Promo code, a fee schedule or a WhatsApp group link. "Nothing is deleted" now has a second exception, described in ADR 12. `refuse_delete()` and `refuse_audit_log_change()` let a row-level `DELETE` through only while a delete function has set `records.deleting`, and only on the tables the registry lists for that kind of record. `TRUNCATE` and `UPDATE` stay refused. The record's own audit lines go with it, and one `record_deleted` line, with the record's name and the reason, takes their place. That line and the `hosted_reset` line are never deleted.

## Amendment, 2026-12-28: managers read their own staff's actions

Someone whose role manages another role reads part of the log, through `audit_entries()` and the two readers beside it, `audit_staff()` and `audit_related()` (`20270318100100_audit_for_managers.sql`). The table's own policy doesn't change, so nothing else reads `audit_log` without `audit.view`.

- **Whose actions.** The reader's own, and those of the staff in a role their role manages or managed, for the time it managed them. No new table keeps that history: `audit_managed_roles()` and `audit_managed_people()` rebuild the periods from the audit rows of `role_managed_roles` and `staff_members`, which hold every switch and every move. The reader's role now decides, not the one they held when it happened. Direct management only.
- **About what.** A row with a student needs `leads.view`, the student's school (ADR 11) and, in the `payment` scope, `payments.view`. A row about a staff member or a role shows only when the reader is, or then managed, that person or role. Rows by the system, the Admission form or the workbook import are never shown.
- **A new audited table is hidden until it has a rule.** `audit_rule_of()` names each table and action with what it needs. One it doesn't name shows managers nothing, and `tests/integration/audit-for-managers.test.ts` fails until it is listed.
- **One school.** Some rows about one thing list other students, such as who a discount's change touched. Someone who sees one school reads those rows without the list (`audit_values_shown()`).

`audit_entries()` also reads on from an entry already read (`before_at`, `before_id`) and reads one entry (`entry_id`).

Rejected: copying the managing role onto each audit row when it is written. It would leave every row before this date without one, and the log already holds the answer.
