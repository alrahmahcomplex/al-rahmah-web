# Al-Rahmah Admissions

This context covers the work of capturing and progressing families who are considering admission to Al-Rahmah Schools. It focuses on admissions leads and their journey before enrolment.

## Language

**Admissions lead**:
A student record created in one of two ways: a parent or guardian submits the **Admission form**, and the lead begins as **Applied**; or a family with no submitted form completes a qualifying campus visit, and the lead begins as **Visited**. It may proceed to an admission interview, enrolment, or decline. The lead's **Custodian** is the adult responsible for the student, not the lead themselves.
_Avoid_: Parent, guardian, prospect, enquiry, applicant

**Words on screen**:
Staff and families never read "lead". On screen the person is an **applicant** ("12 applicants", the Applicants list at `/staff/applicants`), the record and its page are an **application** ("Open the application", "Application history"), and an **Enrolled** applicant is a **student**. Status names stay as they are. Code, routes in code, tables, columns, permission names and this glossary keep "lead"; the _Avoid_ line above is about them, not about screen text.

**Admission form**:
The public form, reached from the school landing page or from a **Referral link**, through which a parent or guardian applies for a student. Anyone may submit it without a referral. A successful submission creates an **Applied** admissions lead and shows the parent or guardian the lead's **Admission Number**. When the form's phone is a Tanzanian mobile, the app also texts it one SMS, in the form's language, with every student's Admission Number, so the number stays on the phone for the interview; the confirmation names that phone. One form gets one SMS, a mobile at most 3 a day, and form SMS stop once 400 SMS are used that day. The form also states how many students families have applied for through it since 1 January, Tanzania time, as a plain total, and only once that total reaches 100.

**Enquiry**:
An initial expression of interest or request for information about admission that has not become an admissions lead, because no **Admission form** was submitted and no qualifying campus visit has happened.

**Follow-up**:
A planned contact or action intended to move an admissions lead toward a decision or completed admission.

**Enrolled student**:
A student whose admission has been completed. This is outside the current admissions-lead boundary unless the workflow explicitly hands the record over.

**Enrolled**:
The canonical lifecycle status for a completed admission. Legacy workbook values such as **Contracted** are translated to **Enrolled**.
_Avoid_: Contracted, Registered (when referring to the completed admissions outcome)

## Lead Lifecycle

An admissions lead moves through these statuses:

1. **Applied** — the parent or guardian has submitted the **Admission form** and the family has not yet come to campus.
2. **Visited** — the parent or guardian has completed a qualifying campus visit.
3. **Interviewed** — the child has completed an admission interview.
4. **Enrolled** — the admission has been completed.
5. **Declined** — the family or school has decided not to proceed with admission.

Leads normally move through the lifecycle in order: **Applied → Visited → Interviewed → Enrolled** or **Declined**. A walk-in lead with no **Admission form** starts at **Visited**. When an applied family's first time on campus is interview day, the visit and the interview are both recorded that day. An intervention may correct or advance a lead when the real-world event happened outside the system or was recorded late; the intervention should preserve the fact that the normal sequence was bypassed. Only the **Admissions Manager** may perform this intervention.

A lead remains **Visited** while follow-up is still possible, including when the legacy workbook describes it as **Visited, Not Registered**. Once follow-up concludes that the family will not return, such as because the child enrolled elsewhere, the responsible admissions staff member may mark the lead **Declined**. This is a normal transition and does not require Admissions Manager intervention.

An existing **Declined** lead must be reopened through a dedicated **Reopen** route rather than duplicated. Reopening requires Admissions Manager approval and preserves the original lead history.

Reopening does not erase or replace the original decline. The reopened lead retains its prior history and receives a **Reopened after decline** note. From the interview stage, the reopened path may either record a retaken interview with its new marks or proceed directly to **Enrolled** without another interview. Direct enrolment without a retaken interview receives the automatic **Initially declined** tag.

When an interview is retaken, the lead's current status becomes **Interviewed**. The retaken interview result and percentage score are the current values, while the earlier interview result and score remain preserved in interview history.

**Declined reason**:
A required choice from a fixed list recorded when a lead is marked **Declined**, describing why the family or school will not proceed. Staff may add an optional explanation. A lead cannot be concluded as declined without selecting a reason.

The initial choices are: **Enrolled elsewhere**, **Family changed plans**, **Fees or cost**, **Fee payment not completed**, **No seat available**, **Did not pass interview**, **Unreachable after follow-up**, **School decision**, and **Other**.

**Interview payment**:
The payment status for the admission interview, in Tanzanian shillings (TZS). The standard interview amount is **TZS 50,000**. A code on the lead takes a whole-shilling amount off it, from 0 to 50,000: an **Approved**, switched-on agent's **Referral code** takes the **Standard discount** (**TZS 10,000** when the system starts, so the expected amount is **TZS 40,000**) unless the agent has an own amount, and an Active **Promo code** takes its own amount from an application sent after the code was created, or from an imported record. A paused, ended or expired Promo code, and a **Pending** or switched-off agent's code, take nothing off. Changing an amount or a code's state moves every fee not yet **Paid** that carries the code, and needs a reason. A fee already **Paid** keeps the amount locked when it was marked, and a family who pays less than the expected amount stays **Not Paid**. Staff cannot override the calculated fee. The Accountant records only **Paid** or **Not Paid**; payment date, method, and receipt reference are outside the current scope.

The fee belongs to each interview, not to the lead, so a retaken interview after a reopening starts **Not Paid** with its own fee. Marking it **Paid** locks the calculated amount at that moment, and a later change to the **Referral code** or the agent's approval does not change it. Marking it **Not Paid** again, to undo a wrong click, releases the lock; the next **Paid** locks the amount as it is then.

An unpaid interview may still be conducted and its result recorded internally. The interview result must not be released to the parent or guardian until the interview payment status is **Paid**.

Once payment is **Paid**, staff may release the result through a **Send through WhatsApp** action. This action generates a WhatsApp link containing a predefined message with the interview result and next action. It is an intentional staff-triggered release, not an unsolicited automatic message.

The result message is written in Swahili, uses warm and expressive language, congratulates the family when the result is **Passed**, and responds empathetically when the result is **Failed**. The message is structured for WhatsApp readability using appropriate bold, italics, and bullets.

**Result message**:
The prepared Swahili message that releases an interview result, one for each of **Passed**, **Conditional** and **Failed**. It greets the parent or guardian it is sent to by name and gives the student's name, interview result, percentage score, **Admission Number** and **Next action**. The **Passed** and **Conditional** messages also give the class and enrollment year. The **Conditional** message sends the family to sign the **Conditional agreement** at the office of their level's head of school (the Head of Primary School for Day Care to STD 7, the Head of Secondary School for FORM 1 to FORM 4), then to pay the School fee. The **Conditional** and **Failed** messages give the **School phone** of the student's level. It is signed by the admissions office, never by a staff member. Its wording is fixed: staff release it as prepared and cannot edit it in the system. It never mentions a retaken interview, which only a reopening can lead to, and the **Conditional** message never states the agreement's terms: the head of school explains them in person or by phone, never in writing.

**School phone**:
The school's own number for a level, given in the **Conditional** and **Failed** result messages instead of the admissions office number: +255 677 330 099 for primary (Day Care to STD 7) and +255 677 990 033 for secondary (FORM 1 to FORM 4).

The SMS uses a separate, shorter plain-text version of each message with no formatting or emoji, so it fits in two SMS segments. Names in it are spelled in the basic SMS alphabet (accents dropped, curly apostrophes straightened), so a name never makes it cost more.

When the direct phone is a Tanzanian mobile, the section shows the SMS, the phone and how many SMS it takes, with **Send result by SMS**, which sends it from the app through Beem, and **Also send through WhatsApp** beside it when a number can take a WhatsApp link (owner decision 2026-12-02). An SMS Beem didn't take records no release; staff try again or copy the text and send it from the office phone. Once the day's SMS budget is used up, staff send through WhatsApp or copy the text. When the direct phone isn't a Tanzanian mobile, or the names make the SMS longer than 4 SMS, it works as below.

Staff with the results.send permission can also send many results at once from the Interviews list: they tick the results that are ready to send (current, the lead open, a result, the fee Paid, never sent or changed since), up to 50 at a time, and each goes by SMS through Beem to its direct phone, one after another. Each counts as its own release by the staff member who sent it. The confirmation says how many of today's SMS are left; only as many as fit go, and the rest stay ticked. One that Beem didn't take stays ticked to try again.

The WhatsApp action targets the parent/guardian's separate WhatsApp contact when available, otherwise it falls back to the direct phone contact. If no WhatsApp-capable number is available, the action is presented as **Send SMS**; it reveals the prepared message and the direct phone, each with a copy function, instead of generating a WhatsApp link. When WhatsApp is offered, staff may still choose **Send SMS instead** for a parent who turns out not to be on WhatsApp; the SMS then goes to the direct phone. Staff can never choose WhatsApp when no number can take it. When the names on a lead make the WhatsApp message too long, staff send it by SMS.

A release is recorded when the message leaves the app: for WhatsApp, the click on **Send through WhatsApp**; for **Send result by SMS**, once Beem accepts the SMS, by the staff member who sent it; for **Send SMS**, the click that reveals the text to copy. The app cannot know whether the parent received it, so the lead's history records that staff sent it, by which channel, and the result and score it carried, never that the family got it.

Staff may send a result again, for a parent who lost the message or changed number. Once the current interview has a release, either send button first asks staff to confirm, saying when, how and by whom it was last sent; cancelling sends and records nothing. When the interview's result or score differs from what the last release carried, the section warns staff to send the corrected result. The warning never blocks a send, and a correction that ends where the release was raises none.

**Next action**:
A required selection from a fixed list that tells the parent or guardian what to do after receiving the interview result. It is included in the prepared Swahili result message.

The choices are **Complete enrollment**, **Sign the agreement, then complete enrollment** and **Contact the admissions office**.

The system restricts the next action automatically: **Passed** leads to **Complete enrollment**, **Conditional** to **Sign the agreement, then complete enrollment**, and **Failed** to **Contact the admissions office**.

**Conditional agreement**:
The agreement a family signs with the head of school when the student's interview result is **Conditional**. The heads of school hold the agreements, not the admissions office. A head marks it signed on the student's record with **Mark agreement signed** (`agreements.mark`); the record keeps when and by whom. Until it is marked, the lead's Next step waits for it, and the Accountant's payment form warns that it isn't marked yet; the warning never refuses a payment. A mark is never undone, and a retaken interview needs its own.

**School fee**:
The annual fee a student owes for their **Enrollment year**, taken from the **Fee schedule** for their class and **Day or boarding** choice, less any **School-fee discount**. It is paid in three instalments: 40%, 40% and 20% of the discounted fee, each with its due date. This is separate from the interview fee.

**Fee schedule**:
The school's fees for one **Enrollment year**. It groups the classes into fee bands (Nursery: **DAY CARE**, **KG 1**, **KG 2**; Primary: **STD 1** to **STD 4**; Primary: **STD 5** to **STD 7**; Secondary: **FORM 1** to **FORM 4**), gives each band a Day and a Boarding annual fee, and holds the instalment split and due dates, the minimum **Initial deposit**, and the **Pre-Form One programme** fee. The Accountant maintains the amounts. The Admissions Manager sets the year's **Academic-year start**. Seats are not part of the schedule: the school counts them in **Streams**, and day or boarding only sets the fee. A new year's fees are added as a new schedule; a lead always uses the schedule of its own enrollment year.

**Day or boarding**:
Whether the student will be a day scholar or a boarder. Every lead records it; the **Admission form** and staff registration both ask it, and staff may correct it.

**School-fee payment**:
Money the Accountant records against a student's **School fee**, with its amount, payment type, payment date, and the accountant who entered it. The payment types are **Full payment**, **Initial deposit**, **First instalment**, **Second instalment** and **Third instalment**, plus **Fee waived**, which carries no amount and may be recorded only while the lead has an approved 100% **School-fee discount**. Every other payment is above zero. School-fee payments may be recorded only for a lead whose current interview result is **Passed** or **Conditional**, or a reopened lead the Admissions Manager approved to enrol without a retaken interview.

**Initial deposit**:
An advance a parent or guardian pays, at least the schedule's minimum, to hold the child's place before paying the first instalment. It counts toward the **School fee**. Money given back is a **Refund**.

**Seat priority**:
A badge on a lead, derived from **Total paid** against its **School fee**: **Full** when the fee is fully paid or waived, **First instalment** when at least 40% is paid, and **Deposit** when at least the minimum **Initial deposit** is paid. A lead with less has no priority. It is never chosen by hand, and it follows the amounts, not the payment types: a deposit that reaches 40% of the fee counts as the first instalment. Every lead with a priority holds a seat in its class and year, whatever its day or boarding choice: it is **Placed** in a **Stream**, or, when none can take it, it is **Waiting for a stream**. A **Current student** holds a seat with no priority. Leads that wait are served current students first, then ranked **Full**, then **First instalment**, then **Deposit**, then by the date each reached its priority. The Admissions Manager sees them in that order and releases a seat by marking a lead **Declined** with **No seat available**; only staff who may set the seats (`academic_years.manage`) may use that reason. A payment takes a seat in five steps: an empty seat; from the day after the first instalment's due date, an orange seat (a **Current student** with no priority) whose parent gave no date when called or missed the date they gave, the one that could go earliest first; a place over the seats of the stream with the fewest children, up to 50; when every stream that takes the child has 50, only a payment that makes the child **Full**, which takes the seat of the child who paid the smallest share of their **School fee**, and when equal the one who paid last; otherwise the payment is refused and the Manager must open a new stream. A **Full** seat has a padlock and never goes; nor does, from the **Academic-year start**, an **Enrolled** child's seat. A child who loses a seat goes on **Lost seats**. A payment that gives no priority never takes an orange seat or goes over the seats. Approving a **Reopening request** goes ahead when no stream has room: the lead gets its priority back and waits.

**Academic-year start**:
The date the school year of an **Enrollment year** begins, in January, set by the Admissions Manager.

**Enrolled** is derived from **Seat priority**; staff cannot select it. A lead becomes **Enrolled** as soon as its priority is **Full**. From the **Academic-year start**, a lead whose priority is **First instalment** also becomes **Enrolled**, automatically on that date for leads already there. A **Deposit** lead is not enrolled until it reaches **First instalment**, and a family that does not get there may be **Declined** with **Fee payment not completed**. A lead with no payment is never **Enrolled**. The system records what triggered **Enrolled**: the payment that brought the lead to the required priority, or the academic-year start.

**Enrolled** is recomputed whenever **Total paid** or the **School fee** changes. A correction that drops a lead below the required priority returns it to the status it held before **Enrolled**; a discount that lowers the fee may enrol it. The lead history records the cause.

**Enrollments**:
The staff page listing one **Enrollment year**'s students who are **Enrolled**, and those not Enrolled yet who hold a **First instalment** or **Deposit** **Seat priority**. **Declined** students are left out, and so is a **Current student** no payment holds a seat for. A student marked **Inactive** or **Archived** stays on it. The newest is first. On a computer, staff with `leads.edit` change a student's name, class, day or boarding and gender in the table; everything else on it is read only. A class or a day or boarding change that would end the enrolment of a student who is **Enrolled** is refused there, for staff without `payments.view` too, and is made on the student's record instead. They can also **Import** an Excel or CSV file: it finds each student by **Admission Number**, changes only those three and adds no student, and its changes wait in the table to be checked and saved like any other. Everyone with `leads.view` opens it, exports it and prints it, for the students of the schools they may see. With `payments.view` it also shows each student's Seat priority, what enrolled them (a payment, the **Academic-year start**, **Fee waived** or the import), the **School fee**, its discount, **Total paid**, the balance, and the next instalment with its due date. Without it, a student is only **Enrolled** or **Holding a seat**, dated from the day the seat was first held, and none of those values is sent to them. Its files and printed pages follow the same rule. **Full table** adds the **Custodian**'s name for everyone, and their phone number only with `leads.export`. An instalment is overdue from the day after its due date, in Tanzania.

**School-fee discount**:
A reduction of the annual **School fee**: **Sibling** 10%, **Staff child** 25%, or **Qualified orphan** 100%. A lead has at most one; when more than one applies, the largest is used. **Sibling** comes from the child's **Sibling group** (see **Sibling fee rule**); staff may also tick **Has a sibling already at Al-Rahmah** with the sibling's name and class, for a sibling from before the system, which gives that child the 10% and makes no group member. **Staff child** and **Qualified orphan** are requested by admissions staff with a note and granted only by the Admissions Manager; supporting documents are checked outside the system. No discount applies to the **Pre-Form One programme** fee, and the **Discount code** never affects school fees.

**Sibling fee rule**:
How the **Sibling** 10% is decided inside a **Sibling group**. A member counts when its **Father's full name** is the same as a sibling's, desk staff confirmed a typing mistake, the Admissions Manager granted a **Sibling request**, or it is a **Legacy member**; and it is not **Declined** and has no **Inactive** or **Archived** mark. A group with fewer than two counting members gives no 10%.

- **A sibling is already Enrolled.** When a counting member is **Enrolled** without the Sibling 10% (it pays full or holds a larger discount), every counting member not yet Enrolled gets 10%, whatever its fee. A child Enrolled in January and a sibling brought in April is this case: the April child gets the 10%, even with the higher fee and even if the January child still owes instalments. A member Enrolled with the 10% does not give it to others.
- **Siblings registered together.** Otherwise the group has one **Full payer**, chosen when the group first has two counting members: the counting member not yet Enrolled with the highest School fee before discount, the oldest lead on a tie. Students saved on the same form are ranked together. Members holding a larger discount or a **Manual Sibling fee edit**, and members whose result was fixed at an earlier enrolment, are skipped. Every other counting member not yet Enrolled gets 10% at once. The recorded fees follow the family's invoices, not the order of payment: if the family pays for the cheaper child first, the dearer child still pays full.
- **A sibling who registers later** gets the 10% and does not take the Full payer's place, even with a higher fee, because the family already holds the invoices. A new Full payer is chosen only when the current one stops counting or gets a Manual Sibling fee edit to 10%. A Full payer set to **Full fee** by hand keeps the place, so no second sibling is charged full.

The 10% enters the fee at once, counts toward the child's own **Seat priority**, and can make the child **Enrolled**. A child's Sibling result (full fee, 10%, or replaced by a larger discount) is fixed when the child becomes **Enrolled** and stays through payment corrections, including one that takes the child out of Enrolled. While such a child is out of Enrolled, it keeps its fixed result, is not ranked when the Full payer is chosen, and gives no sibling the 10%. The system never changes an Enrolled student's Sibling result by itself; only a **Manual Sibling fee edit** does. Members that have never been Enrolled are worked out again whenever the group changes, so a sibling holding the 10% can move to full when the only sibling paying full is **Declined**.

When the cheaper child enrols at 10% and the dearer child never enrols, the cheaper child keeps the 10% until someone with `payments.record` resets it by hand. It does not give the 10% to a sibling who registers later.

**Sibling group**:
Children the school treats as siblings for the **Sibling** discount: children of the same father. Staff join a child to a group by choosing **Sibling of** another student on the form or a child on file for the matched **Custodian**; the default is **Not a sibling**, and staff must answer "Sibling of [student]?" when two children on the form, or a child on the form and one on file, have the same father's name. Choosing Sibling of runs the **Father's name check**. Apart from the **Has a sibling already at Al-Rahmah** tick, only a Sibling group gives the **Sibling** discount; a **Family** gives none.

**Father's name check**:
The three-level comparison of two children's **Father's full name**, run when staff choose **Sibling of** and whenever a grouped child's father's name is corrected. Names are compared ignoring case, spacing and punctuation.

1. **Same**: the children are siblings, with no one's approval.
2. **Close**: desk staff get one alert, "Is it one name with a typing mistake, or two different names?" For a typing mistake, staff pick the right spelling. It is saved on every group member holding the replaced spelling, in one audited step, and the children are siblings. For two different names, a **Sibling request** goes to the Admissions Manager.
3. **Different**: a **Sibling request** to the Admissions Manager.

Two names are close when they have the same number of words and differ by at most two single-letter changes in all (adding, removing or replacing a letter; swapping two neighbouring letters counts as one), with at most one change in any word of four letters or fewer. They are also close when one is the other plus one extra final word and they share at least two words, for a Surname given for one child and not the other. Mohamed and Mohammed are close, and so are Abdallah and Abdalla. Ali and Abu are not, nor are Mohamed and Muhammad. The check only asks a person; it never makes children siblings by itself.

A correction is checked against the name before the edit: a correction that turns a different name into the same one becomes a Sibling request, and a correction of a close name raises the alert. A child whose Sibling request was refused stays refused until a new request is granted.

**Sibling request**:
A request to the Admissions Manager to accept two children as siblings when their fathers' names differ. Admissions staff (`leads.edit`) raise it with the fixed reason **Father's names don't match** and a note on the proof the family will bring, with a hint to ask for birth certificates when the children share only the mother. Only the Admissions Manager (`discounts.approve`) grants or refuses it, after seeing the documents outside the system. Granting makes the child count in its **Sibling group**; the Manager does not pick an amount, because the **Sibling fee rule** decides it. Refusing means the child does not count. Correcting a father's name so the names become the same does not close a pending request: the Admissions Manager still decides, as for any correction from a different name (see **Father's name check**). While a request waits, the child's fee is recorded at full; the payment screen says so and does not block a payment.

A request for an **Enrolled** student is allowed. Granting it makes the student count, so siblings not yet Enrolled can get the 10% from it, but it does not change the student's own fee. The student shows **Granted: fee edit needed** until someone with `payments.record` applies the 10% with a **Manual Sibling fee edit** or dismisses it with a reason.

**Manual Sibling fee edit**:
A change of one student's Sibling result by someone with `payments.record`, at any time, Enrolled or not: to **Full fee**, **10%** or **Back to automatic**. It needs a reason from a fixed list, **Full-fee sibling did not enrol**, **Sibling proof after enrolment** or **Data-entry correction**, and allows a note. Before saving, it shows the siblings whose fee changes because of it. The audit history and the lead's history record who made it, when, the old and new value, and the reason. The system never overwrites a manual value, but the largest discount still wins: a manual 10% does not replace **Staff child** 25%. **Back to automatic** on an Enrolled student restores the result fixed when it enrolled, not a fresh calculation. **Seat priority** and **Enrolled** are recomputed after the edit, as after a **Payment adjustment**. It is the only way an Enrolled student's Sibling result changes. A manual value stays manual when the student becomes Enrolled; the result fixed at enrolment is kept underneath, for **Back to automatic**. The switch that pauses new Sibling 10% grants never changes a manual value, and a manual 10% can still be saved while it is on; **Back to automatic** while it is on gives no new automatic 10%.

**Legacy member**:
A child who was in a confirmed **Family** of two or more children when sibling groups began. While not yet **Enrolled**, it keeps the earlier rule exactly: it gets the Sibling 10% when, and only when, another counting member is Enrolled. It gives its siblings the 10% only once it is Enrolled itself. It stops being a Legacy member when staff confirm its **Father's full name**, at check-in or when a new child is joined to it as **Sibling of**; from then on the **Sibling fee rule** applies. Leaving never raises a fee by itself: a child that would lose a 10% it holds keeps it, and is listed for the Accountant.

**Pre-Form One programme**:
A preparatory programme offered to students admitted to **FORM 1**, before Form 1 begins. It is not a class: staff tick it on a **FORM 1** lead when the family takes it up. It has its own fee in the **Fee schedule** for day and boarding, recorded as a separate **Pre-Form One fee** payment that counts toward neither the **School fee**, **Seat priority** nor **Enrolled**.

A school-fee payment cannot be deleted on its own; it goes only when its whole student is deleted with **Delete records**. A correction creates a separate adjustment record while preserving the original payment entry and its audit history.

Any accountant may create a payment adjustment; the adjustment is not restricted to the accountant who entered the original payment.

Original payment entries are locked after recording. Corrections must be made through adjustment records rather than direct edits.

**Payment adjustment**:
A correction to one school-fee payment, stating what that payment should have said: its corrected amount, payment type and payment date, or that it is void when the reason is **Duplicate entry**. It carries a reason from the fixed list and an optional note. A payment's effective values are those of its latest adjustment; the original entry and every adjustment remain visible. A wrong adjustment is corrected by another adjustment to the same payment, never by adjusting the adjustment or reversing it, and a voided payment is restored the same way with **Data-entry correction**.

An adjustment changes **Total paid**, so **Seat priority** and **Enrolled** are recomputed after it, and the lead history records that the adjustment caused any change.

**Total paid**:
The sum of a lead's effective school-fee payments, the **Pre-Form One programme** fee left out, less its **Refunds**. A **Seat priority** line is reached on the day the running total last reached it and stayed there, so a refund that takes the total below a line takes that priority away. The lead shows its **School fee** (naming any discount), **Total paid**, the balance, and the three instalments with their amounts and due dates. The instalments are for reference: the system sends no fee reminders.

**Refund**:
School-fee money the school gives back to the family of a child who lost a seat and is waiting on **Lost seats**. Staff who record payments (`payments.record`) record it: the amount, up to **Total paid** (the school may keep part), the day the family got the money (today or earlier) and an optional note, reviewed before it is confirmed. It lowers **Total paid**, so **Seat priority** and **Enrolled** are recomputed, and it closes the application at once: **Declined**, with **No seat available**. A refund is never changed or removed, and no **Payment adjustment** may take the payments below the refunds.
_Avoid_: negative payment, reversal

## Roles

**Staff member**:
A person with an account on the staff side of the system. Every staff member holds exactly one **Role**. A staff member joins by **Invite**: the Super Admin, or someone whose role manages that role, enters their name and email into it, and they are **Invited** until they open the email and set a password. An invite can be resent while they are Invited. It can't go to an email any staff member or **Marketing Agent** already uses, and the inviter learns who holds that email only when they manage that person; otherwise they are told only that it is already in use at Al-Rahmah. A staff member who has forgotten their password asks for a reset link at `/auth/forgot-password`, the Super Admin included; one still Invited gets a fresh invite there instead, and a Deactivated one gets nothing, with the same reply in every case. Once they have joined, whoever manages them can also **Send reset link** from Staff and roles; every such send is recorded in the audit history. A staff member who leaves is **Deactivated**, never deleted: they lose access, their name stays on everything they recorded, and they may be reactivated later.

**Role**:
A named set of **Permissions** held by staff members, with a **Managed set**. Roles are data the **Super Admin** makes and changes. Nobody else creates a role, renames one, changes its managed set, or retires or reactivates it. Someone whose role manages a role may change that role's permissions, but only with permissions their own role holds (**Managed set**). Apart from the Super Admin's own role, no role exists until the Super Admin makes it. The quick way is a **Role template**. Nobody may change their own role or deactivate their own account. Whoever moves or deactivates someone who manages staff confirms it first, and the affected person is told at their next sign-in. A role still held by an active staff member cannot be retired; deactivated staff members do not count as holding it. A retired role can be reactivated. A deactivated staff member whose role has been retired must be given a current role before they can be reactivated.

**Role template**:
A starting point the Super Admin creates a role from in one step: a name, a set of permissions and a managed set. The role it makes is ordinary role data, edited like any other. The templates are **Admissions Staff**; **Admissions Manager**, managing Admissions Staff; **Accountant**; **Head Accountant**, managing Accountants; and **Administrator**, managing Admissions Managers and Head Accountants. A new role from a template manages the current roles its template names, and joins the managed set of every current role whose template manages it, so the order the roles are made in does not matter. Matching goes by role name, so a renamed role is not matched.

**Managed set**:
The roles whose staff a role's holders manage: they may invite people into those roles, resend an invite, send a reset link to anyone who has joined, deactivate, reactivate and correct the name of anyone holding one, and move people between roles in the set. Anything outside the set is refused. They may also change the permissions of a role in the set, but only with permissions their own role holds: every permission a save adds or takes away, counting those a box selects or clears with it, must be one their role holds. They see only those boxes; the role's other permissions stay as they are, out of their sight. They answer the **Access requests** of the set's staff. A role with an empty managed set manages nobody and does not see **Staff and roles**. A role with one sees only the roles in its set there, with the people in them. An "administrator" is just a role whose managed set holds managerial roles; it gives those roles only what it can do itself. A role with a managed set also opens the **Audit** page (**Audit history**). The managed set limits what its holders may change, not what they may learn exists: they may be told an email is already in use, but the name, role and kind of whoever holds it stay hidden unless they can already see that person.

**Access request**:
A staff member's ask for access their role lacks, sent from a page that shows them No access. Each person has at most one waiting request; asking again adds to it. It goes to the people in the role whose **Managed set** holds the asker's role, when that role can give at least one of the permissions asked for and someone who has joined holds it, and otherwise to the **Super Admin**. If nobody in that role can answer it any more, it waits for the Super Admin. They answer it on Staff and roles, where it waits at the top of the asker's role and in their bell. A save that gives the role one of the permissions asked for marks it added; Decline records who declined and when, which the asker sees. A request whose asker has since left the role waits for nobody.

**Super Admin**:
The one role that exists only through a reviewed change to the system, never as data a person edits. It holds every permission, including any added later, alone creates, renames, retires and reactivates every other role and sets every managed set, changes any role's permissions, manages every staff member, and alone reads the whole audit history. It never appears on Staff and roles, in any role list or count, or among the people listed there; its holder's name shows only where they acted. It has one holder, created with it: the school's own account, which starts the system after the hosted reset and invites everyone else. Nobody can rename, retire or change the role, put it in a managed set, move anyone into or out of it, or deactivate its holder.

**Permission**:
A single capability in the system, such as recording a school-fee payment or approving a Marketing Agent. Permissions are fixed by the system; roles only choose among them.

The permissions are:

| Permission | Allows |
|---|---|
| `leads.view` | Finding and reading leads, the date each lead's status last changed, the dashboard, and the follow-up queue. |
| `leads.create` | Entering a new lead. A lead matching an existing record becomes a reopening request instead. |
| `leads.edit` | Correcting a lead's details, **Custodian**, **Brought by**, **Father's full name**, **Previous school**, class, enrollment year, day or boarding, **Pre-Form One programme** and referral code, requesting a **Staff child** or **Qualified orphan** discount or raising a **Sibling request**, reviewing re-applications, and sending the admissions WhatsApp group invitation. |
| `visits.record` | Recording a campus visit. Needs `payments.view`: whoever checks in or registers a student also sees school-fee payments. |
| `interviews.record` | Registering a lead for interview and recording its result and score, including editing or resetting a recorded result or score. |
| `interview_payments.record` | Marking the interview fee **Paid** or **Not Paid**. |
| `results.send` | Releasing an interview result through **Send result by SMS**, **Send through WhatsApp** or the copied **Send SMS** text. |
| `follow_ups.record` | Adding follow-ups and completing them. |
| `leads.decline` | Marking a lead **Declined** with a **Declined reason**. The reason **No seat available** also needs `academic_years.manage`. |
| `leads.close` | Marking a record **Inactive** or **Archived**. |
| `reopenings.approve` | Approving or rejecting a reopening request. |
| `lifecycle.intervene` | Correcting or advancing a lead outside the normal lifecycle sequence. |
| `agents.approve` | Approving a Marketing Agent's **Pending** **Referral code**. |
| `payments.view` | Seeing school-fee payments and payment adjustments, and the money on **Enrollments**. |
| `payments.record` | Recording school-fee payments and payment adjustments, maintaining the fee amounts in the **Fee schedule**, and changing a student's Sibling discount with a **Manual Sibling fee edit**. |
| `discounts.approve` | Granting or refusing a **Staff child** or **Qualified orphan** discount or a **Sibling request**. |
| `academic_years.manage` | Setting the **Academic-year start**, opening **Streams**, correcting their names and seats and **Bringing up streams**, and releasing a seat with **No seat available**. |
| `group_links.manage` | Saving or replacing the admissions WhatsApp group link for an Enrollment year. |
| `reports.view` | Opening **Reports**, the lead and seat statistics. Every count is answered under `leads.view`, so `reports.view` implies it: a role given `reports.view` gets `leads.view` with it, and a role that loses `leads.view` loses `reports.view` too. Seats by class still needs `payments.view`. |
| `discount_codes.manage` | Setting the **Standard discount** and each Marketing Agent's own interview discount, and creating, editing, pausing, resuming and ending **Promo codes**. Needs `leads.view`. |
| `leads.import` | Importing applicants from a CSV. Needs `leads.create`. |
| `leads.export` | Seeing the parents' names, mobiles and WhatsApp numbers as columns of the **Applicants** table, and exporting or printing them there, and the Custodian's phone number in a Full table export or print of **Enrollments**. Without it, both tables still export and print, with no parent's details from Applicants, and the Custodian's name but no phone number from Enrollments. Needs `leads.view`. |
| `agreements.mark` | Marking a **Conditional agreement** signed. Meant for the heads of school, who hold the agreements; they need `leads.view` too to open the record. |
| `current_students.manage` | Importing the school's **Current students**, removing one who leaves and moving one to another class. Meant for the heads of school. Needs `leads.view`. |
| `audit.view` | Reading the whole audit history: every lead's History page, the Staff and roles history and every entry on the **Audit** page. Held only by the **Super Admin**; no role may be given it. Someone whose role manages another role opens the Audit page without it, and reads less (**Audit history**). |
| `records.delete` | **Delete records**: deleting a student, a Marketing Agent, a Promo code, a Fee schedule or a WhatsApp group link the holder can reach. Only the **Super Admin** gives it to a role or takes it away, even from a role whose manager holds it, and nobody asks for it through an **Access request**. |

No role holds `reports.view`, `discount_codes.manage` or `leads.export` without `leads.view`, `leads.import` without `leads.create`, or `visits.record` without `payments.view`. The database keeps each pair together on every write and records the implied change in the same audit entry as the role change.

Recording and editing an interview are one permission: the same people do both, and the audit history keeps every earlier value. Approving an agent and approving a reopening are separate, so a role can approve agents without any power over leads.

The templates hold these permissions. Head Accountant has the Accountant's; Administrator has `leads.view`, `payments.view` and `reports.view` only.

| Permission | Admissions Staff | Admissions Manager | Accountant |
|---|:-:|:-:|:-:|
| `leads.view` | ✓ | ✓ | ✓ |
| `leads.create` | ✓ | ✓ | |
| `leads.edit` | ✓ | ✓ | |
| `visits.record` | ✓ | ✓ | |
| `interviews.record` | ✓ | ✓ | |
| `interview_payments.record` | | | ✓ |
| `results.send` | ✓ | ✓ | |
| `follow_ups.record` | ✓ | ✓ | |
| `leads.decline` | ✓ | ✓ | |
| `leads.close` | ✓ | ✓ | |
| `reopenings.approve` | | ✓ | |
| `lifecycle.intervene` | | ✓ | |
| `agents.approve` | | ✓ | |
| `payments.view` | ✓ | ✓ | ✓ |
| `payments.record` | | | ✓ |
| `discounts.approve` | | ✓ | |
| `academic_years.manage` | | ✓ | |
| `group_links.manage` | ✓ | ✓ | |
| `reports.view` | | ✓ | ✓ |

**Audit history**:
Every change and action the system records is visible, event by event, to the **Super Admin**. Someone whose role has a **Managed set** opens the **Audit** page too, with no permission to give. They read their own actions, and those of the staff in the roles their role manages or used to manage, for the time it managed them. Their role today decides: a new holder of a role reads what its staff did before them, and someone who leaves it reads none of that any more. Only the roles in the set itself count, not the roles those manage. Within that, they read what their role may see anyway: a student's entries need `leads.view` and the student's school, payments need `payments.view`, and an entry about a staff member or a role shows only when it is about them or someone they manage. What the system, the Admission form and an import did is the Super Admin's, and so are a lead's History page and the Staff and roles history. Everyone else keeps only the facts their screen needs: a lead's current status and the date it last changed, who declined a lead and why, who marked it Inactive or Archived and why, the newest result release, an agent's "Retired by [name] on [date]", and the notice of a change someone made to their own role or account.

**Admissions Staff** may create and update leads, record visits, record interviews, add follow-ups, mark leads **Declined**, and send interview results. They see school-fee payments but may not record them, mark the interview fee paid, reopen leads, or perform lifecycle interventions.

Admissions Staff may edit interview results and percentage scores directly. Every edit preserves the previous value, the new value, the staff member who made the edit, and the audit history.

**Admissions Manager** has the Admissions Staff capabilities and may approve lead reopening, approve Marketing Agents, and perform authorized lifecycle interventions. They grant **Staff child** and **Qualified orphan** discounts and **Sibling requests**, and set each year's **Academic-year start** and **Streams**. The Admissions Manager template also manages the Admissions Staff: inviting, deactivating and reactivating them, and giving their role what the Admissions Manager's own role can do. Everything else about roles is the Super Admin's.

**Accountant** records school-fee payments and payment adjustments, maintains the fee amounts, and marks the interview fee **Paid** or **Not Paid**. School-fee payment records are the source of the system-derived **Enrolled** status. The Accountant reads leads to find the student being paid for, and reads Reports, including the Sibling discount follow-up counts. The only lead detail they change is the Sibling discount: by a **Manual Sibling fee edit** with a reason, and by applying or dismissing **Granted: fee edit needed**. The system records fees for information and handles no money, so a recorded fee can be corrected by hand, with an audit entry.

**Admissions WhatsApp group links**:
Staff with `leads.view` read each Enrollment year's saved link, who set it and when, under WhatsApp groups. Staff with `group_links.manage` save or replace it. Only `https://chat.whatsapp.com/` invite links are accepted. A year need not have a Fee schedule. Replacing a link affects only new invitations; earlier families still hold the earlier link. A link is deleted only with **Delete records**, and every change is audited in the lead scope. The migration grants the permission to every non-retired role holding `leads.edit`; roles created later must be granted it explicitly.

**Admissions WhatsApp group invitation**:
From **Visited** onward, staff with `leads.edit` send the owner's fixed Swahili invitation for the lead's Enrollment year, carrying that year's group link, from the lead's screen. It goes by WhatsApp to the parent's WhatsApp number, else their direct phone (Tanzanian mobiles only); with neither, staff copy it and send it themselves. Declined, Inactive and Archived leads offer no invitation, and a reopened lead offers it again. Each send is a permanent record holding the year, the exact link, the message version, the channel, the other children of the confirmed **Family** in the same Enrollment year at that moment, and who sent it and when. A send says the message left the school, never that the family received it or joined. Every child the invitation covered shows it, and shows "sent with an earlier link" once the year's link has been replaced, until it is sent again with the current one. The count of families invited counts parent or guardian contacts, not group members.

**Audit history**:
The preserved record of changes to admissions data. Every edit records the previous value, the new value, the user who made the change, and the change history. This applies across student details, custodians and their relationship to each child, who brought a child, the father's full name, sibling choices and **Sibling group** membership, the previous school, class, enrollment year, referral code, interviews, follow-ups, lifecycle status, and payments.

The history also records **Action events**: things staff do that change no record, such as sending a staff invite or releasing an interview result. A change is made by a staff member, by the **Admission form**, or by the workbook import, and the history says which. An attempt the system refused is not part of the history, because it changed nothing. How this is stored is in `docs/adr/0004-audit-history-is-one-trigger-fed-log.md`.

**Sign-in notice**:
A message on the staff home telling a staff member that someone else changed their role, deactivated them or reactivated them, with who did it and on which date. It stays until they dismiss it. Changes they made themselves and corrections to their name produce none.

Admissions records are not deleted in normal work. A record may be marked **Inactive** or **Archived** when it is no longer operationally active, while remaining permanently available with its complete audit history. A record entered by mistake can be removed only with **Delete records**.

**Delete records**:
Removing a whole student, Marketing Agent, Promo code, Fee schedule or WhatsApp group link, money included, never part of one. It needs `records.delete` and a reason, and the person types the record's name to confirm. The record and its own history go; the **Audit history** keeps one line with its name, the reason, who deleted it and when. A deleted student's Admission Number and a deleted agent's or Promo code's code are never given out again. A student who had a discount from a deleted code keeps it. Deleting a student deletes their parent's contact too when no other child is on it; their brothers' and sisters' School fees are worked out again, and a seat they held goes to the next child waiting. How it works is in `docs/adr/0012-records-are-deleted-only-through-the-delete-functions.md`.

**Inactive** means temporarily not active and potentially eligible to return to active work. **Archived** means permanently closed for normal operations while remaining available for historical reference. **Inactive** and **Archived** are closure marks, not lifecycle statuses: a lead keeps its status while it carries one.

A **Declined**, **Inactive** or **Archived** lead is read-only. Staff can find and read it, and the only action it offers is a **Reopening request**; follow-ups and school-fee payments wait until a reopening is approved. The one exception is a **Payment adjustment**, which corrects history rather than continuing work; a closed lead keeps its closure mark even if an adjustment changes its status.

When any staff member enters a new lead, the system checks for an existing **Inactive** or **Archived** record with matching student name and parent/guardian details. It prevents a duplicate record and prompts staff to reopen the existing lead instead.

The reopening prompt submits an approval request to the Admissions Manager. The matched record is not reactivated until the Admissions Manager approves the request.

If the Admissions Manager rejects the reopening request, the system continues to block creation of a duplicate lead. The existing record remains the sole record for that matching student and parent/guardian combination.

**Reopening request**:
A staff member's request to bring a **Declined**, **Inactive** or **Archived** lead back into active work. It is raised from a duplicate match, from the **Reopen** route on the lead, or from reviewing a **Re-application**; the **Admission form** never raises one by itself. The requester must write why the family is back.

A request is **Pending** until it becomes **Approved**, **Rejected** or **Withdrawn**. Only the staff member who raised it may withdraw it, and only while it is **Pending**. A lead has at most one **Pending** request; anyone else who reaches the same lead sees who raised it and when. A rejection needs a written reason, which the requester sees on the lead. After a rejection or withdrawal a new request may be raised; every earlier request stays in the lead's history. An Admissions Manager may approve a request they raised themselves.

Pending requests wait in a **Reopening requests** queue, oldest first, visible with a count to staff who may approve them. Nobody is notified outside the system; the requester sees the outcome on the lead.

Approval reopens the lead fully: a **Declined** lead returns to the status it held before it was declined, except that **Enrolled** is never restored directly but recomputed from the lead's payments at that moment, and an **Inactive** or **Archived** mark is cleared without changing the status.

When an **Admission form** names a child who matches an existing lead, the form accepts it blindly: the parent or guardian sees exactly the same confirmation as for any other child, including the lead's **Admission Number**, and nothing shows that a match happened. No second lead is ever created for the same child. The submission is recorded on the existing lead as a **Re-application**, and the lead is flagged **Returning family**. A re-application never changes the lead's current details or status: the submitted details, any that differ from the stored ones, and any discount code are kept on the re-application for staff to review, and a **Declined**, **Inactive** or **Archived** lead still needs Admissions Manager approval to reopen. Staff may apply the **Father's full name** the form sent like a correction on the lead, with the **Father's name check**. If the name would take the child out of a **Sibling group**, staff are warned first and nothing is saved until they confirm, because changing it back needs a **Sibling request**. Beside what the form sent, staff see when the lead's compared details last changed and when the form arrived, and the older of the two is marked. Other, unmatched children on the same form become new **Applied** leads as usual.

Duplicate matching uses the student name and the **Custodian**'s phone number as the primary identity signals. Matching normalizes capitalization and phone-number formatting before comparing records. This check runs whenever a lead is created, even after a **Family** match at the front desk, and blocks the duplicate.

A current student with no **Custodian** on file has no phone to match, so the **Admission form** matches one by the student's full name, class and enrollment year, normalized the same way, and only when exactly one current student fits. Such a re-application shows **Matched by name** and writes nothing onto the student's record until staff apply what they choose: applying the parent's details gives the student that parent, and a number a **Family** already holds waits for staff to confirm, as for any new parent. Staff with `leads.edit` may answer **Not this child** once, while the student still has no parent on file: it makes the **Applied** lead the form would have made, and the re-application keeps a link to it. Staff registration does not match by name.

**Family**:
The leads that share a **Custodian**. A custodian is matched to an existing Family by phone number alone, normalized and compared against both direct and WhatsApp numbers; names are not compared. At the front desk, staff confirm the person is the same before the child joins the Family. A child submitted through the **Admission form** whose parent matches joins the Family unconfirmed, with nothing shown to the parent; staff confirm or reject the match when they review the lead. Staff may also separate a lead from a Family it was wrongly joined to, and the change is audited. A Family drives duplicate matching, **Returning family** and the WhatsApp group invitation. It grants no discount: children of one Family are not siblings unless they are in one **Sibling group**, and a cousin or a friend's child can share a custodian with siblings.

**Custodian**:
The adult responsible for a child's school obligations, including paying the school fees, with their phone and an optional separate WhatsApp number. Each lead has exactly one. The person is recorded once per phone number; their relationship (**Mother**, **Father**, **Guardian**, or **Other** with a short description) is recorded per child, so one person can be Mother to one child and Aunt to another. For each **Sibling group**, and each child not in one, staff first ask "Is the father, [father's full name], the main custodian, also for paying the school fees?" On yes, the custodian is the father by that name, relationship Father, and staff enter only the mobile number and, if different, the WhatsApp number. On no, staff enter the custodian's phone, name and relationship. Staff may reuse a person already entered on the form with a different relationship.
_Avoid_: Parent (when the person is not the parent)

**Brought by**:
Who brought a child to the visit or registration: a name, phone and relationship on the lead, the custodian unless staff change it. It is a record only and never required. It grants nothing, receives no messages and joins no **Family**.

**Father's full name**:
The names in a student's full name after the first. Staff enter a student's full name in four parts, starting with the student's own name: **First name**, **Father's name**, **Last name** and an optional **Surname**, since many birth certificates carry three names. The student's name is the four parts joined. The father's full name is the parts after the first, recorded with the lead, and staff may correct it later on the lead, with history; a correction runs the **Father's name check** again. A correction of the student's name updates the father's full name only while it is still the one taken from the name; a father's name staff corrected or chose as the right spelling stays. For a student who applied through the **Admission form**, which asks one full name, staff confirm or correct the four parts at check-in. For a lead from before the four parts, it is taken from the stored name when that has three or more words, but it is not treated as staff-confirmed; with fewer words it is empty and staff are asked for it at the next check-in or when a child is joined to that lead as **Sibling of**. It is the basis of the **Sibling group**.

**Last-name choice**:
Which of the father's names a student's full name ends with: his last name, or his middle name when the family uses that one. Staff and the **Admission form** pick it once the father's middle and last names are typed; his last name is picked to start with. It changes the student's name only, never the **Father's full name**, so it changes no **Sibling group**.

**Previous school**:
The school a student attended before: its name, whether it is **Private** or **Public**, and its region (a Tanzanian region or **Outside Tanzania**). A school **Outside Tanzania** also names its country, chosen from a list. Staff ask it from **STD 2** up, on the **New Student** form and at check-in, because from STD 2 a student has a Ministry of Education registration on PREMS. It is not asked for **DAY CARE**, **KG 1**, **KG 2** or **STD 1**. Staff may answer **Not known yet**, which never blocks a save, and add or correct the details later on the lead. A class change does not require it; a student from STD 2 up without an answer is listed for follow-up and asked at the next check-in. It decides no fee, discount or status.

**Returning family**:
The flag on a lead whose parent or guardian already had a lead on record when it was created or re-applied for. It covers both a sibling joining a known **Family** and a **Re-application** for the same child, and tells staff to expect a family the school already knows.

**Front-desk check-in**:
How admissions staff receive a family on campus. Staff first ask for an **Admission Number**. If the family has one, staff enter it and go straight to that lead; a number that matches nothing says so and offers to try again or start a **New Student**. If the family has none, staff start a **New Student**: one form for 1 to 8 students, students first, then each student's **Custodian**, then who brought them (**Brought by**). For each student after the first, staff choose **Sibling of** a student or **Not a sibling**. When a custodian's phone matches a **Family** and staff confirm it is the same person, the system shows that Family's children before anything is saved. A child already listed is not entered again: an active lead opens as it is, and a **Declined**, **Inactive** or **Archived** lead leads to a **Reopening request**. A child on file can be chosen as **Sibling of**. The form saves every student or none, and an error names its student. Staff never need to search before starting a registration.

For a family that applied through the **Admission form**, check-in asks only what the form did not ask or the family did not give, for the children of that submission, then records the visit. Answers the family already gave show as filled. The missing details can be the four name parts (prefilled from the form's full name), each child's custodian and relationship, the sibling choice, the **Previous school** from STD 2 up, and who brought them. A cousin or a friend's child on the same form gets its own custodian. Children from one Admission form are not siblings until staff complete this step.

**Lead search**:
Searching by exact **Admission Number** always finds the lead, whatever its status or closure mark. Searching by name also returns **Declined**, **Inactive** and **Archived** leads, marked as such and listed after active ones. The lead list without a search term shows active leads only, with a filter for **Inactive**, **Archived** or all leads.

## Reporting

The dashboard reports **Visited leads** and **Interviewed leads**, each filterable by date, week, month, and year. It also reports **Passed interviews**, **Conditional interviews**, **Failed interviews**, **Enrolled students**, and **Leads by enrollment class**.

Each dashboard metric opens on **All time** for the **Current admission year** by default, with a filter icon and dropdowns allowing the user to choose a date, week, month, or year reporting period and any **Enrollment year** (or **All years**).

**Leads by enrollment class** shows the number of leads in each fixed class for the selected reporting period.

The reporting period says when something happened, in calendar terms and Tanzania time; a week starts on Monday. Each metric counts by its own date: **Visited leads** by **Visit date**, **Interviewed leads**, **Passed interviews**, **Conditional interviews** and **Failed interviews** by interview date, **Enrolled students** by the date **Enrolled** was triggered, and **Leads by enrollment class** by the date the lead was created. A separate **Enrollment year** filter on every metric says which intake is counted, because one intake's visits run into the next's.

**Interviewed leads** counts children: a child who sat a retaken interview in the same period counts once. **Passed interviews**, **Conditional interviews** and **Failed interviews** count sittings, so a retake counts as an interview of its own. An interview counts only once its result is recorded, and whether its fee is paid makes no difference.

**Enrolled students** counts the leads that are **Enrolled** now, by the date **Enrolled** was triggered as the lead's School fee records it. A lead that went back below the line through a payment adjustment or a fee change, or was **Declined** after it was Enrolled, is left out. An Enrolled lead marked **Inactive** or **Archived** still counts, since a closure mark isn't a status. A lead enrolled on the **Academic-year start** counts on the start date, and an adjustment that moves the trigger date moves the lead to that date's period.

Every panel opens on **All time** and the **Current admission year** (with **All years** still selectable), and each panel keeps its own filters, so two panels can show different periods or intakes side by side. The **Enrollment year** filter always uses the lead's current enrollment year, so one child counts in one intake on every panel.

Only **Enrolled students** depends on a lead's current status. The other metrics count what happened, whatever the lead's status or closure mark is now: a lead that visited and was later **Declined** or marked **Archived** still counts in **Visited leads**.

Counts follow corrected values. A corrected **Visit date**, interview date, result, class or enrollment year moves the lead to the corrected count or period; the lead's history keeps the old value, and the dashboard does not rebuild past counts from it.

**Seats by class** shows, for each class and **Enrollment year**, each **Stream**'s seats, the leads placed in it by **Seat priority**, the **Current students** placed in it who have not paid (their seats **Occupied**) and its empty seats, then the class total with how many are **Waiting for a stream**. A stream may hold children over its seats, up to 50, so each stream and each class also counts the children over the seats. A stream's counts add up to its seats plus those over them, and a stream with children over its seats has no empty seat. A class with no streams has no seat limit, so it shows only its seat holders by **Seat priority** and its current students who have not paid.

**Seats by class** is a snapshot of the seats as they stand now, so it has only an **Enrollment year** filter and no period. It opens on the latest year with a Fee schedule up to the **Current admission year** (or the earliest schedule when every schedule is later), matching the Seats screen and Home, and offers the other years that have one. It shows counts, never the leads holding the seats, and only to staff who may view payments.

Home's **Seats** chart draws each class that has streams as one capsule, for the same year as the Seats screen: its seats filled, stacked as paid in full, partial payment and **Current students** who have not paid, and how many are empty, or **Full**. It reads the same counts as **Seats by class**.

**Sibling counts** list the cases that need a person: **Sibling requests** by age, **Granted: fee edit needed**, typing mistakes confirmed by each staff member, **Manual Sibling fee edits** by reason and by accountant, **Legacy members** that kept a 10% on leaving, students **Enrolled** with the Sibling 10% whose group has nobody Enrolled at full, and students from STD 2 up whose **Previous school** is **Not known yet** or not answered.

The system provides a dedicated follow-up queue containing leads with upcoming or overdue follow-ups.

The queue is divided into **Overdue** and **Upcoming** sections. Overdue follow-ups are ordered oldest first; upcoming follow-ups are ordered by the nearest scheduled date.

Completing a follow-up normally requires scheduling the next follow-up date. Every **Declined** lead is a final closed state, so staff may close its final follow-up without scheduling another date. The final status and reason remain part of the lead history.

After an approved reopening, a new follow-up date is required unless the lead proceeds directly to **Enrolled** through a qualifying accountant-recorded school-fee payment.

Every lead that was previously **Declined** retains the automatic **Initially declined** tag after reopening, including when it retakes the interview before enrolling.

Admissions Staff and the Admissions Manager may mark admissions records **Inactive** or **Archived**.

Marking a record **Inactive** or **Archived** requires a reason selected from a fixed list and records the staff member and date of the action.

The initial reasons are **Duplicate record**, **Family requested closure**, **Enrolled elsewhere**, **No longer pursuing admission**, **Record created in error**, and **Admission cycle ended**.

Every payment adjustment requires a reason selected from a fixed list explaining the correction.

The fixed adjustment reasons are **Wrong amount**, **Wrong payment type**, **Wrong payment date**, **Duplicate entry**, and **Data-entry correction**. No general **Other** option is available.

**Interview result**:
The outcome of an admission interview: **Passed**, **Conditional** or **Failed**. **Conditional** means the student is below the pass mark but the school takes them on a **Conditional agreement** the family signs with the head of school before paying the School fee. A **Conditional** result may pay and enrol as **Passed** does.

**Interview score**:
The required score assigned to every lead with **Interviewed** status. It is recorded as a percentage alongside the interview result.

The score runs from 0 to 100 and allows one decimal place, such as 72.5. A finer score is refused rather than rounded, so a typing mistake is never saved as something else. The interview date, result and score are recorded together, never one without the others. They are also taken back together: staff who may record results can reset a saved result to **No result yet** in the Interviews table, after a question, since it may have been sent to the parent. A lead at **Interviewed** with no other result goes back to **Visited**; an **Enrolled** lead stays **Enrolled**. The audit history keeps the old values, and a result already sent then shows as not sent.

**Marketing Agent**:
A person who refers families to Al-Rahmah, most often one of the school's own teachers. Anyone may register as a Marketing Agent. The agent is recorded on a lead through its **Referral code** and is never an internal follow-up owner. An **Approved** agent who is switched on and has a confirmed email may have a login of their own, kept apart from staff logins: it reaches no staff screen, function or record, and agents change nothing in the system; they may change only their own sign-in email, in Supabase Auth (see **Agent invite**). They join through an **Agent invite** and sign in on the same sign-in page as staff, `/auth`, which sends them to their dashboard: the students who used their code, read-only, counted by step, and the ones who could use a reminder (14 days after applying with no visit, 14 days after a visit with no interview, 7 days after a Paid, Passed interview without enrolling; the owner set the days). The agent sends a reminder from their own WhatsApp; the app never shows them a family's contact and sends nothing itself. Commission and its settlement come later.
An agent registers with their full name, a phone number and, when it differs, a WhatsApp number. One phone number holds one agent: registering again with the same number gives back the same agent and code. The agent list is open to staff who may view leads (`leads.view`).
The Admissions Manager may also add an agent directly (`agents.approve`), with a full name, a required mobile, an optional WhatsApp number, an optional email and the agent's existing code if they already have one. The Manager checks the details as they will be saved first. A Manager-added agent starts **Approved**, and an email given there counts as confirmed by the Manager. A mobile a current agent already uses adds nothing and names that agent; so does a code a current agent holds. Registration, the Manager's add and **Recreate** all create agents the same way, and a new code never repeats one any record has held or one already on a lead. An email belongs to one login, staff or agent: adding an agent refuses an email a staff member or a current agent uses, and inviting staff refuses one a current agent uses. Either is refused an email another person's login already uses. A staff email is unique across every staff record; an agent email is unique among agent records that aren't retired.
The Manager can also import existing agents from a CSV (`agents.approve`), keeping their codes. A row needs only the agent's three names and an `ABC-123` code; mobile, WhatsApp and email are optional for the import alone (#463), so an imported agent may have no mobile, while every other way of making an agent still needs one. The import never changes a stored mobile. A check screen sorts every row before anything is saved: to create, already present (the code and name match, ignoring case and extra spaces), email to add, email or mobile differs (left unchanged), flagged as a number Excel changed, or refused with its reason. Confirming saves every row to create and every email to add, or nothing. Imported agents start **Approved**, an imported email counts as confirmed by the Manager, and the import sends no email. Each import is recorded as an **Import batch**: its kind, file name, who ran it, when and its counts. The Agents list can show the agents one batch created.
_Avoid_: External referral agent, referrer, staff owner, follow-up staff

**Agent approval**:
A newly registered Marketing Agent's **Referral code** is **Pending** until the Admissions Manager approves it, after which it is **Approved**. Only an **Approved** code grants the interview discount. Approving an agent with an email sends them an **Agent invite** to the email the Manager saw in the approval dialog; an agent with no email is told by staff themselves, outside the system.
Approval is one-way: nothing returns an **Approved** agent to **Pending**. Approving needs only `agents.approve`, with no lead permission.

**Agent invite**:
The email that lets an **Approved**, switched-on agent set a password, sent by the Admissions Manager (`agents.approve`) with **Send invite**, or **Resend** once an invite has gone to that email, and on approval. It goes only to the email shown on the Manager's screen, and only while **Agent access** is on. The link opens the set-password page under the Discount code path, works once and expires after 24 hours; after setting a password the agent lands on their students, and later signs in on `/auth`. An agent who has forgotten their password asks for a reset link at `/auth/forgot-password`. Every attempt is recorded with its result: sent, rate-limited, email service error, address refused, other error (with its code) or agent access off. "Sent" means the email service accepted it, never that it arrived. Approval stands whatever the email does: the Manager sees "Approved. Invite not sent: [reason]" and can resend. Before the agent joins, the Manager may add or correct the email, which stops any link sent to the old address; the next invite goes to the new one. Once the agent has joined, their email is their sign-in and lives in Supabase Auth only: the Manager can no longer edit it ("Only the agent can change this now"), and the Agents screen shows the address read from Auth. The agent may change it themselves through Auth's change-email flow, confirmed from both the old and the new inbox, so they keep access if they lose the old one. Their Discount code, name and the rest of their record never change this way. Each send records its result against the attempt that checked the agent before sending, to the address it went to, even if the agent is switched off or retired while it goes out.
A browser holds one account at a time. `/auth` sends a browser that is already signed in to its own side: staff to the staff side, an agent to their students. Every password reset link, staff's and agents', opens one reset page in the sign-in card, `/auth/reset-password`, which lands each person on their own side once the new password is saved; an older agent link to `/discount-code/reset-password` is sent there. While a browser is signed in to any account, that page asks to sign out first. While a browser is signed in as staff, the agent's set-password page refuses to use the link, with "Kivinjari hiki kimeingia kama mfanyakazi. Toka kwanza." ("This browser is signed in as staff. Sign out first.") and a sign-out button, and the staff invite page refuses the same way while an agent is signed in. The link stays unused until the right account uses it.

**Invite batch**:
From "Approved, no account yet" on the Agents screen, the Admissions Manager sends **Agent invites** in a batch with **Send invites**, to every agent the list shows or to one import's agents. A batch goes to agents in **Invite not sent** or **Invited, link expired**, oldest approval first, one at a time. It skips anyone invited in the last 24 hours and anyone with **No email**. It sends at most 30, below the hourly email limit, and stops early at the first of: the hourly email limit (the email service refusing with a rate limit), the time one batch may take, or the **daily budget**. The daily budget is the email service's daily cap less a reserve kept for staff invites, less the agent invite emails already sent that day; both numbers are configuration, not code, and the day is the email service's, starting at 03:00 East Africa Time. Each attempt is recorded as it finishes. The batch's report reads "sent X, waiting Y, no email Z, failed W", with its times in East Africa Time, and says why it stopped, keeping the hourly limit and the daily budget apart. Each count opens the agents behind it. **Waiting** is the agents on the batch's list who still need an invite, including those it didn't reach and those the rate limit stopped; **Failed** is those whose send the email service or Auth refused. The report is read from the records every time, so a batch cut off before it finished still adds up.

**Account state**:
Where an agent stands with their login, one per agent, shown as a badge on the Agents screen. The first that applies, in this order, except that an agent who has joined is **Joined** whatever their invites say:
1. **Retired**.
2. **Switched off**.
3. **Awaiting email confirmation**: the agent has no email and an **Email claim** waits for the Manager to confirm it. This one also applies to a Pending agent.
4. **No email**.
5. **Invite not sent**: no invite has gone to the current email.
6. **Invited, link expired**: the latest invite to the current email is more than 24 hours old.
7. **Invited**: shown as "Invite sent".
8. **Joined**: the agent has used their invite link and saved a password. An agent whose link was used but whose password wasn't saved is still **Invited** (or **Invited, link expired**), and a **Resend** replaces their unfinished login.

A **Pending** agent has no account state other than **Awaiting email confirmation**; approval comes first. The Agents screen filters and counts **Awaiting email confirmation** (shown as the claim queue), "Approved, no account yet" (every Approved agent not retired, switched off or **Joined**), **Invite not sent** and **Invited, link expired**, and shows "Needs attention" beside the Pending count: the sum of **Awaiting email confirmation**, **Invite not sent** and **Invited, link expired**, with the breakdown. Agents are never labelled "Inactive". A switched-off agent who signs in is told "Ofisi ya Masoko imesimamisha Code yako ya Punguzo kwa sasa." ("The Marketing Office has paused your Discount code for now."), and both add "Call the office". Retiring bans the login, renames its email and ends its sessions, so a retired agent's next sign-in reads as a wrong password; "Ofisi ya Masoko imefunga Code hii ya Punguzo." ("The Marketing Office has closed this Discount code.") is only the fallback for a session that still gets the `retired` state. One already signed in sees the same sentence on their students page, under its own title, with Sign out and the office's number. No page prints a reason code (`switched_off`, `retired` and the rest); the codes stay inside the app for logs and tests.

**Email claim**:
An email typed on the Discount code page by someone who ticked "Tayari una code?" ("Already have a Discount code?") and gave a code and mobile that both belong to one current agent with no email. For an agent imported with no mobile (#463), the code and the agent's three names identify them instead, the mobile typed must belong to no current agent, and the claim keeps the mobile and WhatsApp typed; confirming stores them on the record with the email. It never touches the agent's record until the Admissions Manager phones the agent and decides it in the **Awaiting email confirmation** queue: **Confirm** saves the claimed email and sends the invite, **Save and send invite** saves a corrected one and sends it, and **Reject** leaves the record without an email. Confirming one claim rejects the agent's other waiting claims. A second claim on the same agent with another email is a competing attempt, shown beside the first. Claims are kept for good, with who decided and when. A stored email is never replaced by a claim, and once the agent has joined only they change their email. The page answers every case with its own message, in this order: agent access off; with the box ticked, no current switched-on agent holds the code ("Hatukupata code hii. Ihakiki, au piga simu ofisini."), the code's agent has another mobile ("Hatukuweza kulinganisha code na namba hii. Zihakiki, au piga simu ofisini."), the agent has joined ("Tayari una akaunti. Ingia."), was sent an invite ("Tumekutumia barua pepe. Angalia spam, au tumia 'Tuma kiungo kipya'."), already has an email or a waiting claim ("Tumepokea ombi lako; Ofisi ya Masoko itathibitisha."), or the claim is recorded and the page shows the code; with the box unticked, a mobile that already has a code is told to tick the box, and otherwise a new Pending agent is created with the email. An email staff, another agent or another login uses gets "Barua pepe hii haiwezi kutumika. Tumia nyingine au piga simu ofisini." A code typed with the box unticked is used for the new agent only if no record ever held it and no student carries it; otherwise it is kept beside the record and flagged on the Agents screen.

**Self-confirm**:
How an agent already on record joins without waiting for the Admissions Manager (#503): on the Discount code page they tick "Tayari una code?", and their exact code and names identify an **Approved**, switched-on agent who hasn't joined. Each name on the record must match a typed name within a few typos, set by the name's length. A record with an initial or fewer than three names, or a **Pending** code, keeps the **Email claim** path. The agent then chooses how they will sign in. By mobile, a **Confirmation number** goes to the mobile on record (to the typed one only when none is on file), then they set a password and sign in with that mobile; a mobile that already signs in to another login is refused and offered email. By email, today's **Agent invite** goes to the stored email (or, with none, to the typed one if no one else uses it). Only what they chose is proven. It is switched on and off for the whole school, and only while **Agent access** is on. Limits: 3 set-ups per browser and 20 per IP a day, 5 numbers and links per code a day, a lock after 5 wrong name tries or 5 wrong numbers, and 10 wrong numbers per agent a day.

**Remove this sign-in**:
How the office puts out someone who joined on an agent's code (#503): staff who may approve agents remove a joined agent's sign-in from the Agents screen. The person is signed out everywhere, the login is deleted, and the code goes back to not joined; the code, names and students stay, and the Audit page keeps who removed which sign-in. A tick, on by default, closes email **Self-confirm** on the code until the real agent joins; mobile self-confirm to the number on record stays open, and the Manager's invite still works. The row then reads "Not joined · sign-in removed" with the date and who did it.

**Confirmation number** ("namba ya kuthibitisha"):
The 6-digit number texted for **Self-confirm** and for a password reset by SMS. It lasts 10 minutes, works once, and takes 5 tries. The page types it into six boxes that check it by themselves. The app keeps only a keyed digest of a self-confirm number; Supabase Auth makes and keeps a reset number.

**Switched off**:
A Marketing Agent the Admissions Manager has stopped for now, such as one who has left the school. A switched-off agent's code gives no discount on any interview fee not yet Paid, whatever their approval; fees already Paid keep the amount locked when they were marked. Switching the agent back on restores the discount on every fee still not Paid. The Admission form tells the family "Code hii haitoi punguzo kwa sasa. Unaweza kutuma fomu." ("This code gives no discount at the moment. You can still send the form."), and the form can still be sent with the code.

**Retired** (agent record):
A Marketing Agent record the Admissions Manager has closed for good, usually because it was created wrongly. It stays for history, gives no discount and never changes again. Its phone and email are freed so the agent can be created again correctly, any login is detached and closed for good, and its code comes back only through **Recreate**. Retired records are hidden from the Agents screen except under its Retired filter, and never count towards the Pending count.

**Agent access**:
One setting for the whole system that turns every agent path on or off at once: sign-up, claiming a code, sign-in, invites, password resets and the agent's own pages. It is off until go-live and is the instant rollback. It never changes a fee. The Agents screen shows whether it is on and who last changed it; while it is off, agents signing in or on their students page see "Tumesimamisha kurasa hizi kwa kila mtu kwa muda. Code yako haijaathirika." ("We've paused these pages for everyone for a while. Your code isn't affected."), worded so staff can tell it apart from a **Switched off** agent. The other agent pages keep "Huduma hii imesimamishwa kwa muda." ("This service is paused for now."). The one exception is `/auth/forgot-password`, which staff use too: there an agent's email gets the same reply as any other, and no email.

**Recreate**:
The Admissions Manager's correction of a wrong agent record: in one step, the record is retired (or, if it was already retired and no current agent holds its code, its recreation is recorded) and a corrected record is created holding the same code, **Approved** and switched on, so families never lose the discount. The Manager first sees how many students carry the code and confirms it is the same person. The students follow the code to the new record, any login moves with it, and the change records both records, the code, the student count and the leads. Adding an agent with a code only a retired record held offers Recreate: "This code belonged to retired record [name]. N students carry it."

Switching off, switching on, retiring and Recreate each need `agents.approve` and a reason. Before the Manager confirms, the Agents screen lists the families whose interview fee the change moves: leads carrying the code whose current interview fee is not yet Paid, closed leads included. It gives staff a Swahili line to read to each of them, and records the number with the change.

**Referral code**:
The code that identifies a Marketing Agent, issued when the agent registers. It is the only referral field on a lead: the agent's name is never entered separately and is resolved from the code. A lead gets its code from a **Referral link**, from the parent or guardian typing it into the **Admission form**, or from staff entering it for a walk-in family. However it arrives, an **Approved** code on the lead is what grants the interview discount. A code typed on the form that matches no Marketing Agent is kept on the lead as **Unrecognised** and grants no discount; staff may correct it to a real code, and the correction is audited.
A code is exactly three letters, a hyphen and three digits: `ABC-123` (#462). A new code is the initials of the first three words of the agent's name (filled from the name's next letters, then X, when there are fewer than three), a hyphen and the next number after the highest any agent code holds, imported, typed, generated or retired: `ABC-123`, then `XYZ-124` (#404, #521). Numbers run from 001 to 999. Once 999 is held a new code takes the lowest number no agent holds, retired agents included, so numbers repeat only once all 999 are held (#521); then a new code takes the lowest number whose code with its initials is free, so each set of initials has 999 codes, and when all are taken the agent can't be created. The database picks the numbers, so two agents created at the same moment never share one and neither waits for the other; a code a lead carries, or whose twin a Promo code holds (ABC123 for ABC-123), is passed over for the next number, and a number whose creation failed may be passed over too. A code staff type or an import brings must have the same shape, and moves the next number past its own (#521). Codes made before that rule keep their numbers, even two that share one; wherever one is typed the hyphen goes in by itself after the third letter. Codes are matched however they are typed: case and spaces never matter.
Staff can only enter a registered agent's code, **Pending** or **Approved**, or a **Promo code** in any state; a code that matches neither is refused. Only the **Admission form** can leave an **Unrecognised** code on a lead.
A code the form sends for a child already on file stays on the **Re-application** and never reaches the lead from the form, so nothing from the public overwrites a checked record. Staff reviewing the re-application see it beside the lead's code, flagged when the two differ, and may apply it to the lead under the same rule as entering a code: only a registered agent's code, and only on an open lead.
_Avoid_: External referral code, Marketing Agent code. Parents and agents see it as a **Discount code**.

**Standard discount**:
The amount an **Approved**, switched-on agent's code takes off the interview fee unless the agent has an own amount: whole shillings from 0 to 50,000, **TZS 10,000** when the system starts. A role with `discount_codes.manage` changes it on the Marketing Agents screen with a reason, after seeing the families whose unpaid fee it moves; the agent registration page quotes it. An agent's own amount is set the same way, and putting the agent back on the standard makes them follow it again.

**Promo code**:
A school code for a campaign or group, such as an Instagram ad or a parents' association, with a name staff see, the code parents type and a whole-shilling amount off the interview fee. It belongs to no Marketing Agent: a lead carrying it has no agent, earns no commission and never shows on an agent's students. The code is 1 to 15 letters, digits and symbols in any mix and shape (`SAVE10`, `AS-135`, `$AVE`, even `ABC-123`), unique across agent codes and Promo codes, and never changes once created. ABC123 and ABC-123 count as one code, because the Admission form's box adds that hyphen by itself (#462). A Promo code is **Active** (gives its amount), **Paused** (gives nothing until resumed), **Ended** (final: it stays in history and on its students, gives nothing and can never be reused), or **Expired** (Active past its optional last day). Creating, editing, pausing, resuming and ending need `discount_codes.manage`; a new amount or last day, and every state change, need a reason. Everyone with `leads.view` sees the list. Parents type it into the same **Discount code** field as an agent's code. It gives its discount only to an application sent after the code was created, from the **Admission form** or the Register students form; an application that carried the code earlier never gets it, now or later, even when staff add the code to it. An imported record takes it whenever it was imported, before the code was created or after, because the import brings in a family's record, not a new application. Creating a code therefore moves only the unpaid fees of imported records already carrying it (#471).
_Avoid_: Coupon, voucher, school code

**Discount code**:
The name used for a **Referral code** wherever parents, guardians or Marketing Agents see it: on the **Admission form**, the agent registration page, and every message or page addressed to them. In Swahili it is **Code ya Punguzo**. Parent-facing text never mentions Marketing Agents, referrals or agent approval: a **Pending** code is described as a discount code awaiting confirmation. The agent registration page tells the agent that families who use their discount code get TZS 10,000 off the interview fee.
While the field holds a code, the **Admission form** shows the code-holder notice under it: the person who gave the family the code will see the admission progress of each student on the form. Staff entering a code for a walk-in family see a reminder to tell the family the same about that student. Each lead records which notice went with its code (`form_v2`, `staff_reminder`, or `form_v1` for leads from before #282, when the notice spoke of one child), as the school's PDPA 2022 evidence; no version means no notice was shown, as for codes from before the notice and imports.
_Avoid_ (in text parents or agents see): Referral code, agent, Wakala, Kodi ya punguzo

**Referral link**:
A shareable link, issued with a Marketing Agent's **Referral code**, that the agent sends to parents. It opens the **Admission form** with the code already filled in. A parent who follows the link and returns to submit the form within 30 days keeps the agent's code. The 30 days count from the latest link followed, and the latest link wins: following a second agent's link replaces the first code and starts the 30 days again.

**Follow-up record**:
A record of contact made with an admissions lead, including a required comment describing what happened, contact method, internal staff member who made that contact, and the date. Every follow-up is preserved as part of the lead's complete history. The staff member is selected when the follow-up occurs; staff are not assigned to the lead in advance.

Each follow-up preserves both the date and time the contact occurred and the date and time the record was entered into the system.

**Follow-up contact method**:
The channel used for a follow-up. The fixed choices are **Phone call**, **WhatsApp**, **SMS**, and **In-person**.

**Visit date**:
The date on which the parent or guardian visited the school campus. This is the lead's primary date and is not the date the record was entered into the system.

**Parent/guardian contact**:
The **Custodian**'s full name, direct phone and, when it differs, WhatsApp number: the person who communicates with the school on the student's behalf. The relationship to the student belongs to each child, not to the contact.

A custodian may be associated with multiple student leads, such as siblings. Each student remains a separate lead with its own lifecycle, interview records, payment information, and follow-up history.

Sibling students are interviewed and assessed independently. Each student receives a separate interview registration number, interview result, and percentage score.

**Enrollment year**:
The single calendar year in which the student is planned to enroll, such as **2026** or **2027**. It is selected by staff, or on the **Admission form** from the current calendar year and the next, and must not be represented as an academic-year range.

**Current admission year**:
The **Enrollment year** the school is currently admitting for, in Tanzania time. From **1 June** (when the second term starts) through **31 December**, it is the next calendar year (`year + 1`); from **1 January** through **31 May**, it is the current calendar year. Every default enrollment year in the system — the **Admission form**, staff registration and check-in, Home, Reports, Interviews, Seats, Fee schedule and WhatsApp groups — starts on the current admission year.

**Class**:
A fixed school class selected from the current workbook list: **DAY CARE**, **KG 1**, **KG 2**, **STD 1** through **STD 7**, and **FORM 1** through **FORM 4**. Staff cannot create ad hoc class values. The workbook's **PRE-FORM ONE** is not a class: such a student is a **FORM 1** lead on the **Pre-Form One programme**.

**Stream**:
One teaching group of a **Class** in an **Enrollment year**, such as **Form 1 A**. A stream takes **Boys**, **Girls** or both (**Mixed**) and has a number of seats: the desks in its room that year. A desk is held by a **Current student** or by a new student with a **Seat priority**; the desks nobody holds are free. Until current students were put on file, the number counted places for new students only. A boys' stream and a girls' stream may share a name, such as **Form 1 A (Boys)** and **Form 1 A (Girls)**; no other two streams of a class may. Staff who may set the seats open a stream and may correct its name and seats, never below the leads placed in it; who it takes is fixed once opened. A **Class** with no stream in a year has no seat limit that year. A stream has its own short label, usually a letter, and is always shown after its class: **Form 2** + **A** reads **Form 2 A**. Before streams the school set one number of seats per class for day and one for boarding. When it moved to streams, each class with seats set got one **Mixed** stream **A** holding the two numbers added together, and the leads with a **Seat priority** there were placed in ranking order, the rest left **Waiting for a stream**. A class with 0 on one side and nothing set on the other got no stream, so it kept no limit.
_Avoid_: named class, section, level (for the **Class**)

**Bringing up streams**:
Staff who may set the seats carry the previous **Enrollment year**'s streams up one class into a new year: **Form 1 A (Boys)** of 2027 becomes **Form 2 A (Boys)** of 2028, keeping its label and who it takes. Every class moves up except **FORM 4**, which leaves the school; **STD 7** streams become **FORM 1** streams, and **DAY CARE** starts the new year with none. Streams brought up are added after any the new year already has; one whose label is already taken there gets the next free letter. Each stream is brought up once at most. A stream brought up has no seats until staff set its desks. Students do not move with a stream: each **Current student** is put on file for the new year and placed like any seat holder.
_Avoid_: transfer, promotion (for the streams)

**Boy or girl**:
Whether the student is a boy or a girl. The **Admission form** and staff registration ask it, and staff may correct it. A lead from before the question may have no answer until staff add one. A **Re-application** fills a missing answer and never overwrites one.

**Placed**:
A lead holding a **Seat priority** is placed automatically in the first stream of its class and year, in the streams' order, that takes it and has a free seat. A lead with no answer to **Boy or girl** fits **Mixed** streams only. Correcting the answer moves a placed lead to the first stream that takes it, or leaves it **Waiting for a stream** when none has a seat. A lead with no priority is never placed, unless it is a **Current student**: they are placed with no payment, and try the stream that has their old stream's label before the others. A **Declined** lead gives its seat back.

**Waiting for a stream**:
A lead holding a **Seat priority** that no stream of its class and year can take. It keeps its priority, may go on paying and may become **Enrolled**, and it takes the first fitting seat when a stream opens or a seat frees. It gets there by a route other than its own new payment, such as a discount, a payment correction, a reopening, a correction to **Boy or girl**, streams brought up with no seats yet, or losing its seat to a payment of the whole fee. A seat is booked once the deposit is paid: precisely, by the **School-fee payment** that gives the lead a **Seat priority**, which on a fee discounted far enough can come before the minimum **Initial deposit**. That payment takes a seat in the order **Seat priority** gives, and is refused when none of the steps can seat the lead. A payment that gives no priority is kept while a seat is free and books nothing, so another lead who reaches the deposit first takes that seat; when no seat is free it is refused. The money already paid stays recorded either way. The interview fee and the **Pre-Form One programme** fee take no seat and are never refused for it. A lead already waiting is never refused for a seat: its payments are kept, may take a seat in that same order, and otherwise it goes on waiting. Children waiting with a priority take the places over the seats before a newcomer. A **Current student** with no desk waits too, paid or not, and is served before every new student.

**Current student**:
A student already at the school, put on file for the next **Enrollment year** so that they hold a seat there. Every class moves up one, **KG 2** to **STD 1** and **STD 7** to **FORM 1** included, and **FORM 4** leaves. Each gets a new **Admission Number**. On file they are a lead that is never an applicant: no visit, no interview, no follow-up and no **Referral code**. The applicants list, Home's and Reports' counts of applications and of **Enrolled** students, the follow-up queue and the export leave them out; a search by name or Admission Number finds them. They may have no parent or guardian on file; staff who may edit leads add one later, and a number that matches a **Family** on file waits for staff to confirm the match. They hold a seat with no payment, and that seat is **Occupied**: it is not free, so a new student's payment never takes it as an empty seat. From the day after the first instalment's due date, an Occupied seat whose parent gave no date when called, or missed the date they gave, is an orange seat that a paying new student may take; one nobody has called about, or with a date still to come, stays. A current student who loses their seat this way goes on **Lost seats**, holds no seat and loses their place before new students: they come back only by paying, like any late payer. They pay the same **School fee** as a new student, with no interview; their payments give them a **Seat priority** and make them **Enrolled** as for anyone, and never move their desk. Only staff with `current_students.manage` may remove one who leaves the school or move one to another class. A removal marks them **Declined** with **Other** and "Left the school", is refused while the school holds money for them (a **Total paid** above zero, or a **Pre-Form One programme** payment; **Fee waived** alone is no money), and is undone by a **Reopening request**, which never asks for an interview. Discounts do not carry over from the year before: staff set them as for any student.

The heads of school put them on file by importing last year's list: for each student the class and stream they are in now, their first, middle and last name and **Boy or girl**, and optionally **Day or boarding** (empty means Day) and a parent's name with a phone number. A row is one student by its year, class, stream and name: importing the same list again creates nobody twice, a corrected list adds only its new rows, and a removed student is not created again. A row with a parent gets a **Custodian** with no relationship yet; when the number matches a **Family** on file, staff confirm the match as for an **Admission form**. A whole import made by mistake can be withdrawn: every student of it the school holds no money for is **Declined** with "Import withdrawn" and stops counting as on file, so the corrected list imports them again; a withdrawn student is never reopened.
_Avoid_: continuing student, existing student, old student

Student date of birth is not part of the admissions-lead information model.

**Interview registration number**:
An automatically incremented number representing the count of current interviews. The system assigns it whenever a lead is registered for an admission interview. It is not the permanent identifier of the lead. Staff call it the **S/N**.

The S/N counts from 1 within the lead's **Enrollment year**, so each intake's interview list starts fresh. Staff registering at the same moment always get different numbers. Once given, an S/N never changes, not even when the lead's enrollment year is corrected afterwards, and it is never given to another registration, even if the lead it belongs to is later closed.

**Lead ID**:
A permanent, system-generated identifier for an admissions lead. It is separate from the interview registration number and remains attached to the lead throughout corrections, follow-up, and status changes. Parents and guardians know it as the **Admission Number** (Swahili: **Namba ya Udahili**): **ADMSN-** followed by five random digits (for example **ADMSN-40719**), the same form for walk-in and applied leads. The digits are random so a number reveals nothing about when or whether a lead existed before. The Admission Number is a lookup key, not proof of identity: staff confirm the parent or guardian in person before discussing a lead. It is issued when the lead is created, on submitting the **Admission form** or a **New Student** registration, never earlier, and is shown on the confirmation. Staff find the lead by it, or by the student's name, when the family arrives.
_Avoid_: Application number, reference number
