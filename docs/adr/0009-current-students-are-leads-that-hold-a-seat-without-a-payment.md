# 9. Current students are leads that hold a seat without a payment

Date: 2026-12-01

## Status

Accepted. The owner approved the Class Seat Map prototype (v23) and answered its questions on 2026-11-30 (#581). The design is the B0 note on the ticket, its independent review and the lead's decisions there. The records, the seat rule and the guards came in `20270212100100_current_students.sql`. Amends [ADR 0008](0008-seats-are-held-in-streams.md) on three points: who holds a seat, which stream a holder tries first, and what a stream's seats count.

## Context

Seats were places for new students only. The students already at the school were outside the admissions records, so a stream's number could not show a real classroom, and a class could look empty while its room was full. The owner wants the classroom drawn desk by desk, with the school's own students holding their desks until their parents pay, and every class moving up one each year.

Payments, fees, Seat priority, Enrolled, discounts, Sibling groups, seat placements and the Admission Number are all keyed by the lead.

## Decision

**A current student is a lead with a mark.** `leads.current_student`, with where the student came from (`moved_up_from_class`, `moved_up_from_label`, `imported_name_key`), is set on insert and never changes. The stored status is Interviewed, "the status a lead holds once it may pay", with no Visit date and no interview. The custodian and the relationship may be missing; every other lead keeps both. A separate table was rejected: every payment, fee and seat read would need a union, and the Admission Number two sources.

**They hold a seat with no payment.** A seat holder is a lead that is not Declined and is either a current student or holds a Seat priority from a payment. Current students rank before every new student, and take a desk that opens before a new student who was already waiting: ADR 0008 served the children already waiting before anyone else, and still does among new students. The kind of a seat is read, never stored: no priority is Occupied, Deposit is Booked, First instalment and Full are Taken. A payment changes the kind and never the desk; a correction back to nothing paid leaves a current student Occupied.

**The old label is tried first.** Among the streams that take the child and have a free seat, a holder takes the one whose label equals their old stream's (capitals aside; no label never matches), else the first in order. The seat sync (`reconcile_class_seats`) and everything that foresees it keep this one order: `stream_fit`, `lead_gender_outlook`, and `firstFit` in the Seats screen's rules.

**A stream's seats are the desks in the room.** The number now counts every holder, so it is the room's size. No migration changes a number: the Admissions Manager sets each stream's desks before the first import. A stream is still never set below the children placed in it, and streams brought up still start with no seats.

**They pay like a new student, with no interview, and are never refused for a seat.** `check_school_fee_payment` lets a current student pay with no result. `payment_needs_stream` is false for them and the re-check after a first payment is skipped: the place is theirs, placed or waiting. An Occupied seat is not free, so a new student's first payment is refused while only occupied seats are left.

**Only the functions for them remove or move one.** `remove_current_student` and `move_current_student`, under `current_students.manage` (paired with `leads.view`), are the only ways. `decline_lead`, `mark_lead`, a class or year change in `update_lead_details`, `schedule_follow_up`, `record_follow_up`, `set_lead_referral_code`, `register_for_interview` and `send_group_invitation` refuse a current student, and the trigger `guard_current_student` refuses the same changes from any other function. A removal is refused once a school-fee payment counts for the student, and is undone by a reopening request, which always comes back without an interview.

**They are not applicants.** The applicants list, Home's applications and Enrolled counts, Reports, follow-ups, check-in, the export and the agent reads leave them out. A search by name or Admission Number finds them. Seat reads count them.

**A lead with no custodian locks through its Sibling group.** Such a lead has no Family lock of its own. `lock_lead_family` and `lock_lead_families` take the Family locks its Sibling group reaches and the group's own lock, before any row, so a current student and their siblings are still recomputed in turn. The three functions that lock a list of leads (the Academic-year start, a Fee schedule's recompute and a registration) reach the same way.

**The import is all or nothing, and tells a student by the file.** A row is one student by the year, the class and stream label in the file (capitals aside) and the name; a unique index holds it. The head checks a file, then confirms it with the verdicts they saw; confirm takes one lock for all imports, reads every verdict again and writes nothing when one changed. The seats are synced inside the import, so its answer counts the desks the students really got. A removed student stays on file, so the same list never brings them back. A withdrawn import's students stop counting, so a corrected list imports them again, and none of them is ever reopened. The functions came in `20270214100100_current_student_import.sql`.

## Consequences

- Every new read of applicants must leave current students out, and every new seat read must count them. The mark is one predicate: `not l.current_student`.
- A current student with no parent on file gets no SMS, no group invitation and no duplicate match. A parent who applies for one creates a second record.
- Until the full-class rules are built (Build 2), a class whose desks are all Occupied refuses every new student's first payment.
- A current student's parent may have no relationship on that child, so anything that reads a contact's relationship reads the first child that has one.
- `father_full_name` is not derived for a current student: the file gives the student's own names. Staff give it when they link a sibling.
- The stream page's read (`stream_seats`) lists current students first. Their order among themselves is when they were placed, then the Admission Number, never what they have paid, so a payment never moves a desk on the drawing.

## Amendment, 2026-12-03: a deleted current student

A current student can be deleted like any other student (ADR 12). Their Admission Number is retired, so if the same child is imported again they are a new lead with a new number.
