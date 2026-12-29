// The permanent grant list (#188): everything the `anon` and `authenticated`
// API roles can reach in the schemas the API exposes, and what the seeded
// Marketing Agent gets from each. tests/integration/api-surface.test.ts reads
// the database's actual grants and policies and fails on anything missing
// from here, on any entry here that no longer exists, and on any answer that
// differs from the one recorded.
//
// Adding a function, table or policy the API roles can reach means adding
// its entry here, by hand, after checking what an agent gets. An agent
// session must get nothing: a refusal, false, zero or no rows. The only other
// answers are public facts anyone may know, such as how a phone number is
// normalised.
//
// Sample arguments are SQL expressions, evaluated as the database owner
// before the call, in the function's parameter order. Each is a call a staff
// member holding every permission makes without error, and the test checks
// that, so a refusal comes from who is asking and not from a bad argument.
// An entry whose call needs state the seeds don't hold creates it in `setup`.
// Trigger functions are exempt: no role can call them directly.
//
// Table privileges include PostgreSQL 17's MAINTAIN (VACUUM, ANALYZE,
// REINDEX, CLUSTER, REFRESH MATERIALIZED VIEW, LOCK TABLE). The API roles
// hold it, with REFERENCES and TRIGGER, from Supabase's default grants. The
// API can't use any of them: PostgREST runs none of those commands, and no
// function an API role can call runs one as its caller.

import { currentAdmissionYear } from "@/lib/school-calendar"

export type ApiRole = "anon" | "authenticated"

export type AgentAnswer =
  // The error message the call raises.
  | { refused: string }
  // Every row the call returns, as JSON: a scalar function gives one row.
  | { returns: unknown[] }
  // A public answer that changes over time, with why it holds no staff data.
  | { anyAnswer: string }

export type FunctionEntry = {
  roles: ApiRole[]
  // SQL run as the database owner, with the system as audit actor, before the
  // sample arguments are evaluated, in the same rolled-back transaction.
  setup?: string
  args: Record<string, string>
  agent: AgentAnswer
  // A deprecated overload: the date (YYYY-MM-DD) by which it must be gone.
  removeBy?: string
  // The school split's canary (below): sample arguments that point the call
  // at the canary, beyond those CANARY_ARGS names.
  canary?: Record<string, string>
  // SQL run after CANARY_SETUP and `setup` for the call pointed at the
  // canary, when the function needs more of the canary than every call does.
  canarySetup?: string
  // A look-up by something a caller could guess, such as a phone number, or
  // a list: it leaves out a student the caller may not see, and never
  // answers no_access.
  canaryLookup?: true
  // The staff member whose call proves the sample valid, when it is not the
  // Super Admin: a function for staff who lack something, which the Super
  // Admin never does (#619).
  staffCaller?: string
}

export type RelationEntry = { authenticated: string[]; anon: string[] }

export type PolicyEntry = {
  command: string
  roles: string[]
  using: string | null
  check: string | null
}

// A current student (#581) for the entries that act on one: a made-up
// name, on an Admission Number nobody holds.
const CURRENT_STUDENT_SETUP =
  "select set_config('app.current_student_path', 'import', true); " +
  "insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, current_student, moved_up_from_class, imported_name_key) select '1ead0000-0000-4000-8000-000000000581', free.number, 'SAMPLE CURRENT PUPIL', 'STD 3', 2040, 'Day', 'Interviewed', true, 'STD 2', 'sample current pupil' from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free; " +
  "select set_config('app.current_student_path', '', true)"

// An import of current students (#581) holding one student, for the entries
// that act on a whole import.
const CURRENT_STUDENT_IMPORT_SETUP =
  "insert into public.import_batches (id, kind, file_name, imported_by, row_count, created_count, updated_count, skipped_count) values ('1b000000-0000-4000-8000-000000000581', 'current_students', 'current students.xlsx', 'a1a1a1a1-0000-4000-8000-000000000001', 1, 1, 0, 0); " +
  "select set_config('app.current_student_path', 'import', true); " +
  "insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, current_student, moved_up_from_class, imported_name_key, import_batch_id) select '1ead0000-0000-4000-8000-000000000582', free.number, 'SAMPLE IMPORTED PUPIL', 'STD 3', 2040, 'Day', 'Interviewed', true, 'STD 2', 'sample imported pupil', '1b000000-0000-4000-8000-000000000581' from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free; " +
  "select set_config('app.current_student_path', '', true)"

// Every role manages another and every staff member changed the canary, for
// the Audit page's reads, which a role that manages no one can't open. The
// canary is also a record deleted since.
const CANARY_AUDIT_SETUP = [
  // A role has one managing role, so each gets a new one of its own to manage.
  "insert into public.roles (name, permissions) select 'Managed ' || r.id, '{}' from public.roles r where r.id <> '5a000000-0000-4000-8000-000000000001'",
  "insert into public.role_managed_roles (role_id, managed_role_id) select r.id, m.id from public.roles r join public.roles m on m.name = 'Managed ' || r.id",
  "insert into public.audit_log (scope, table_name, row_id, lead_id, action, old_values, new_values, actor_kind, actor_staff_id) select 'lead', 'leads', l.id, l.id, 'update', '{}', jsonb_build_object('student_name', l.student_name), 'staff', s.id from public.leads l cross join public.staff_members s where l.id = 'ca9a0000-0000-4000-8000-000000000001'",
  "insert into public.audit_log (scope, row_id, action, new_values, actor_kind, actor_staff_id) select 'lead', l.id, 'record_deleted', jsonb_build_object('kind', 'student', 'name', l.student_name, 'number', l.admission_number, 'class', l.class_name), 'staff', s.id from public.leads l cross join public.staff_members s where l.id = 'ca9a0000-0000-4000-8000-000000000001'",
].join("; ")

// A form matched by name to that current student (#590), for Apply of the
// parent and Not this child.
const NAME_MATCH_SETUP =
  "insert into public.re_applications (id, lead_id, submission_key, contact_name, relationship, phone_as_sent, phone, student_name, class_name, enrollment_year, day_or_boarding, matched_by, sent_form) " +
  "values ('2e000000-0000-4000-8000-000000000590', '1ead0000-0000-4000-8000-000000000581', gen_random_uuid(), 'SAMPLE PARENT', 'Mother', '0712000590', public.normalize_phone('0712000590'), 'SAMPLE CURRENT PUPIL', 'STD 3', 2040, 'Day', 'name', " +
  "jsonb_build_object('contact', jsonb_build_object('full_name', 'SAMPLE PARENT', 'relationship', 'Mother', 'phone', '0712000590'), " +
  "'student', jsonb_build_object('full_name', 'SAMPLE CURRENT PUPIL', 'class_name', 'STD 3', 'enrollment_year', 2040, 'day_or_boarding', 'Day')))"

// A current student placed in a stream of their own with nothing paid (#590):
// an orange seat to call about.
const ORANGE_SEAT_SETUP =
  "insert into public.streams (id, enrollment_year, class_name, label, takes, seats, position) values ('5a5a0000-0000-4000-8000-000000000590', 2027, 'FORM 1', 'Z', 'Mixed', 1, 99); " +
  "select set_config('app.current_student_path', 'import', true); " +
  "insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, current_student, moved_up_from_class, imported_name_key) select '1ead0000-0000-4000-8000-000000000590', free.number, 'SAMPLE ORANGE PUPIL', 'FORM 1', 2027, 'Day', 'Interviewed', true, 'STD 7', 'sample orange pupil' from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free; " +
  "select set_config('app.current_student_path', '', true); " +
  "insert into public.seat_placements (lead_id, stream_id, cause) values ('1ead0000-0000-4000-8000-000000000590', '5a5a0000-0000-4000-8000-000000000590', 'current_student')"

// The seeded Juma Malipo (deposit of 300,000) on Lost seats (#590, C1c): a
// child a refund may be recorded for.
const LOST_SEAT_SETUP =
  "insert into public.lost_seats (lead_id, enrollment_year, class_name, stream_label, stream_takes, taken_by_lead_id, taken_by_payment_id, rule) " +
  "values ('1ead0000-0000-4000-8000-000000000902', 2027, 'STD 2', 'A', 'Mixed', '1ead0000-0000-4000-8000-000000000902', 'fee00000-0000-4000-8000-000000000902', 'whole_fee')"

const CURRENT_STUDENT_ROW = (extra = "") => `jsonb_build_array(jsonb_build_object(
        'sheet_row', 2, 'class', 'STD 3', 'stream', null, 'first_name', 'Sample', 'middle_name', 'Surface', 'last_name', 'Pupil',
        'gender', 'Boy', 'day_or_boarding', null, 'parent_name', null, 'parent_phone', null${extra}))`

// A pending Sibling request on an open lead, for the proof steps (#432).
const SIBLING_PROOF_SETUP =
  "with g as (insert into public.sibling_groups (id, cause) values ('5b100000-0000-4000-8000-000000000433', 'lead_created') returning id) " +
  "insert into public.discount_requests (id, lead_id, kind, note, requested_by, request_id, group_id) " +
  "select 'd15c0000-0000-4000-8000-000000000433', '1ead0000-0000-4000-8000-000000000431', 'sibling', 'A note', " +
  "'a1a1a1a1-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000433', g.id from g"

export const FUNCTIONS: Record<string, FunctionEntry> = {
  'graphql_public.graphql("operationName" text, query text, variables jsonb, extensions jsonb)': {
    roles: ["anon", "authenticated"],
    args: {
      operationName: "null",
      query: "'{ leadsCollection { edges { node { id } } } }'",
      variables: "null",
      extensions: "null",
    },
    agent: {
      returns: [{ errors: [{ message: "pg_graphql extension is not enabled." }] }],
    },
    // Local and CI databases run without pg_graphql. Row security would still
    // hide every row from an agent if it were enabled.
  },
  "public.access_request_receivers(needs text[])": {
    roles: ["authenticated"],
    args: { needs: "array['reports.view']" },
    agent: { returns: [null] },
  },
  // An agent row's account state (#191): null for anyone without leads.view.
  "public.account_state(agent marketing_agents)": {
    roles: ["authenticated"],
    args: { agent: "(select a from public.marketing_agents a where a.id = 'a4a4a4a4-0000-4000-8000-000000000002')" },
    agent: { returns: [null] },
  },
  "public.adjust_school_fee_payment(payment_id uuid, reason text, voided boolean, payment_type text, amount numeric, paid_on date, note text, request_id uuid)":
    {
      roles: ["authenticated"],
      args: {
        payment_id: "'fee00000-0000-4000-8000-000000000902'",
        reason: "'Wrong amount'",
        voided: "false",
        payment_type: "'initial_deposit'",
        amount: "100000",
        paid_on: "current_date",
        note: "'A note'",
        request_id: "'00000000-0000-4000-8000-000000000188'",
      },
      agent: { refused: "not_permitted" },
    },
  // The Admission form family a lead came from, for check-in (#309).
  "public.admission_form_family(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "gen_random_uuid()" },
    agent: { refused: "not_permitted" },
  },
  "public.agent_access_status()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "not_permitted" },
  },
  "public.agent_account_counts()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "not_permitted" },
  },
  // The "Awaiting email confirmation" queue (#193).
  "public.agent_email_claim_queue()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "not_permitted" },
  },
  // The agents behind one of an invite batch's counts (#192).
  "public.agent_invite_batch_agents(batch_id uuid, outcome text)": {
    roles: ["authenticated"],
    args: { batch_id: "'b7b7b7b7-0000-4000-8000-000000000192'", outcome: "'waiting'" },
    agent: { refused: "not_permitted" },
  },
  "public.agent_invite_batch_report(batch_id uuid, import_batch_id uuid)": {
    roles: ["authenticated"],
    args: { batch_id: "null", import_batch_id: "null" },
    agent: { refused: "not_permitted" },
  },
  "public.agent_invite_budget_used()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "not_permitted" },
  },
  "public.agent_invites(agent_ids uuid[])": {
    roles: ["authenticated"],
    args: { agent_ids: "array['a4a4a4a4-0000-4000-8000-000000000002']::uuid[]" },
    agent: { refused: "not_permitted" },
  },
  // One agent's students for one year, for the agent's record page (#670):
  // staff with leads.view, only students of the schools they see, and the
  // others as counts. The canary carries the agent's code.
  "public.agent_record_students(agent_id uuid, year integer)": {
    roles: ["authenticated"],
    args: { agent_id: "'a4a4a4a4-0000-4000-8000-000000000002'", year: "2027" },
    agent: { refused: "not_permitted" },
    canarySetup: "update public.leads set referral_code = 'BJN-402' where id = 'ca9a0000-0000-4000-8000-000000000001'",
  },
  // Remove this sign-in (#503): the seeded agent is joined, so the staff
  // sample reads and removes a real sign-in, rolled back.
  "public.agent_sign_in(agent_id uuid)": {
    roles: ["authenticated"],
    args: { agent_id: "'a4a4a4a4-0000-4000-8000-000000000003'" },
    agent: { refused: "not_permitted" },
  },
  "public.agent_sign_in_removals(agent_ids uuid[])": {
    roles: ["authenticated"],
    args: { agent_ids: "array['a4a4a4a4-0000-4000-8000-000000000003']::uuid[]" },
    agent: { refused: "not_permitted" },
  },
  "public.agent_recreate_preview(agent_id uuid)": {
    roles: ["authenticated"],
    args: { agent_id: "'a4a4a4a4-0000-4000-8000-000000000002'" },
    // The canary used the code of an agent switched off, who may be recreated.
    canarySetup: "update public.leads set referral_code = 'BJN-402' where id = 'ca9a0000-0000-4000-8000-000000000001'; select set_config('app.agent_status_change', 'a4a4a4a4-0000-4000-8000-000000000002', true); update public.marketing_agents set switched_off_at = now() where id = 'a4a4a4a4-0000-4000-8000-000000000002'; select set_config('app.agent_status_change', '', true)",
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  // Typed codes a sign-up didn't adopt (#193).
  "public.agent_sign_up_notes(agent_ids uuid[])": {
    roles: ["authenticated"],
    args: { agent_ids: "array['a4a4a4a4-0000-4000-8000-000000000002']::uuid[]" },
    agent: { refused: "not_permitted" },
  },
  "public.agent_status_fee_impact(agent_id uuid, kind text)": {
    roles: ["authenticated"],
    args: {
      agent_id: "'a4a4a4a4-0000-4000-8000-000000000002'",
      kind: "'switched_off'",
    },
    // The canary, still owing its interview fee, used the agent's code.
    canarySetup: "update public.leads set referral_code = 'BJN-402' where id = 'ca9a0000-0000-4000-8000-000000000001'",
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  // One student on the signed-in agent's own code (#539): null for staff,
  // `{ state: 'active', student: null }` for another agent's or missing id.
  "public.agent_student(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: {
      returns: [{ state: "active", student: null }],
    },
  },
  // The students using the signed-in agent's own code (#195), with their
  // step counts, reminders (#497), phone and 7-day recent changes (#539):
  // their own leads' allowed fields only. The seeded agent's code has none.
  // Staff and visitors get null. One admission year at a time, the current
  // one by default (28 Nov 2026).
  "public.agent_students(search text, page_limit integer, page_offset integer, step text, year integer)": {
    roles: ["authenticated"],
    args: { search: "null", page_limit: "20", page_offset: "0", step: "null", year: "null" },
    agent: {
      returns: [
        {
          state: "active",
          code: "SAM-403",
          phone: "+255700000403",
          year: currentAdmissionYear(),
          current_year: currentAdmissionYear(),
          total: 0,
          all_total: 0,
          matched: 0,
          students: [],
          steps: { Applied: 0, Visited: 0, Interviewed: 0, Enrolled: 0, Declined: 0 },
          years: [],
          reminders: [],
          recent: [],
          discount: 10000,
        },
      ],
    },
  },
  "public.answers_access_request(routed_to_role_id uuid, role_id uuid)": {
    roles: ["authenticated"],
    args: { routed_to_role_id: "null", role_id: "(select id from public.roles where name = 'Admissions Staff')" },
    agent: { returns: [false] },
  },
  "public.approve_marketing_agent(agent_id uuid)": {
    roles: ["authenticated"],
    args: { agent_id: "'a4a4a4a4-0000-4000-8000-000000000001'" },
    agent: { refused: "not_permitted" },
  },
  "public.approve_reopening_request(request_id uuid, enrol_without_retake boolean)": {
    roles: ["authenticated"],
    args: {
      request_id: "'5e0e0000-0000-4000-8000-000000000080'",
      enrol_without_retake: "null",
    },
    agent: { refused: "not_permitted" },
    canary: { request_id: "'ca9a0000-0000-4000-8000-000000000901'" },
  },
  // The Audit page: audit.view, or a role that manages another.
  "public.audit_entries(from_day date, to_day date, actor text, area text, record text, page_limit integer, page_offset integer, before_at timestamp with time zone, before_id bigint, entry_id bigint)": {
    roles: ["authenticated"],
    args: {
      from_day: "null",
      to_day: "null",
      actor: "null",
      area: "null",
      record: "'ADMSN-90001'",
      page_limit: "50",
      page_offset: "0",
      before_at: "null",
      before_id: "null",
      entry_id: "null",
    },
    agent: { refused: "forbidden" },
    canary: { record: "'ca9a0000-0000-4000-8000-000000000001'" },
    canarySetup: CANARY_AUDIT_SETUP,
    canaryLookup: true,
  },
  "public.audit_related(contact_ids uuid[], batch_ids uuid[], record_ids uuid[])": {
    roles: ["authenticated"],
    args: { contact_ids: "'{}'", batch_ids: "'{}'", record_ids: "'{}'" },
    agent: { refused: "forbidden" },
    canary: { record_ids: "array['ca9a0000-0000-4000-8000-000000000001']::uuid[]" },
    canarySetup: CANARY_AUDIT_SETUP,
    canaryLookup: true,
  },
  "public.audit_staff()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "forbidden" },
  },
  "public.assign_staff_role(staff_id uuid, role_id uuid)": {
    roles: ["authenticated"],
    args: {
      staff_id: "'a1a1a1a1-0000-4000-8000-000000000003'",
      role_id: "(select id from public.roles where name = 'Accountant')",
    },
    agent: { refused: "not_permitted" },
  },
  "public.change_follow_up_date(follow_up_id uuid, due_on date, reason text, note text)": {
    roles: ["authenticated"],
    args: {
      follow_up_id: "'f0110000-0000-4000-8000-000000000002'",
      due_on: "current_date + 7",
      reason: "'A sample reason'",
      note: "'A note'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.decline_access_request(request_id uuid)": {
    roles: ["authenticated"],
    // A request from Admissions Staff that no role manages: it waits for the
    // Super Admin.
    setup:
      "insert into public.access_requests (id, staff_id, role_id, page, needs) select 'acce0000-0000-4000-8000-000000000001', s.id, s.role_id, 'applicants', array['agents.approve'] from public.staff_members s where s.id = 'a1a1a1a1-0000-4000-8000-000000000003'",
    args: { request_id: "'acce0000-0000-4000-8000-000000000001'" },
    agent: { refused: "not_found" },
  },
  "public.my_access_request()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [] },
  },
  "public.reads_access_request(staff_id uuid, routed_to_role_id uuid, role_id uuid)": {
    roles: ["authenticated"],
    args: {
      staff_id: "'a1a1a1a1-0000-4000-8000-000000000003'",
      routed_to_role_id: "null",
      role_id: "(select id from public.roles where name = 'Admissions Staff')",
    },
    agent: { returns: [false] },
  },
  "public.remove_agent_sign_in(agent_id uuid, close_email boolean, login uuid)": {
    roles: ["authenticated"],
    args: { agent_id: "'a4a4a4a4-0000-4000-8000-000000000003'", close_email: "true", login: "'77777777-7777-4777-8777-777777777777'" },
    agent: { refused: "not_permitted" },
  },
  "public.change_marketing_agent_status(agent_id uuid, kind text, reason text)": {
    roles: ["authenticated"],
    args: {
      agent_id: "'a4a4a4a4-0000-4000-8000-000000000002'",
      kind: "'switched_off'",
      reason: "'A sample reason'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.check_agent_import(rows jsonb)": {
    roles: ["authenticated"],
    args: { rows: "'[]'::jsonb" },
    agent: { refused: "not_permitted" },
  },
  // Home's check-in bar as you type: the Admission form children still waiting for their visit.
  "public.check_in_waiting()": {
    roles: ["authenticated"],
    args: {},
    canarySetup: "insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship) select 'ca9a0000-0000-4000-8000-000000000d01', free.number, 'ZURI ZZCANARY HAMISI', 'FORM 1', extract(year from public.tanzania_today())::int + 1, 'Day', 'Applied', 'c0c00616-0000-4000-8000-000000000001', 'Mother' from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free; insert into public.admission_submissions (submission_key, payload_hash, child_count, contact_id, outcomes) select 'ca9a0000-0000-4000-8000-000000000d02', repeat('c', 64), 1, 'c0c00616-0000-4000-8000-000000000001', jsonb_build_object('0', jsonb_build_object('result', 'created', 'lead_id', l.id, 'admission_number', l.admission_number)) from public.leads l where l.id = 'ca9a0000-0000-4000-8000-000000000d01'",
    agent: { refused: "not_permitted" },
  },
  "public.check_marketing_agent(full_name text, phone text, whatsapp text, email text, code text)": {
    roles: ["authenticated"],
    args: {
      full_name: "'Sample Person'",
      phone: "'0700000101'",
      whatsapp: "null",
      email: "'sample@example.test'",
      code: "'BJN-402'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.confirm_agent_import(file_name text, row_count integer, rows jsonb)": {
    roles: ["authenticated"],
    args: {
      file_name: "'agents.csv'",
      row_count: "1",
      rows: `'[{"sheet_row": 2, "code": "SAP-188", "full_name": "Sample Agent Person", "phone": "+255700000188", "whatsapp": null, "email": null, "expected": {"verdict": "create"}}]'::jsonb`,
    },
    agent: { refused: "not_permitted" },
  },
  "public.confirm_family_match(lead_id uuid, expected_lead_ids uuid[])": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000049'",
      expected_lead_ids: "array['1ead0000-0000-4000-8000-000000000049', '1ead0000-0000-4000-8000-000000000050']::uuid[]",
    },
    agent: { refused: "not_permitted" },
  },
  "public.correct_staff_name(staff_id uuid, full_name text)": {
    roles: ["authenticated"],
    args: {
      staff_id: "'a1a1a1a1-0000-4000-8000-000000000003'",
      full_name: "'Sample Person'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.correct_visit_date(lead_id uuid, visited_on date)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000002'",
      visited_on: "current_date",
    },
    agent: { refused: "not_permitted" },
  },
  "public.create_lead(start_kind text, existing_contact_id uuid, new_contact jsonb, student_details jsonb, visited_on date, also_check_phones text[])":
    {
      roles: ["authenticated"],
      args: {
        start_kind: "'walk_in'",
        existing_contact_id: "'c0c0c0c0-0000-4000-8000-000000000431'",
        new_contact: "null",
        student_details:
          '\'{"full_name": "Sample Pupil", "class_name": "STD 2", "enrollment_year": 2027, "day_or_boarding": "Day"}\'::jsonb',
        visited_on: "current_date",
        also_check_phones: "array[]::text[]",
      },
      // The canary again, on its own family: the duplicate answer names it.
      canary: {
        existing_contact_id: "'c0c00616-0000-4000-8000-000000000001'",
        student_details:
          '\'{"full_name": "QUILLA ZZCANARY HAMISI", "class_name": "FORM 2", "enrollment_year": 2027, "day_or_boarding": "Day"}\'::jsonb',
      },
      canaryLookup: true,
      agent: { refused: "not_permitted" },
    },
  "public.create_marketing_agent(full_name text, phone text, whatsapp text, email text, code text)": {
    roles: ["authenticated"],
    args: {
      full_name: "'Sample Person'",
      phone: "'0700000101'",
      whatsapp: "null",
      email: "'sample@example.test'",
      code: "'BJN-402'",
    },
    agent: { refused: "not_permitted" },
  },
  // Role writes are the Super Admin's alone (#241): everyone else is forbidden.
  "public.create_role(name text, permissions text[], manages uuid[], managed_by uuid[])": {
    roles: ["authenticated"],
    // A role with no manager yet: a role has one managing role (#615).
    setup: "insert into public.roles (name) values ('Sample managed role')",
    args: {
      name: "'Sample role'",
      permissions: "array['leads.view']",
      manages: "array[(select id from public.roles where name = 'Sample managed role')]",
      managed_by: "array[(select id from public.roles where name = 'Admissions Manager')]",
    },
    agent: { refused: "forbidden" },
  },
  // The signed-in agent's own name, code and state (#191): their own record,
  // never another agent's or any staff data. Staff and visitors get no row.
  "public.current_agent_account()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [{ state: "active", full_name: "Saida Amina Mtei", code: "SAM-403" }] },
  },
  "public.current_staff_member()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [] },
  },
  "public.dashboard_count(metric text, period_kind text, anchor date, enrollment_year integer)": {
    roles: ["authenticated"],
    args: {
      metric: "'visited_leads'",
      period_kind: "'month'",
      anchor: "date '2026-11-05'",
      enrollment_year: "2027",
    },
    agent: { refused: "forbidden" },
  },
  "public.dashboard_counts(requests jsonb)": {
    roles: ["authenticated"],
    args: {
      requests: `'[{"metric": "visited_leads", "period_kind": "month", "anchor": "2026-11-05", "enrollment_year": 2027}]'::jsonb`,
    },
    agent: { refused: "forbidden" },
  },
  "public.dashboard_enrollment_years()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "forbidden" },
  },
  "public.dashboard_leads_by_class(period_kind text, anchor date, enrollment_year integer)": {
    roles: ["authenticated"],
    args: {
      period_kind: "'month'",
      anchor: "date '2026-11-05'",
      enrollment_year: "2027",
    },
    agent: { refused: "forbidden" },
  },
  "public.dashboard_period_bounds(period_kind text, anchor date, OUT starts date, OUT ends date)": {
    roles: ["authenticated"],
    args: { period_kind: "'month'", anchor: "date '2026-11-05'" },
    agent: { returns: [{ ends: "2026-12-01", starts: "2026-11-01" }] },
  },
  "public.deactivate_staff_member(staff_id uuid)": {
    roles: ["authenticated"],
    args: { staff_id: "'a1a1a1a1-0000-4000-8000-000000000003'" },
    agent: { refused: "not_permitted" },
  },
  // Confirm or Reject an email claim (#193).
  "public.decide_agent_email_claim(claim_id uuid, decision text, email text)": {
    roles: ["authenticated"],
    setup:
      "insert into public.agent_email_claims (id, agent_id, outcome, full_name, email) values ('c1a10000-0000-4000-8000-000000000193', 'a4a4a4a4-0000-4000-8000-000000000002', 'pending', 'Surface Claim', 'surface-claim@example.test')",
    args: { claim_id: "'c1a10000-0000-4000-8000-000000000193'", decision: "'reject'", email: "null" },
    agent: { refused: "not_permitted" },
  },
  "public.decide_discount(request_id uuid, decision text, reason text)": {
    roles: ["authenticated"],
    args: {
      request_id: "'d15c0000-0000-4000-8000-000000000907'",
      decision: "'refuse'",
      reason: "'A sample reason'",
    },
    agent: { refused: "not_permitted" },
    canary: { request_id: "'ca9a0000-0000-4000-8000-000000000401'" },
  },
  "public.decline_lead(lead_id uuid, reason text, explanation text)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000431'",
      reason: "'Family changed plans'",
      explanation: "'The family moved away'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.dismiss_sibling_fee_edit(lead_id uuid, reason text)": {
    roles: ["authenticated"],
    setup:
      "with g as (insert into public.sibling_groups (id, cause) values ('5b100000-0000-4000-8000-000000000302', 'sibling_link') returning id) insert into public.discount_requests (lead_id, kind, note, requested_by, state, decided_by, decided_at, group_id, fee_edit) select '1ead0000-0000-4000-8000-000000000431', 'sibling', 'A note', 'a1a1a1a1-0000-4000-8000-000000000001', 'granted', 'a1a1a1a1-0000-4000-8000-000000000001', now(), g.id, 'needed' from g",
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'", reason: "'A reason'" },
    agent: { refused: "not_permitted" },
  },
  "public.dismiss_notices(through bigint)": {
    roles: ["authenticated"],
    setup:
      // The sample caller is the Super Admin, whose record is frozen (#237),
      // so the notice is the audit row such a change would leave, written
      // directly: lifting the freeze would take a lock on all of
      // staff_members.
      "insert into public.audit_log (table_name, row_id, action, old_values, new_values, scope, actor_kind, actor_staff_id) values ('staff_members', '5a000000-0000-4000-8000-000000000002', 'update', '{\"active\": false}', '{\"active\": true}', 'staff_admin', 'staff', 'a1a1a1a1-0000-4000-8000-000000000002')",
    args: {
      through: "(select max(a.id) from public.audit_log a where public.is_notice_for(a, '5a000000-0000-4000-8000-000000000002'))",
    },
    agent: { refused: "not_staff" },
  },
  // The manual Sibling fee edit (#303).
  "public.edit_sibling_fee(lead_id uuid, value text, reason text, note text, request_id uuid)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000902'",
      value: "'ten'",
      reason: "'data_entry_correction'",
      note: "null",
      request_id: "gen_random_uuid()",
    },
    agent: { refused: "not_permitted" },
  },
  // The Sibling group explanation (#306).
  "public.explain_sibling_group(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "not_permitted" },
  },
  "public.expected_interview_amount(lead_id uuid, OUT amount integer, OUT discount_applied boolean)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "forbidden" },
  },
  "public.family_children(family_contact_id uuid)": {
    roles: ["authenticated"],
    args: { family_contact_id: "'c0c0c0c0-0000-4000-8000-000000000431'" },
    agent: { returns: [[]] },
  },
  // lead_family's children in classes the caller may not see (part 3a).
  "public.family_hidden_children(family_contact_id uuid)": {
    roles: ["authenticated"],
    args: { family_contact_id: "'c0c0c0c0-0000-4000-8000-000000000431'" },
    agent: { returns: [[]] },
  },
  "public.fee_band_of(class_name lead_class)": {
    roles: ["authenticated"],
    args: { class_name: "'STD 2'" },
    agent: { returns: ["primary_lower"] },
  },
  // Finishes a batch the full-permission sample staff member started.
  "public.finish_agent_invite_batch(batch_id uuid, stop_reason text)": {
    roles: ["authenticated"],
    setup:
      "insert into public.agent_invite_batches (id, started_by, daily_cap, staff_reserve, batch_limit, used_today, waiting, skipped_recent) values ('b7b7b7b7-0000-4000-8000-000000000192', '5a000000-0000-4000-8000-000000000002', 100, 20, 30, 0, 0, 0)",
    args: { batch_id: "'b7b7b7b7-0000-4000-8000-000000000192'", stop_reason: "'done'" },
    agent: { refused: "not_permitted" },
  },
  "public.find_family_by_phone(phone text, whatsapp text)": {
    roles: ["authenticated"],
    args: { phone: "'0700000101'", whatsapp: "null" },
    agent: { refused: "not_permitted" },
    canary: { phone: "'0799616001'" },
    canaryLookup: true,
  },
  "public.find_marketing_agent(typed_code text)": {
    roles: ["authenticated"],
    args: { typed_code: "'BJN-402'" },
    agent: { returns: [] },
  },
  "public.follow_up_date_needed()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [] },
  },
  "public.follow_up_overdue_count()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [0] },
  },
  "public.follow_up_queue(section text, page integer)": {
    roles: ["authenticated"],
    args: { section: "'overdue'", page: "1" },
    agent: { returns: [] },
  },
  "public.follow_up_queue_items(section text)": {
    roles: ["authenticated"],
    args: { section: "'overdue'" },
    agent: { returns: [] },
  },
  "public.follow_up_record_staff(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { returns: [] },
  },
  "public.group_invitation_family_count(link_year integer)": {
    roles: ["authenticated"],
    args: { link_year: "2027" },
    agent: { refused: "forbidden" },
  },
  "public.group_links()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "not_permitted" },
  },
  "public.has_permission(permission text)": {
    roles: ["authenticated"],
    args: { permission: "'leads.view'" },
    agent: { returns: [false] },
  },
  "public.home_activity(day date, row_offset integer, row_limit integer)": {
    roles: ["authenticated"],
    args: { day: "public.tanzania_today()", row_offset: "0", row_limit: "10" },
    // The day of the canary's discount request, a day of its own, so other
    // activity never pushes it off the page.
    canary: { day: "date '2026-11-02'", row_limit: "100" },
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  // The Activity log's steps (#431, #432, #433).
  "public.remind_discount_manager(request_id uuid)": {
    roles: ["authenticated"],
    args: { request_id: "'d15c0000-0000-4000-8000-000000000907'" },
    // The canary's Staff child request, not yet reminded today.
    canarySetup: "delete from public.discount_reminders where id = 'ca9a0000-0000-4000-8000-000000000c05'",
    canary: { request_id: "'ca9a0000-0000-4000-8000-000000000401'" },
    agent: { refused: "forbidden" },
  },
  "public.request_access(page text, needs text[])": {
    roles: ["authenticated"],
    // Admissions Staff ask for something their role lacks.
    args: { page: "'applicants'", needs: "array['agents.approve']" },
    agent: { refused: "forbidden" },
    staffCaller: "a1a1a1a1-0000-4000-8000-000000000003",
  },
  "public.sibling_proof_draft(request_id uuid)": {
    roles: ["authenticated"],
    setup: SIBLING_PROOF_SETUP,
    args: { request_id: "'d15c0000-0000-4000-8000-000000000433'" },
    canary: { request_id: "'ca9a0000-0000-4000-8000-000000000c03'" },
    agent: { refused: "forbidden" },
  },
  "public.record_sibling_proof_ask(request_id uuid, channel text, template_id text)": {
    roles: ["authenticated"],
    setup: SIBLING_PROOF_SETUP,
    args: { request_id: "'d15c0000-0000-4000-8000-000000000433'", channel: "'sms'", template_id: "'sms_sibling_proof_v1'" },
    canary: { request_id: "'ca9a0000-0000-4000-8000-000000000c03'" },
    agent: { refused: "forbidden" },
  },
  "public.record_fee_announcement(payment_id uuid, channel text, template_id text)": {
    roles: ["authenticated"],
    args: {
      payment_id:
        // A first payment that may still be announced: an open new student's,
        // recorded since announcing began, the child not yet announced.
        "(select sp.id from public.leads l join public.school_fee_payments sp on sp.id = public.first_school_fee_payment(l.id) where l.status <> 'Declined' and l.closure is null and not l.current_student and sp.recorded_at >= (select s.since from public.fee_announcements_start s) and not exists (select 1 from public.fee_announcements f where f.lead_id = l.id) order by l.id limit 1)",
      channel: "'copy'",
      template_id: "'fee_announcement_v1'",
    },
    agent: { refused: "forbidden" },
  },
  "public.home_admission_years()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "forbidden" },
  },
  "public.home_applications_by_day(from_day date, to_day date)": {
    roles: ["authenticated"],
    args: { from_day: "'2026-01-01'", to_day: "'2026-01-07'" },
    agent: { returns: [] },
  },
  "public.home_chart_counts(year integer)": {
    roles: ["authenticated"],
    args: { year: "2026" },
    agent: { refused: "forbidden" },
  },
  "public.home_interviews_by_day(from_day date, to_day date)": {
    roles: ["authenticated"],
    args: { from_day: "'2026-01-01'", to_day: "'2026-01-07'" },
    agent: { returns: [] },
  },
  "public.import_batch_importers(batch_ids uuid[])": {
    roles: ["authenticated"],
    args: {
      batch_ids: "array(select id from public.import_batches order by id limit 1)",
    },
    agent: { refused: "not_permitted" },
  },
  // Who marked a Conditional result's agreement signed, and when: leads.view.
  "public.interview_agreement(interview_id uuid)": {
    roles: ["authenticated"],
    args: { interview_id: "'1e7e0000-0000-4000-8000-000000000503'" },
    agent: { refused: "forbidden" },
  },
  // An applicant's assignee (prototype D7FoCbSoow7QWMMDAf1MVf v5): leads.assign,
  // and only staff the caller's role manages. Removing a missing assignee changes nothing.
  "public.assign_applicant(lead_id uuid, staff_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'", staff_id: "null" },
    agent: { refused: "not_permitted" },
  },
  // Who the caller may assign: nobody without leads.assign.
  "public.assignable_staff()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [] },
  },
  // An assignee's name, for staff with leads.view: null for anyone else.
  "public.assignee_name(staff_id uuid)": {
    roles: ["authenticated"],
    args: { staff_id: "'a1a1a1a1-0000-4000-8000-000000000003'" },
    agent: { returns: [null] },
  },
  // A year's assignees, read with the caller's row security: no rows for an agent.
  "public.assignee_names(enrollment_year integer)": {
    roles: ["authenticated"],
    args: { enrollment_year: "2027" },
    agent: { returns: [] },
  },
  "public.interview_discount()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [10000] },
  },
  "public.interview_registration_open(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "not_permitted" },
  },
  "public.interview_release_status(interview_ids uuid[])": {
    roles: ["authenticated"],
    args: {
      interview_ids: "array['1e7e0000-0000-4000-8000-000000000501']::uuid[]",
    },
    agent: { refused: "forbidden" },
  },
  "public.interview_release_status_of_year(enrollment_year integer, page_limit integer, page_offset integer)": {
    roles: ["authenticated"],
    args: { enrollment_year: "2027", page_limit: "1000", page_offset: "0" },
    agent: { refused: "forbidden" },
  },
  // Which of an unsaved Class and Day or boarding would end the enrolment (#827): leads.edit.
  "public.enrollment_change_ends(lead_id uuid, class_name text, day_or_boarding text)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'", class_name: "'STD 3'", day_or_boarding: "null" },
    agent: { refused: "not_permitted" },
  },
  // The same for many students, a file's changes (#828): leads.edit, and one in a school out of sight reads as gone.
  "public.enrollment_changes_end(changes jsonb)": {
    roles: ["authenticated"],
    args: { changes: `'[{"lead_id": "1ead0000-0000-4000-8000-000000000431", "class_name": "STD 3", "day_or_boarding": "Day"}]'::jsonb` },
    canary: { changes: `'[{"lead_id": "ca9a0000-0000-4000-8000-000000000001", "class_name": "FORM 3", "day_or_boarding": "Boarding"}]'::jsonb` },
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  // The Enrollments page (#825): leads.view; the money only with payments.view.
  "public.enrollment_year_counts()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "forbidden" },
  },
  "public.year_enrollments(schedule_year integer)": {
    roles: ["authenticated"],
    args: { schedule_year: "2027" },
    agent: { refused: "forbidden" },
  },
  // Its Export and Print (#826): the custodians, the phones only with leads.export.
  "public.enrollment_custodians(schedule_year integer, with_phones boolean)": {
    roles: ["authenticated"],
    args: { schedule_year: "2027", with_phones: "true" },
    agent: { refused: "forbidden" },
  },
  "public.interview_year_counts()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [] },
  },
  "public.interview_years()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [] },
  },
  "public.invite_staff_member(full_name text, email text, role_id uuid)": {
    roles: ["authenticated"],
    args: {
      full_name: "'Sample Person'",
      email: "'sample@example.test'",
      role_id: "(select id from public.roles where name = 'Admissions Staff')",
    },
    agent: { refused: "not_permitted" },
  },
  "public.invited_staff_members()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [] },
  },
  // Whether the caller manages staff on a role (#241): false for an agent.
  // Marking a Conditional result's agreement signed: agreements.mark. The
  // seeded Passed interview is made Conditional for the sample call.
  "public.mark_agreement_signed(interview_id uuid)": {
    roles: ["authenticated"],
    setup: "update public.interviews set result = 'Conditional' where id = '1e7e0000-0000-4000-8000-000000000503'",
    args: { interview_id: "'1e7e0000-0000-4000-8000-000000000503'" },
    agent: { refused: "not_permitted" },
  },
  "public.manages_role(role_id uuid)": {
    roles: ["authenticated"],
    args: { role_id: "(select id from public.roles where name = 'Admissions Staff')" },
    agent: { returns: [false] },
  },
  "public.is_active_staff()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [false] },
  },
  // Who last changed one table cell (#796): leads.view.
  "public.lead_cell_change(lead_id uuid, interview_id uuid, field text)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000503'",
      interview_id: "'1e7e0000-0000-4000-8000-000000000503'",
      field: "'interview_fee'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.lead_closure(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "not_permitted" },
  },
  "public.lead_count(agent marketing_agents)": {
    roles: ["authenticated"],
    args: {
      agent: "(select a from public.marketing_agents a where a.id = 'a4a4a4a4-0000-4000-8000-000000000002')",
    },
    agent: { returns: [0] },
  },
  "public.lead_discount_requests(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "not_permitted" },
  },
  "public.lead_sibling_requests(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "not_permitted" },
  },
  "public.lead_family(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "not_permitted" },
  },
  // Whether a page shows the student or No access (#621).
  "public.lead_access(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "forbidden" },
  },
  "public.re_application_access(re_application_id uuid)": {
    roles: ["authenticated"],
    setup: `${CURRENT_STUDENT_SETUP}; ${NAME_MATCH_SETUP}`,
    args: { re_application_id: "'2e000000-0000-4000-8000-000000000590'" },
    agent: { refused: "forbidden" },
  },
  "public.lead_group_invitation(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "forbidden" },
  },
  // audit.view alone (#237).
  // The newest release and the count (#237): leads.view.
  "public.latest_result_release(interview_id uuid)": {
    roles: ["authenticated"],
    args: { interview_id: "'1e7e0000-0000-4000-8000-000000000501'" },
    agent: { refused: "forbidden" },
  },
  "public.lead_history(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "forbidden" },
  },
  // When the lead's status last changed (#237): leads.view.
  "public.lead_status_since(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "forbidden" },
  },
  // When the details a Re-application compares last changed: leads.view.
  "public.lead_details_last_changed(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "forbidden" },
  },
  "public.lead_is_closed(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "forbidden" },
  },
  "public.lead_reopening_requests(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "not_permitted" },
  },
  "public.lead_school_fee(lead_id uuid, OUT enrollment_year integer, OUT band fee_band, OUT day_or_boarding day_or_boarding, OUT has_schedule boolean, OUT school_fee integer, OUT total_paid bigint, OUT balance bigint, OUT first_amount integer, OUT first_due date, OUT second_amount integer, OUT second_due date, OUT third_amount integer, OUT third_due date, OUT priority seat_priority, OUT priority_reached_on date, OUT enrolled_trigger text, OUT enrolled_on date, OUT enrolled_payment_type school_fee_payment_type, OUT enrolled_payment_amount integer, OUT band_fee integer, OUT discount text, OUT discount_percent integer, OUT pre_form_one boolean, OUT pre_form_one_offered boolean, OUT pre_form_one_applies boolean, OUT pre_form_one_fee integer, OUT pre_form_one_paid bigint, OUT pre_form_one_balance bigint)":
    {
      roles: ["authenticated"],
      args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
      agent: { refused: "forbidden" },
    },
  "public.lead_school_fee_payments(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "forbidden" },
  },
  "public.lead_next_step_inputs(lead_ids uuid[])": {
    roles: ["authenticated"],
    args: { lead_ids: "array['1ead0000-0000-4000-8000-000000000431']::uuid[]" },
    agent: { refused: "forbidden" },
  },
  "public.lead_seat_priorities(lead_ids uuid[])": {
    roles: ["authenticated"],
    args: { lead_ids: "array['1ead0000-0000-4000-8000-000000000431']::uuid[]" },
    agent: { refused: "forbidden" },
  },
  // The leads behind one Sibling follow-up count, for the Applicants list (#311).
  "public.leads_for_sibling_follow_up(kind text)": {
    roles: ["authenticated"],
    args: { kind: "'not_known'" },
    agent: { refused: "not_permitted" },
  },
  "public.leads_with_earlier_group_link(link_year integer)": {
    roles: ["authenticated"],
    args: { link_year: "2027" },
    agent: { returns: [] },
  },
  // "Sibling of" linking (#301).
  "public.link_sibling(lead_id uuid, sibling_of_lead_id uuid, father_full_name text, sibling_father_full_name text, answer text, spelling text)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000432'",
      sibling_of_lead_id: "'1ead0000-0000-4000-8000-000000000431'",
      father_full_name: "null",
      sibling_father_full_name: "null",
      answer: "null",
      spelling: "null",
    },
    agent: { refused: "not_permitted" },
  },
  "public.list_contact_staff()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "not_permitted" },
  },
  "public.mark_lead(lead_id uuid, mark text, reason text, note text)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000431'",
      mark: "'Inactive'",
      reason: "'Family requested closure'",
      note: "'A note'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.mark_re_application_reviewed(re_application_id uuid)": {
    roles: ["authenticated"],
    args: {
      re_application_id: "(select id from public.re_applications where reviewed_at is null order by id limit 1)",
    },
    agent: { refused: "not_permitted" },
  },
  "public.marketing_agent_approvers(agent_ids uuid[])": {
    roles: ["authenticated"],
    args: {
      agent_ids: "array['a4a4a4a4-0000-4000-8000-000000000002']::uuid[]",
    },
    agent: { refused: "not_permitted" },
  },
  "public.marketing_agent_status_notes(agent_ids uuid[])": {
    roles: ["authenticated"],
    args: {
      agent_ids: "array['a4a4a4a4-0000-4000-8000-000000000002']::uuid[]",
    },
    agent: { refused: "not_permitted" },
  },
  "public.my_agent_self_confirmed()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [false] },
  },
  "public.my_notices()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [] },
  },
  // #503 slice 4d-b: the signed-in agent's own code while it waits for the
  // office (Pending). The seeded agent is Approved, so it reads nothing.
  "public.my_pending_agent()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [] },
  },
  "public.normalize_phone(phone text)": {
    roles: ["authenticated"],
    args: { phone: "'0700000101'" },
    agent: { returns: ["+255700000101"] },
  },
  "public.normalize_referral_code(code text)": {
    roles: ["authenticated"],
    args: { code: "'BJN-402'" },
    agent: { returns: ["BJN-402"] },
  },
  "public.normalize_student_name(name text)": {
    roles: ["authenticated"],
    args: { name: "'Sample role'" },
    agent: { returns: ["sample role"] },
  },
  "public.open_follow_ups()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [] },
  },
  "public.pending_discount_requests()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "not_permitted" },
  },
  "public.pending_sibling_requests()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "not_permitted" },
  },
  "public.pending_reopening_request_count()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "not_permitted" },
  },
  "public.pending_reopening_requests()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "not_permitted" },
  },
  "public.preview_sibling_fee_edit(lead_id uuid, value text)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000902'", value: "'ten'" },
    agent: { refused: "not_permitted" },
  },
  // What granting a Sibling request would do, saved nothing (#310).
  "public.preview_sibling_grant(request_id uuid)": {
    roles: ["authenticated"],
    setup:
      "with g as (insert into public.sibling_groups (id, cause) values ('5b100000-0000-4000-8000-000000000310', 'sibling_link') returning id), m as (insert into public.sibling_group_members as m (lead_id, group_id, legacy, basis, cause, joined_at) select '1ead0000-0000-4000-8000-000000000431', g.id, false, 'request_needed', 'sibling_link', now() from g on conflict (lead_id) do update set group_id = excluded.group_id, legacy = false, basis = excluded.basis, cause = excluded.cause, joined_at = excluded.joined_at returning m.group_id) insert into public.discount_requests (id, lead_id, kind, note, requested_by, state, group_id) select 'd15c0000-0000-4000-8000-000000000310', '1ead0000-0000-4000-8000-000000000431', 'sibling', 'A note', 'a1a1a1a1-0000-4000-8000-000000000001', 'pending', m.group_id from m",
    args: { request_id: "'d15c0000-0000-4000-8000-000000000310'" },
    canary: { request_id: "'ca9a0000-0000-4000-8000-000000000c03'" },
    agent: { refused: "not_permitted" },
  },
  // What saving a father's name would do, unsaved (#421): leads.edit.
  "public.preview_father_name_change(lead_id uuid, father_full_name text)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'", father_full_name: "'SAMPLE FATHER NAME'" },
    agent: { refused: "not_permitted" },
  },
  // The School fee an unsaved Class or Day or boarding would give (#796):
  // leads.view, the amounts with payments.view.
  "public.preview_lead_fee(lead_id uuid, class_name text, day_or_boarding text)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'", class_name: "'STD 3'", day_or_boarding: "null" },
    agent: { refused: "not_permitted" },
  },
  "public.preview_school_fee_payment(lead_id uuid, payment_type text, amount numeric, paid_on date)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000902'",
      payment_type: "'first_instalment'",
      amount: "100000",
      paid_on: "current_date",
    },
    agent: { refused: "not_permitted" },
  },
  "public.raise_reopening_request(lead_id uuid, reason text, source text)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000006'",
      reason: "'A sample reason'",
      source: "'lead'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.re_application_reviewers(re_application_ids uuid[])": {
    roles: ["authenticated"],
    args: {
      re_application_ids: "array(select id from public.re_applications order by id limit 1)",
    },
    agent: { refused: "not_permitted" },
  },
  "public.reactivate_staff_member(staff_id uuid)": {
    roles: ["authenticated"],
    args: { staff_id: "'a1a1a1a1-0000-4000-8000-000000000005'" },
    agent: { refused: "not_permitted" },
  },
  "public.prepare_agent_invite(agent_id uuid, expected_email text, batch_id uuid)": {
    roles: ["authenticated"],
    setup: "update public.marketing_agents set email = 'surface-invite@example.test' where id = 'a4a4a4a4-0000-4000-8000-000000000002'",
    args: {
      agent_id: "'a4a4a4a4-0000-4000-8000-000000000002'",
      expected_email: "'surface-invite@example.test'",
      batch_id: "null",
    },
    agent: { refused: "not_permitted" },
  },
  "public.prepare_staff_reset(staff_id uuid, hourly_budget integer)": {
    roles: ["authenticated"],
    args: { staff_id: "'a1a1a1a1-0000-4000-8000-000000000003'", hourly_budget: "1000000" },
    agent: { refused: "not_permitted" },
  },
  "public.record_action(kind text, lead_id uuid, details jsonb)": {
    roles: ["authenticated"],
    args: {
      kind: "'invite_sent'",
      lead_id: "'1ead0000-0000-4000-8000-000000000431'",
      details: "'{}'::jsonb",
    },
    // A kind about a lead, which the canary's staff member may record.
    canary: { kind: "'applicant_assigned'" },
    agent: { refused: "not_permitted" },
  },
  // The result of an invite attempt the Manager started.
  "public.record_agent_invite(attempt_id uuid, result text, error_code text)": {
    roles: ["authenticated"],
    setup:
      "insert into public.agent_events (id, agent_id, kind, result, email, created_by) values ('e7e7e7e7-0000-4000-8000-000000000192', 'a4a4a4a4-0000-4000-8000-000000000002', 'invite', 'started', 'surface-invite@example.test', '5a000000-0000-4000-8000-000000000002')",
    args: { attempt_id: "'e7e7e7e7-0000-4000-8000-000000000192'", result: "'sent'", error_code: "null" },
    agent: { refused: "not_permitted" },
  },
  "public.record_follow_up(lead_id uuid, follow_up_id uuid, comment text, method text, contacted_by uuid, contacted_at timestamp with time zone, outcome text, next_due_on date, next_note text, decline_reason text, decline_note text)":
    {
      roles: ["authenticated"],
      args: {
        lead_id: "'1ead0000-0000-4000-8000-000000000002'",
        follow_up_id: "'f0110000-0000-4000-8000-000000000002'",
        comment: "'Called the family'",
        method: "'Phone call'",
        contacted_by: "'a1a1a1a1-0000-4000-8000-000000000003'",
        contacted_at: "now()",
        outcome: "'next_date'",
        next_due_on: "current_date + 7",
        next_note: "null",
        decline_reason: "null",
        decline_note: "null",
      },
      agent: { refused: "not_permitted" },
    },
  "public.record_interview_result(interview_id uuid, interviewed_on date, outcome text, score numeric)": {
    roles: ["authenticated"],
    args: {
      interview_id: "'1e7e0000-0000-4000-8000-000000000501'",
      interviewed_on: "current_date",
      outcome: "'Passed'",
      score: "75",
    },
    agent: { refused: "not_permitted" },
  },
  "public.record_school_fee_payment(lead_id uuid, payment_type text, amount numeric, paid_on date, request_id uuid, expected_case text, expected_loser_lead_id uuid)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000902'",
      payment_type: "'first_instalment'",
      amount: "100000",
      paid_on: "current_date",
      request_id: "'00000000-0000-4000-8000-000000000188'",
      expected_case: "null",
      expected_loser_lead_id: "null",
    },
    agent: { refused: "not_permitted" },
  },
  "public.record_visit(lead_id uuid, visited_on date)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000431'",
      visited_on: "current_date",
    },
    agent: { refused: "not_permitted" },
  },
  "public.recreate_marketing_agent(agent_id uuid, full_name text, phone text, whatsapp text, email text, reason text)": {
    roles: ["authenticated"],
    args: {
      agent_id: "'a4a4a4a4-0000-4000-8000-000000000002'",
      full_name: "'Sample Person'",
      phone: "'0700000101'",
      whatsapp: "null",
      email: "'sample@example.test'",
      reason: "'A sample reason'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.register_for_interview(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "not_permitted" },
  },
  // The New Student form's one save (#304).
  "public.register_students(visited_on date, people jsonb, students jsonb)": {
    roles: ["authenticated"],
    args: {
      visited_on: "current_date",
      people: `'[{"first_name": "Sample", "middle_name": "Api", "last_name": "Parent", "phone": "0689999001"}]'::jsonb`,
      students: `jsonb_build_array(jsonb_build_object(
        'first_name', 'Sample', 'father_first', 'Pupil', 'father_middle', 'Api', 'father_last', 'Surface',
        'class_name', 'KG 1', 'enrollment_year', extract(year from public.tanzania_today())::int + 1,
        'day_or_boarding', 'Day', 'custodian', jsonb_build_object('person', 1, 'relationship', 'Mother')))`,
    },
    // A new primary child on the canary's family, with its father's name: the
    // Super Admin is asked whether it shares the canary's father; the
    // primary-only staff member isn't (part 3a). The brother takes another
    // father's name, so the match is the canary.
    canarySetup: "update public.leads set father_full_name = 'OMARI ALLY KANARI' where id = 'b5b50000-0000-4000-8000-000000000616'",
    canary: {
      people: `'[{"contact_id": "c0c00616-0000-4000-8000-000000000001"}]'::jsonb`,
      students: `jsonb_build_array(jsonb_build_object(
        'first_name', 'Neema', 'father_first', 'Hamisi', 'father_middle', 'Juma', 'father_last', 'Kanari',
        'class_name', 'KG 1', 'enrollment_year', extract(year from public.tanzania_today())::int + 1,
        'day_or_boarding', 'Day', 'custodian', jsonb_build_object('person', 1, 'relationship', 'Mother')))`,
    },
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  // Check-in of an Admission form family (#305).
  // Other tests create leads with random Admission Numbers, so the sample's
  // lead takes one no lead holds (#443).
  "public.complete_admission_visit(visited_on date, people jsonb, students jsonb)": {
    roles: ["authenticated"],
    setup:
      "insert into public.guardian_contacts (id, full_name, phone, origin) values ('c0a70000-0000-4000-8000-000000000305', 'Sample Form Parent', public.normalize_phone('0689999002'), 'admission_form'); " +
      "insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship) select '1ead0000-0000-4000-8000-000000000305', free.number, 'Sample Pupil Surface', 'KG 1', extract(year from public.tanzania_today())::int + 1, 'Day', 'Applied', 'c0a70000-0000-4000-8000-000000000305', 'Mother' from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free; " +
      "insert into public.admission_submissions (submission_key, payload_hash, child_count, contact_id, outcomes) select '5b305000-0000-4000-8000-000000000305', repeat('a', 64), 1, 'c0a70000-0000-4000-8000-000000000305', jsonb_build_object('0', jsonb_build_object('result', 'created', 'lead_id', l.id, 'admission_number', l.admission_number)) from public.leads l where l.id = '1ead0000-0000-4000-8000-000000000305'",
    args: {
      visited_on: "current_date",
      people: `'[{"contact_id": "c0a70000-0000-4000-8000-000000000305"}]'::jsonb`,
      students: `jsonb_build_array(jsonb_build_object(
        'lead_id', '1ead0000-0000-4000-8000-000000000305',
        'first_name', 'Sample', 'father_first', 'Pupil', 'father_middle', 'Api', 'father_last', 'Surface',
        'custodian', jsonb_build_object('person', 1, 'relationship', 'Mother')))`,
    },
    canarySetup: "insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship) select 'ca9a0000-0000-4000-8000-000000000d01', free.number, 'ZURI ZZCANARY HAMISI', 'FORM 1', extract(year from public.tanzania_today())::int + 1, 'Day', 'Applied', 'c0c00616-0000-4000-8000-000000000001', 'Mother' from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free; insert into public.admission_submissions (submission_key, payload_hash, child_count, contact_id, outcomes) select 'ca9a0000-0000-4000-8000-000000000d02', repeat('c', 64), 1, 'c0c00616-0000-4000-8000-000000000001', jsonb_build_object('0', jsonb_build_object('result', 'created', 'lead_id', l.id, 'admission_number', l.admission_number)) from public.leads l where l.id = 'ca9a0000-0000-4000-8000-000000000d01'",
    canary: {
      people: `'[{"contact_id": "c0c00616-0000-4000-8000-000000000001"}]'::jsonb`,
      students: `jsonb_build_array(jsonb_build_object(
        'lead_id', 'ca9a0000-0000-4000-8000-000000000d01',
        'first_name', 'Zuri', 'father_first', 'Zzcanary', 'father_middle', 'Juma', 'father_last', 'Hamisi',
        'previous_school', jsonb_build_object('not_known', true),
        'custodian', jsonb_build_object('person', 1, 'relationship', 'Mother')))`,
    },
    agent: { refused: "not_permitted" },
  },
  "public.reject_family_match(lead_id uuid, expected_lead_ids uuid[])": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000049'",
      expected_lead_ids: "array['1ead0000-0000-4000-8000-000000000049', '1ead0000-0000-4000-8000-000000000050']::uuid[]",
    },
    agent: { refused: "not_permitted" },
  },
  "public.reject_reopening_request(request_id uuid, reason text)": {
    roles: ["authenticated"],
    args: {
      request_id: "'5e0e0000-0000-4000-8000-000000000911'",
      reason: "'A sample reason'",
    },
    agent: { refused: "not_permitted" },
    canary: { request_id: "'ca9a0000-0000-4000-8000-000000000901'" },
  },
  "public.release_result(interview_id uuid, channel text)": {
    roles: ["authenticated"],
    args: {
      interview_id: "'1e7e0000-0000-4000-8000-000000000601'",
      channel: "'whatsapp'",
    },
    agent: { refused: "forbidden" },
  },
  "public.rename_role(role_id uuid, name text)": {
    roles: ["authenticated"],
    args: {
      role_id: "(select id from public.roles where name = 'Admissions Staff')",
      name: "'Sample role'",
    },
    agent: { refused: "forbidden" },
  },
  "public.reactivate_role(role_id uuid)": {
    roles: ["authenticated"],
    setup: "insert into public.roles (id, name, retired) values ('b0b0b0b0-0000-4000-8000-000000000241', 'Sample retired role', true)",
    args: { role_id: "'b0b0b0b0-0000-4000-8000-000000000241'" },
    agent: { refused: "forbidden" },
  },
  "public.request_discount(lead_id uuid, kind text, note text, request_id uuid)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000431'",
      kind: "'staff_child'",
      note: "'A note'",
      request_id: "'00000000-0000-4000-8000-000000000188'",
    },
    agent: { refused: "not_permitted" },
  },  "public.request_sibling_discount(lead_id uuid, note text, request_id uuid, sibling_of_lead_id uuid)": {
    roles: ["authenticated"],
    setup: "with g as (insert into public.sibling_groups (id, cause) values ('5b100000-0000-4000-8000-000000000302', 'sibling_link') returning id) insert into public.sibling_group_members as m (lead_id, group_id, legacy, basis, cause, joined_at) select '1ead0000-0000-4000-8000-000000000431', g.id, false, 'request_needed', 'sibling_link', now() from g on conflict (lead_id) do update set group_id = excluded.group_id, legacy = false, basis = excluded.basis, cause = excluded.cause, joined_at = excluded.joined_at",
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000431'",
      note: "'A note'",
      request_id: "'00000000-0000-4000-8000-000000000302'",
      sibling_of_lead_id: "null",
    },
    agent: { refused: "not_permitted" },
  },

  "public.resendable_invite(staff_id uuid)": {
    roles: ["authenticated"],
    args: { staff_id: "'a1a1a1a1-0000-4000-8000-000000000007'" },
    agent: { refused: "not_permitted" },
  },
  // A result SMS's place in the day's budget, for staff with results.send.
  "public.reserve_result_sms(interview_id uuid, parts integer, expected_result interview_result, expected_score numeric, seen_releases integer, expected_phone text)": {
    roles: ["authenticated"],
    args: {
      interview_id: "'1e7e0000-0000-4000-8000-000000000601'",
      parts: "2",
      expected_result: "'Passed'",
      expected_score: "82",
      seen_releases: "null",
      expected_phone: "null",
    },
    agent: { refused: "forbidden" },
  },
  "public.result_ready_to_send(interviews)": {
    roles: ["authenticated"],
    args: {
      $1: "(select i from public.interviews i where i.id = '1e7e0000-0000-4000-8000-000000000501')",
    },
    agent: { refused: "forbidden" },
    canary: { $1: "(select i from public.interviews i where i.id = 'ca9a0000-0000-4000-8000-000000000101')" },
  },
  "public.result_release_state(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "forbidden" },
  },
  // Every release: the Super Admin's alone (#237).
  "public.result_releases(interview_id uuid)": {
    roles: ["authenticated"],
    args: { interview_id: "'1e7e0000-0000-4000-8000-000000000501'" },
    agent: { refused: "forbidden" },
  },
  // How many of today's SMS are left, for sending many results (screen 5).
  "public.result_sms_budget()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "forbidden" },
  },
  "public.retire_role(role_id uuid)": {
    roles: ["authenticated"],
    setup: "insert into public.roles (id, name) values ('b0b0b0b0-0000-4000-8000-000000000188', 'Sample role')",
    args: {
      role_id: "'b0b0b0b0-0000-4000-8000-000000000188'",
    },
    agent: { refused: "forbidden" },
  },
  // Saving the standard table's cells (#796): each group with today's
  // permission (leads.edit, interviews.record, interview_payments.record).
  "public.save_lead_cells(lead_id uuid, interview_id uuid, changes jsonb)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000501'",
      interview_id: "'1e7e0000-0000-4000-8000-000000000501'",
      changes: '\'[{"field": "day_or_boarding", "from": "Day", "to": "Boarding"}]\'::jsonb',
    },
    agent: { refused: "not_permitted" },
  },
  // The Enrollments table's save (#827): leads.edit.
  "public.save_enrollment_cells(lead_id uuid, changes jsonb)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000501'",
      changes: '\'[{"field": "day_or_boarding", "from": "Day", "to": "Boarding"}]\'::jsonb',
    },
    agent: { refused: "not_permitted" },
  },
  "public.save_fee_schedule(schedule_year integer, amounts jsonb)": {
    roles: ["authenticated"],
    args: {
      schedule_year: "2027",
      amounts:
        '\'{"bands": {"nursery": {"day_fee": 1100000, "boarding_fee": 3000000}, "primary_lower": {"day_fee": 2000000, "boarding_fee": 3000000}, "primary_upper": {"day_fee": 2100000, "boarding_fee": 3300000}, "secondary": {"day_fee": 2800000, "boarding_fee": 4300000}}, "first_share": 40, "second_share": 40, "third_share": 20, "first_due": "2026-11-01", "second_due": "2027-04-01", "third_due": "2027-06-01", "minimum_deposit": 300000, "pre_form_one_day_fee": 450000, "pre_form_one_boarding_fee": 580000}\'::jsonb',
    },
    agent: { refused: "not_permitted" },
  },
  "public.schedule_follow_up(lead_id uuid, due_on date, note text)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000431'",
      due_on: "current_date + 7",
      note: "'A note'",
    },
    agent: { refused: "not_permitted" },
  },
  // The Sibling counts (#306).
  "public.sibling_fee_counts(year integer)": {
    roles: ["authenticated"],
    args: { year: "null" },
    agent: { refused: "not_permitted" },
  },
  // Whether the full payer's fee ties with a sibling's (#310).
  "public.sibling_full_payer_tie(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "not_permitted" },
  },
  "public.sibling_lead_counts(year integer)": {
    roles: ["authenticated"],
    args: { year: "null" },
    agent: { refused: "not_permitted" },
  },
  "public.sibling_request_counts(year integer)": {
    roles: ["authenticated"],
    args: { year: "null" },
    agent: { refused: "not_permitted" },
  },
  // Each listed lead's Sibling discount tag, for the Applicants list (#311).
  "public.sibling_list_tags(lead_ids uuid[])": {
    roles: ["authenticated"],
    args: { lead_ids: "array['1ead0000-0000-4000-8000-000000000431']::uuid[]" },
    agent: { refused: "not_permitted" },
  },
  // Seats per stream (#449): named since the activation migration, the same for everyone.
  "public.seat_mode()": {
    roles: ["authenticated"],
    args: {},
    agent: { anyAnswer: "How the school counts seats, legacy or named: one setting for the whole school, no staff data." },
  },
  // Streams (#449): academic_years.manage. The mode is named since the
  // activation migration, and the seeded 2027 has streams (FORM 1 A among them).
  "public.open_stream(schedule_year integer, class lead_class, label text, takes stream_takes, seats integer, request_id uuid)": {
    roles: ["authenticated"],
    args: {
      schedule_year: "2027",
      class: "'FORM 1'",
      label: "'Z'",
      takes: "'Mixed'",
      seats: "1",
      request_id: "'5a5a0000-0000-4000-8000-000000000449'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.edit_stream(stream_id uuid, label text, seats integer)": {
    roles: ["authenticated"],
    setup:
      "insert into public.streams (id, enrollment_year, class_name, label, takes, seats, position) values ('5a5a0000-0000-4000-8000-000000000450', 2027, 'FORM 1', 'Z', 'Mixed', 1, 99)",
    args: { stream_id: "'5a5a0000-0000-4000-8000-000000000450'", label: "'Y'", seats: "2" },
    agent: { refused: "not_permitted" },
  },
  // Who a stream takes (owner 2026-11-26): academic_years.manage changes it
  // and reads the children placed in each stream.
  "public.change_stream(stream_id uuid, label text, seats integer, takes stream_takes, open_takes stream_takes, open_label text, open_seats integer, open_request uuid, raise_stream uuid, raise_seats integer)":
    {
      roles: ["authenticated"],
      setup:
        "insert into public.streams (id, enrollment_year, class_name, label, takes, seats, position) values ('5a5a0000-0000-4000-8000-000000000451', 2027, 'FORM 1', 'Z', 'Mixed', 1, 99)",
      args: {
        stream_id: "'5a5a0000-0000-4000-8000-000000000451'",
        label: "'Z'",
        seats: "2",
        takes: "'Boys'",
        open_takes: "null",
        open_label: "null",
        open_seats: "null",
        open_request: "null",
        raise_stream: "null",
        raise_seats: "null",
      },
      // The canary, a girl, seated in a Mixed FORM 2 stream that now takes boys:
      // the answer names the students it moves.
      canarySetup: "update public.leads set gender = 'Girl' where id = 'ca9a0000-0000-4000-8000-000000000001'; insert into public.streams (id, enrollment_year, class_name, label, takes, seats, position) values ('5a5a0616-0000-4000-8000-000000000001', 2027, 'FORM 2', 'Z', 'Mixed', 1, 50); update public.seat_placements set stream_id = '5a5a0616-0000-4000-8000-000000000001', waiting_since = null, waiting_xid = null, waiting_year = null, waiting_class = null where lead_id = 'ca9a0000-0000-4000-8000-000000000001'",
      canary: { stream_id: "'5a5a0616-0000-4000-8000-000000000001'", seats: "1" },
      canaryLookup: true,
      agent: { refused: "not_permitted" },
    },
  "public.waiting_access_requests()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [] },
  },
  "public.year_stream_children(schedule_year integer)": {
    roles: ["authenticated"],
    args: { schedule_year: "2027" },
    canarySetup: "insert into public.streams (id, enrollment_year, class_name, label, takes, seats, position) values ('5a5a0616-0000-4000-8000-000000000001', 2027, 'FORM 2', 'Z', 'Mixed', 1, 50); update public.seat_placements set stream_id = '5a5a0616-0000-4000-8000-000000000001', waiting_since = null, waiting_xid = null, waiting_year = null, waiting_class = null where lead_id = 'ca9a0000-0000-4000-8000-000000000001'",
    agent: { refused: "not_permitted" },
  },
  // Deleting an empty stream (owner 2026-11-26): academic_years.manage; the
  // names of deleted streams for a child's history: payments.view.
  "public.delete_stream(stream_id uuid)": {
    roles: ["authenticated"],
    setup:
      "insert into public.streams (id, enrollment_year, class_name, label, takes, seats, position) values ('5a5a0000-0000-4000-8000-000000000452', 2027, 'FORM 1', 'Z', 'Mixed', 1, 99)",
    args: { stream_id: "'5a5a0000-0000-4000-8000-000000000452'" },
    agent: { refused: "not_permitted" },
  },
  // Delete records 3/4 (#647): records.delete with the kind's own
  // permission. The samples are dry runs, which change nothing.
  "public.delete_marketing_agent(agent_id uuid, reason text, confirm text, dry_run boolean)": {
    roles: ["authenticated"],
    args: { agent_id: "'a4a4a4a4-0000-4000-8000-000000000002'", reason: "null", confirm: "null", dry_run: "true" },
    agent: { refused: "not_permitted" },
  },
  "public.delete_promo_code(promo_code_id uuid, reason text, confirm text, dry_run boolean)": {
    roles: ["authenticated"],
    setup: "insert into public.promo_codes (id, code, name, amount) values ('9c000000-0000-4000-8000-000000000647', 'SAMPLE647', 'Sample promo', 5000)",
    args: { promo_code_id: "'9c000000-0000-4000-8000-000000000647'", reason: "null", confirm: "null", dry_run: "true" },
    agent: { refused: "not_permitted" },
  },
  "public.delete_fee_schedule(fee_schedule_id uuid, reason text, confirm text, dry_run boolean)": {
    roles: ["authenticated"],
    args: { fee_schedule_id: "(select id from public.fee_schedules where enrollment_year = 2027)", reason: "null", confirm: "null", dry_run: "true" },
    agent: { refused: "not_permitted" },
  },
  "public.delete_group_link(group_link_id uuid, reason text, confirm text, dry_run boolean)": {
    roles: ["authenticated"],
    setup:
      "insert into public.whatsapp_group_links (id, enrollment_year, url, set_by) values ('9e000000-0000-4000-8000-000000000647', 2998, 'https://chat.whatsapp.com/Sample647', 'a1a1a1a1-0000-4000-8000-000000000001')",
    args: { group_link_id: "'9e000000-0000-4000-8000-000000000647'", reason: "null", confirm: "null", dry_run: "true" },
    agent: { refused: "not_permitted" },
  },
  "public.deleted_stream_names(ids uuid[])": {
    roles: ["authenticated"],
    args: { ids: "array['5a5a0000-0000-4000-8000-000000000452']::uuid[]" },
    agent: { refused: "not_permitted" },
  },
  // Streams, slice 4b (#449): payments.view reads; a request for a child
  // also needs leads.view; the outlook needs both.
  "public.year_streams(schedule_year integer)": {
    roles: ["authenticated"],
    args: { schedule_year: "2027" },
    agent: { refused: "not_permitted" },
  },
  "public.lead_seat_outlook(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "forbidden" },
  },
  // The seat map (#581): one stream's seats desk by desk; payments.view, names only with leads.view.
  "public.stream_seats(stream_id uuid)": {
    roles: ["authenticated"],
    setup:
      "insert into public.streams (id, enrollment_year, class_name, label, takes, seats, position) values ('5a5a0000-0000-4000-8000-000000000581', 2027, 'FORM 1', 'Z', 'Mixed', 1, 99)",
    args: { stream_id: "'5a5a0000-0000-4000-8000-000000000581'" },
    canarySetup: "insert into public.streams (id, enrollment_year, class_name, label, takes, seats, position) values ('5a5a0616-0000-4000-8000-000000000001', 2027, 'FORM 2', 'Z', 'Mixed', 1, 50); update public.seat_placements set stream_id = '5a5a0616-0000-4000-8000-000000000001', waiting_since = null, waiting_xid = null, waiting_year = null, waiting_class = null where lead_id = 'ca9a0000-0000-4000-8000-000000000001'",
    canary: { stream_id: "'5a5a0616-0000-4000-8000-000000000001'" },
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  // Who keeps a seat (#590, C1a): a call about an orange or a lost seat needs
  // follow_ups.record; Follow-ups' two lists need leads.view.
  "public.record_seat_call(lead_id uuid, kind text, outcome text, promised_on date, note text, request_id uuid)": {
    roles: ["authenticated"],
    setup: ORANGE_SEAT_SETUP,
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000590'",
      kind: "'orange'",
      outcome: "'no_date'",
      promised_on: "null",
      note: "null",
      request_id: "'5a5a0000-0000-4000-8000-000000000591'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.seat_call_queue()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "not_permitted" },
  },
  // Refunds (#590, C1c): recorded and reviewed by staff who record payments;
  // read by staff who view payments.
  "public.record_school_fee_refund(lead_id uuid, amount numeric, refunded_on date, note text, request_id uuid)": {
    roles: ["authenticated"],
    setup: LOST_SEAT_SETUP,
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000902'",
      amount: "100000",
      refunded_on: "current_date",
      note: "null",
      request_id: "'5a5a0000-0000-4000-8000-000000000592'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.preview_school_fee_refund(lead_id uuid, amount numeric, refunded_on date)": {
    roles: ["authenticated"],
    setup: LOST_SEAT_SETUP,
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000902'", amount: "100000", refunded_on: "current_date" },
    agent: { refused: "not_permitted" },
  },
  "public.lead_school_fee_refunds(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000902'" },
    agent: { refused: "forbidden" },
  },
  // Delete records 2/4 (#646): a student and everything about them, one
  // audit line; records.delete, which only the Super Admin gives.
  "public.delete_student(lead_id uuid, reason text, confirm text, dry_run boolean)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000902'",
      reason: "'Entered twice'",
      confirm: "(select student_name from public.leads where id = '1ead0000-0000-4000-8000-000000000902')",
      dry_run: "false",
    },
    agent: { refused: "not_permitted" },
  },
  // Slice 5c: Reports’ seats by stream, counts only; payments.view.
  "public.year_seat_figures(schedule_year integer)": {
    roles: ["authenticated"],
    args: { schedule_year: "2027" },
    agent: { refused: "not_permitted" },
  },
  // Slice 5b: what a Boy or girl correction does to a seat; leads.view and leads.edit.
  "public.lead_gender_outlook(lead_id uuid, gender student_gender)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'", gender: "'Girl'" },
    agent: { refused: "forbidden" },
  },
  "public.request_stream(lead_id uuid, schedule_year integer, class lead_class, need stream_takes)": {
    roles: ["authenticated"],
    // FORM 2 has no seeded stream: its only one, made here, has no seat, so
    // the class is full and may be asked for.
    setup:
      "insert into public.streams (enrollment_year, class_name, label, takes, seats, position) values (2027, 'FORM 2', 'Z', 'Mixed', 0, 99)",
    args: { lead_id: "null", schedule_year: "2027", class: "'FORM 2'", need: "null" },
    agent: { refused: "not_permitted" },
  },
  // Current students (#581): current_students.manage. Each call's student is
  // made here, on the import's path, in a year with no schedule and no streams.
  "public.remove_current_student(lead_id uuid)": {
    roles: ["authenticated"],
    setup: CURRENT_STUDENT_SETUP,
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000581'" },
    agent: { refused: "not_permitted" },
  },
  "public.move_current_student(lead_id uuid, class_name text)": {
    roles: ["authenticated"],
    setup: CURRENT_STUDENT_SETUP,
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000581'", class_name: "'STD 4'" },
    agent: { refused: "not_permitted" },
  },
  // Add a parent (#581, B3): leads.edit, on a current student with none.
  "public.add_current_student_parent(lead_id uuid, full_name text, phone text)": {
    roles: ["authenticated"],
    setup: CURRENT_STUDENT_SETUP,
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000581'", full_name: "'SAMPLE PARENT'", phone: "'0712000581'" },
    agent: { refused: "not_permitted" },
  },
  // The re-application of a current student (#590): leads.edit.
  "public.apply_re_application_parent(re_application_id uuid)": {
    roles: ["authenticated"],
    setup: `${CURRENT_STUDENT_SETUP}; ${NAME_MATCH_SETUP}`,
    args: { re_application_id: "'2e000000-0000-4000-8000-000000000590'" },
    agent: { refused: "not_permitted" },
  },
  // Apply on the Father's full name row (#421): leads.edit.
  "public.apply_re_application_father(re_application_id uuid, father_name_answer text, father_name_spelling text)": {
    roles: ["authenticated"],
    setup: `${CURRENT_STUDENT_SETUP}; ${NAME_MATCH_SETUP}; update public.re_applications set father_full_name = 'SAMPLE FATHER NAME', differing_fields = array['father_full_name'] where id = '2e000000-0000-4000-8000-000000000590'`,
    args: { re_application_id: "'2e000000-0000-4000-8000-000000000590'", father_name_answer: "null", father_name_spelling: "null" },
    agent: { refused: "not_permitted" },
  },
  "public.re_application_not_this_child(re_application_id uuid)": {
    roles: ["authenticated"],
    setup: `${CURRENT_STUDENT_SETUP}; ${NAME_MATCH_SETUP}`,
    args: { re_application_id: "'2e000000-0000-4000-8000-000000000590'" },
    agent: { refused: "not_permitted" },
  },
  // The import of current students (#581): current_students.manage.
  "public.check_current_student_import(schedule_year integer, rows jsonb)": {
    roles: ["authenticated"],
    args: { schedule_year: String(currentAdmissionYear()), rows: CURRENT_STUDENT_ROW() },
    // The canary's secondary current student, by last year's class and name.
    canarySetup: `insert into public.import_batches (id, kind, file_name, imported_by, row_count, created_count, updated_count, skipped_count) values ('ca9a0000-0000-4000-8000-000000000e01', 'current_students', 'canary.xlsx', 'a1a1a1a1-0000-4000-8000-000000000001', 1, 1, 0, 0); select set_config('app.current_student_path', 'import', true); insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, current_student, moved_up_from_class, imported_name_key, import_batch_id) select 'ca9a0000-0000-4000-8000-000000000e02', free.number, 'ZAHRA ZZCANARY HAMISI', 'FORM 3', ${currentAdmissionYear()}, 'Day', 'Interviewed', true, 'FORM 2', 'zahra zzcanary hamisi', 'ca9a0000-0000-4000-8000-000000000e01' from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free; select set_config('app.current_student_path', '', true)`,
    canary: {
      schedule_year: String(currentAdmissionYear()),
      rows: `jsonb_build_array(jsonb_build_object(
        'sheet_row', 2, 'class', 'FORM 2', 'stream', null, 'first_name', 'Zahra', 'middle_name', 'Zzcanary', 'last_name', 'Hamisi',
        'gender', 'Girl', 'day_or_boarding', null, 'parent_name', null, 'parent_phone', null))`,
    },
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  "public.confirm_current_student_import(schedule_year integer, file_name text, row_count integer, rows jsonb)": {
    roles: ["authenticated"],
    args: {
      schedule_year: String(currentAdmissionYear()),
      file_name: "'current students.xlsx'",
      row_count: "1",
      rows: CURRENT_STUDENT_ROW(
        ", 'expected', jsonb_build_object('verdict', 'create', 'class_name', 'STD 4', 'label', null, 'family_row', null, 'family', null)",
      ),
    },
    // The canary's secondary current student, expected new: the row's class
    // is one the caller may not see, so the answer says it changed to a
    // refused class, as for any FORM row, and names no student.
    canarySetup: `insert into public.import_batches (id, kind, file_name, imported_by, row_count, created_count, updated_count, skipped_count) values ('ca9a0000-0000-4000-8000-000000000e01', 'current_students', 'canary.xlsx', 'a1a1a1a1-0000-4000-8000-000000000001', 1, 1, 0, 0); select set_config('app.current_student_path', 'import', true); insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, current_student, moved_up_from_class, imported_name_key, import_batch_id) select 'ca9a0000-0000-4000-8000-000000000e02', free.number, 'ZAHRA ZZCANARY HAMISI', 'FORM 3', ${currentAdmissionYear()}, 'Day', 'Interviewed', true, 'FORM 2', 'zahra zzcanary hamisi', 'ca9a0000-0000-4000-8000-000000000e01' from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free; select set_config('app.current_student_path', '', true)`,
    canary: {
      rows: `jsonb_build_array(jsonb_build_object(
        'sheet_row', 2, 'class', 'FORM 2', 'stream', null, 'first_name', 'Zahra', 'middle_name', 'Zzcanary', 'last_name', 'Hamisi',
        'gender', 'Girl', 'day_or_boarding', null, 'parent_name', null, 'parent_phone', null,
        'expected', jsonb_build_object('verdict', 'create', 'class_name', 'FORM 3', 'label', null, 'family_row', null, 'family', null)))`,
    },
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  "public.withdraw_current_student_import(batch_id uuid)": {
    roles: ["authenticated"],
    setup: CURRENT_STUDENT_IMPORT_SETUP,
    args: { batch_id: "'1b000000-0000-4000-8000-000000000581'" },
    canarySetup: "insert into public.import_batches (id, kind, file_name, imported_by, row_count, created_count, updated_count, skipped_count) values ('ca9a0000-0000-4000-8000-000000000e01', 'current_students', 'canary.xlsx', 'a1a1a1a1-0000-4000-8000-000000000001', 1, 1, 0, 0); select set_config('app.current_student_path', 'import', true); insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, current_student, moved_up_from_class, imported_name_key, import_batch_id) select 'ca9a0000-0000-4000-8000-000000000e02', free.number, 'ZAHRA ZZCANARY HAMISI', 'FORM 3', 2040, 'Day', 'Interviewed', true, 'FORM 2', 'zahra zzcanary hamisi', 'ca9a0000-0000-4000-8000-000000000e01' from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free; select set_config('app.current_student_path', '', true)",
    canary: { batch_id: "'ca9a0000-0000-4000-8000-000000000e01'" },
    agent: { refused: "not_permitted" },
  },
  "public.current_student_import_numbers(batch_id uuid)": {
    roles: ["authenticated"],
    setup: CURRENT_STUDENT_IMPORT_SETUP,
    args: { batch_id: "'1b000000-0000-4000-8000-000000000581'" },
    canarySetup: "insert into public.import_batches (id, kind, file_name, imported_by, row_count, created_count, updated_count, skipped_count) values ('ca9a0000-0000-4000-8000-000000000e01', 'current_students', 'canary.xlsx', 'a1a1a1a1-0000-4000-8000-000000000001', 1, 1, 0, 0); select set_config('app.current_student_path', 'import', true); insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, current_student, moved_up_from_class, imported_name_key, import_batch_id) select 'ca9a0000-0000-4000-8000-000000000e02', free.number, 'ZAHRA ZZCANARY HAMISI', 'FORM 3', 2040, 'Day', 'Interviewed', true, 'FORM 2', 'zahra zzcanary hamisi', 'ca9a0000-0000-4000-8000-000000000e01' from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free; select set_config('app.current_student_path', '', true)",
    canary: { batch_id: "'ca9a0000-0000-4000-8000-000000000e01'" },
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  "public.bring_up_streams(schedule_year integer, sources uuid[])": {
    roles: ["authenticated"],
    args: { schedule_year: "2027", sources: "array['5a5a0000-0000-4000-8000-000000000451']::uuid[]" },
    // A FORM 1 stream of 2027, brought up into FORM 2 in 2028: both classes
    // are the secondary school's. 2028 gets 2027's fee schedule a year on.
    canarySetup:
      "insert into public.fee_schedules (enrollment_year, first_share, second_share, third_share, first_due, second_due, third_due, minimum_deposit, pre_form_one_day_fee, pre_form_one_boarding_fee, academic_year_start) select 2028, f.first_share, f.second_share, f.third_share, (f.first_due + interval '1 year')::date, (f.second_due + interval '1 year')::date, (f.third_due + interval '1 year')::date, f.minimum_deposit, f.pre_form_one_day_fee, f.pre_form_one_boarding_fee, (f.academic_year_start + interval '1 year')::date from public.fee_schedules f where f.enrollment_year = 2027 and not exists (select 1 from public.fee_schedules x where x.enrollment_year = 2028); insert into public.streams (id, enrollment_year, class_name, label, takes, seats, position) values ('5a5a0616-0000-4000-8000-000000000002', 2027, 'FORM 1', 'Z', 'Mixed', 1, 50)",
    canary: { schedule_year: "2028", sources: "array['5a5a0616-0000-4000-8000-000000000002']::uuid[]" },
    agent: { refused: "not_permitted" },
  },
  "public.send_group_invitation(lead_id uuid, method text, link_year integer, link_seen text, template_version text)": {
    roles: ["authenticated"],
    setup:
      "insert into public.whatsapp_group_links (enrollment_year, url, set_by) values (2027, 'https://chat.whatsapp.com/Sample188', 'a1a1a1a1-0000-4000-8000-000000000001')",
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000002'",
      method: "'link'",
      link_year: "2027",
      link_seen: "'https://chat.whatsapp.com/Sample188'",
      template_version: "'group_invitation_v1'",
    },
    agent: { refused: "forbidden" },
  },
  "public.separate_from_family(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000002'" },
    agent: { refused: "not_permitted" },
  },
  "public.set_academic_year(schedule_year integer, settings jsonb)": {
    roles: ["authenticated"],
    args: { schedule_year: "2027", settings: "'{}'::jsonb" },
    agent: { refused: "not_permitted" },
  },
  "public.set_group_link(link_year integer, link text, link_was text)": {
    roles: ["authenticated"],
    args: {
      link_year: "2027",
      link: "'https://chat.whatsapp.com/AbCdEf1234567890'",
      link_was: "null",
    },
    agent: { refused: "not_permitted" },
  },
  "public.set_interview_fee_status(interview_id uuid, fee_status text)": {
    roles: ["authenticated"],
    args: {
      interview_id: "'1e7e0000-0000-4000-8000-000000000501'",
      fee_status: "'Paid'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.set_lead_referral_code(lead_id uuid, code text)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000431'",
      code: "'SAM-403'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.edit_marketing_agent(agent_id uuid, full_name text, phone text, whatsapp text, email text, code text)": {
    roles: ["authenticated"],
    args: {
      agent_id: "'a4a4a4a4-0000-4000-8000-000000000002'",
      full_name: "'SURFACE EDITED NAME'",
      phone: "(select a.phone from public.marketing_agents a where a.id = 'a4a4a4a4-0000-4000-8000-000000000002')",
      whatsapp: "null",
      email: "(select a.email from public.marketing_agents a where a.id = 'a4a4a4a4-0000-4000-8000-000000000002')",
      code: "(select a.code from public.marketing_agents a where a.id = 'a4a4a4a4-0000-4000-8000-000000000002')",
    },
    agent: { refused: "not_permitted" },
  },
  // Saving the Marketing Agents table's cells (#822): each cell with today's
  // permission (agents.approve, or discount_codes.manage for the discount).
  "public.save_agent_cells(agent_id uuid, changes jsonb, reason text)": {
    roles: ["authenticated"],
    args: {
      agent_id: "'a4a4a4a4-0000-4000-8000-000000000002'",
      changes: '\'[{"field": "discount", "from": 10000, "to": 12000}]\'::jsonb',
      reason: "'A sample reason'",
    },
    agent: { refused: "not_permitted" },
  },
  // Whose sign-in a new mobile would move (#822): agents.approve.
  "public.agents_signing_in_with_mobile(agent_ids uuid[])": {
    roles: ["authenticated"],
    args: { agent_ids: "array['a4a4a4a4-0000-4000-8000-000000000002'::uuid]" },
    agent: { refused: "not_permitted" },
  },
  "public.set_marketing_agent_email(agent_id uuid, email text)": {
    roles: ["authenticated"],
    args: { agent_id: "'a4a4a4a4-0000-4000-8000-000000000002'", email: "'surface-email@example.test'" },
    agent: { refused: "not_permitted" },
  },
  "public.set_pre_form_one(lead_id uuid, ticked boolean)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000004'", ticked: "true" },
    agent: { refused: "not_permitted" },
  },
  "public.set_prior_sibling(lead_id uuid, sibling_name text, sibling_class text)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000431'",
      sibling_name: "'Sample Sibling'",
      sibling_class: "'STD 3'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.save_role_changes(role_id uuid, add_permissions text[], remove_permissions text[], add_managed_role_ids uuid[], remove_managed_role_ids uuid[])": {
    roles: ["authenticated"],
    // A role with no manager yet: a role has one managing role (#615).
    setup: "insert into public.roles (name) values ('Sample managed role')",
    args: {
      role_id: "(select id from public.roles where name = 'Accountant')",
      add_permissions: "array['leads.view']",
      remove_permissions: "array[]::text[]",
      add_managed_role_ids: "array[(select id from public.roles where name = 'Sample managed role')]",
      remove_managed_role_ids: "array[]::uuid[]",
    },
    agent: { refused: "forbidden" },
  },
  "public.set_role_manages(role_id uuid, managed_role_id uuid, manages boolean)": {
    roles: ["authenticated"],
    // A role with no manager yet: a role has one managing role (#615).
    setup: "insert into public.roles (name) values ('Sample managed role')",
    args: {
      role_id: "(select id from public.roles where name = 'Accountant')",
      managed_role_id: "(select id from public.roles where name = 'Sample managed role')",
      manages: "true",
    },
    agent: { refused: "forbidden" },
  },
  "public.set_role_permission(role_id uuid, permission text, granted boolean)": {
    roles: ["authenticated"],
    args: {
      role_id: "(select id from public.roles where name = 'Admissions Staff')",
      permission: "'leads.view'",
      granted: "true",
    },
    agent: { refused: "forbidden" },
  },
  "public.start_agent_invite_batch(import_batch_id uuid, daily_cap integer, staff_reserve integer, batch_limit integer)": {
    roles: ["authenticated"],
    args: { import_batch_id: "null", daily_cap: "100", staff_reserve: "20", batch_limit: "1" },
    agent: { refused: "not_permitted" },
  },
  "public.tanzania_today()": {
    roles: ["authenticated"],
    args: {},
    agent: { anyAnswer: "Today's date in Tanzania, the same for everyone." },
  },
  "public.update_guardian_contact(contact_id uuid, changes jsonb, expected_lead_ids uuid[], lead_id uuid)": {
    roles: ["authenticated"],
    args: {
      contact_id: "'c0c0c0c0-0000-4000-8000-000000000431'",
      changes: '\'{"student_name": "Asha Referral"}\'::jsonb',
      expected_lead_ids: "array['1ead0000-0000-4000-8000-000000000431']::uuid[]",
      lead_id: "'1ead0000-0000-4000-8000-000000000431'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.update_guardian_contact_for_lead(lead_id uuid, contact_id uuid, changes jsonb, expected_lead_ids uuid[])": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000431'",
      contact_id: "'c0c0c0c0-0000-4000-8000-000000000431'",
      changes: '\'{"student_name": "Asha Referral"}\'::jsonb',
      expected_lead_ids: "array['1ead0000-0000-4000-8000-000000000431']::uuid[]",
    },
    agent: { refused: "not_permitted" },
  },
  // The name sheet and its sibling step (#797): leads.edit.
  "public.save_student_name(lead_id uuid, changes jsonb, father_choice text, request_id uuid)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000431'",
      changes: '\'{"full_name": "Asha Referral"}\'::jsonb',
      father_choice: "null",
      request_id: "null",
    },
    agent: { refused: "not_permitted" },
  },
  "public.update_lead_details(lead_id uuid, changes jsonb)": {
    roles: ["authenticated"],
    args: {
      lead_id: "'1ead0000-0000-4000-8000-000000000431'",
      changes: '\'{"student_name": "Asha Referral"}\'::jsonb',
    },
    agent: { refused: "not_permitted" },
  },
  "public.withdraw_reopening_request(request_id uuid)": {
    roles: ["authenticated"],
    setup:
      "insert into public.reopening_requests (id, lead_id, source, reason, requested_by) values ('5e0e0000-0000-4000-8000-000000000188', '1ead0000-0000-4000-8000-000000000905', 'lead', 'A sample reason', '5a000000-0000-4000-8000-000000000002')",
    args: { request_id: "'5e0e0000-0000-4000-8000-000000000188'" },
    agent: { refused: "not_permitted" },
    canary: { request_id: "'ca9a0000-0000-4000-8000-000000000901'" },
  },
  // Discount amounts and Promo codes (owner decisions of 2026-11-09). The
  // standard amount is the figure every public page states, so an agent
  // reading it learns nothing private; agent_discount_amount only reads the
  // row it is given and the standard.
  // School split (#615): which school a class is in is a public fact; the
  // classes a caller may see are none for anyone who is not staff.
  "public.school_of_class(class_name lead_class)": {
    roles: ["authenticated"],
    args: { class_name: "'FORM 2'" },
    agent: { returns: ["secondary"] },
  },
  "public.staff_classes()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [[]] },
  },
  "public.staff_sees_all()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [false] },
  },
  "public.staff_bell_counts()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [{ pending_discounts: null, pending_reopenings: null, pending_access_requests: 0 }] },
  },
  "public.standard_interview_discount()": {
    roles: ["authenticated"],
    args: {},
    agent: { returns: [10000] },
  },
  "public.agent_discount_amount(agent marketing_agents)": {
    roles: ["authenticated"],
    args: {
      agent: "(select a from public.marketing_agents a where a.id = 'a4a4a4a4-0000-4000-8000-000000000002')",
    },
    agent: { returns: [10000] },
  },
  "public.lead_interview_discount(lead_id uuid)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'" },
    agent: { refused: "not_permitted" },
  },
  "public.find_discount_code(typed_code text)": {
    roles: ["authenticated"],
    args: { typed_code: "'BJN-402'" },
    agent: { returns: [] },
  },
  "public.find_lead_discount_code(lead_id uuid, typed_code text)": {
    roles: ["authenticated"],
    args: { lead_id: "'1ead0000-0000-4000-8000-000000000431'", typed_code: "'BJN-402'" },
    agent: { returns: [] },
  },
  "public.standard_discount_fee_impact(amount integer)": {
    roles: ["authenticated"],
    args: { amount: "12000" },
    // The canary, still owing its interview fee, used the agent's code.
    canarySetup: "update public.leads set referral_code = 'BJN-402' where id = 'ca9a0000-0000-4000-8000-000000000001'",
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  "public.set_standard_interview_discount(amount integer, reason text)": {
    roles: ["authenticated"],
    args: { amount: "12000", reason: "'A sample reason'" },
    agent: { refused: "not_permitted" },
  },
  "public.agent_discount_fee_impact(agent_id uuid, amount integer)": {
    roles: ["authenticated"],
    args: { agent_id: "'a4a4a4a4-0000-4000-8000-000000000002'", amount: "12000" },
    // The canary, still owing its interview fee, used the agent's code.
    canarySetup: "update public.leads set referral_code = 'BJN-402' where id = 'ca9a0000-0000-4000-8000-000000000001'",
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  "public.set_agent_interview_discount(agent_id uuid, amount integer, reason text)": {
    roles: ["authenticated"],
    args: { agent_id: "'a4a4a4a4-0000-4000-8000-000000000002'", amount: "12000", reason: "'A sample reason'" },
    agent: { refused: "not_permitted" },
  },
  "public.create_promo_code(name text, code text, amount integer, ends_on date, note text)": {
    roles: ["authenticated"],
    args: { name: "'Sample promo'", code: "'SAMPLE01'", amount: "5000", ends_on: "null", note: "null" },
    agent: { refused: "not_permitted" },
  },
  "public.update_promo_code(id uuid, name text, amount integer, ends_on date, note text, reason text)": {
    roles: ["authenticated"],
    setup: "insert into public.promo_codes (id, code, name, amount) values ('9c000000-0000-4000-8000-000000000001', 'SAMPLE01', 'Sample promo', 5000)",
    args: {
      id: "'9c000000-0000-4000-8000-000000000001'",
      name: "'Sample promo renamed'",
      amount: "5000",
      ends_on: "null",
      note: "null",
      reason: "null",
    },
    agent: { refused: "not_permitted" },
  },
  // Saving the Promo codes table's cells (#823).
  "public.save_promo_cells(promo_id uuid, changes jsonb, reason text)": {
    roles: ["authenticated"],
    setup: "insert into public.promo_codes (id, code, name, amount) values ('9c000000-0000-4000-8000-000000000001', 'SAMPLE01', 'Sample promo', 5000)",
    args: {
      promo_id: "'9c000000-0000-4000-8000-000000000001'",
      changes: '\'[{"field": "amount", "from": 5000, "to": 6000}]\'::jsonb',
      reason: "'A sample reason'",
    },
    agent: { refused: "not_permitted" },
  },
  "public.set_promo_code_state(id uuid, state text, reason text)": {
    roles: ["authenticated"],
    setup: "insert into public.promo_codes (id, code, name, amount) values ('9c000000-0000-4000-8000-000000000001', 'SAMPLE01', 'Sample promo', 5000)",
    args: { id: "'9c000000-0000-4000-8000-000000000001'", state: "'paused'", reason: "'A sample reason'" },
    agent: { refused: "not_permitted" },
  },
  "public.promo_code_fee_impact(id uuid, amount integer, state text, ends_on date, ends_on_given boolean)": {
    roles: ["authenticated"],
    setup: "insert into public.promo_codes (id, code, name, amount) values ('9c000000-0000-4000-8000-000000000001', 'SAMPLE01', 'Sample promo', 5000)",
    args: { id: "'9c000000-0000-4000-8000-000000000001'", amount: "6000", state: "null", ends_on: "null", ends_on_given: "false" },
    // The canary used a promo code made an hour before.
    canarySetup: "insert into public.promo_codes (id, code, name, amount, created_at) values ('ca9a0000-0000-4000-8000-000000000e11', 'ZZCANARY1', 'Canary promo', 5000, now() - interval '1 hour'); update public.leads set referral_code = 'ZZCANARY1' where id = 'ca9a0000-0000-4000-8000-000000000001'",
    canary: { id: "'ca9a0000-0000-4000-8000-000000000e11'" },
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  "public.list_promo_codes()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "not_permitted" },
  },
  // The Discount code list on Register Students: staff with leads.edit.
  "public.usable_discount_codes()": {
    roles: ["authenticated"],
    args: {},
    agent: { refused: "not_permitted" },
  },
  // The student import and export (owner decisions of 2026-11-09).
  "public.check_student_import(rows jsonb)": {
    roles: ["authenticated"],
    args: { rows: "'[]'::jsonb" },
    // A row naming the canary and the family's number: a guessable match.
    canary: {
      rows: `jsonb_build_array(jsonb_build_object(
        'sheet_row', 2, 'student_name', 'QUILLA ZZCANARY HAMISI', 'class_name', 'FORM 2', 'pre_form_one', false,
        'enrollment_year', 2027, 'day_or_boarding', 'Day',
        'guardian_name', 'MWANAHAWA KANARI', 'relationship', 'Mother', 'relationship_description', null,
        'phone', '+255799616001', 'whatsapp', null, 'visit_date', null, 'referral_code', null, 'status', 'Applied'))`,
    },
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  "public.confirm_student_import(file_name text, row_count integer, rows jsonb)": {
    roles: ["authenticated"],
    args: {
      file_name: "'students.csv'",
      row_count: "1",
      rows: `jsonb_build_array(jsonb_build_object(
        'sheet_row', 2, 'student_name', 'Sample Student Person', 'class_name', 'STD 1', 'pre_form_one', false,
        'enrollment_year', extract(year from public.tanzania_today())::integer + 1, 'day_or_boarding', 'Day',
        'guardian_name', 'Sample Parent Person', 'relationship', 'Mother', 'relationship_description', null,
        'phone', '+255811111189', 'whatsapp', null, 'visit_date', null, 'referral_code', null, 'status', 'Applied',
        'expected', jsonb_build_object('verdict', 'create', 'family_row', null, 'family', null, 'unknown_code', false)))`,
    },
    // A row naming the canary and the family's number, expected new: the
    // answer says it changed and names the match.
    canary: {
      rows: `jsonb_build_array(jsonb_build_object(
        'sheet_row', 2, 'student_name', 'QUILLA ZZCANARY HAMISI', 'class_name', 'FORM 2', 'pre_form_one', false,
        'enrollment_year', 2027, 'day_or_boarding', 'Day',
        'guardian_name', 'MWANAHAWA KANARI', 'relationship', 'Mother', 'relationship_description', null,
        'phone', '+255799616001', 'whatsapp', null, 'visit_date', null, 'referral_code', null, 'status', 'Applied',
        'expected', jsonb_build_object('verdict', 'create', 'family_row', null, 'family', null, 'unknown_code', false)))`,
    },
    canaryLookup: true,
    agent: { refused: "not_permitted" },
  },
  "public.export_leads(filters jsonb, columns text[])": {
    roles: ["authenticated"],
    args: { filters: "'{}'::jsonb", columns: "array['admission_number']" },
    agent: { refused: "not_permitted" },
  },
  "public.record_table_export(kind text, columns text[], row_count integer, output text, filters jsonb)": {
    roles: ["authenticated"],
    args: {
      kind: "'interviews'",
      columns: "array['sn', 'student']",
      row_count: "1",
      output: "'xlsx'",
      filters: `'{"enrollment_year": 2027, "scope": "current_view"}'::jsonb`,
    },
    agent: { refused: "not_permitted" },
  },
}

export const RELATIONS: Record<string, RelationEntry> = {
  "public.access_requests": { authenticated: ["select", "maintain"], anon: [] },
  "public.admission_submissions": { authenticated: [], anon: [] },
  "public.agent_access_settings": { authenticated: [], anon: [] },
  "public.agent_detached_logins": { authenticated: [], anon: [] },
  "public.agent_email_claims": { authenticated: [], anon: [] },
  "public.agent_events": { authenticated: [], anon: [] },
  "public.agent_invite_batches": { authenticated: [], anon: [] },
  "public.agent_link_requests": { authenticated: [], anon: [] },
  "public.agent_status_changes": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.audit_action_kinds": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.audit_log": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.audit_scopes": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.class_seats": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.discount_requests": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.fee_band_amounts": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.fee_schedules": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.follow_up_records": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.follow_ups": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.applicant_assignees": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.guardian_contacts": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.import_batches": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.interview_serial_counters": { authenticated: [], anon: [] },
  "public.interviews": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.lead_fee_profiles": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.leads": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.marketing_agents": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.payment_adjustments": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.permissions": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.re_applications": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.reopening_requests": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.role_managed_roles": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.roles": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.school_fee_payments": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.staff_members": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.whatsapp_group_invitations": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.whatsapp_group_links": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.discount_amount_changes": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.export_log": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.interview_discount_setting": { authenticated: [], anon: [] },
  "public.promo_codes": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  // The stored Sibling result and its kill switch (#297).
  "public.lead_sibling_results": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.sibling_rule_settings": { authenticated: [], anon: [] },
  // Self-confirm attempts, their numbers' digests and misses (#503 slice 3):
  // its secret-key functions only.
  "public.agent_confirm_attempts": { authenticated: [], anon: [] },
  "public.agent_confirm_misses": { authenticated: [], anon: [] },
  // Read by the Super Admin, as agent_status_changes (#503).
  "public.agent_sign_in_removals": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.agent_confirm_numbers": { authenticated: [], anon: [] },
  // The SMS log and its budget (#503): reserve_sms and record_sms only.
  "public.sms_sends": { authenticated: [], anon: [] },
  "public.sms_settings": { authenticated: [], anon: [] },
  // Sibling groups and their members (#300).
  "public.seat_placements": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.seat_settings": { authenticated: [], anon: [] },
  // Who keeps a seat (#590): read only; written by the seat functions.
  "public.lost_seats": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.seat_calls": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.school_fee_refunds": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.seat_sync_queue": { authenticated: [], anon: [] },
  // The Activity log's steps (#431, #432, #433): read only; written by their functions.
  "public.discount_reminders": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.sibling_proof_asks": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.fee_announcements": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.fee_announcements_start": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.stream_requests": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.streams": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.sibling_groups": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  "public.sibling_group_members": {
    authenticated: ["select", "references", "trigger", "maintain"],
    anon: ["select", "references", "trigger", "maintain"],
  },
  // The manual Sibling fee edits (#303).
  // Read through explain_sibling_group and lead_history only (school split
  // part 3c): its changes list the other school's fees too.
  "public.sibling_fee_edits": {
    authenticated: ["references", "trigger", "maintain"],
    anon: ["references", "trigger", "maintain"],
  },
  // Delete records (#645): the registry, retired numbers and codes, and the
  // discounts students keep. Read only inside the database's own functions.
  "public.record_delete_tables": { authenticated: [], anon: [] },
  "public.retired_codes": { authenticated: [], anon: [] },
  "public.kept_code_discounts": { authenticated: [], anon: [] },
}

export const POLICIES: Record<string, PolicyEntry> = {
  "public.access_requests: Staff read their own access requests and those sent to them": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT is_active_staff() AS is_active_staff) AND reads_access_request(staff_id, routed_to_role_id, role_id))",
    check: null,
  },
  // The full history is the Super Admin's (#237).
  "public.agent_status_changes: Only the Super Admin reads agent status changes": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT has_permission('audit.view'::text) AS has_permission)",
    check: null,
  },
  "public.agent_sign_in_removals: Only the Super Admin reads sign-in removals": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT has_permission('audit.view'::text) AS has_permission)",
    check: null,
  },
  "public.audit_action_kinds: Active staff read the action kinds": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT is_active_staff() AS is_active_staff)",
    check: null,
  },
  // The audit history is the Super Admin's alone (#237).
  "public.audit_log: Only the Super Admin reads the audit history": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT has_permission('audit.view'::text) AS has_permission)",
    check: null,
  },
  "public.audit_scopes: Active staff read the audit scopes": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT is_active_staff() AS is_active_staff)",
    check: null,
  },
  "public.class_seats: Staff who may view payments read class seats": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT has_permission('payments.view'::text) AS has_permission)",
    check: null,
  },
  "public.discount_requests: Staff who may view leads read discount requests": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = discount_requests.lead_id)))))",
    check: null,
  },
  "public.fee_band_amounts: Staff who may view payments read fee band amounts": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT has_permission('payments.view'::text) AS has_permission)",
    check: null,
  },
  "public.fee_schedules: Staff who may view payments read fee schedules": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT has_permission('payments.view'::text) AS has_permission)",
    check: null,
  },
  "public.follow_up_records: Staff who may view leads read follow-up records": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = follow_up_records.lead_id)))))",
    check: null,
  },
  // As the applicant: the lead's own row security decides.
  "public.applicant_assignees: Staff who view an applicant read its assignee": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = applicant_assignees.lead_id))))",
    check: null,
  },
  "public.follow_ups: Staff who may view leads read follow-ups": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = follow_ups.lead_id)))))",
    check: null,
  },
  "public.guardian_contacts: Staff who may view leads read contacts": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.guardian_contact_id = guardian_contacts.id)))))",
    check: null,
  },
  "public.import_batches: Staff who may view leads read imports": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "((kind = ANY (ARRAY['agents'::text, 'students'::text, 'current_students'::text])) AND ( SELECT has_permission('leads.view'::text) AS has_permission))",
    check: null,
  },
  "public.interviews: Staff who may view leads read interviews": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = interviews.lead)))))",
    check: null,
  },
  "public.lead_fee_profiles: Staff who may view leads read lead fee profiles": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = lead_fee_profiles.lead_id)))))",
    check: null,
  },
  "public.leads: Staff who may view leads read leads": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (class_name = ANY (( SELECT staff_classes() AS staff_classes)::lead_class[])))",
    check: null,
  },
  "public.marketing_agents: Staff who may view leads read marketing agents": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT has_permission('leads.view'::text) AS has_permission)",
    check: null,
  },
  "public.payment_adjustments: Staff who may view payments read payment adjustments": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('payments.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = payment_adjustments.lead_id)))))",
    check: null,
  },
  // audit.view only for the Super Admin, who alone holds it (#237).
  "public.permissions: Active staff read the permission list, audit.view aside": {
    command: "SELECT",
    roles: ["authenticated"],
    using:
      "(( SELECT is_active_staff() AS is_active_staff) AND ((name <> 'audit.view'::text) OR ( SELECT has_permission('audit.view'::text) AS has_permission)))",
    check: null,
  },
  "public.re_applications: Staff who may view leads read re-applications": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = re_applications.lead_id)))))",
    check: null,
  },
  "public.reopening_requests: Staff who may view leads read reopening requests": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = reopening_requests.lead_id)))))",
    check: null,
  },
  // Managed sets (#241) are read by every active staff member; only the
  // Super Admin writes them, through set_role_manages and create_role.
  "public.role_managed_roles: Active staff read the managed sets": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT is_active_staff() AS is_active_staff)",
    check: null,
  },
  // The Super Admin role is never returned, to anyone (#237).
  "public.roles: Active staff read roles, never the Super Admin role": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT is_active_staff() AS is_active_staff) AND (id <> '5a000000-0000-4000-8000-000000000001'::uuid))",
    check: null,
  },
  "public.school_fee_payments: Staff who may view payments read school-fee payments": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('payments.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = school_fee_payments.lead_id)))))",
    check: null,
  },
  // The staff in the caller's managed set, every one for the Super Admin
  // (#241); never the Super Admin's record but to the holder (#237).
  "public.staff_members: Own record, and the staff the caller manages": {
    command: "SELECT",
    roles: ["authenticated"],
    using:
      "(((user_id = ( SELECT auth.uid() AS uid)) AND active) OR ((role_id <> '5a000000-0000-4000-8000-000000000001'::uuid) AND manages_role(role_id)))",
    check: null,
  },
  "public.whatsapp_group_invitations: Staff who view leads read group invitations": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = whatsapp_group_invitations.lead_id)))))",
    check: null,
  },
  "public.whatsapp_group_links: Staff who view leads read group links": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT has_permission('leads.view'::text) AS has_permission)",
    check: null,
  },
  "public.discount_amount_changes: Staff who see every class read discount amount changes": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND ( SELECT staff_sees_all() AS staff_sees_all))",
    check: null,
  },
  "public.export_log: The Super Admin reads exports": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT has_permission('audit.view'::text) AS has_permission)",
    check: null,
  },
  "public.promo_codes: Staff who may view leads read Promo codes": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT has_permission('leads.view'::text) AS has_permission)",
    check: null,
  },
  "public.lead_sibling_results: Staff who may view leads read Sibling results": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = lead_sibling_results.lead_id)))))",
    check: null,
  },
  // Streams (#449): staff who may view payments.
  "public.seat_placements: Staff who may view payments read seat placements": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('payments.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = seat_placements.lead_id)))))",
    check: null,
  },
  "public.stream_requests: Staff who may view payments read stream requests": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('payments.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (lead_id IS NULL) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = stream_requests.lead_id)))))",
    check: null,
  },
  // Who keeps a seat (#590).
  "public.lost_seats: Staff who may view leads or payments read lost seats": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "((( SELECT has_permission('leads.view'::text) AS has_permission) OR ( SELECT has_permission('payments.view'::text) AS has_permission)) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = lost_seats.lead_id)))))",
    check: null,
  },
  "public.school_fee_refunds: Staff who may view payments read refunds": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('payments.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = school_fee_refunds.lead_id)))))",
    check: null,
  },
  "public.discount_reminders: Staff who may view leads read discount reminders": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM (discount_requests r\n     JOIN leads l ON ((l.id = r.lead_id)))\n  WHERE (r.id = discount_reminders.request_id)))))",
    check: null,
  },
  "public.sibling_proof_asks: Staff who may view leads read sibling proof asks": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM (discount_requests r\n     JOIN leads l ON ((l.id = r.lead_id)))\n  WHERE (r.id = sibling_proof_asks.request_id)))))",
    check: null,
  },
  "public.fee_announcements: Staff who may view leads and payments read fee announcements": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND ( SELECT has_permission('payments.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = fee_announcements.lead_id)))))",
    check: null,
  },
  "public.fee_announcements_start: Active staff read when announcing began": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT is_active_staff() AS is_active_staff)",
    check: null,
  },
  "public.seat_calls: Staff who may view leads read seat calls": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = seat_calls.lead_id)))))",
    check: null,
  },
  "public.streams: Staff who may view payments read streams": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "( SELECT has_permission('payments.view'::text) AS has_permission)",
    check: null,
  },
  "public.sibling_groups: Staff who may view leads read sibling groups": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM (sibling_group_members m\n     JOIN leads l ON ((l.id = m.lead_id)))\n  WHERE (m.group_id = sibling_groups.id)))))",
    check: null,
  },
  "public.sibling_group_members: Staff who may view leads read sibling group members": {
    command: "SELECT",
    roles: ["authenticated"],
    using: "(( SELECT has_permission('leads.view'::text) AS has_permission) AND (( SELECT staff_sees_all() AS staff_sees_all) OR (EXISTS ( SELECT 1\n   FROM leads l\n  WHERE (l.id = sibling_group_members.lead_id)))))",
    check: null,
  },
}

// The school split's canary (#616, ADR 0011). A FORM 2 student with a
// distinctive name, an interview, a payment and its correction, a follow-up
// and its record, a discount request with a reminder, a pending Sibling
// request in a group of its own with its proof asked for, a discount change
// that touched it, a reviewed re-application, an assignee, a lost seat with
// its call and part refund, a seat, a stream request, a group invitation and
// a fee announcement, a reopening request and a Sibling fee edit, and a
// brother in STD 3 on the same contact. Some functions need more, given in
// their entry's canarySetup: an Applied sister with her form, a secondary
// current-student import, or the seat placed in a stream. A staff member who
// holds every permission but the secondary school must find none of it in any
// function's answer or any table. Each call runs in a transaction that is
// rolled back.
export const CANARY = {
  leadId: "ca9a0000-0000-4000-8000-000000000001",
  // Every row of the canary's that the fixture makes has an id starting so.
  idPrefix: "ca9a0000-0000-4000-8000-",
  // The brother and the family's contact, whom the staff member may see,
  // have ids of their own.
  siblingId: "b5b50000-0000-4000-8000-000000000616",
  contactId: "c0c00616-0000-4000-8000-000000000001",
  // In the student's name only: the family's names are shared with the
  // brother.
  nameToken: "ZZCANARY",
}

const CANARY_ID = (n: string) => `${CANARY.idPrefix}${n.padStart(12, "0")}`

// Arguments that point any call at the canary, by name. A function taking
// one of ONE_LEAD_ARGS, or with its own `canary` arguments and no
// `canaryLookup`, acts on one lead and must refuse the canary.
export const CANARY_ARGS: Record<string, string> = {
  lead_id: `'${CANARY.leadId}'`,
  lead_ids: `array['${CANARY.leadId}']::uuid[]`,
  interview_id: `'${CANARY_ID("101")}'`,
  interview_ids: `array['${CANARY_ID("101")}']::uuid[]`,
  payment_id: `'${CANARY_ID("201")}'`,
  follow_up_id: `'${CANARY_ID("301")}'`,
  re_application_id: `'${CANARY_ID("501")}'`,
  re_application_ids: `array['${CANARY_ID("501")}']::uuid[]`,
  family_contact_id: `'${CANARY.contactId}'`,
}
// The arguments naming one stream or class: a call with one is about that
// class's school and refuses another school's with no_access
// (require_class_access), so it is not a list that refuses.
export const ONE_CLASS_ARGS = ["stream_id", "class", "sources"]
export const ONE_LEAD_ARGS = ["lead_id", "interview_id", "payment_id", "follow_up_id", "re_application_id"]
const FREE_NUMBER =
  "(select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0')) order by random() limit 1) free"
const ADMISSIONS_STAFF = "a1a1a1a1-0000-4000-8000-000000000003"
const ACCOUNTANT_STAFF = "a1a1a1a1-0000-4000-8000-000000000004"
// The Super Admin's staff row: the canary's reopening request is theirs, so
// Withdraw (requester only) can reach it.
const SUPER_ADMIN_STAFF = "5a000000-0000-4000-8000-000000000002"
const CANARY_NAME = `QUILLA ${CANARY.nameToken} HAMISI`

export const CANARY_SETUP = [
  `insert into public.guardian_contacts (id, full_name, phone, origin) values ('${CANARY.contactId}', 'MWANAHAWA KANARI', '+255799616001', 'front_desk')`,
  ...[
    [CANARY.leadId, CANARY_NAME, "FORM 2"],
    [CANARY.siblingId, "TUMAINI KANARI HAMISI", "STD 3"],
  ].map(
    ([id, name, className]) =>
      `insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, visit_date, guardian_contact_id, custodian_relationship, father_full_name, father_full_name_source)
       select '${id}', free.number, '${name}', '${className}', 2027, 'Day', 'Interviewed', date '2026-09-14', '${CANARY.contactId}', 'Mother', 'HAMISI JUMA KANARI', 'entered' from ${FREE_NUMBER}`,
  ),
  `insert into public.interviews (id, lead, serial_number, serial_year, registered_at, registered_by, interview_date, result, score)
   values ('${CANARY_ID("101")}', '${CANARY.leadId}', 99616, 2027, timestamptz '2026-09-15 11:00:00+03', '${ADMISSIONS_STAFF}', date '2026-09-22', 'Passed', 70.0)`,
  `insert into public.school_fee_payments (id, lead_id, payment_type, amount, paid_on, recorded_by)
   values ('${CANARY_ID("201")}', '${CANARY.leadId}', 'initial_deposit', 300000, date '2026-09-25', '${ACCOUNTANT_STAFF}')`,
  `select public.recompute_lead_fee('${CANARY.leadId}', 'payment')`,
  `insert into public.payment_adjustments (id, payment_id, lead_id, reason, payment_type, amount, paid_on, recorded_by)
   values ('${CANARY_ID("202")}', '${CANARY_ID("201")}', '${CANARY.leadId}', 'Wrong amount', 'initial_deposit', 350000, date '2026-09-25', '${ACCOUNTANT_STAFF}')`,
  `insert into public.follow_ups (id, lead_id, due_on, note) values ('${CANARY_ID("301")}', '${CANARY.leadId}', date '2027-01-10', 'Call about the deposit')`,
  `insert into public.follow_up_records (id, lead_id, follow_up_id, kind, outcome, comment, method, contacted_by, contacted_at, next_follow_up_id)
   values ('${CANARY_ID("302")}', '${CANARY.leadId}', '${CANARY_ID("301")}', 'contact', 'next_date', 'Called the mother', 'Phone call', '${ADMISSIONS_STAFF}', timestamptz '2026-12-01 10:00:00+03', '${CANARY_ID("301")}')`,
  `insert into public.discount_requests (id, lead_id, kind, note, requested_by, requested_at)
   values ('${CANARY_ID("401")}', '${CANARY.leadId}', 'staff_child', 'Child of a teacher', '${ADMISSIONS_STAFF}', timestamptz '2026-11-02 10:00:00+03')`,
  `insert into public.discount_reminders (id, request_id, reminded_by, reminded_on)
   values ('${CANARY_ID("c05")}', '${CANARY_ID("401")}', '${ADMISSIONS_STAFF}', public.tanzania_today())`,
  // A Sibling request in a group of its own, pending, with its proof asked for.
  `with g as (insert into public.sibling_groups (id, cause) values ('${CANARY_ID("c02")}', 'sibling_link') returning id),
   m as (insert into public.sibling_group_members as m (lead_id, group_id, legacy, basis, cause, joined_at)
         select '${CANARY.leadId}', g.id, false, 'request_needed', 'sibling_link', now() from g
         on conflict (lead_id) do update set group_id = excluded.group_id, legacy = false, basis = excluded.basis, cause = excluded.cause, joined_at = excluded.joined_at
         returning m.group_id)
   insert into public.discount_requests (id, lead_id, kind, note, requested_by, state, group_id)
   select '${CANARY_ID("c03")}', '${CANARY.leadId}', 'sibling', 'Brother in STD 3', '${ADMISSIONS_STAFF}', 'pending', m.group_id from m`,
  `insert into public.sibling_proof_asks (id, request_id, channel, template_id, asked_by)
   values ('${CANARY_ID("c06")}', '${CANARY_ID("c03")}', 'sms', 'sms_sibling_proof_v1', '${ADMISSIONS_STAFF}')`,
  `insert into public.discount_amount_changes (id, kind, old_value, new_value, student_count, lead_ids)
   values ('${CANARY_ID("c01")}', 'standard', '10000', '20000', 1, array['${CANARY.leadId}']::uuid[])`,
  `insert into public.re_applications (id, lead_id, submission_key, contact_name, relationship, phone_as_sent, phone, student_name, class_name, enrollment_year, day_or_boarding, reviewed_at, reviewed_by)
   values ('${CANARY_ID("501")}', '${CANARY.leadId}', '${CANARY_ID("502")}', 'MWANAHAWA KANARI', 'Mother', '0799616001', '+255799616001', '${CANARY_NAME}', 'FORM 2', 2027, 'Day', now(), '${ADMISSIONS_STAFF}')`,
  `insert into public.applicant_assignees (lead_id, staff_id, assigned_by) values ('${CANARY.leadId}', '${ADMISSIONS_STAFF}', 'a1a1a1a1-0000-4000-8000-000000000001')`,
  `insert into public.lost_seats (id, lead_id, enrollment_year, class_name, stream_label, stream_takes, taken_by_lead_id, taken_by_payment_id, rule)
   values ('${CANARY_ID("601")}', '${CANARY.leadId}', 2027, 'FORM 2', 'A', 'Mixed', '${CANARY.leadId}', '${CANARY_ID("201")}', 'whole_fee')`,
  `insert into public.seat_calls (id, lead_id, enrollment_year, kind, outcome, lost_seat_id, called_by, request_id)
   values ('${CANARY_ID("602")}', '${CANARY.leadId}', 2027, 'lost', 'refund', '${CANARY_ID("601")}', '${ADMISSIONS_STAFF}', '${CANARY_ID("603")}')`,
  `insert into public.school_fee_refunds (id, lead_id, lost_seat_id, amount, refunded_on, recorded_by, request_id)
   values ('${CANARY_ID("604")}', '${CANARY.leadId}', '${CANARY_ID("601")}', 40000, date '2026-12-01', '${ACCOUNTANT_STAFF}', '${CANARY_ID("605")}')`,
  `insert into public.stream_requests (id, enrollment_year, class_name, need, lead_id, requested_by)
   values ('${CANARY_ID("701")}', 2027, 'FORM 2', 'Girls', '${CANARY.leadId}', '${ACCOUNTANT_STAFF}')`,
  `insert into public.whatsapp_group_invitations (id, lead_id, enrollment_year, url, template_version, channel, sibling_lead_ids, sent_by)
   values ('${CANARY_ID("801")}', '${CANARY.leadId}', 2027, 'https://chat.whatsapp.com/Canary616', 'group_invitation_v1', 'whatsapp', '{${CANARY.siblingId}}', '${ADMISSIONS_STAFF}')`,
  `insert into public.reopening_requests (id, lead_id, source, reason, requested_by)
   values ('${CANARY_ID("901")}', '${CANARY.leadId}', 'lead', 'Family came back', '${SUPER_ADMIN_STAFF}')`,
  `insert into public.lead_fee_profiles (id, lead_id) select '${CANARY_ID("b01")}', '${CANARY.leadId}'
   where not exists (select 1 from public.lead_fee_profiles where lead_id = '${CANARY.leadId}')`,
  `insert into public.lead_sibling_results (id, lead_id, cause) select '${CANARY_ID("b02")}', '${CANARY.leadId}', 'family'
   where not exists (select 1 from public.lead_sibling_results where lead_id = '${CANARY.leadId}')`,
  `insert into public.seat_placements (id, lead_id, cause) select '${CANARY_ID("b03")}', '${CANARY.leadId}', 'payment'
   where not exists (select 1 from public.seat_placements where lead_id = '${CANARY.leadId}')`,
  `insert into public.fee_announcements (id, lead_id, payment_id, channel, template_id, announced_by)
   values ('${CANARY_ID("c07")}', '${CANARY.leadId}', '${CANARY_ID("201")}', 'copy', 'fee_announcement_v1', '${ADMISSIONS_STAFF}')`,
  `insert into public.sibling_fee_edits (id, request_id, lead_id, staff_id, value, reason, old_result, old_source, new_result, new_source, changes)
   values ('${CANARY_ID("a01")}', '${CANARY_ID("a02")}', '${CANARY.leadId}', '${ACCOUNTANT_STAFF}', 'automatic', 'data_entry_correction', 'none', 'auto', 'none', 'auto', '[]')`,
  // An edit on the brother whose changes reach the canary's fee.
  `insert into public.sibling_fee_edits (id, request_id, lead_id, staff_id, value, reason, old_result, old_source, new_result, new_source, changes)
   values ('b5b50000-0000-4000-8000-000000000a03', 'b5b50000-0000-4000-8000-000000000a04', '${CANARY.siblingId}', '${ACCOUNTANT_STAFF}', 'automatic', 'data_entry_correction', 'none', 'auto', 'none', 'auto',
           jsonb_build_array(jsonb_build_object('lead_id', '${CANARY.leadId}', 'school_fee', 1500000)))`,
  // The discount the canary kept from a deleted Promo code (#645).
  `insert into public.kept_code_discounts (lead_id, kind, code, amount_off, holder_name)
   values ('${CANARY.leadId}', 'promo', 'CANARYKEPT', 5000, 'Canary kept promo')`,
].join(";\n")

// A column that names a second child beside the one the row is about. A row
// is the canary's when another column naming a lead names the canary; these
// only point at a brother or sister, or at the child who took a seat in the
// same class.
export const CANARY_OTHER_CHILD_COLUMNS: Record<string, string> = {
  "sibling_group_members.sibling_of_lead_id": "the brother or sister a member joined through; part 3",
  "sibling_groups.full_payer_lead_id": "the member paying the full fee; a group is readable when one of its members is (part 3)",
}

// Why a function may still show the canary to a staff member who can't see
// its school. Every entry must still show it: the test fails on an entry
// that no longer shows the canary.
//   agent_portal: an agent's own students; agents are not staff.
//   no_student_data: answers about something else that happen to carry an id.
//   internal: a helper the API can call but the app never reads for staff.
//   row_level_security: runs as the caller, so the tables' policies hide the
//     student, but it can't say which school.
//   super_admin_only: needs a permission only the Super Admin holds, and the
//     Super Admin sees both schools, so no caller can meet the canary.
//   name_class_id: a family read shows a brother or sister in another
//     school as name, class and id, by design (part 3a, ADR 0011).
export type CanaryCategory =
  | "agent_portal"
  | "no_student_data"
  | "internal"
  | "row_level_security"
  // A number: the count check compares the staff member's with the Super Admin's.
  | "count"
  | "super_admin_only"
  | "name_class_id"

export const CANARY_SHOWN: Record<string, { category: CanaryCategory; reason: string }> = {
  "public.family_hidden_children(family_contact_id uuid)": {
    category: "name_class_id",
    reason: "the family's children in another school, for lead_family: name, class and id by design (part 3a); only to a caller who sees a child of the family",
  },
  "public.register_students(visited_on date, people jsonb, students jsonb)": {
    category: "name_class_id",
    reason: "asks whether a new child is a sibling of the custodian's child in another school with the same father's name: name, class and id by design (part 6c); only to a caller registering on that custodian",
  },
}

// The functions about one lead that still act on the canary instead of
// refusing it with no_access (require_lead_access).
export const CANARY_NOT_REFUSED: Record<string, { category: CanaryCategory; reason: string }> = {
  "public.agent_student(lead_id uuid)": {
    category: "agent_portal",
    reason: "an agent's own student; staff get nothing",
  },
  "public.lead_family(lead_id uuid)": {
    category: "row_level_security",
    reason: "security invoker: leads' row-level security hides the student, so it answers not_found",
  },
  "public.lead_history(lead_id uuid)": {
    category: "super_admin_only",
    reason: "needs audit.view; it calls require_lead_access",
  },
  "public.result_ready_to_send(interviews)": {
    category: "row_level_security",
    reason: "a computed column on interviews rows the caller already read through row-level security; for another school's student it answers nothing, as interview_release_status leaves the student out",
  },
  "public.result_releases(interview_id uuid)": {
    category: "super_admin_only",
    reason: "needs audit.view; it calls require_lead_access",
  },
}


// Functions the canary does not reach, with why: the sweep's call can't
// meet a student, or meets one only through something the fixture can't
// build. Every other function signed-in staff may call must reach it (#616).
export const CANARY_NOT_REACHED: Record<string, { category: CanaryCategory; reason: string }> = {
  "graphql_public.graphql(\"operationName\" text, query text, variables jsonb, extensions jsonb)": {
    category: "row_level_security",
    reason: "pg_graphql's entry point: it reads tables as the caller, under their policies",
  },
  "public.access_request_receivers(needs text[])": {
    category: "no_student_data",
    reason: "staff names a request would go to",
  },
  "public.account_state(agent marketing_agents)": {
    category: "no_student_data",
    reason: "an agent's sign-in state",
  },
  "public.agent_access_status()": {
    category: "agent_portal",
    reason: "the signed-in agent's own access",
  },
  "public.agent_account_counts()": {
    category: "no_student_data",
    reason: "counts of agents by sign-in state",
  },
  "public.agent_discount_amount(agent marketing_agents)": {
    category: "no_student_data",
    reason: "an agent's interview discount",
  },
  "public.agent_email_claim_queue()": {
    category: "no_student_data",
    reason: "agents' email claims",
  },
  "public.agent_invite_batch_agents(batch_id uuid, outcome text)": {
    category: "no_student_data",
    reason: "agents in an invite batch",
  },
  "public.agent_invite_batch_report(batch_id uuid, import_batch_id uuid)": {
    category: "no_student_data",
    reason: "an agent invite batch's outcome",
  },
  "public.agent_invite_budget_used()": {
    category: "no_student_data",
    reason: "invite emails sent today",
  },
  "public.agent_invites(agent_ids uuid[])": {
    category: "no_student_data",
    reason: "agents' invites",
  },
  "public.agent_sign_in(agent_id uuid)": {
    category: "no_student_data",
    reason: "an agent's sign-in",
  },
  "public.agent_sign_in_removals(agent_ids uuid[])": {
    category: "no_student_data",
    reason: "agents' removed sign-ins",
  },
  "public.agent_sign_up_notes(agent_ids uuid[])": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.agent_student(lead_id uuid)": {
    category: "agent_portal",
    reason: "an agent's own student; staff get nothing",
  },
  "public.agent_students(search text, page_limit integer, page_offset integer, step text, year integer)": {
    category: "agent_portal",
    reason: "an agent's own students; staff get nothing",
  },
  "public.answers_access_request(routed_to_role_id uuid, role_id uuid)": {
    category: "internal",
    reason: "whether the caller answers an access request",
  },
  "public.approve_marketing_agent(agent_id uuid)": {
    category: "no_student_data",
    reason: "approves an agent",
  },
  "public.assign_staff_role(staff_id uuid, role_id uuid)": {
    category: "no_student_data",
    reason: "a staff member's role",
  },
  "public.assignable_staff()": {
    category: "no_student_data",
    reason: "staff who may be assigned applicants",
  },
  "public.assignee_name(staff_id uuid)": {
    category: "no_student_data",
    reason: "a staff member's name",
  },
  "public.audit_staff()": {
    category: "no_student_data",
    reason: "the staff an audit entry can name",
  },
  "public.change_marketing_agent_status(agent_id uuid, kind text, reason text)": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.check_agent_import(rows jsonb)": {
    category: "no_student_data",
    reason: "agent rows in a sheet",
  },
  "public.check_marketing_agent(full_name text, phone text, whatsapp text, email text, code text)": {
    category: "no_student_data",
    reason: "a new agent's details",
  },
  "public.confirm_agent_import(file_name text, row_count integer, rows jsonb)": {
    category: "no_student_data",
    reason: "agent rows in a sheet",
  },
  "public.correct_staff_name(staff_id uuid, full_name text)": {
    category: "no_student_data",
    reason: "a staff member's name",
  },
  "public.create_marketing_agent(full_name text, phone text, whatsapp text, email text, code text)": {
    category: "no_student_data",
    reason: "a new agent",
  },
  "public.create_promo_code(name text, code text, amount integer, ends_on date, note text)": {
    category: "no_student_data",
    reason: "a new promo code, used by no student yet",
  },
  "public.create_role(name text, permissions text[], manages uuid[], managed_by uuid[])": {
    category: "no_student_data",
    reason: "a new role",
  },
  "public.current_agent_account()": {
    category: "agent_portal",
    reason: "the signed-in agent's own account",
  },
  "public.current_staff_member()": {
    category: "no_student_data",
    reason: "the signed-in staff member",
  },
  "public.dashboard_count(metric text, period_kind text, anchor date, enrollment_year integer)": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out of the count",
  },
  "public.dashboard_counts(requests jsonb)": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out of the count",
  },
  "public.dashboard_enrollment_years()": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out",
  },
  "public.dashboard_leads_by_class(period_kind text, anchor date, enrollment_year integer)": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out of the count",
  },
  "public.dashboard_period_bounds(period_kind text, anchor date, OUT starts date, OUT ends date)": {
    category: "internal",
    reason: "date arithmetic",
  },
  "public.deactivate_staff_member(staff_id uuid)": {
    category: "no_student_data",
    reason: "a staff member's access",
  },
  "public.decide_agent_email_claim(claim_id uuid, decision text, email text)": {
    category: "no_student_data",
    reason: "an agent's email claim",
  },
  "public.decline_access_request(request_id uuid)": {
    category: "no_student_data",
    reason: "an access request",
  },
  "public.delete_fee_schedule(fee_schedule_id uuid, reason text, confirm text, dry_run boolean)": {
    category: "no_student_data",
    reason: "a year's Fee schedule: counts of what uses the year, never a student",
  },
  "public.delete_group_link(group_link_id uuid, reason text, confirm text, dry_run boolean)": {
    category: "no_student_data",
    reason: "a year's parents' group link, and how many students the year holds",
  },
  "public.delete_marketing_agent(agent_id uuid, reason text, confirm text, dry_run boolean)": {
    category: "no_student_data",
    reason: "an agent and their history; students appear only as counts",
  },
  "public.delete_promo_code(promo_code_id uuid, reason text, confirm text, dry_run boolean)": {
    category: "no_student_data",
    reason: "a Promo code and its history; students appear only as counts",
  },
  "public.deleted_stream_names(ids uuid[])": {
    category: "no_student_data",
    reason: "names of deleted streams",
  },
  "public.dismiss_notices(through bigint)": {
    category: "no_student_data",
    reason: "the signed-in staff member's notices",
  },
  "public.enrollment_changes_end(changes jsonb)": {
    category: "no_student_data",
    reason: "answers by place in the caller's own list, naming no student; one out of sight answers null, as one who doesn't exist does (enrollments-edit.test.ts)",
  },
  "public.family_hidden_children(family_contact_id uuid)": {
    category: "name_class_id",
    reason: "it answers only children the caller may not see, so the Super Admin, who sees every class, gets nothing; the staff member's answer holds the canary (CANARY_SHOWN)",
  },
  "public.fee_band_of(class_name lead_class)": {
    category: "internal",
    reason: "a class's fee band",
  },
  "public.find_discount_code(typed_code text)": {
    category: "no_student_data",
    reason: "a Discount code's details",
  },
  "public.find_marketing_agent(typed_code text)": {
    category: "no_student_data",
    reason: "the agent holding a code",
  },
  "public.finish_agent_invite_batch(batch_id uuid, stop_reason text)": {
    category: "no_student_data",
    reason: "an agent invite batch",
  },
  "public.follow_up_date_needed()": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out",
  },
  "public.follow_up_overdue_count()": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out of the count",
  },
  "public.follow_up_queue(section text, page integer)": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out",
  },
  "public.follow_up_queue_items(section text)": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out",
  },
  "public.enrollment_year_counts()": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.group_invitation_family_count(link_year integer)": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.group_links()": {
    category: "no_student_data",
    reason: "the parents' group links",
  },
  "public.has_permission(permission text)": {
    category: "internal",
    reason: "the caller's permissions",
  },
  "public.home_admission_years()": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.home_applications_by_day(from_day date, to_day date)": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out of the count",
  },
  "public.home_chart_counts(year integer)": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.home_interviews_by_day(from_day date, to_day date)": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out of the count",
  },
  "public.import_batch_importers(batch_ids uuid[])": {
    category: "no_student_data",
    reason: "who made each import",
  },
  "public.interview_discount()": {
    category: "no_student_data",
    reason: "the standard interview discount",
  },
  "public.interview_year_counts()": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out of the count",
  },
  "public.interview_years()": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out",
  },
  "public.invite_staff_member(full_name text, email text, role_id uuid)": {
    category: "no_student_data",
    reason: "a new staff member",
  },
  "public.invited_staff_members()": {
    category: "no_student_data",
    reason: "invited staff members",
  },
  "public.is_active_staff()": {
    category: "internal",
    reason: "whether the caller is active staff",
  },
  "public.lead_count(agent marketing_agents)": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.leads_for_sibling_follow_up(kind text)": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out",
  },
  "public.leads_with_earlier_group_link(link_year integer)": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out",
  },
  "public.list_contact_staff()": {
    category: "no_student_data",
    reason: "staff who appear as contacts",
  },
  "public.list_promo_codes()": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.manages_role(role_id uuid)": {
    category: "internal",
    reason: "whether the caller manages a role",
  },
  "public.marketing_agent_approvers(agent_ids uuid[])": {
    category: "no_student_data",
    reason: "who approved each agent",
  },
  "public.marketing_agent_status_notes(agent_ids uuid[])": {
    category: "no_student_data",
    reason: "agents' status notes",
  },
  "public.my_access_request()": {
    category: "no_student_data",
    reason: "the caller's own access request",
  },
  "public.my_agent_self_confirmed()": {
    category: "agent_portal",
    reason: "the signed-in agent's own sign-up",
  },
  "public.my_notices()": {
    category: "no_student_data",
    reason: "the signed-in staff member's notices about their own account",
  },
  "public.my_pending_agent()": {
    category: "agent_portal",
    reason: "the signed-in agent's own sign-up",
  },
  "public.normalize_phone(phone text)": {
    category: "internal",
    reason: "text formatting",
  },
  "public.normalize_referral_code(code text)": {
    category: "internal",
    reason: "text formatting",
  },
  "public.normalize_student_name(name text)": {
    category: "internal",
    reason: "text formatting",
  },
  "public.open_follow_ups()": {
    category: "row_level_security",
    reason: "runs as the caller, so the tables' policies leave the student out",
  },
  "public.pending_reopening_request_count()": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.prepare_agent_invite(agent_id uuid, expected_email text, batch_id uuid)": {
    category: "no_student_data",
    reason: "an agent's invite",
  },
  "public.prepare_staff_reset(staff_id uuid, hourly_budget integer)": {
    category: "no_student_data",
    reason: "a staff member's password reset",
  },
  "public.reactivate_role(role_id uuid)": {
    category: "no_student_data",
    reason: "a role",
  },
  "public.reactivate_staff_member(staff_id uuid)": {
    category: "no_student_data",
    reason: "a staff member's access",
  },
  "public.reads_access_request(staff_id uuid, routed_to_role_id uuid, role_id uuid)": {
    category: "internal",
    reason: "whether the caller reads an access request",
  },
  "public.record_agent_invite(attempt_id uuid, result text, error_code text)": {
    category: "no_student_data",
    reason: "an agent's invite",
  },
  "public.record_table_export(kind text, columns text[], row_count integer, output text, filters jsonb)": {
    category: "no_student_data",
    reason: "records that a table was exported or printed: its columns, how many rows and the year, never a student",
  },
  "public.recreate_marketing_agent(agent_id uuid, full_name text, phone text, whatsapp text, email text, reason text)": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.remove_agent_sign_in(agent_id uuid, close_email boolean, login uuid)": {
    category: "no_student_data",
    reason: "an agent's sign-in",
  },
  "public.rename_role(role_id uuid, name text)": {
    category: "no_student_data",
    reason: "a role's name",
  },
  "public.request_access(page text, needs text[])": {
    category: "no_student_data",
    reason: "an access request",
  },
  "public.resendable_invite(staff_id uuid)": {
    category: "no_student_data",
    reason: "a staff member's invite",
  },
  "public.result_ready_to_send(interviews)": {
    category: "row_level_security",
    reason: "a computed column on interviews rows the caller already read through row-level security; for another school's student it answers nothing, as interview_release_status leaves the student out",
  },
  "public.result_releases(interview_id uuid)": {
    category: "super_admin_only",
    reason: "needs audit.view, which only the Super Admin holds",
  },
  "public.result_sms_budget()": {
    category: "no_student_data",
    reason: "the day's SMS budget and what is left of it, summed over SMS parts; never a student",
  },
  "public.retire_role(role_id uuid)": {
    category: "no_student_data",
    reason: "a role",
  },
  "public.save_fee_schedule(schedule_year integer, amounts jsonb)": {
    category: "no_student_data",
    reason: "a year's fees; answers nothing",
  },
  "public.save_role_changes(role_id uuid, add_permissions text[], remove_permissions text[], add_managed_role_ids uuid[], remove_managed_role_ids uuid[])": {
    category: "no_student_data",
    reason: "a role",
  },
  "public.school_of_class(class_name lead_class)": {
    category: "internal",
    reason: "a class's school",
  },
  "public.seat_mode()": {
    category: "internal",
    reason: "how seats are counted",
  },
  "public.set_academic_year(schedule_year integer, settings jsonb)": {
    category: "no_student_data",
    reason: "a year's settings; answers nothing",
  },
  "public.set_agent_interview_discount(agent_id uuid, amount integer, reason text)": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.set_group_link(link_year integer, link text, link_was text)": {
    category: "no_student_data",
    reason: "a year's parents' group link",
  },
  "public.edit_marketing_agent(agent_id uuid, full_name text, phone text, whatsapp text, email text, code text)": {
    category: "no_student_data",
    reason: "an agent's details; a refusal says only how many applicants carry the code",
  },
  "public.save_promo_cells(promo_id uuid, changes jsonb, reason text)": {
    category: "no_student_data",
    reason: "a Promo code's details, without the count of students update_promo_code gives",
  },
  "public.save_agent_cells(agent_id uuid, changes jsonb, reason text)": {
    category: "no_student_data",
    reason: "an agent's details; a refusal says only how many applicants carry the code",
  },
  "public.agents_signing_in_with_mobile(agent_ids uuid[])": {
    category: "no_student_data",
    reason: "which agents sign in with their mobile",
  },
  "public.set_marketing_agent_email(agent_id uuid, email text)": {
    category: "no_student_data",
    reason: "an agent's email",
  },
  "public.set_promo_code_state(id uuid, state text, reason text)": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.set_role_manages(role_id uuid, managed_role_id uuid, manages boolean)": {
    category: "no_student_data",
    reason: "a role",
  },
  "public.set_role_permission(role_id uuid, permission text, granted boolean)": {
    category: "no_student_data",
    reason: "a role",
  },
  "public.set_standard_interview_discount(amount integer, reason text)": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.staff_bell_counts()": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.staff_classes()": {
    category: "internal",
    reason: "the caller's classes",
  },
  "public.staff_sees_all()": {
    category: "internal",
    reason: "whether the caller sees both schools",
  },
  "public.standard_interview_discount()": {
    category: "no_student_data",
    reason: "the standard interview discount",
  },
  "public.start_agent_invite_batch(import_batch_id uuid, daily_cap integer, staff_reserve integer, batch_limit integer)": {
    category: "no_student_data",
    reason: "an agent invite batch",
  },
  "public.tanzania_today()": {
    category: "internal",
    reason: "today's date",
  },
  "public.update_promo_code(id uuid, name text, amount integer, ends_on date, note text, reason text)": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
  "public.usable_discount_codes()": {
    category: "no_student_data",
    reason: "codes staff may give",
  },
  "public.waiting_access_requests()": {
    category: "no_student_data",
    reason: "access requests from staff",
  },
  "public.year_seat_figures(schedule_year integer)": {
    category: "count",
    reason: "a number across students; the count check compares the staff member's with the Super Admin's",
  },
}

// Tables a staff member may read whose rows name the canary in a column
// that is not a key: a list of students in one row. Each must still show it.
export const CANARY_TABLES_SHOWN: Record<string, { category: CanaryCategory; reason: string }> = {}

// Functions not about one lead that refuse the canary with no_access. A list
// or count leaves out what the caller may not see; it never refuses the whole
// answer for one student in it.
export const CANARY_LIST_REFUSED: Record<string, { category: CanaryCategory; reason: string }> = {}

// The count check: each count function is called as the primary-only staff
// member and as the Super Admin, with the canary set up to be counted, then
// again with the canary moved to STD 3. The gap between the two counts
// closes by exactly one: the canary. `setup` runs first as the database
// owner; `count` is one query answering one integer, or one query for each
// number the function answers. `gaps` gives the gap each query closes by
// when the canary counts more than once (1 each if left out).
export const CANARY_COUNTS: Record<string, { setup?: string; count: string | string[]; gaps?: number[] }> = {
  "public.agent_sign_up_notes(agent_ids uuid[])": {
    setup: "update public.marketing_agents set typed_code = 'ZZTYPED1' where id = 'a4a4a4a4-0000-4000-8000-000000000002'; update public.leads set referral_code = 'ZZTYPED1' where id = 'ca9a0000-0000-4000-8000-000000000001'",
    count: "select t.n::integer from public.agent_sign_up_notes(array['a4a4a4a4-0000-4000-8000-000000000002']::uuid[]) as t (id, typed_code, holder, unclaimed, n)",
  },
  "public.change_marketing_agent_status(agent_id uuid, kind text, reason text)": {
    setup: "update public.leads set referral_code = 'BJN-402' where id = 'ca9a0000-0000-4000-8000-000000000001'",
    count: "select public.change_marketing_agent_status('a4a4a4a4-0000-4000-8000-000000000002', 'switched_off', 'A sample reason')",
  },
  "public.enrollment_year_counts()": {
    // The canary holds a Deposit priority: 350,000 as adjusted, less the 40,000 refund.
    count: "select t.student_count::integer from public.enrollment_year_counts() t where t.enrollment_year = 2027",
  },
  "public.group_invitation_family_count(link_year integer)": {
    setup: "insert into public.guardian_contacts (id, full_name, phone, origin) values ('c0c00616-0000-4000-8000-000000000002', 'ZZ CANARY OTHER', '+255799616002', 'front_desk'); update public.leads set guardian_contact_id = 'c0c00616-0000-4000-8000-000000000002' where id = 'ca9a0000-0000-4000-8000-000000000001'",
    count: "select public.group_invitation_family_count(2027)",
  },
  "public.home_admission_years()": {
    // A year no other student has: other tests leave students in years of their own.
    setup:
      "select set_config('canary.year', (select min(y) from generate_series(2000, 2100) y where not exists (select 1 from public.leads l where l.enrollment_year = y))::text, true); update public.leads set enrollment_year = current_setting('canary.year')::integer where id = 'ca9a0000-0000-4000-8000-000000000001'",
    count: "select count(*)::integer from public.home_admission_years() y where y.year = current_setting('canary.year')::integer",
  },
  "public.home_chart_counts(year integer)": {
    count: ["month", "class", "status", "source"].map(
      (kind) => `select sum(t.n)::integer from public.home_chart_counts(2027) as t (kind, key, n) where t.kind = '${kind}'`,
    ),
  },
  "public.lead_count(agent marketing_agents)": {
    setup: "update public.leads set referral_code = 'BJN-402' where id = 'ca9a0000-0000-4000-8000-000000000001'",
    count: "select public.lead_count(a)::integer from public.marketing_agents a where a.id = 'a4a4a4a4-0000-4000-8000-000000000002'",
  },
  "public.list_promo_codes()": {
    setup: "insert into public.promo_codes (id, code, name, amount, created_at) values ('ca9a0000-0000-4000-8000-000000000e12', 'ZZCANARY2', 'Canary promo', 5000, now() - interval '1 hour'); update public.leads set referral_code = 'ZZCANARY2' where id = 'ca9a0000-0000-4000-8000-000000000001'",
    count: [
      "select t.n from public.list_promo_codes() as t (id, code, name, note, amount, ends_on, state, effective_state, n, unpaid, created_at, updated_at) where t.code = 'ZZCANARY2'",
      "select t.unpaid from public.list_promo_codes() as t (id, code, name, note, amount, ends_on, state, effective_state, n, unpaid, created_at, updated_at) where t.code = 'ZZCANARY2'",
    ],
  },
  "public.pending_reopening_request_count()": {
    count: "select public.pending_reopening_request_count()",
  },
  "public.recreate_marketing_agent(agent_id uuid, full_name text, phone text, whatsapp text, email text, reason text)": {
    setup: "update public.leads set referral_code = 'BJN-402' where id = 'ca9a0000-0000-4000-8000-000000000001'; select set_config('app.agent_status_change', 'a4a4a4a4-0000-4000-8000-000000000002', true); update public.marketing_agents set switched_off_at = now() where id = 'a4a4a4a4-0000-4000-8000-000000000002'; select set_config('app.agent_status_change', '', true)",
    count: [
      "select (public.recreate_marketing_agent('a4a4a4a4-0000-4000-8000-000000000002', 'Sample Person', '0700000101', null, 'sample@example.test', 'A sample reason') ->> 'student_count')::integer",
      "select (public.recreate_marketing_agent('a4a4a4a4-0000-4000-8000-000000000002', 'Sample Person', '0700000101', null, 'sample@example.test', 'A sample reason') ->> 'fee_change_count')::integer",
    ],
  },
  "public.set_agent_interview_discount(agent_id uuid, amount integer, reason text)": {
    setup: "update public.leads set referral_code = 'BJN-402' where id = 'ca9a0000-0000-4000-8000-000000000001'",
    count: "select (public.set_agent_interview_discount('a4a4a4a4-0000-4000-8000-000000000002', 12000, 'A sample reason') ->> 'fee_change_count')::integer",
  },
  "public.set_promo_code_state(id uuid, state text, reason text)": {
    setup: "insert into public.promo_codes (id, code, name, amount, created_at) values ('ca9a0000-0000-4000-8000-000000000e12', 'ZZCANARY2', 'Canary promo', 5000, now() - interval '1 hour'); update public.leads set referral_code = 'ZZCANARY2' where id = 'ca9a0000-0000-4000-8000-000000000001'",
    count: "select (public.set_promo_code_state('ca9a0000-0000-4000-8000-000000000e12', 'paused', 'A sample reason') ->> 'fee_change_count')::integer",
  },
  "public.set_standard_interview_discount(amount integer, reason text)": {
    setup: "update public.leads set referral_code = 'BJN-402' where id = 'ca9a0000-0000-4000-8000-000000000001'",
    count: "select (public.set_standard_interview_discount(12000, 'A sample reason') ->> 'fee_change_count')::integer",
  },
  "public.staff_bell_counts()": {
    // The canary holds two pending discount requests: Staff child and Sibling.
    gaps: [2, 1],
    count: [
      "select t.discounts from public.staff_bell_counts() as t (discounts, reopenings)",
      "select t.reopenings from public.staff_bell_counts() as t (discounts, reopenings)",
    ],
  },
  "public.update_promo_code(id uuid, name text, amount integer, ends_on date, note text, reason text)": {
    setup: "insert into public.promo_codes (id, code, name, amount, created_at) values ('ca9a0000-0000-4000-8000-000000000e12', 'ZZCANARY2', 'Canary promo', 5000, now() - interval '1 hour'); update public.leads set referral_code = 'ZZCANARY2' where id = 'ca9a0000-0000-4000-8000-000000000001'",
    count: "select (public.update_promo_code('ca9a0000-0000-4000-8000-000000000e12', 'Canary promo', 6000, null, null, 'A sample reason') ->> 'fee_change_count')::integer",
  },
  "public.year_seat_figures(schedule_year integer)": {
    count: "select sum((c ->> 'full')::integer + (c ->> 'first_instalment')::integer + (c ->> 'deposit')::integer + (c ->> 'occupied')::integer)::integer from jsonb_array_elements(public.year_seat_figures(2027) -> 'classes') c",
  },
}
