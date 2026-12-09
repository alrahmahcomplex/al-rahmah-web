import { randomInt } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { ACCOUNTANT, ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { inRolledBackTransaction } from "../tests/support/db"
import { signInOnce } from "./log-in"

// Register students (#308, prototype v38), as Admissions Staff use it. Every
// run invents its own names and phone numbers, so runs never collide with
// each other or with the seeded leads.

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + randomInt(0, 26))).join("")
const word = (start: string) => `${start}${letters(4)}`
const phone = () => `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
type Father = [string, string, string]
const father = (): Father => [word("JUMA"), word("SALIM"), word("MRISHO")]
const full = (first: string, f: Father) => `${first} ${f[0]} ${f[2]}`

const open = (page: Page) => page.locator(".gf-step.gf-open")
const go = (page: Page, name: string | RegExp) => open(page).getByRole("button", { name, exact: typeof name === "string" })
// A tile's radio sits under its label, so the label is what takes the click.
const pick = (page: Page, name: string | RegExp, within = open(page)) =>
  within.locator("label").filter({ has: page.getByRole("radio", { name, exact: typeof name === "string" }) }).click()

async function start(page: Page) {
  await page.goto("/staff")
  await page.getByRole("link", { name: "Register students" }).first().click()
  await expect(page.getByRole("heading", { name: "Register students", level: 1 })).toBeVisible()
  await expect(page.getByRole("heading", { name: "What is the student’s name?" })).toBeVisible()
}

async function student(page: Page, first: string, f: Father, cls: { tab: string; name: string } | "FORM 1", board: "Day" | "Boarding", gender: "Boy" | "Girl" = "Girl") {
  const step = open(page)
  await step.getByRole("textbox", { name: "Student’s name" }).fill(first)
  await step.getByRole("textbox", { name: "First name" }).fill(f[0])
  await step.getByRole("textbox", { name: "Middle name" }).fill(f[1])
  await step.getByRole("textbox", { name: "Last name" }).fill(f[2])
  await expect(step.getByText(`Student’s full name: ${full(first, f)}`)).toBeVisible()
  await go(page, "Continue").click()
  await expect(open(page).getByRole("heading", { name: `Is ${first} a boy or a girl?` })).toBeVisible()
  await pick(page, gender)

  if (cls === "FORM 1") await go(page, /FORM 1/).click()
  else {
    await go(page, "Choose another class").click()
    const sheet = page.getByRole("dialog", { name: "Choose a class" })
    await sheet.getByRole("tab", { name: cls.tab }).click()
    await sheet.getByRole("button", { name: cls.name, exact: true }).click()
  }
  await pick(page, board)
  // From STD 2 the previous school is asked.
  if (cls === "FORM 1" || cls.name !== "STD 1") await go(page, "Not known yet").click()
}

async function another(page: Page) {
  await go(page, "Yes, add a student").click()
  await expect(open(page).getByRole("heading", { name: "What is the next student’s name?" })).toBeVisible()
}

async function fatherCustodian(page: Page, number: string) {
  const step = open(page)
  await pick(page, /^The father/)
  await step.getByRole("textbox", { name: "Custodian’s mobile number" }).fill(number)
  await go(page, "Continue").click()
}

async function finish(page: Page, n: number) {
  await go(page, /NO CODE/).click()
  await go(page, "Looks right").click()
  await go(page, `Register ${n} ${n === 1 ? "student" : "students"}`).click()
}

async function siblingResult(name: string) {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query(
      `select l.status, l.custodian_relationship as rel, l.custodian_relationship_description as rel_desc, l.brought_by_name as brought,
              l.previous_school_not_known as school_unknown, l.gender, coalesce(r.result, 'none') as result
         from public.leads l left join public.lead_sibling_results r on r.lead_id = l.id
        where l.student_name = $1`,
      [name],
    )
    if (rows.length !== 1) throw new Error(`expected one lead named ${name}, found ${rows.length}`)
    return rows[0] as { status: string; rel: string; rel_desc: string | null; brought: string | null; school_unknown: boolean; gender: string | null; result: string }
  })
}

test.describe("registering a family", () => {
  // Each test answers a whole form, some two.
  test.describe.configure({ timeout: 120_000 })

  test("three children: two siblings and a relative's child, in one save", async ({ page }) => {
    await signIn(page, ADMISSIONS)
    await start(page)
    const dad = father()
    const other = father()
    const [neema, hamisi, zawadi] = [word("NEEMA"), word("HAMISI"), word("ZAWADI")]

    await student(page, neema, dad, { tab: "Primary", name: "STD 5" }, "Day")
    await another(page)
    await student(page, hamisi, dad, "FORM 1", "Boarding", "Boy")
    await expect(page.getByRole("heading", { name: new RegExp(`^${hamisi} and ${neema} have the same father’s name`) })).toBeVisible()
    await pick(page, new RegExp(`^Yes, sibling of ${full(neema, dad)}`))
    await expect(page.getByText("Same father’s name. The 10% sibling discount applies.")).toBeVisible()
    await another(page)
    await student(page, zawadi, other, { tab: "Primary", name: "STD 3" }, "Day")
    await pick(page, /^Not a sibling/)
    await go(page, "No, go to custodians").click()

    // The siblings' custodian, then the relative's child's: the same person as before, as their aunt.
    await expect(page.getByRole("heading", { name: `Who is the custodian of ${neema} and ${hamisi}?` })).toBeVisible()
    await fatherCustodian(page, phone())
    await expect(page.getByRole("heading", { name: `Who is the custodian of ${zawadi}?` })).toBeVisible()
    await pick(page, /^Someone else\s+Mother, guardian/)
    await pick(page, new RegExp(`^${dad.join(" ")}`))
    await pick(page, "Uncle")
    await go(page, "Continue").click()
    await pick(page, new RegExp(`^${dad.join(" ")}`))

    await go(page, /NO CODE/).click()
    await expect(page.getByRole("heading", { name: "Check the fees and the sibling discount" })).toBeVisible()
    const fees = open(page).getByRole("table")
    await expect(fees.getByRole("row", { name: new RegExp(full(hamisi, dad)) })).toContainText("Pays full · highest fee")
    await expect(fees.getByRole("row", { name: new RegExp(full(neema, dad)) })).toContainText("Sibling 10% · same father")
    await expect(fees.getByRole("row", { name: new RegExp(full(zawadi, other)) })).toContainText("No discount")
    await go(page, "Looks right").click()
    await go(page, "Register 3 students").click()

    await expect(page.getByRole("heading", { name: "3 students registered" })).toBeVisible({ timeout: 15_000 })
    for (const name of [full(neema, dad), full(hamisi, dad), full(zawadi, other)]) await expect(page.getByText(name)).toBeVisible()
    await expect(page.getByText("The 10% sibling discount is on 1 student.")).toBeVisible()
    await expect(page.getByText("3 previous schools are saved as Not known yet.", { exact: false })).toBeVisible()

    expect(await siblingResult(full(neema, dad))).toMatchObject({ status: "Visited", rel: "Father", result: "ten", brought: dad.join(" "), school_unknown: true, gender: "Girl" })
    expect(await siblingResult(full(hamisi, dad))).toMatchObject({ rel: "Father", result: "full", gender: "Boy" })
    expect(await siblingResult(full(zawadi, other))).toMatchObject({ rel: "Other", rel_desc: "Uncle", result: "none" })
  })

  test("a failed save keeps the answers; registering again names the student already on file", async ({ page, allowConsoleError }) => {
    allowConsoleError(/^console\.error: Failed to load resource: net::ERR_FAILED \(http:\/\/[^)]+\/staff\/check-in\/new\)$/, "this test drops the save")
    await signIn(page, ADMISSIONS)
    await start(page)
    const dad = father()
    const a = word("AMANI")
    const number = phone()
    await student(page, a, dad, "FORM 1", "Day")
    await go(page, "No, go to custodians").click()
    await fatherCustodian(page, number)
    await pick(page, new RegExp(`^${dad.join(" ")}`))
    await go(page, /NO CODE/).click()
    await go(page, "Looks right").click()

    // The save never comes back.
    await page.route("**/staff/check-in/new", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()))
    await go(page, "Register 1 student").click()
    await expect(open(page).getByRole("alert")).toContainText("Nothing was saved. Check your connection and press the button again.")
    await page.unroute("**/staff/check-in/new")

    // The tab kept the answers.
    await page.reload()
    await expect(page.getByText(full(a, dad)).first()).toBeVisible()
    await go(page, "Register 1 student").click()
    await expect(page.getByRole("heading", { name: "1 student registered" })).toBeVisible({ timeout: 15_000 })

    // The same student and number again: refused, and nothing new is made.
    await page.getByRole("button", { name: "Register another student" }).click()
    await student(page, a, dad, "FORM 1", "Day")
    await go(page, "No, go to custodians").click()
    const step = open(page)
    await pick(page, /^The father/)
    await step.getByRole("textbox", { name: "Custodian’s mobile number" }).fill(number)
    await expect(step.getByText(`This number is on file for ${dad.join(" ")}`)).toBeVisible()
    await pick(page, "Same person", step)
    await go(page, "Continue").click()
    // The child on file has the same father's name; it is the same child, so Not a sibling.
    await pick(page, /^Not a sibling/)
    await pick(page, new RegExp(`^${dad.join(" ")}`))
    await finish(page, 1)
    await expect(open(page).getByRole("alert")).toContainText(`${full(a, dad)} is already registered, with Admission Number ADMSN-`)
  })
})

test.describe("who sees what", () => {
  test("an Accountant gets no Register students on Home, and cannot open the form", async ({ page }) => {
    await signIn(page, ACCOUNTANT)
    await expect(page.getByRole("heading", { name: "Home", level: 1 })).toBeVisible()
    await expect(page.getByRole("link", { name: "Register students" })).toHaveCount(0)
    await page.goto("/staff/check-in/new")
    await expect(page.getByRole("heading", { name: "Register students", level: 1 })).toBeVisible()
    await expect(page.getByText("You don’t have access to registering students.")).toBeVisible()
  })
})
