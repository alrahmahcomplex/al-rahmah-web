import { Client } from "pg"
import { afterAll, beforeAll, describe, expect, test } from "vitest"

import { anonClient, createThrowawayStaff, signedIn } from "../support/db"
import { SEEDED_AGENT, SUPER_ADMIN } from "../support/fixtures"
import {
  CANARY,
  CANARY_ARGS,
  CANARY_OTHER_CHILD_COLUMNS,
  CANARY_SETUP,
  CANARY_COUNTS,
  CANARY_NOT_REACHED,
  CANARY_LIST_REFUSED,
  CANARY_NOT_REFUSED,
  CANARY_SHOWN,
  CANARY_TABLES_SHOWN,
  FUNCTIONS,
  ONE_CLASS_ARGS,
  ONE_LEAD_ARGS,
  POLICIES,
  RELATIONS,
  type AgentAnswer,
  type ApiRole,
  type FunctionEntry,
} from "./api-surface"

// The permanent security test (#188). It reads what the `anon` and
// `authenticated` API roles can actually reach in the exposed schemas,
// checks every item against the checked-in list in ./api-surface.ts, and has
// the seeded Marketing Agent call every function and read every table. An
// agent session gets nothing from any staff function or table.

const EXPOSED = ["public", "graphql_public"]
const PRIVILEGES = ["select", "insert", "update", "delete", "truncate", "references", "trigger", "maintain"]

let sql: Client

beforeAll(async () => {
  sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
  await sql.connect()
})

afterAll(async () => {
  await sql?.end()
})

type CatalogFunction = { signature: string; schema: string; name: string; types: string[]; roles: ApiRole[] }

async function catalogFunctions(): Promise<CatalogFunction[]> {
  const { rows } = await sql.query<{ signature: string; schema: string; name: string; types: string[]; anon: boolean; authenticated: boolean }>(
    `select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature,
       n.nspname as schema, p.proname as name, p.proargtypes::regtype[]::text[] as types,
       has_function_privilege('anon', p.oid, 'execute') as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = any ($1)
       and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
     order by 1`,
    [EXPOSED],
  )
  return rows.map((row) => ({
    signature: row.signature,
    schema: row.schema,
    name: row.name,
    types: row.types,
    roles: [...(row.anon ? (["anon"] as const) : []), ...(row.authenticated ? (["authenticated"] as const) : [])],
  }))
}

type Caller = { userId: string; staffId: string }

// The sample arguments, or with `canary` the same call pointed at the
// school split's canary.
function sampleArgs(entry: FunctionEntry, canary: boolean): string[] {
  return Object.entries(entry.args).map(([name, sample]) => {
    if (!canary) return sample
    return entry.canary?.[name] ?? CANARY_ARGS[name] ?? sample
  })
}

// Whether a call pointed at the canary acts on that one student.
function aboutOneLead(entry: FunctionEntry): boolean {
  if (entry.canaryLookup) return false
  return Boolean(entry.canary) || ONE_LEAD_ARGS.some((name) => name in entry.args)
}

// Whether a call pointed at the canary acts on one stream or class.
function aboutOneClass(entry: FunctionEntry): boolean {
  return ONE_CLASS_ARGS.some((name) => name in entry.args)
}

// Whether a call pointed at the canary reaches it through a row the entry
// names or builds, rather than by the canary lead's own id.
function throughAnotherRow(entry: FunctionEntry): boolean {
  if (entry.canarySetup) return true
  return Boolean(entry.canary) && !ONE_LEAD_ARGS.some((name) => entry.canary && name in entry.canary)
}

// Calls `fn` with its entry's sample arguments as `role`, in a transaction
// that is rolled back. `authenticated` signs in as the seeded agent, or with
// `asStaff` as the Super Admin, who holds every permission (#237), or as the
// staff member given. With `canary`, the canary is made first, the call
// points at it, and `canary.number` gets its Admission Number.
async function answer(
  fn: CatalogFunction,
  role: ApiRole,
  { asStaff = false as boolean | Caller, canary = undefined as { number?: string } | undefined } = {},
): Promise<{ refused: string } | { returns: unknown[] }> {
  const entry = FUNCTIONS[fn.signature]
  const args = sampleArgs(entry, Boolean(canary))
  await sql.query("begin")
  try {
    if (entry.setup || canary) {
      await sql.query("select public.set_audit_actor('system')")
      if (canary) {
        await sql.query(CANARY_SETUP)
        const { rows } = await sql.query("select admission_number from public.leads where id = $1", [CANARY.leadId])
        canary.number = rows[0].admission_number
      }
      if (entry.setup) await sql.query(entry.setup)
      if (canary && entry.canarySetup) await sql.query(entry.canarySetup)
      await sql.query("select set_config('audit.actor_kind', '', true), set_config('audit.actor_staff_id', '', true)")
    }
    const values = args.length
      ? Object.values((await sql.query(`select ${args.map((arg, i) => `(${arg})::text as a${i}`).join(", ")}`)).rows[0])
      : []
    let userId = SEEDED_AGENT.userId
    if (asStaff === true && entry.staffCaller) {
      // A function the Super Admin never needs: its sample runs as the staff member named.
      const { rows } = await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [entry.staffCaller])
      asStaff = { userId: rows[0].user_id, staffId: entry.staffCaller }
    }
    if (asStaff) {
      const caller = asStaff === true ? { userId: SUPER_ADMIN.userId, staffId: SUPER_ADMIN.id } : asStaff
      userId = caller.userId
      await sql.query("select public.set_audit_actor('staff', $1)", [caller.staffId])
    }
    const claims = role === "anon" ? { role: "anon" } : { sub: userId, role: "authenticated" }
    await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)])
    await sql.query(`set local role ${role}`)
    const call = `${fn.schema}.${fn.name}(${fn.types.map((type, i) => `$${i + 1}::${type}`).join(", ")})`
    const { rows } = await sql.query(`select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) as v from ${call} t`, values)
    return { returns: rows[0].v as unknown[] }
  } catch (error) {
    const { message, detail } = error as Error & { detail?: string }
    return { refused: asStaff && detail ? `${message} (${detail})` : message }
  } finally {
    await sql.query("rollback")
  }
}

function expectAnswer(signature: string, got: { refused: string } | { returns: unknown[] }, expected: AgentAnswer) {
  if ("anyAnswer" in expected) {
    expect("returns" in got, `${signature} should answer: ${JSON.stringify(got)}`).toBe(true)
    return
  }
  expect(got, signature).toEqual(expected)
}

// Counts the rows `role` can see in `relation`, signed in as the seeded agent
// for `authenticated`.
async function visibleRows(relation: string, role: ApiRole): Promise<number | string> {
  await sql.query("begin")
  try {
    const claims = role === "anon" ? { role: "anon" } : { sub: SEEDED_AGENT.userId, role: "authenticated" }
    await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)])
    await sql.query(`set local role ${role}`)
    const { rows } = await sql.query<{ n: string }>(`select count(*) as n from ${relation}`)
    return Number(rows[0].n)
  } catch (error) {
    return (error as Error).message
  } finally {
    await sql.query("rollback")
  }
}

describe("the seeded agent", () => {
  test("is a signed-in agent principal, so the checks below test an agent", async () => {
    await sql.query("begin")
    try {
      await sql.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: SEEDED_AGENT.userId, role: "authenticated" }),
      ])
      const { rows } = await sql.query("select kind, agent_id from public.current_principal()")
      expect(rows).toEqual([{ kind: "agent", agent_id: SEEDED_AGENT.id }])
    } finally {
      await sql.query("rollback")
    }
  })
})

describe("functions", () => {
  test("every function the API roles can execute is on the list, with exactly those roles", async () => {
    const catalog = await catalogFunctions()
    const unlisted = catalog.filter((fn) => !FUNCTIONS[fn.signature]).map((fn) => fn.signature)
    expect(unlisted, "add these to tests/integration/api-surface.ts").toEqual([])

    const stale = Object.keys(FUNCTIONS).filter((signature) => !catalog.some((fn) => fn.signature === signature))
    expect(stale, "remove these from tests/integration/api-surface.ts").toEqual([])

    for (const fn of catalog) expect(fn.roles, fn.signature).toEqual(FUNCTIONS[fn.signature].roles)
  })

  test("every entry names each argument the function takes, in order", async () => {
    const { rows } = await sql.query<{ signature: string; names: string[] | null; count: number }>(
      `select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature,
         p.proargnames[1:p.pronargs] as names, p.pronargs as count
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = any ($1)`,
      [EXPOSED],
    )
    for (const row of rows) {
      const entry = FUNCTIONS[row.signature]
      if (!entry) continue
      const expected = Array.from({ length: row.count }, (_, i) => row.names?.[i] || `$${i + 1}`)
      expect(Object.keys(entry.args), row.signature).toEqual(expected)
    }
  })

  test("no deprecated overload outlives its removal date", () => {
    const today = new Date().toISOString().slice(0, 10)
    const overdue = Object.entries(FUNCTIONS).filter(([, entry]) => entry.removeBy && entry.removeBy < today)
    expect(overdue.map(([signature, entry]) => `${signature}: remove by ${entry.removeBy}`)).toEqual([])
  })

  test("the seeded agent gets the recorded answer, which is nothing, from every function", async () => {
    for (const fn of await catalogFunctions()) {
      if (!fn.roles.includes("authenticated")) continue
      expectAnswer(fn.signature, await answer(fn, "authenticated"), FUNCTIONS[fn.signature].agent)
    }
  })

  // The refusals above prove something only if the call itself was valid: a
  // sample with a bad argument would be refused whoever asked. So each
  // signed-in sample must succeed for a staff member who holds every
  // permission.
  test("every sample is a call an authorised staff member can make", async () => {
    const failed: string[] = []
    for (const fn of await catalogFunctions()) {
      if (!fn.roles.includes("authenticated")) continue
      const got = await answer(fn, "authenticated", { asStaff: true })
      if ("refused" in got) failed.push(`${fn.signature}: ${got.refused}`)
    }
    expect(failed, "fix these sample arguments in tests/integration/api-surface.ts").toEqual([])
  })

  test("a visitor with no session gets the same nothing from every function open to them", async () => {
    for (const fn of await catalogFunctions()) {
      if (!fn.roles.includes("anon")) continue
      expectAnswer(fn.signature, await answer(fn, "anon"), FUNCTIONS[fn.signature].agent)
    }
  })
})

// Every column privilege an API role holds, directly, through PUBLIC or
// through a role it belongs to, beyond what it holds on the whole relation.
async function columnGrants(): Promise<{ name: string; role: string; privilege: string }[]> {
  const { rows } = await sql.query(
    `select n.nspname || '.' || c.relname || '.' || a.attname as name, r.role, p.privilege
     from pg_attribute a
     join pg_class c on c.oid = a.attrelid
     join pg_namespace n on n.oid = c.relnamespace
     cross join unnest(array['anon', 'authenticated']) r (role)
     cross join unnest(array['select', 'insert', 'update', 'references']) p (privilege)
     where n.nspname = any ($1) and c.relkind in ('r', 'v', 'm', 'p', 'f') and a.attnum > 0 and not a.attisdropped
       and has_column_privilege(r.role, c.oid, a.attnum, p.privilege)
       and not has_table_privilege(r.role, c.oid, p.privilege)
     order by 1, 2, 3`,
    [EXPOSED],
  )
  return rows
}

describe("tables and views", () => {
  test("every relation's privileges for the API roles are on the list", async () => {
    const { rows } = await sql.query<{ name: string; authenticated: string[]; anon: string[] }>(
      `select n.nspname || '.' || c.relname as name,
         array(select p from unnest($2::text[]) p where has_table_privilege('authenticated', c.oid, p)) as authenticated,
         array(select p from unnest($2::text[]) p where has_table_privilege('anon', c.oid, p)) as anon
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = any ($1) and c.relkind in ('r', 'v', 'm', 'p', 'f')
       order by 1`,
      [EXPOSED, PRIVILEGES],
    )
    expect(Object.fromEntries(rows.map((row) => [row.name, { authenticated: row.authenticated, anon: row.anon }]))).toEqual(RELATIONS)
  })

  test("every table has row security on, and no column is granted on its own", async () => {
    const { rows: open } = await sql.query(
      `select n.nspname || '.' || c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = any ($1) and c.relkind in ('r', 'p') and not c.relrowsecurity`,
      [EXPOSED],
    )
    expect(open).toEqual([])

    expect(await columnGrants()).toEqual([])
  })

  test("the column check finds a column grant an API role holds through another role", async () => {
    await sql.query("begin")
    try {
      await sql.query("create role api_surface_column_probe nologin")
      await sql.query("grant update (id) on public.leads to api_surface_column_probe")
      await sql.query("grant api_surface_column_probe to authenticated")
      expect(await columnGrants()).toEqual([{ name: "public.leads.id", role: "authenticated", privilege: "update" }])
    } finally {
      await sql.query("rollback")
    }
  })

  test("the seeded agent and a visitor see no row of any relation", async () => {
    for (const [relation, entry] of Object.entries(RELATIONS)) {
      if (entry.authenticated.includes("select")) expect(await visibleRows(relation, "authenticated"), relation).toBe(0)
      if (entry.anon.includes("select")) expect(await visibleRows(relation, "anon"), relation).toBe(0)
    }
  })

  test("through the API, the signed-in agent and a visitor read no rows", async () => {
    const agent = await signedIn(SEEDED_AGENT)
    const visitor = anonClient()
    for (const [relation, entry] of Object.entries(RELATIONS)) {
      const [schema, table] = relation.split(".")
      if (schema !== "public" || !entry.authenticated.includes("select")) continue
      const asAgent = await agent.from(table).select("*").limit(1)
      expect(asAgent.data ?? [], relation).toEqual([])
      const asVisitor = await visitor.from(table).select("*").limit(1)
      expect(asVisitor.data ?? [], relation).toEqual([])
    }
  })
})

describe("policies", () => {
  test("every policy is on the list, word for word", async () => {
    const { rows } = await sql.query<{ key: string; command: string; roles: string[]; using: string | null; check: string | null }>(
      `select schemaname || '.' || tablename || ': ' || policyname as key, cmd as command, roles::text[] as roles,
         qual as using, with_check as check
       from pg_policies where schemaname = any ($1) order by 1`,
      [EXPOSED],
    )
    expect(Object.fromEntries(rows.map(({ key, ...policy }) => [key, policy]))).toEqual(POLICIES)
  })

  test("every policy is gated on a base check that refuses an agent", () => {
    for (const [key, policy] of Object.entries(POLICIES)) {
      for (const expression of [policy.using, policy.check]) {
        if (expression === null) continue
        expect(expression, key).toMatch(/\b(has_permission|is_active_staff|manages_role)\(/)
      }
    }
  })
})

// The Super Admin (#237) exists only through migrations. Named triggers, and
// the delete refusals every audited table has, refuse each change for every
// database role: the owner, the secret key's service_role and a signed-in
// session. Only a migration that disables a trigger by name can make one.
describe("the Super Admin's freeze", () => {
  const ROLE = SUPER_ADMIN.roleId
  const HOLDER = SUPER_ADMIN.id
  const MANAGER_ID = "a1a1a1a1-0000-4000-8000-000000000001"
  const REFUSALS: [string, string, string][] = [
    ["renaming the role", `update public.roles set name = 'Renamed' where id = '${ROLE}'`, "super_admin_frozen"],
    ["changing its permission set", `update public.roles set permissions = array['leads.view'] where id = '${ROLE}'`, "super_admin_frozen"],
    ["retiring it", `update public.roles set retired = true where id = '${ROLE}'`, "super_admin_frozen"],
    ["deleting it", `delete from public.roles where id = '${ROLE}'`, "delete_refused"],
    [
      "adding a second holder",
      `insert into public.staff_members (full_name, email, role_id) values ('Second Holder', 'second-holder@example.test', '${ROLE}')`,
      "super_admin_frozen",
    ],
    ["moving someone into the role", `update public.staff_members set role_id = '${ROLE}' where id = '${MANAGER_ID}'`, "super_admin_frozen"],
    [
      "moving the holder out of it",
      `update public.staff_members set role_id = (select id from public.roles where name = 'Admissions Manager') where id = '${HOLDER}'`,
      "super_admin_frozen",
    ],
    ["deactivating the holder", `update public.staff_members set active = false where id = '${HOLDER}'`, "super_admin_frozen"],
    ["renaming the holder", `update public.staff_members set full_name = 'Someone Else' where id = '${HOLDER}'`, "super_admin_frozen"],
    ["changing the holder's email", `update public.staff_members set email = 'other@example.test' where id = '${HOLDER}'`, "super_admin_frozen"],
    ["deleting the holder", `delete from public.staff_members where id = '${HOLDER}'`, "delete_refused"],
    ["giving a role audit.view", `update public.roles set permissions = permissions || array['audit.view'] where name = 'Admissions Manager'`, "audit_view_reserved"],
    ["creating a role with audit.view", "insert into public.roles (name, permissions) values ('Auditor', array['audit.view'])", "audit_view_reserved"],
    // Roles v2 (#241): the role neither manages nor is managed.
    [
      "putting the role in a managed set",
      `insert into public.role_managed_roles (role_id, managed_role_id) values ((select id from public.roles where name = 'Admissions Manager'), '${ROLE}')`,
      "super_admin_frozen",
    ],
    [
      "giving the role a managed set",
      `insert into public.role_managed_roles (role_id, managed_role_id) values ('${ROLE}', (select id from public.roles where name = 'Admissions Staff'))`,
      "super_admin_frozen",
    ],
    [
      "deleting a managed-set pair",
      "delete from public.role_managed_roles",
      "delete_refused",
    ],
  ]

  async function refusedAs(dbRole: "postgres" | "service_role", statement: string): Promise<string> {
    await sql.query("begin")
    try {
      await sql.query("select public.set_audit_actor('system')")
      if (dbRole === "service_role") await sql.query("set local role service_role")
      await sql.query(statement)
      return "accepted"
    } catch (error) {
      return (error as Error).message
    } finally {
      await sql.query("rollback")
    }
  }

  for (const [change, statement, code] of REFUSALS) {
    for (const dbRole of ["postgres", "service_role"] as const) {
      test(`${change} is refused for ${dbRole} with ${code}`, async () => {
        expect(await refusedAs(dbRole, statement)).toBe(code)
      })
    }
  }

  test("the holder still takes their first login and dismisses notices", async () => {
    await sql.query("begin")
    try {
      await sql.query("select public.set_audit_actor('system')")
      await sql.query(`update public.staff_members set notices_seen_at = now() where id = '${HOLDER}'`)
      const { rows } = await sql.query(`select user_id from public.staff_members where id = '${HOLDER}'`)
      expect(rows[0].user_id).toBe(SUPER_ADMIN.userId)
      // A login already linked stays linked.
      await expect(sql.query(`update public.staff_members set user_id = null where id = '${HOLDER}'`)).rejects.toThrow("super_admin_frozen")
    } finally {
      await sql.query("rollback")
    }
  })
})

// The school split's guard (#616, ADR 0011). A staff member holding every
// permission except the secondary school calls every function signed-in
// staff may call, pointed at a secondary-school canary, and reads every
// table. Neither may show the canary, except for the functions on
// CANARY_SHOWN, each with its reason.
describe("the school split's canary", () => {
  // What require_lead_access gives as the detail of a secondary student's no_access.
  const NO_ACCESS_DETAIL = '{"school": "secondary"}'
  let primaryOnly: Caller

  beforeAll(async () => {
    const { rows } = await sql.query<{ name: string }>(
      "select name from public.permissions where name not in ('school.secondary', 'audit.view') order by position",
    )
    const staff = await createThrowawayStaff(rows.map((row) => row.name))
    const member = await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [staff.id])
    primaryOnly = { userId: member.rows[0].user_id, staffId: staff.id }
  })

  // Runs `work` with the canary made, as the primary-only staff member from
  // `asStaff` on, in a transaction that is rolled back.
  // `snapshot`: one snapshot for the whole transaction, so students other
  // tests add meanwhile don't move a count between two reads.
  async function withCanary<T>(
    work: (number: string, asStaff: () => Promise<void>) => Promise<T>,
    { snapshot = false }: { snapshot?: boolean } = {},
  ): Promise<T> {
    await sql.query(snapshot ? "begin isolation level repeatable read" : "begin")
    try {
      await sql.query("select public.set_audit_actor('system')")
      await sql.query(CANARY_SETUP)
      const { rows } = await sql.query("select admission_number from public.leads where id = $1", [CANARY.leadId])
      return await work(rows[0].admission_number, async () => {
        await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: primaryOnly.userId, role: "authenticated" })])
        await sql.query("set local role authenticated")
      })
    } finally {
      await sql.query("rollback")
    }
  }

  function shows(answerText: string, number: string): boolean {
    return answerText.includes(CANARY.idPrefix) || answerText.toUpperCase().includes(CANARY.nameToken) || answerText.includes(number)
  }

  test("the staff member sees the primary school only, and still reads the canary's brother", async () => {
    const seen = await withCanary(async (_number, asStaff) => {
      await asStaff()
      const { rows } = await sql.query<{
        all: boolean
        secondary: boolean
        brother: number
      }>(
        `select public.staff_sees_all() as all, 'FORM 2'::public.lead_class = any (public.staff_classes()) as secondary,
           (select count(*)::int from public.leads where id = $1) as brother`,
        [CANARY.siblingId],
      )
      return rows[0]
    })
    expect(seen).toEqual({ all: false, secondary: false, brother: 1 })
  })

  // A call naming a second student checks it too, and the school comes
  // before anything else about the student: a closed student, a request of
  // another kind or a walk-in still answers no_access (#626 review).
  test("a second student a call names is checked, and the school comes first", async () => {
    const answers = await withCanary(async () => {
      const call = async (query: string, values: unknown[]) => {
        await sql.query("savepoint call")
        try {
          await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: primaryOnly.userId, role: "authenticated" })])
          await sql.query("set local role authenticated")
          await sql.query(query, values)
          return "ok"
        } catch (error) {
          const { message, detail } = error as Error & { detail?: string }
          return message === "no_access" ? `${message} (${detail})` : message
        } finally {
          await sql.query("rollback to savepoint call")
        }
      }
      const visit = `jsonb_build_array(jsonb_build_object(
        'lead_id', '${CANARY.leadId}', 'first_name', 'Quilla', 'father_first', 'Hamisi', 'father_middle', 'Juma', 'father_last', 'Kanari',
        'previous_school', jsonb_build_object('not_known', true),
        'custodian', jsonb_build_object('person', 1, 'relationship', 'Mother')))`
      const result = {
        linkToHidden: await call("select public.link_sibling($1, $2, 'HAMISI JUMA KANARI', null, null, null)", [CANARY.siblingId, CANARY.leadId]),
        requestNamingHidden: await call("select public.request_sibling_discount($1, 'A note', gen_random_uuid(), $2)", [CANARY.siblingId, CANARY.leadId]),
        grantOnOtherKind: await call("select public.preview_sibling_grant($1)", [`${CANARY.idPrefix}000000000401`]),
        visitOfWalkIn: await call(
          `select public.complete_admission_visit(current_date, '[{"contact_id": "${CANARY.contactId}"}]'::jsonb, ${visit})`,
          [],
        ),
        mixedFamilyContact: await call("select public.update_guardian_contact($1, '{}'::jsonb, null, null)", [CANARY.contactId]),
        registerSiblingOfHidden: await call(
          `select public.register_students(current_date,
            '[{"first_name": "Sample", "middle_name": "Api", "last_name": "Parent", "phone": "0689999001"}]'::jsonb,
            jsonb_build_array(jsonb_build_object(
              'first_name', 'Neema', 'father_first', 'Hamisi', 'father_middle', 'Juma', 'father_last', 'Kanari',
              'class_name', 'KG 1', 'enrollment_year', extract(year from public.tanzania_today())::int + 1,
              'day_or_boarding', 'Day', 'custodian', jsonb_build_object('person', 1, 'relationship', 'Mother'),
              'sibling_of', jsonb_build_object('lead_id', $1::uuid))))`,
          [CANARY.leadId],
        ),
      }
      // The brother joins the canary's group by his father's name, the canary
      // pays the full fee, and the brother asks for the Sibling 10%. Previews
      // about the brother read the canary's fee and tie without refusing.
      await sql.query(
        `insert into public.sibling_group_members (lead_id, group_id, legacy, basis, cause, joined_at)
         values ($1, $2, false, 'matched', 'sibling_link', now())
         on conflict (lead_id) do update set group_id = excluded.group_id, legacy = false, basis = excluded.basis, cause = excluded.cause, joined_at = excluded.joined_at`,
        [CANARY.siblingId, `${CANARY.idPrefix}000000000c02`],
      )
      await sql.query("update public.sibling_group_members set basis = 'matched' where lead_id = $1", [CANARY.leadId])
      await sql.query("update public.sibling_groups set full_payer_lead_id = $1, full_payer_chosen_at = now() where id = $2", [CANARY.leadId, `${CANARY.idPrefix}000000000c02`])
      await sql.query(
        `insert into public.discount_requests (id, lead_id, kind, note, requested_by, state, group_id)
         values ($1, $2, 'sibling', 'Sister in FORM 2', 'a1a1a1a1-0000-4000-8000-000000000003', 'pending', $3)`,
        [`${CANARY.idPrefix}000000000c08`, CANARY.siblingId, `${CANARY.idPrefix}000000000c02`],
      )
      const fatherNameBesideHidden = await call("select public.preview_father_name_change($1, 'OMARI ALLY KANARI')", [CANARY.siblingId])
      // The brother's request waits on him: he counts once it is granted.
      await sql.query("update public.sibling_group_members set basis = 'request_needed' where lead_id = $1", [CANARY.siblingId])
      const grantWithHiddenPayer = await call("select public.preview_sibling_grant($1)", [`${CANARY.idPrefix}000000000c08`])
      // The canary archived: the payment check still answers no_access first.
      await sql.query("update public.leads set closure = 'Archived', closure_reason = 'Enrolled elsewhere' where id = $1", [CANARY.leadId])
      const closedPayment = await call("select public.preview_school_fee_payment($1, 'full_payment', 1000, current_date)", [CANARY.leadId])
      // The brother moved to the secondary school: the family's contact is
      // the other school's alone.
      await sql.query("update public.leads set class_name = 'FORM 1' where id = $1", [CANARY.siblingId])
      const secondaryContact = await call("select public.update_guardian_contact($1, '{}'::jsonb, null, null)", [CANARY.contactId])
      return { ...result, fatherNameBesideHidden, grantWithHiddenPayer, closedPayment, secondaryContact }
    })
    const refused = `no_access (${NO_ACCESS_DETAIL})`
    expect(answers).toEqual({
      // Part 3d: a brother or sister in the other school may be linked and
      // named. The request is refused only because the brother is in no
      // sibling group yet (not_linked), as for any sibling.
      linkToHidden: "ok",
      requestNamingHidden: "invalid",
      grantOnOtherKind: refused,
      visitOfWalkIn: refused,
      // The brother, a primary child, is on the contact: the edit goes ahead.
      mixedFamilyContact: "ok",
      registerSiblingOfHidden: refused,
      // About the brother, with the canary in his group: what the canary's fee
      // and tie show is part 3's; the brother's preview isn't refused.
      fatherNameBesideHidden: "ok",
      grantWithHiddenPayer: "ok",
      closedPayment: refused,
      secondaryContact: refused,
    })
  })

  // The split's off switch (ADR 0011): staff_classes() answering every class
  // lets the guard through too, though it checks a permission first.
  test("staff_classes() answering every class turns require_lead_access off", async () => {
    const answer = await withCanary(async () => {
      await sql.query(
        "create or replace function public.staff_classes() returns public.lead_class[] language sql stable security definer set search_path = '' as $$ select enum_range(null::public.lead_class) $$",
      )
      await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: primaryOnly.userId, role: "authenticated" })])
      await sql.query("select public.require_lead_access($1)", [CANARY.leadId])
      return "ok"
    })
    expect(answer).toBe("ok")
  })

  // What require_lead_access answers each caller. It is granted to no
  // signed-in role, so it is called as its owner with the session's claims,
  // as the functions that call it do.
  test("require_lead_access refuses another school's student, and only for a signed-in session", async () => {
    const answers = await withCanary(async () => {
      const ask = async (claims: object | null, leadId: string) => {
        await sql.query("select set_config('request.jwt.claims', $1, true)", [claims ? JSON.stringify(claims) : ""])
        await sql.query("savepoint ask")
        try {
          await sql.query("select public.require_lead_access($1)", [leadId])
          return "ok"
        } catch (error) {
          const { message, detail } = error as Error & { detail?: string }
          return detail ? `${message} (${detail})` : message
        } finally {
          await sql.query("rollback to savepoint ask")
        }
      }
      const staff = { sub: primaryOnly.userId, role: "authenticated" }
      return {
        canary: await ask(staff, CANARY.leadId),
        brother: await ask(staff, CANARY.siblingId),
        missing: await ask(staff, "ca9a0000-0000-4000-8000-ffffffffffff"),
        serverKeyMissing: await ask({ role: "service_role" }, "ca9a0000-0000-4000-8000-ffffffffffff"),
        superAdmin: await ask({ sub: SUPER_ADMIN.userId, role: "authenticated" }, CANARY.leadId),
        serverKey: await ask({ role: "service_role" }, CANARY.leadId),
        visitor: await ask({ role: "anon" }, CANARY.leadId),
        noSession: await ask(null, CANARY.leadId),
      }
    })
    expect(answers).toEqual({
      canary: `no_access (${NO_ACCESS_DETAIL})`,
      brother: "ok",
      missing: "not_found",
      superAdmin: "ok",
      // The server's secret key (the public forms use it) and the database's
      // own jobs act on any student, but a missing one is still missing.
      serverKey: "ok",
      serverKeyMissing: "not_found",
      // A visitor sees no school.
      visitor: `no_access (${NO_ACCESS_DETAIL})`,
      noSession: "ok",
    })
  })

  // A contact is readable when one of its children is, and a sibling group
  // when one of its members is: with the brother moved to the secondary
  // school too, the family is out of sight.
  test("a contact or sibling group whose students are all in the other school is hidden", async () => {
    const seen = await withCanary(async (_number, asStaff) => {
      const read = async () => {
        const { rows } = await sql.query<{ contacts: number; groups: number }>(
          `select (select count(*)::int from public.guardian_contacts where id = $1) as contacts,
             (select count(*)::int from public.sibling_groups where id = $2) as groups`,
          [CANARY.contactId, `${CANARY.idPrefix}000000000c02`],
        )
        return rows[0]
      }
      await sql.query(
        `insert into public.sibling_group_members (lead_id, group_id, legacy, basis, cause, joined_at)
         values ($1, $2, false, 'request_needed', 'sibling_link', now())
         on conflict (lead_id) do update set group_id = excluded.group_id`,
        [CANARY.siblingId, `${CANARY.idPrefix}000000000c02`],
      )
      await asStaff()
      const withBrother = await read()
      await sql.query("reset role")
      await sql.query("update public.leads set class_name = 'FORM 1' where id = $1", [CANARY.siblingId])
      await asStaff()
      return { withBrother, without: await read() }
    })
    expect(seen).toEqual({ withBrother: { contacts: 1, groups: 1 }, without: { contacts: 0, groups: 0 } })
  })

  // Every function signed-in staff may call, once as the staff member and
  // once as the Super Admin, pointed at the canary. The tests below read the
  // same sweep. The Super Admin sees both schools: their answer shows whether
  // the call reached the canary at all.
  type Swept = {
    signature: string
    shown: boolean
    refusedNoAccess: boolean
    // Refused with no_access, whatever the detail.
    refusedAnyNoAccess: boolean
    aboutOneLead: boolean
    aboutOneClass: boolean
    adminRefused: string | null
    adminShown: boolean
  }
  let sweep: Promise<Swept[]> | undefined
  function sweepFunctions() {
    sweep ??= (async () => {
      const answers: Swept[] = []
      for (const fn of await catalogFunctions()) {
        if (!fn.roles.includes("authenticated")) continue
        const canary: { number?: string } = {}
        const got = await answer(fn, "authenticated", { asStaff: primaryOnly, canary })
        const admin: { number?: string } = {}
        const adminGot = await answer(fn, "authenticated", { asStaff: true, canary: admin })
        answers.push({
          signature: fn.signature,
          shown: shows(JSON.stringify(got), canary.number ?? ""),
          refusedNoAccess: "refused" in got && got.refused === `no_access (${NO_ACCESS_DETAIL})`,
          refusedAnyNoAccess: "refused" in got && got.refused.startsWith("no_access"),
          aboutOneLead: aboutOneLead(FUNCTIONS[fn.signature]),
          aboutOneClass: aboutOneClass(FUNCTIONS[fn.signature]),
          adminRefused: "refused" in adminGot ? adminGot.refused : null,
          adminShown: shows(JSON.stringify(adminGot), admin.number ?? ""),
        })
      }
      return answers
    })()
    return sweep
  }

  // An empty answer pointed at the canary proves something only if it is a
  // call the Super Admin can make: one refused for a bad argument is refused
  // whoever asks. A function named straight at the canary lead is exempt:
  // no_access with the canary's school can only come from
  // require_lead_access, which runs before the function's own checks. One
  // reaching the canary through another row (a request, a batch, a form) is
  // not, since a wrong row would miss the canary unseen.
  test("every call pointed at the canary, other than straight at its lead, is one the Super Admin can make", { timeout: 600_000 }, async () => {
    const refused = (await sweepFunctions())
      .filter((got) => (!got.aboutOneLead || throughAnotherRow(FUNCTIONS[got.signature])) && got.adminRefused)
      .map((got) => `${got.signature}: ${got.adminRefused}`)
    expect(refused, "fix these canary arguments in tests/integration/api-surface.ts").toEqual([])
  })

  // Every function signed-in staff may call reaches the canary: the Super
  // Admin's answer shows it, or the staff member's call is refused with the
  // canary's no_access. A function that can't is listed with a reason, so a
  // new function is on neither list until someone decides which it is.
  test("the canary reaches every function signed-in staff may call, except those listed", { timeout: 600_000 }, async () => {
    const missed = (await sweepFunctions()).filter((got) => !got.adminShown && !got.refusedNoAccess).map((got) => got.signature)
    const unlisted = missed.filter((signature) => !CANARY_NOT_REACHED[signature])
    expect(unlisted, "give the canary what these read (CANARY_SETUP, or the entry's canary and canarySetup), or list them in CANARY_NOT_REACHED with a reason").toEqual([])
    const stale = Object.keys(CANARY_NOT_REACHED).filter((signature) => !missed.includes(signature))
    expect(stale, "these now reach the canary: remove them from CANARY_NOT_REACHED").toEqual([])
  })

  test("no function shows the canary, except those listed with a reason", { timeout: 300_000 }, async () => {
    const shown = (await sweepFunctions()).filter((got) => got.shown).map((got) => got.signature)
    const unlisted = shown.filter((signature) => !CANARY_SHOWN[signature])
    expect(unlisted, "scope these by school, or list them in CANARY_SHOWN with a reason").toEqual([])
    const stale = Object.keys(CANARY_SHOWN).filter((signature) => !shown.includes(signature))
    expect(stale, "these no longer show the canary: remove them from CANARY_SHOWN").toEqual([])
  })

  // A function about one lead refuses a lead the caller may not see with
  // no_access, reads and writes alike (require_lead_access).
  test("every function about one lead refuses the canary with no_access, except those listed", { timeout: 300_000 }, async () => {
    const answers = (await sweepFunctions()).filter((got) => got.aboutOneLead)
    const acting = answers.filter((got) => !got.refusedNoAccess).map((got) => got.signature)
    const unlisted = acting.filter((signature) => !CANARY_NOT_REFUSED[signature])
    expect(unlisted, "call require_lead_access in these, or list them in CANARY_NOT_REFUSED with a reason").toEqual([])
    const stale = Object.keys(CANARY_NOT_REFUSED).filter((signature) => !acting.includes(signature))
    expect(stale, "these now refuse the canary: remove them from CANARY_NOT_REFUSED").toEqual([])
  })

  // A list or count leaves out a student the caller may not see. Refusing the
  // whole answer would break the page for everyone with one school.
  test("no list or count refuses with no_access, except those listed", { timeout: 600_000 }, async () => {
    const refusing = (await sweepFunctions())
      .filter((got) => !got.aboutOneLead && !got.aboutOneClass && got.refusedAnyNoAccess)
      .map((got) => got.signature)
    const unlisted = refusing.filter((signature) => !CANARY_LIST_REFUSED[signature])
    expect(unlisted, "filter these by school, or list them in CANARY_LIST_REFUSED with a reason").toEqual([])
    const stale = Object.keys(CANARY_LIST_REFUSED).filter((signature) => !refusing.includes(signature))
    expect(stale, "these no longer refuse the canary: remove them from CANARY_LIST_REFUSED").toEqual([])
  })

  // A paged read pages over the students the caller may see.
  // interview_release_status_of_year runs as the caller, so row-level
  // security on interviews drops other schools' students before the page
  // limit. Paging the year five at a time, stopping at the first short page
  // as the Interviews screen does, the staff member reads every interview of
  // a primary student. Making the function security definer breaks this.
  test("a paged read leaves out other schools' students before the page, not after", async () => {
    const read = await withCanary(async (_number, asStaff) => {
      const { rows: seen } = await sql.query(
        `select count(*)::integer as n from public.interviews i join public.leads l on l.id = i.lead
         where i.serial_year = 2027 and public.school_of_class(l.class_name) = 'primary'`,
      )
      // The year's first page must hold another school's interview, or
      // filtering after the page would pass too.
      const { rows: mixed } = await sql.query(
        `select count(*)::integer as n from (
           select l.class_name from public.interviews i join public.leads l on l.id = i.lead
           where i.serial_year = 2027 order by i.serial_number limit 5
         ) first where public.school_of_class(first.class_name) <> 'primary'`,
      )
      await asStaff()
      let paged = 0
      for (let offset = 0; ; offset += 5) {
        const { rows } = await sql.query("select interview_id from public.interview_release_status_of_year(2027, 5, $1)", [offset])
        paged += rows.length
        if (rows.length < 5) break
      }
      return { paged, seen: seen[0].n, otherSchoolOnFirstPage: mixed[0].n }
    }, { snapshot: true })
    expect(read.otherSchoolOnFirstPage, "the seed's first page of 2027 interviews must hold another school's").toBeGreaterThan(0)
    expect(read.paged).toBe(read.seen)
  })

  // Greptile on #627: a row naming a student keeps the class it was made
  // for, and the student may have moved since into the other school. The
  // canary, now in FORM 2, was asked a STD 7 stream for twice: once still
  // open and once closed.
  test("a stream request made for the canary in a primary class shows her only to those who see her class now", async () => {
    const OPEN = `${CANARY.idPrefix}000000000711`
    const CLOSED = `${CANARY.idPrefix}000000000712`
    const seen = await withCanary(async (number, asStaff) => {
      await sql.query(
        `insert into public.stream_requests (id, enrollment_year, class_name, need, lead_id, requested_by, resolved_at)
         values ($1, 2027, 'STD 7', 'Girls', $3, $4, null), ($2, 2027, 'STD 7', null, $3, $4, now())`,
        [OPEN, CLOSED, CANARY.leadId, SUPER_ADMIN.id],
      )
      const read = async () => {
        const { rows } = await sql.query<{ streams: { requests: { id: string }[] } }>("select public.year_streams(2027) as streams")
        const requests = rows[0].streams.requests.filter((r) => [OPEN, CLOSED].includes(r.id))
        return { requests: requests.map((r) => r.id).sort(), shows: shows(JSON.stringify(requests), number) }
      }
      await sql.query("savepoint before_staff")
      await asStaff()
      const staff = await read()
      await sql.query("rollback to savepoint before_staff")
      await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: SUPER_ADMIN.userId, role: "authenticated" })])
      await sql.query("set local role authenticated")
      const admin = await read()
      return { staff, admin }
    })
    expect(seen.staff).toEqual({ requests: [], shows: false })
    expect(seen.admin).toEqual({ requests: [OPEN, CLOSED].sort(), shows: true })
  })

  // A count can't show the canary by name: with the canary set up to be
  // counted, the gap between the Super Admin's count and the staff member's
  // closes by one for each of the canary's rows it counts when the canary
  // moves to the primary school. Every count on CANARY_NOT_REACHED has a
  // check, one for each number it answers.
  test("every count leaves out the canary: moving it to the primary school closes the gap by one", { timeout: 300_000 }, async () => {
    const counts = Object.keys(CANARY_NOT_REACHED).filter((signature) => CANARY_NOT_REACHED[signature].category === "count")
    expect(Object.keys(CANARY_COUNTS).sort(), "give each count on CANARY_NOT_REACHED a check in CANARY_COUNTS").toEqual(counts.sort())
    const gaps: Record<string, (number | string)[]> = {}
    for (const [signature, check] of Object.entries(CANARY_COUNTS)) {
      const queries = [check.count].flat()
      gaps[signature] = await withCanary(async () => {
        if (check.setup) {
          await sql.query("savepoint setup")
          try {
            await sql.query(check.setup)
          } catch (error) {
            await sql.query("rollback to savepoint setup")
            return [`setup: ${(error as Error).message}`]
          }
        }
        const ask = async (userId: string, query: string): Promise<number | string> => {
          await sql.query("savepoint count")
          try {
            await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })])
            await sql.query("set local role authenticated")
            const { rows } = await sql.query({ text: query, rowMode: "array" })
            return Number(rows[0]?.[0] ?? 0)
          } catch (error) {
            return (error as Error).message
          } finally {
            await sql.query("rollback to savepoint count")
          }
        }
        const gap = async (query: string): Promise<number | string> => {
          const staff = await ask(primaryOnly.userId, query)
          const admin = await ask(SUPER_ADMIN.userId, query)
          return typeof staff === "number" && typeof admin === "number" ? admin - staff : `staff ${staff}, Super Admin ${admin}`
        }
        const gapsOf = async () => {
          const each: (number | string)[] = []
          for (const query of queries) each.push(await gap(query))
          return each
        }
        // Other students of the secondary school are missing from the staff
        // member's count too; moving the canary to the primary school shows
        // what the canary alone takes away.
        const hidden = await gapsOf()
        await sql.query("update public.leads set class_name = 'STD 3' where id = $1", [CANARY.leadId])
        const seen = await gapsOf()
        return hidden.map((before, i) => {
          const after = seen[i]
          return typeof before === "number" && typeof after === "number" ? before - after : `${before}; in STD 3: ${after}`
        })
      }, { snapshot: true })
    }
    expect(gaps).toEqual(
      Object.fromEntries(Object.entries(CANARY_COUNTS).map(([signature, check]) => [signature, check.gaps ?? [check.count].flat().map(() => 1)])),
    )
  })

  // The tables that hold a student's rows: a foreign key to leads, direct or
  // through another table. A row is the canary's when its key names the
  // canary or a row of the canary's.
  async function canaryRowFilters(): Promise<Map<string, string>> {
    const { rows: keys } = await sql.query<{
      child: string
      parent: string
      columns: string[]
      parent_columns: string[]
    }>(
      `select c.conrelid::regclass::text as child, c.confrelid::regclass::text as parent,
         array(select a.attname::text from unnest(c.conkey) with ordinality k (n, i) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n order by k.i) as columns,
         array(select a.attname::text from unnest(c.confkey) with ordinality k (n, i) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n order by k.i) as parent_columns
       from pg_constraint c join pg_namespace n on n.oid = c.connamespace
       where c.contype = 'f' and n.nspname = 'public' and c.conrelid <> c.confrelid`,
    )
    const filters = new Map([["leads", `id = '${CANARY.leadId}'`]])
    for (let depth = 0; depth < 4; depth++) {
      for (const key of keys) {
        const parent = filters.get(key.parent)
        if (!parent || key.child === "leads") continue
        if (key.parent === "leads" && key.columns.length === 1 && CANARY_OTHER_CHILD_COLUMNS[`${key.child}.${key.columns[0]}`]) continue
        const filter = `(${key.columns.join(", ")}) in (select ${key.parent_columns.join(", ")} from public.${key.parent} where ${parent})`
        const known = filters.get(key.child)
        if (!known?.includes(filter)) filters.set(key.child, known ? `${known} or ${filter}` : filter)
      }
    }
    return filters
  }

  test("every table holding a student's rows holds the canary's, and the staff member reads none of them", async () => {
    const filters = await canaryRowFilters()
    const result = await withCanary(async (_number, asStaff) => {
      const rowsOf = new Map<string, string[]>()
      for (const [table, filter] of filters) {
        const { rows } = await sql.query<{ rows: string[] }>(`select coalesce(array_agg(ctid::text), '{}') as rows from public.${table} where ${filter}`)
        rowsOf.set(table, rows[0].rows)
      }
      await asStaff()
      const empty: string[] = []
      const read: Record<string, number> = {}
      for (const [table, rows] of rowsOf) {
        if (rows.length === 0) empty.push(table)
        if (!RELATIONS[`public.${table}`]?.authenticated.includes("select")) continue
        const { rows: seen } = await sql.query<{ n: number }>(`select count(*)::int as n from public.${table} where ctid = any ($1::tid[])`, [rows])
        if (seen[0].n > 0) read[table] = seen[0].n
      }
      return { empty, read }
    })
    expect(result.empty, "give the canary a row in these tables (CANARY_SETUP)").toEqual([])
    expect(result.read, "the staff member read these canary rows").toEqual({})
  })

  test("no table the staff member reads shows the canary's name, Admission Number or ids, except those listed", async () => {
    const found = await withCanary(async (number, asStaff) => {
      await asStaff()
      const shown: string[] = []
      for (const [relation, entry] of Object.entries(RELATIONS)) {
        if (!entry.authenticated.includes("select")) continue
        const { rows } = await sql.query<{ n: number }>(
          `select count(*)::int as n from ${relation} t where upper(t::text) like $1 or t::text like $2 or t::text like $3`,
          [`%${CANARY.nameToken}%`, `%${number}%`, `%${CANARY.idPrefix}%`],
        )
        if (rows[0].n > 0) shown.push(relation)
      }
      return shown
    })
    const unlisted = found.filter((relation) => !CANARY_TABLES_SHOWN[relation])
    expect(unlisted, "scope these by school, or list them in CANARY_TABLES_SHOWN with a reason").toEqual([])
    const stale = Object.keys(CANARY_TABLES_SHOWN).filter((relation) => !found.includes(relation))
    expect(stale, "these no longer show the canary: remove them from CANARY_TABLES_SHOWN").toEqual([])
  })

  test("every view in the exposed schemas runs as its caller", async () => {
    const { rows } = await sql.query(
      `select n.nspname || '.' || c.relname as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = any ($1) and c.relkind in ('v', 'm')
         and not coalesce(c.reloptions @> array['security_invoker=true'] or c.reloptions @> array['security_invoker=on'], false)`,
      [EXPOSED],
    )
    expect(rows).toEqual([])
  })
})
