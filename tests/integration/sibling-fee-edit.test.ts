import { randomInt, randomUUID } from "node:crypto";

import { Client } from "pg";
import { describe, expect, onTestFinished, test } from "vitest";

import { PERMISSIONS } from "@/lib/permissions";
import { tanzaniaToday } from "@/lib/school-calendar";
import { decideDiscount, requestDiscount } from "@/lib/services/discounts";
import { saveFeeAmounts, type FeeAmounts } from "@/lib/services/fees";
import {
  recordInterviewResult,
  registerForInterview,
} from "@/lib/services/interviews";
import { declineLead } from "@/lib/services/lead-closure";
import { getLeadFee } from "@/lib/services/lead-fees";
import {
  createLead,
  getLead,
  type LeadClass,
  type NewContact,
} from "@/lib/services/leads";
import { recordPayment } from "@/lib/services/school-fee-payments";
import {
  editSiblingFee,
  linkSibling,
  previewSiblingFeeEdit,
  type SiblingFeeEditReason,
  type SiblingFeeEditValue,
} from "@/lib/services/sibling-groups";

import {
  anonClient,
  asSystem,
  createThrowawayStaff,
  inRolledBackTransaction,
  signedIn,
} from "../support/db";
import { claimFeeYear } from "../support/fee-years";
import {
  ACCOUNTANT,
  ADMISSIONS,
  MANAGER,
  SEEDED_AGENT,
} from "../support/fixtures";

// The manual Sibling fee edit and its preview (#303), through the services
// and the database functions against local Supabase. Each test makes its own
// families in a year it claims. "Amina Juma Hassan" has the father "Juma
// Hassan", so two children with one father link as siblings.

const DAY = 24 * 60 * 60 * 1000;
const today = tanzaniaToday();
const yesterday = tanzaniaToday(new Date(Date.now() - DAY));
const thisYear = Number(today.slice(0, 4));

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

const KG1 = 1_100_000;
const STD2 = 2_000_000;
const SIBLING = { kind: "sibling", percent: 10 };
const tenOff = (fee: number) => fee - fee / 10;

async function yearWithSchedule(): Promise<number> {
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

function parent(): NewContact {
  // A leading 04 keeps it clear of the seeded numbers and the other sibling suites.
  return {
    fullName: `Fee Edit Parent ${randomUUID().slice(0, 6)}`,
    relationship: "Mother",
    phone: `04${String(randomInt(0, 100_000_000)).padStart(8, "0")}`,
  };
}

function father(): string {
  const word = () =>
    randomUUID()
      .replace(/[^a-f]/g, "")
      .slice(0, 6)
      .padEnd(6, "a");
  return `F${word()} H${word()}`;
}

async function pass(leadId: string, year: number) {
  const admissions = await signedIn(ADMISSIONS);
  const registered = await registerForInterview(admissions, leadId);
  if (!registered.ok)
    throw new Error(`registration failed: ${registered.error}`);
  const recorded = await recordInterviewResult(
    admissions,
    registered.data.interviewId,
    {
      interviewDate: today,
      result: "Passed",
      score: 80,
    },
  );
  if (!recorded.ok) throw new Error(`result failed: ${recorded.error}`);
  await asSystem((sql) =>
    sql.query("update public.leads set enrollment_year = $2 where id = $1", [
      leadId,
      year,
    ]),
  );
}

async function child(
  year: number,
  fatherName: string,
  className: LeadClass,
): Promise<string> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: { contact: parent() },
    student: {
      fullName: `Kid${randomUUID().slice(0, 6)} ${fatherName}`,
      className,
      enrollmentYear: thisYear + 1,
      dayOrBoarding: "Day",
    },
    start: { kind: "walk-in", visitDate: yesterday },
  });
  if (!created.ok)
    throw new Error(`setup failed: ${JSON.stringify(created.error)}`);
  await pass(created.data.leadId, year);
  return created.data.leadId;
}

// Two children with one father, on two contacts, linked: registered together.
async function together(
  year: number,
): Promise<{ dear: string; cheap: string; group: string }> {
  const name = father();
  const dear = await child(year, name, "STD 2");
  const cheap = await child(year, name, "KG 1");
  const linked = await linkSibling(await signedIn(ADMISSIONS), {
    leadId: cheap,
    siblingOfLeadId: dear,
  });
  if (!linked.ok || linked.data.kind !== "linked")
    throw new Error(`link failed: ${JSON.stringify(linked)}`);
  return { dear, cheap, group: linked.data.groupId };
}

async function payInFull(leadId: string) {
  const fee = await feeOf(leadId);
  const paid = await recordPayment(
    await signedIn(ACCOUNTANT),
    leadId,
    { type: "full_payment", amount: fee.schoolFee, paidOn: today },
    randomUUID(),
  );
  if (!paid.ok) throw new Error(`payment failed: ${paid.error}`);
}

async function statusOf(leadId: string) {
  const lead = await getLead(await signedIn(ADMISSIONS), leadId);
  if (!lead.ok) throw new Error(`no lead: ${lead.error}`);
  return lead.data.status;
}

async function feeOf(leadId: string) {
  const fee = await getLeadFee(await signedIn(ADMISSIONS), leadId);
  if (!fee.ok || fee.data.kind !== "fee")
    throw new Error(`no fee: ${JSON.stringify(fee)}`);
  return fee.data;
}

type Stored = { result: string; source: string; locked_result: string | null };

async function resultOf(leadId: string, sql?: Client): Promise<Stored> {
  const read = async (client: Client) =>
    (
      await client.query<Stored>(
        `select coalesce(r.result::text, 'none') as result, coalesce(r.source::text, 'auto') as source,
                r.locked_result::text as locked_result
         from (select 1) one left join public.lead_sibling_results r on r.lead_id = $1`,
        [leadId],
      )
    ).rows[0];
  return sql ? read(sql) : inRolledBackTransaction(read);
}

async function fullPayerOf(groupId: string): Promise<string | null> {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query(
          "select full_payer_lead_id from public.sibling_groups where id = $1",
          [groupId],
        )
      ).rows[0].full_payer_lead_id,
  );
}

async function editsOf(leadId: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query(
          `select staff_id, value::text, reason::text, note, old_result::text, old_source::text,
                  new_result::text, new_source::text, changes
           from public.sibling_fee_edits where lead_id = $1 order by created_at`,
          [leadId],
        )
      ).rows,
  );
}

async function edit(
  leadId: string,
  value: SiblingFeeEditValue,
  reason: SiblingFeeEditReason = "data_entry_correction",
  note?: string,
) {
  const saved = await editSiblingFee(
    await signedIn(ACCOUNTANT),
    { leadId, value, reason, note },
    randomUUID(),
  );
  if (!saved.ok) throw new Error(`edit failed: ${JSON.stringify(saved.error)}`);
  return saved.data;
}

async function preview(leadId: string, value: SiblingFeeEditValue) {
  const previewed = await previewSiblingFeeEdit(
    await signedIn(ACCOUNTANT),
    leadId,
    value,
  );
  if (!previewed.ok)
    throw new Error(`preview failed: ${JSON.stringify(previewed.error)}`);
  return previewed.data;
}

// The changes without the figures that need no checking here.
function feeMoves(
  changes: {
    leadId: string;
    edited: boolean;
    schoolFeeChange: number | null;
  }[],
) {
  return changes.map((c) => ({
    leadId: c.leadId,
    edited: c.edited,
    schoolFeeChange: c.schoolFeeChange,
  }));
}

// A statement as `staff` signed in, on a direct connection inside `sql`'s
// transaction. A savepoint keeps the transaction usable when it fails.
async function asStaff(
  sql: Client,
  staffId: string,
  query: string,
  params: unknown[] = [],
) {
  const { rows } = await sql.query<{ user_id: string }>(
    "select user_id from public.staff_members where id = $1",
    [staffId],
  );
  await sql.query("savepoint as_staff");
  try {
    await sql.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: rows[0].user_id, role: "authenticated" }),
    ]);
    await sql.query("set local role authenticated");
    const result = (await sql.query(query, params)).rows;
    await sql.query("reset role");
    await sql.query("release savepoint as_staff");
    return result;
  } catch (error) {
    await sql.query("rollback to savepoint as_staff");
    throw error;
  }
}

describe("the owner's case and the spec's acceptance criteria", () => {
  test("a manual 10% on an Enrolled anchor: the preview says its sibling loses the 10%, and the save does exactly that", async () => {
    const year = await yearWithSchedule();
    const { dear, cheap, group } = await together(year);
    await payInFull(dear);
    expect(await statusOf(dear)).toBe("Enrolled");
    expect(await feeOf(cheap)).toMatchObject({
      schoolFee: tenOff(KG1),
      discount: SIBLING,
    });

    const previewed = await preview(dear, "ten");
    expect(previewed.old).toEqual({ result: "full", source: "locked" });
    expect(previewed.new).toEqual({ result: "ten", source: "manual" });
    expect(feeMoves(previewed.changes)).toEqual([
      { leadId: dear, edited: true, schoolFeeChange: -STD2 / 10 },
      { leadId: cheap, edited: false, schoolFeeChange: KG1 / 10 },
    ]);
    expect(previewed.changes[1].before).toMatchObject({
      schoolFee: tenOff(KG1),
      discount: "sibling",
      discountPercent: 10,
    });
    expect(previewed.changes[1].after).toMatchObject({
      schoolFee: KG1,
      discount: null,
      discountPercent: null,
    });

    // The preview saved nothing.
    expect(await resultOf(dear)).toMatchObject({
      result: "full",
      source: "locked",
    });
    expect(await feeOf(cheap)).toMatchObject({
      schoolFee: tenOff(KG1),
      discount: SIBLING,
    });
    expect(await editsOf(dear)).toEqual([]);

    const saved = await edit(
      dear,
      "ten",
      "sibling_proof_after_enrolment",
      "Birth certificates seen.",
    );
    expect({ ...saved, editId: undefined }).toEqual({
      ...previewed,
      editId: undefined,
    });
    expect(await feeOf(dear)).toMatchObject({
      schoolFee: tenOff(STD2),
      discount: SIBLING,
    });
    expect(await feeOf(cheap)).toMatchObject({
      schoolFee: KG1,
      discount: null,
    });
    expect(await statusOf(dear)).toBe("Enrolled");
    // The Enrolled lead keeps the result fixed at enrolment underneath.
    expect(await resultOf(dear)).toEqual({
      result: "ten",
      source: "manual",
      locked_result: "full",
    });
    expect(await fullPayerOf(group)).toBe(cheap);
  });

  test("Back to automatic on an Enrolled lead restores the result fixed at enrolment, not a fresh calculation", async () => {
    const year = await yearWithSchedule();
    const { dear, cheap } = await together(year);
    // The cheaper child enrols at 10%; the dearer child never enrols.
    await payInFull(cheap);
    expect(await statusOf(cheap)).toBe("Enrolled");
    expect(await resultOf(cheap)).toEqual({
      result: "ten",
      source: "locked",
      locked_result: "ten",
    });
    expect(
      (
        await declineLead(await signedIn(MANAGER), dear, {
          reason: "Other",
          explanation: "Did not enrol.",
        })
      ).ok,
    ).toBe(true);

    // The owner's case: the Accountant resets it to full.
    const reset = await edit(cheap, "full", "full_fee_sibling_not_enrolled");
    expect(feeMoves(reset.changes)).toEqual([
      { leadId: cheap, edited: true, schoolFeeChange: KG1 / 10 },
    ]);
    expect(await feeOf(cheap)).toMatchObject({
      schoolFee: KG1,
      discount: null,
    });
    expect(await resultOf(cheap)).toEqual({
      result: "full",
      source: "manual",
      locked_result: "ten",
    });

    // Today's rule would give it nothing (no counting sibling is left), but
    // Back to automatic restores the 10% fixed at enrolment.
    const undone = await edit(cheap, "automatic");
    expect(undone.new).toEqual({ result: "ten", source: "locked" });
    expect(await feeOf(cheap)).toMatchObject({
      schoolFee: tenOff(KG1),
      discount: SIBLING,
    });
    expect(await statusOf(cheap)).toBe("Enrolled");
  });

  test("a manual 10% does not beat Staff child 25%", async () => {
    const year = await yearWithSchedule();
    const { cheap } = await together(year);
    const made = await requestDiscount(
      await signedIn(ADMISSIONS),
      cheap,
      "staff_child",
      "For the test.",
      randomUUID(),
    );
    if (!made.ok)
      throw new Error(`request failed: ${JSON.stringify(made.error)}`);
    expect(
      (
        await decideDiscount(await signedIn(MANAGER), made.data, {
          decision: "grant",
        })
      ).ok,
    ).toBe(true);
    expect(await feeOf(cheap)).toMatchObject({
      discount: { kind: "staff_child", percent: 25 },
    });

    await edit(cheap, "full");
    expect(await feeOf(cheap)).toMatchObject({
      schoolFee: KG1 - KG1 / 4,
      discount: { kind: "staff_child", percent: 25 },
    });
    const saved = await edit(cheap, "ten");
    expect(saved.changes).toEqual([]);
    expect(await feeOf(cheap)).toMatchObject({
      schoolFee: KG1 - KG1 / 4,
      discount: { kind: "staff_child", percent: 25 },
    });
  });
});

// The kill switch test lives in serial/sibling-kill-switch.test.ts: the switch is
// global, and tests running beside it deadlocked (#384).

describe("who may edit", () => {
  test("only payments.record: every other role, an agent and a signed-out caller are refused", async () => {
    const year = await yearWithSchedule();
    const { dear, cheap } = await together(year);
    const everythingElse = await createThrowawayStaff(
      PERMISSIONS.filter((p) => p !== "payments.record" && p !== "audit.view"),
    );

    for (const caller of [
      await signedIn(MANAGER),
      await signedIn(ADMISSIONS),
      await signedIn(everythingElse),
      await signedIn(SEEDED_AGENT),
      anonClient(),
    ]) {
      expect(await previewSiblingFeeEdit(caller, dear, "ten")).toEqual({
        ok: false,
        error: { kind: "forbidden" },
      });
      expect(
        await editSiblingFee(
          caller,
          { leadId: dear, value: "ten", reason: "data_entry_correction" },
          randomUUID(),
        ),
      ).toEqual({ ok: false, error: { kind: "forbidden" } });
    }

    // The Accountant holds it; a throwaway role with only payments.record
    // (and both schools: with no school a role reaches no student) too.
    const onlyPayments = await createThrowawayStaff(["payments.record", "school.primary", "school.secondary"]);
    expect(
      (await previewSiblingFeeEdit(await signedIn(onlyPayments), dear, "ten"))
        .ok,
    ).toBe(true);

    expect(await resultOf(dear)).toMatchObject({
      result: "full",
      source: "auto",
    });
    expect(await resultOf(cheap)).toMatchObject({
      result: "ten",
      source: "auto",
    });
    expect(await editsOf(dear)).toEqual([]);
  });

  test("only payments.view reads the edits, since they hold fees and Seat priority; the log keeps them in the payment scope", async () => {
    const year = await yearWithSchedule();
    const { dear } = await together(year);
    await edit(dear, "ten", "data_entry_correction");

    // The table itself is read by no one through the API: its changes list
    // the other school's fees too (school split, part 3c). Staff read the
    // last edit, note included, through explain_sibling_group.
    const direct = await (await signedIn(ACCOUNTANT))
      .from("sibling_fee_edits")
      .select("id")
      .eq("lead_id", dear);
    expect(direct.error?.code).toBe("42501");
    const read = async (client: Awaited<ReturnType<typeof signedIn>>) => {
      const { data, error } = await client.rpc("explain_sibling_group", { lead_id: dear });
      if (error) return 0;
      const members = (data as { members: { lead_id: string; fee_edit: { edit_id: string; note: string | null } | null }[] }).members;
      const own = members.find((m) => m.lead_id === dear);
      return own?.fee_edit && "note" in own.fee_edit ? 1 : 0;
    };
    // Leads but not payments, or signed out: nothing. visits.record would
    // bring payments.view with it (#460), so it is left out too.
    expect(
      await read(
        await signedIn(
          await createThrowawayStaff(
            PERMISSIONS.filter(
              (p) =>
                !p.startsWith("payments.") &&
                p !== "visits.record" &&
                p !== "audit.view",
            ),
          ),
        ),
      ),
    ).toBe(0);
    expect(await read(anonClient())).toBe(0);
    // payments.view beside leads.view reads it; Admissions Staff hold payments.view, as for lead_school_fee.
    expect(
      await read(await signedIn(await createThrowawayStaff(["leads.view", "payments.view"]))),
    ).toBe(1);
    expect(await read(await signedIn(ACCOUNTANT))).toBe(1);
    expect(await read(await signedIn(ADMISSIONS))).toBe(1);

    // The audit log, read only by the Super Admin, files it under payment, as school_fee_payments.
    const scopes = await inRolledBackTransaction(async (sql) =>
      (
        await sql.query(
          "select distinct scope from public.audit_log where table_name = $1 and lead_id = $2",
          ["sibling_fee_edits", dear],
        )
      ).rows.map((r) => r.scope),
    );
    expect(scopes).toEqual(["payment"]);
  });

  test("one request_id used at the same moment on two families is a reused request, and the second edit saves nothing", async () => {
    const year = await yearWithSchedule();
    const first = await together(year);
    const second = await together(year);
    const requestId = randomUUID();
    const feeBefore = (await feeOf(second.cheap)).schoolFee;

    const sql = new Client({ connectionString: process.env.SUPABASE_DB_URL });
    await sql.connect();
    try {
      await sql.query("begin");
      await asStaff(
        sql,
        ACCOUNTANT.id,
        "select public.edit_sibling_fee($1, 'full', 'data_entry_correction', null, $2)",
        [first.cheap, requestId],
      );
      const pid = (
        await sql.query<{ pid: number }>("select pg_backend_pid() as pid")
      ).rows[0].pid;

      // The second edit finds no row for the request yet, and then waits on the first's uncommitted one.
      const racing = editSiblingFee(
        await signedIn(ACCOUNTANT),
        {
          leadId: second.cheap,
          value: "full",
          reason: "data_entry_correction",
        },
        requestId,
      );
      await inRolledBackTransaction(async (watch) => {
        for (;;) {
          const { rows } = await watch.query<{ waiting: boolean }>(
            "select exists (select 1 from pg_stat_activity where $1 = any(pg_blocking_pids(pid))) as waiting",
            [pid],
          );
          if (rows[0].waiting) return;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      });
      await sql.query("commit");

      expect(await racing).toEqual({
        ok: false,
        error: { kind: "request-reused" },
      });
    } finally {
      await sql.query("rollback").catch(() => {});
      await sql.end();
    }
    expect(await editsOf(first.cheap)).toHaveLength(1);
    expect(await editsOf(second.cheap)).toHaveLength(0);
    expect(await resultOf(second.cheap)).toMatchObject({
      source: "auto",
      result: "ten",
    });
    expect((await feeOf(second.cheap)).schoolFee).toBe(feeBefore);
  });
});

