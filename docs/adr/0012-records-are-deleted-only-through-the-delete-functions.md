# 12. Records are deleted only through the delete functions

Date: 2026-12-03

## Status

Accepted. #645 built the database part: the permission, the allowance, the registry and retired codes. #647 added the delete functions for agents, Promo codes, Fee schedules and WhatsApp group links, and #646 the student's; #648 adds the screens (spec #644).

## Context

ADR 4 refuses every `DELETE` on an audited table, even from the secret key, so a record entered by mistake stays forever. The owner asked for a way to delete five kinds of record: a student, a Marketing Agent, a Promo code, a fee schedule and a WhatsApp group link (owner decisions, 3 December 2026):

- One permission, Delete records, that only the Super Admin gives to a role. No other role can give it or take it away, even one that holds it.
- A delete covers the whole record, money included, and never part of one.
- The audit keeps one line, with the record's name.
- Staff delete only records they can reach in the first place (ADR 11).
- Admission Numbers, agent codes and Promo codes are never given out again.

A student's record spreads over about fifty tables, so a delete that misses one leaves rows pointing at nothing, and a later migration can add a fifty-first without anyone noticing.

## Decision

**The refusal stays, with one allowance.** `refuse_delete()` and `refuse_audit_log_change()` still refuse every `DELETE`, `TRUNCATE` and `UPDATE` they refused before. They let a row-level `DELETE` through only while the transaction-local setting `records.deleting` holds `<kind>:<id>` and the registry lists that table as `deleted` for that kind. `TRUNCATE` and `UPDATE` are refused whatever the setting says. An audit line whose action is `record_deleted` or `hosted_reset` is never deleted. The triggers check only the kind: while a delete runs, any row of that kind's `deleted` tables could go. The id in the setting names the record being deleted, and the delete function, which runs no statement but its own, decides which rows go.

**Only the delete functions set it.** `begin_record_delete(kind, record_id, reason, confirm, confirm_text, dry_run)` checks the reason (required, at most 300 characters) and the typed confirmation, refuses a record already deleted, and turns the allowance on. `finish_record_delete(kind, record_id, details, previous)` checks deferred constraints, writes the one `record_deleted` audit line and puts the setting back. Neither is callable through the API; each delete function (`delete_student` and the others in #646 and #647) checks `records.delete` and reach, then calls them. A test fails when any other function calls them or names the setting.

**The registry says where each record lives.** `record_delete_tables(kind, table_name, column_name, how)` lists, for each kind, every table and column that holds the record and what a delete does there:

- `deleted`: the row goes with the record.
- `cleared`: the column is set to null and the row stays.
- `dangling`: the value stays, pointing at nothing (a copy of a code, an id inside history).
- `blocks`: the row stays and keeps the record from going while it points at it. For a fee schedule in use, the delete is refused. For a student's parent (`leads.guardian_contact_id`), the parent stays while another student shares them; the student is still deleted.

`tests/integration/record-delete-registry.test.ts` reads the catalog and fails on a foreign key into a deletable table that the registry doesn't list, on any other `_id`, year or code column that it neither lists nor explains, and on a new `jsonb` column nobody has reviewed.

**Every delete function works the same way.** Each takes `(id, reason, confirm, dry_run)` and answers the preview `{kind, name, confirm_text, identity, blocked, deleted, used_by, kept}`. It checks `records.delete` and the permission that reaches the kind first, then that the record exists, then, unless it is a dry run, the reason and the typed confirmation, all before any lock. A dry run takes no lock and changes nothing. A delete waits at most three seconds for a lock and answers `busy` when it can't get one.

- **A Marketing Agent** goes with every record holding its code, so a Recreated agent's whole chain, with their history and their sign-ins in `auth.users`. Their SMS rows stay for the SMS budget.
- **A Promo code** goes with its amount history.
- For both, each student carrying the code with no Paid interview keeps the discount it gives at that moment (`kept_code_discounts`), and the code is retired.
- **A Fee schedule** goes only while nothing uses its year (`in_use` otherwise), with its fee bands, class seats, empty streams and the year's WhatsApp group link.
- **A WhatsApp group link** goes with its history; invitations already sent stay. Its audit line keeps the URL.

**One audit line.** The record's own history goes with it. `finish_record_delete` writes a line with action `record_deleted`, the record's id as `row_id`, and `new_values` holding the kind, the name, the reason and a fixed set of other keys (number, class, year, school, status, code, money totals, and a deleted group link's URL). The Audit screen finds it by the old Admission Number or code.

**A student's delete reaches the family.** `delete_student` deletes the parent's contact when no other child is on it. Brothers and sisters stay: the delete clears their "Sibling of" and the group's full payer, withdraws a Sibling request still waiting on the student, recomputes their School fee with the cause `student_deleted`, and copies a group invitation the student's message also covered onto the first of them still on file. The groups themselves stay. A seat the student held or waited for goes to the next child. Ids of the student in other students' history (who took a lost seat, a request's sibling, a form moved to another child) stay as ids pointing at nothing, so those columns have no foreign key. A form submission goes once none of its children is on file. A student's dry run locks the Families and rows it reads, so its preview matches what the delete would do, but takes no seat lock; reach and the typed name are checked again once the student's row is locked.

**Numbers and codes are retired.** `retired_codes` keeps every Admission Number and discount code of a deleted record. A retired Admission Number is refused as taken, so the generators draw another. A retired code is refused for a new agent or Promo code, passed over when an agent's code is made up, and gives no discount when typed. A student who was given a discount by a code before it was deleted keeps it: the delete writes a row in `kept_code_discounts` and the interview fee reads it first.

**The permission is the Super Admin's.** `permissions.super_admin_only` marks `records.delete`. `save_role_changes` refuses anyone but the Super Admin who adds it to a role or removes it (`super_admin_only`), a trigger on `roles` refuses any other write that changes it from a staff session, and Request access doesn't offer it.

## Considered options

- **Soft delete (a `deleted_at` column).** Keeps the rows, so every read in the app would need a filter, and the owner asked for the record to be gone. Rejected.
- **`on delete cascade` foreign keys.** Cascades run whatever the registry says and only along foreign keys; codes, years and ids in `jsonb` aren't keys. Rejected.
- **Disable the refusal triggers during a delete**, as the hosted reset did (ADR 4). Switches off the guard for every table at once. Rejected.

## Consequences

**Adding a table or column that points at a deletable record.** In the same migration:

1. Add its rows to `record_delete_tables` for each kind it holds, with `deleted`, `cleared`, `dangling` or `blocks`.
2. If the delete functions must remove or clear it, update them (#646, #647).
3. If it is a column that looks like a pointer but isn't one, add it to `NOT_A_REFERENCE` in the registry test with the reason. A new `jsonb` column goes in `JSONB_REVIEWED`, saying which ids it holds.
4. Add the table to the full-fixture test for its kind.

**Adding a kind.** Add it to the kind check on `record_delete_tables`, to `record_delete_root`, to `KINDS` and `DELETE_FUNCTIONS` in the registry test, and to the delete function list here; register every table it lives in; write its delete function to start with `begin_record_delete` and end with `finish_record_delete`.

A demo reset (#641) empties `retired_codes` and `kept_code_discounts`, so a record deleted on a demo site comes back with its number and code.
