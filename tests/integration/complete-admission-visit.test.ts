import { randomInt, randomUUID } from "node:crypto";

import { Client } from "pg";

import { describe, expect, onTestFinished, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { fatherFullName, studentFullName } from "@/lib/names";
import { tanzaniaToday } from "@/lib/school-calendar";
import { submitAdmissionForm } from "@/lib/services/admission-form";
import { saveFeeAmounts, type FeeAmounts } from "@/lib/services/fees";
import {
  recordInterviewResult,
  registerForInterview,
} from "@/lib/services/interviews";
import { getLeadFee } from "@/lib/services/lead-fees";
import {
  completeAdmissionVisit,
  recordVisit,
  type CheckInStudent,
  type CompleteAdmissionVisitInput,
  type LeadClass,
} from "@/lib/services/leads";
import { recordPayment } from "@/lib/services/school-fee-payments";
import { linkSibling } from "@/lib/services/sibling-groups";
import {
  decideSiblingRequest,
  requestSiblingDiscount,
} from "@/lib/services/sibling-requests";

import {
  createThrowawayStaff,
  inRolledBackTransaction,
  secretClient,
  signedIn,
} from "../support/db";
import { claimFeeYear } from "../support/fee-years";
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures";

// Check-in of an Admission form family (#305), through the service and the
// database against local Supabase. Every name and phone is made up.

const DAY = 24 * 60 * 60 * 1000;
const today = tanzaniaToday();
const yesterday = tanzaniaToday(new Date(Date.now() - DAY));
const thisYear = Number(today.slice(0, 4));
const SIBLING = { kind: "sibling", percent: 10 };

const AMOUNTS: FeeAmounts = {
  bands: {
    nursery: { day: 1_100_000, boarding: 3_000_000 },
    primary_lower: { day: 2_000_000, boarding: 3_000_000 },
    primary_upper: { day: 2_100_000, boarding: 3_300_000 },
    secondary: { day: 2_800_000, boarding: 4_300_000 },
  },
  split: { first: 40, second: 40, third: 20 },
  dueDates: { first: "2026-11-01", second: "2027-04-01", third: "2027-06-01" },
  minimumDeposit: 300_000,
  preFormOne: { day: 450_000, boarding: 580_000 },
};

async function registrationYear(): Promise<number> {
  const { rows } = await inRolledBackTransaction((sql) =>
    sql.query<{ year: number }>(
      "select min(enrollment_year)::int as year from public.fee_schedules where enrollment_year between $1 and $1 + 2",
      [thisYear],
    ),
  );
  if (rows[0].year === null)
    throw new Error("no fee schedule in the years staff may choose");
  return rows[0].year;
}

async function claimedYear(): Promise<number> {
  const claim = await claimFeeYear();
  onTestFinished(claim.release);
  const saved = await saveFeeAmounts(
    await signedIn(ACCOUNTANT),
    claim.year,
    AMOUNTS,
  );
  if (!saved.ok)
    throw new Error(`schedule failed: ${JSON.stringify(saved.error)}`);
  return claim.year;
}

// A leading 067 keeps it clear of the seeded numbers and the other suites.
const phone = () => `067${String(randomInt(0, 10_000_000)).padStart(7, "0")}`;
const word = () =>
  `V${randomUUID()
    .replace(/[^a-f]/g, "")
    .slice(0, 6)
    .padEnd(6, "c")}`;

type Father = { fatherFirst: string; fatherMiddle: string; fatherLast: string };
const fatherParts = (): Father => ({
  fatherFirst: word(),
  fatherMiddle: word(),
  fatherLast: word(),
});
// The father's full name as stored: all three of his names, in capitals.
const nameOf = (f: Father) =>
  fatherFullName({ firstName: "", ...f });
// The student's full name as stored: the student's name and the father's
// first and last names, in capitals.
const studentNameOf = (c: { first: string; father: Father }) =>
  studentFullName({ firstName: c.first, ...c.father });

type FormChild = { first: string; father: Father; className: LeadClass };
const child = (father: Father, className: LeadClass = "KG 1"): FormChild => ({
  first: word(),
  father,
  className,
});

// One Admission form; returns each child's lead and the form's contact.
async function applied(
  children: FormChild[],
  year: number,
  relationship: "Mother" | "Father" = "Mother",
) {
  const sent = await submitAdmissionForm(secretClient(), {
    submissionKey: randomUUID(),
    parent: {
      fullName: "",
      nameParts: { firstName: "Form", middleName: "Parent", lastName: word() },
      relationship,
      phone: phone(),
    },
    children: children.map((c) => ({
      fullName: studentNameOf(c),
      nameParts: { firstName: c.first, ...c.father },
      className: c.className,
      enrollmentYear: year,
      dayOrBoarding: "Day" as const,
    })),
  });
  if (!sent.ok) throw new Error(`form failed: ${JSON.stringify(sent.error)}`);
  const rows = await inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query<{
          id: string;
          admission_number: string;
          guardian_contact_id: string;
        }>(
          "select id, admission_number, guardian_contact_id from public.leads where admission_number = any($1::text[])",
          [sent.data.map((o) => o.admissionNumber)],
        )
      ).rows,
  );
  return {
    leadIds: sent.data.map(
      (o) => rows.find((r) => r.admission_number === o.admissionNumber)!.id,
    ),
    contactId: rows[0].guardian_contact_id,
  };
}

function checkIn(
  leadId: string,
  c: FormChild,
  over: Partial<CheckInStudent> = {},
): CheckInStudent {
  return {
    leadId,
    firstName: c.first,
    ...c.father,
    custodian: { person: 1, relationship: "Mother" },
    ...over,
  };
}

async function complete(input: Omit<CompleteAdmissionVisitInput, "visitDate">) {
  return completeAdmissionVisit(await signedIn(ADMISSIONS), {
    visitDate: yesterday,
    ...input,
  });
}

async function completed(
  input: Omit<CompleteAdmissionVisitInput, "visitDate">,
) {
  const saved = await complete(input);
  if (!saved.ok || saved.data.kind !== "completed")
    throw new Error(`not completed: ${JSON.stringify(saved)}`);
  return saved.data.students;
}

type LeadRow = {
  student_name: string;
  father_full_name: string | null;
  father_full_name_source: string | null;
  guardian_contact_id: string;
  custodian_relationship: string;
  custodian_relationship_description: string | null;
  custodian_relationship_own: boolean;
  brought_by_name: string | null;
  previous_school_name: string | null;
  previous_school_not_known: boolean;
  status: string;
  visit_date: string | null;
  class_name: string;
  returning_family_joined: boolean;
};

async function rowOf(leadId: string): Promise<LeadRow> {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query<LeadRow>(
          "select *, visit_date::text from public.leads where id = $1",
          [leadId],
        )
      ).rows[0],
  );
}

async function membershipOf(leadId: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query<{
          group_id: string | null;
          legacy: boolean;
          basis: string | null;
          sibling_choice_made: boolean;
        }>(
          "select group_id, legacy, basis, sibling_choice_made from public.sibling_group_members where lead_id = $1",
          [leadId],
        )
      ).rows[0] ?? null,
  );
}

async function fullPayerOf(groupId: string): Promise<string | null> {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query<{ full_payer_lead_id: string | null }>(
          "select full_payer_lead_id from public.sibling_groups where id = $1",
          [groupId],
        )
      ).rows[0].full_payer_lead_id,
  );
}

// Nothing the check-in deferred is left undone: recomputing these groups
// and leads again, now, moves no fee, discount, status or seat count.
async function expectNothingLeftToRecompute(
  groupIds: string[],
  leadIds: string[],
) {
  await inRolledBackTransaction(async (sql) => {
    await sql.query("select public.set_audit_actor('system')");
    // Only these leads: other suites write to the rest while this runs.
    const items = leadIds.map((id) => `lead:${id}`);
    await sql.query(
      "select public.lock_registration('{}'::uuid[], $1::uuid[])",
      [leadIds],
    );
    await sql.query(
      "create temp table recheck_before as select * from public.fee_snapshot() where item = any($1::text[])",
      [items],
    );
    for (const id of groupIds)
      await sql.query("select public.recompute_sibling_group($1, 'sibling')", [
        id,
      ]);
    for (const id of leadIds)
      await sql.query("select public.recompute_lead_fee($1, 'sibling')", [id]);
    const { rows } = await sql.query(
      `select a.item, b.value as before, a.value as after
       from public.fee_snapshot() a join pg_temp.recheck_before b using (item)
       where a.item = any($1::text[]) and a.value is distinct from b.value`,
      [items],
    );
    expect(rows).toEqual([]);
  });
}

async function storedResultOf(leadId: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query<{
          result: string;
          source: string;
          cause: string | null;
        }>(
          `select coalesce(r.result::text, 'none') as result, coalesce(r.source::text, 'auto') as source, r.cause
           from (select 1) one left join public.lead_sibling_results r on r.lead_id = $1`,
          [leadId],
        )
      ).rows[0],
  );
}

async function feeOf(leadId: string) {
  const fee = await getLeadFee(await signedIn(ADMISSIONS), leadId);
  if (!fee.ok || fee.data.kind !== "fee")
    throw new Error(`no fee: ${JSON.stringify(fee)}`);
  return fee.data;
}

// An Admission form child taken through its visit, interview and full
// payment the old way: Enrolled at full.
async function enrol(leadId: string) {
  const admissions = await signedIn(ADMISSIONS);
  const visited = await recordVisit(admissions, leadId, yesterday);
  if (!visited.ok)
    throw new Error(`visit failed: ${JSON.stringify(visited.error)}`);
  const registered = await registerForInterview(admissions, leadId);
  if (!registered.ok)
    throw new Error(`registration failed: ${registered.error}`);
  const recorded = await recordInterviewResult(
    admissions,
    registered.data.interviewId,
    { interviewDate: today, result: "Passed", score: 80 },
  );
  if (!recorded.ok) throw new Error(`result failed: ${recorded.error}`);
  const paid = await recordPayment(
    await signedIn(ACCOUNTANT),
    leadId,
    {
      type: "full_payment",
      amount: (await feeOf(leadId)).schoolFee,
      paidOn: today,
    },
    randomUUID(),
  );
  if (!paid.ok) throw new Error(`payment failed: ${paid.error}`);
}

// A form of two: the first child Enrolled at full the old way, the second
// still Applied and holding today's legacy 10% from it.
async function legacyFamily(secondFather?: Father) {
  const year = await claimedYear();
  const family = fatherParts();
  const older = child(family, "STD 3");
  const younger = child(secondFather ?? family, "KG 1");
  const { leadIds, contactId } = await applied([older, younger], year);
  await enrol(leadIds[0]);
  expect(await membershipOf(leadIds[1])).toMatchObject({ legacy: true });
  expect(await feeOf(leadIds[1])).toMatchObject({ discount: SIBLING });
  return {
    older,
    younger,
    olderId: leadIds[0],
    youngerId: leadIds[1],
    contactId,
    family,
  };
}

describe("check-in of an Admission form family", () => {
  test("a custodian move before a merge does not hand the merged group a new full payer", async () => {
    const year = await claimedYear();
    const family = fatherParts();
    // On file: a group of two nursery children on another form, the older
    // one paying full.
    const [e, e2] = [child(family, "KG 2"), child(family)];
    const other = await applied([e, e2], year);
    const [, inOther] = await completed({
      people: [{ contactId: other.contactId }],
      students: [
        checkIn(other.leadIds[0], e),
        checkIn(other.leadIds[1], e2, { siblingOf: { student: 1 } }),
      ],
    });
    const h = inOther.sibling!.groupId;
    expect(await fullPayerOf(h)).toBe(other.leadIds[0]);

    // This form: A (STD 3) and D linked before check-in, B (FORM 1) still
    // legacy and the stored full payer of their mixed group.
    const [a, b, d] = [
      child(family, "STD 3"),
      child(family, "FORM 1"),
      child(family),
    ];
    const form = await applied([a, b, d], year);
    const linked = await linkSibling(await signedIn(ADMISSIONS), {
      leadId: form.leadIds[2],
      siblingOfLeadId: form.leadIds[0],
      siblingFatherFullName: nameOf(family),
    });
    expect(linked).toMatchObject({ ok: true, data: { basis: "matched" } });
    const g = (await membershipOf(form.leadIds[0]))!.group_id!;
    expect(await fullPayerOf(g)).toBe(form.leadIds[1]);

    // Check-in: B is not a sibling; A moves to its father and joins the
    // group on file, bringing D.
    await completed({
      people: [{ contactId: form.contactId }, { phone: phone() }],
      students: [
        checkIn(form.leadIds[0], a, {
          custodian: { person: 2, father: true },
          siblingOf: { leadId: other.leadIds[0] },
          previousSchool: { notKnown: true },
        }),
        checkIn(form.leadIds[1], b, {
          notASibling: true,
          previousSchool: { notKnown: true },
        }),
      ],
    });
    expect(await membershipOf(form.leadIds[0])).toMatchObject({ group_id: h });
    expect(await membershipOf(form.leadIds[2])).toMatchObject({ group_id: h });
    // The family already holds E's invoice at full: E stays the full payer (R48).
    expect(await fullPayerOf(h)).toBe(other.leadIds[0]);
    expect((await feeOf(other.leadIds[0])).discount?.kind).not.toBe("sibling");
    expect(await feeOf(form.leadIds[0])).toMatchObject({ discount: SIBLING });
    await expectNothingLeftToRecompute(
      [h, g],
      [...form.leadIds, ...other.leadIds],
    );
  });
});

describe("leaving legacy never raises a fee", () => {
  test("a different father's name opens a Sibling request and the 10% stays, kept for the Accountant", async () => {
    const { olderId, youngerId, younger, contactId, family } =
      await legacyFamily(fatherParts());
    const requestId = randomUUID();
    const asked = await complete({
      people: [{ contactId }],
      students: [
        checkIn(youngerId, younger, {
          siblingOf: { leadId: olderId },
          siblingFatherFullName: nameOf(family),
        }),
      ],
    });
    expect(asked).toEqual({
      ok: true,
      data: {
        kind: "questions",
        questions: [
          { kind: "request-note", student: 1, siblingLeadId: olderId },
        ],
      },
    });
    expect((await rowOf(youngerId)).status).toBe("Applied");

    const students = await completed({
      people: [{ contactId }],
      students: [
        checkIn(youngerId, younger, {
          siblingOf: { leadId: olderId },
          siblingFatherFullName: nameOf(family),
          requestNote: "Birth certificates next week",
          requestId,
        }),
      ],
    });
    expect(students[0].sibling).toMatchObject({
      basis: "request_needed",
      requestId: expect.any(String),
    });
    expect(await feeOf(youngerId)).toMatchObject({ discount: SIBLING });
    expect(await storedResultOf(youngerId)).toMatchObject({
      result: "ten",
      source: "legacy",
      cause: "left_legacy",
    });
  });
});

describe("refusals and questions", () => {
  test("a refused Sibling request holds although the check-in confirms matching names", async () => {
    const year = await registrationYear();
    const family = fatherParts();
    const [a, b] = [child(family), child(fatherParts())];
    const { leadIds, contactId } = await applied([a, b], year);
    const admissions = await signedIn(ADMISSIONS);
    // Before check-in, staff link the second child with different names and
    // the Manager refuses the request.
    const linked = await linkSibling(admissions, {
      leadId: leadIds[1],
      siblingOfLeadId: leadIds[0],
      siblingFatherFullName: nameOf(family),
    });
    expect(linked).toMatchObject({
      ok: true,
      data: { basis: "request_needed" },
    });
    const requestId = randomUUID();
    const requested = await requestSiblingDiscount(admissions, {
      leadId: leadIds[1],
      note: "Proof to come",
      requestId,
    });
    if (!requested.ok)
      throw new Error(`request failed: ${JSON.stringify(requested.error)}`);
    expect(
      await decideSiblingRequest(await signedIn(MANAGER), requested.data, {
        decision: "refuse",
        reason: "No proof",
      }),
    ).toMatchObject({
      ok: true,
    });

    const students = await completed({
      people: [{ contactId }],
      students: [
        checkIn(leadIds[0], a),
        checkIn(
          leadIds[1],
          { ...b, father: family },
          { siblingOf: { student: 1 } },
        ),
      ],
    });
    expect(students[1].sibling).toMatchObject({ basis: "refused" });
    expect((await feeOf(leadIds[1])).discount).not.toMatchObject(SIBLING);
    expect((await feeOf(leadIds[0])).discount).not.toMatchObject(SIBLING);
  });
});

describe("refusals of the call", () => {
  test("each permission alone is not enough: visits.record without leads.edit, and leads.edit without visits.record", async () => {
    const year = await registrationYear();
    const kid = child(fatherParts());
    const { leadIds, contactId } = await applied([kid], year);
    for (const permissions of [
      ["leads.view", "visits.record"],
      ["leads.view", "leads.edit"],
    ]) {
      const staff = await signedIn(await createThrowawayStaff(permissions));
      expect(
        await completeAdmissionVisit(staff, {
          visitDate: yesterday,
          people: [{ contactId }],
          students: [checkIn(leadIds[0], kid)],
        }),
      ).toEqual({ ok: false, error: { kind: "forbidden" } });
    }
    expect((await rowOf(leadIds[0])).status).toBe("Applied");
    const both = await signedIn(
      await createThrowawayStaff(["leads.view", "visits.record", "leads.edit"]),
    );
    const saved = await completeAdmissionVisit(both, {
      visitDate: yesterday,
      people: [{ contactId }],
      students: [checkIn(leadIds[0], kid)],
    });
    expect(saved).toMatchObject({ ok: true, data: { kind: "completed" } });
  });

  test("a corrected name that is already on file under the custodian's phone is a duplicate, and nothing is saved", async () => {
    const year = await registrationYear();
    const [a, b] = [child(fatherParts()), child(fatherParts())];
    const { leadIds, contactId } = await applied([a, b], year);
    const asA = { ...b, first: a.first, father: a.father };
    const result = await complete({
      people: [{ contactId }],
      students: [checkIn(leadIds[1], asA)],
    });
    expect(result).toMatchObject({
      ok: false,
      error: {
        kind: "duplicate",
        duplicates: [{ student: 1, id: leadIds[0] }],
      },
    });
    expect((await rowOf(leadIds[1])).status).toBe("Applied");
  });
});

// Two check-ins on one group at once, on two connections.
describe("two check-ins on one group at the same time", () => {
  async function staffSession(userId: string, opened: Client[]) {
    const sql = new Client({ connectionString: process.env.SUPABASE_DB_URL });
    opened.push(sql);
    await sql.connect();
    await sql.query("begin");
    // Shorter than the test's own timeout: a stuck wait ends and frees the
    // shared database instead of running on after the test.
    await sql.query("set local statement_timeout = '20s'");
    await sql.query("set local lock_timeout = '20s'");
    await sql.query("set local track_functions = 'all'");
    await sql.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated" }),
    ]);
    await sql.query("set local role authenticated");
    return sql;
  }

  const recomputes = async (sql: Client) =>
    (
      await sql.query<{ calls: number }>(
        `select coalesce(sum(calls), 0)::int as calls from pg_stat_xact_user_functions
         where schemaname = 'public' and funcname = 'recompute_sibling_group'`,
      )
    ).rows[0].calls;

  test("neither deadlocks, the second waits for the first, each recomputes the group once, and one full payer stays", async () => {
    const year = await registrationYear();
    const family = fatherParts();
    // On file: a checked-in group of two, the older one paying full.
    const [e, e2] = [child(family, "KG 2"), child(family)];
    const other = await applied([e, e2], year);
    const [, inGroup] = await completed({
      people: [{ contactId: other.contactId }],
      students: [
        checkIn(other.leadIds[0], e),
        checkIn(other.leadIds[1], e2, { siblingOf: { student: 1 } }),
      ],
    });
    const group = inGroup.sibling!.groupId;
    expect(await fullPayerOf(group)).toBe(other.leadIds[0]);

    // Two more forms of one child each, both Sibling of the child paying full.
    const [x, y] = [child(family), child(family)];
    const first = await applied([x], year);
    const second = await applied([y], year);
    const staffUser = await inRolledBackTransaction(
      async (sql) =>
        (
          await sql.query<{ user_id: string }>(
            "select user_id from public.staff_members where email = $1",
            [ADMISSIONS.email],
          )
        ).rows[0].user_id,
    );
    const payload = (leadId: string, c: FormChild) =>
      JSON.stringify([
        {
          lead_id: leadId,
          first_name: c.first,
          father_first: c.father.fatherFirst,
          father_middle: c.father.fatherMiddle,
          father_last: c.father.fatherLast,
          custodian: { person: 1, relationship: "Mother" },
          sibling_of: { lead_id: other.leadIds[0] },
        },
      ]);
    const call =
      "select public.complete_admission_visit($1::date, $2::jsonb, $3::jsonb) as r";

    // A third connection holds the first check-in's own lead row, so the
    // first call stops mid-way: it has taken its Family and group locks and
    // waits on the row. The second call then starts while the first is
    // still running, and waits on the first's locks.
    // Every client opened here, closed in `finally` even when setup fails.
    const opened: Client[] = [];
    const pidOf = async (sql: Client) =>
      (await sql.query<{ pid: number }>("select pg_backend_pid() as pid"))
        .rows[0].pid;
    // Waits until the session waits on a lock: any lock, or a row lock
    // (`row`), which the check-in takes only after its Family and group
    // locks. Checking for any waiting lock, not one particular blocker,
    // keeps this short when another test queues behind these sessions.
    const waitsOn = async (pid: number, kind: "any" | "row") => {
      for (let tries = 0; ; tries++) {
        const n = await inRolledBackTransaction(
          async (sql) =>
            (
              await sql.query<{ n: number }>(
                `select count(*)::int as n from pg_locks
                 where pid = $1 and not granted
                   and ($2 = 'any' or locktype in ('transactionid', 'tuple'))`,
                [pid, kind],
              )
            ).rows[0].n,
        );
        if (n > 0) return;
        if (tries > 200) throw new Error(`session ${pid} never waited`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };

    try {
      const barrier = new Client({
        connectionString: process.env.SUPABASE_DB_URL,
      });
      opened.push(barrier);
      await barrier.connect();
      await barrier.query("begin");
      await barrier.query("set local statement_timeout = '20s'");
      await barrier.query(
        "set local idle_in_transaction_session_timeout = '20s'",
      );
      await barrier.query(
        "select id from public.leads where id = $1 for update",
        [first.leadIds[0]],
      );
      const one = await staffSession(staffUser, opened);
      const two = await staffSession(staffUser, opened);
      const [onePid, twoPid] = await Promise.all([pidOf(one), pidOf(two)]);
      const firstCall = one.query<{ r: { result: string } }>(call, [
        yesterday,
        JSON.stringify([{ contact_id: first.contactId }]),
        payload(first.leadIds[0], x),
      ]);
      let firstDone = false;
      void firstCall.then(
        () => (firstDone = true),
        () => (firstDone = true),
      );
      // The first holds its Family and group locks and waits on the row.
      await waitsOn(onePid, "row");

      const secondCall = two.query<{ r: { result: string } }>(call, [
        yesterday,
        JSON.stringify([{ contact_id: second.contactId }]),
        payload(second.leadIds[0], y),
      ]);
      // Both calls are running now: the second waits, the first is not done.
      await waitsOn(twoPid, "any");
      expect(firstDone).toBe(false);

      await barrier.query("rollback");
      const firstResult = await firstCall;
      expect(firstResult.rows[0].r.result).toBe("completed");
      expect(await recomputes(one)).toBe(1);
      await one.query("reset role");
      await one.query("commit");

      const secondResult = await secondCall;
      expect(secondResult.rows[0].r.result).toBe("completed");
      expect(await recomputes(two)).toBe(1);
      await two.query("reset role");
      await two.query("commit");
    } finally {
      for (const sql of opened) {
        await sql.query("rollback").catch(() => {});
        await sql.end().catch(() => {});
      }
    }

    for (const id of [first.leadIds[0], second.leadIds[0]])
      expect(await membershipOf(id)).toMatchObject({
        group_id: group,
        basis: "matched",
      });
    // The family already holds the older child's invoice at full: it stays the full payer.
    expect(await fullPayerOf(group)).toBe(other.leadIds[0]);
    expect((await feeOf(other.leadIds[0])).discount?.kind).not.toBe("sibling");
    for (const id of [other.leadIds[1], first.leadIds[0], second.leadIds[0]])
      expect(await feeOf(id)).toMatchObject({ discount: SIBLING });
    // Nothing held back by either call was lost.
    await expectNothingLeftToRecompute(
      [group],
      [...other.leadIds, first.leadIds[0], second.leadIds[0]],
    );
  });
});
